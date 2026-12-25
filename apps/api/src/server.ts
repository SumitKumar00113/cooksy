import { createServer as createHttpServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Prisma, PrismaClient } from "./generated/prisma/client.ts";
import {
  InputError,
  normalizeDomain,
  parseOrigin,
  validateEvent,
} from "./validation.ts";

const maxBodyBytes = 8 * 1024;
const allowedHeaders = "content-type,x-site-key";
const allowedMethods = "GET,POST";

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

class MemoryRateLimiter {
  private readonly requests = new Map<string, RateLimitEntry>();
  private checks = 0;
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxEntries: number;

  constructor(
    limit: number,
    windowMs: number,
    maxEntries = 10_000,
  ) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.maxEntries = maxEntries;
  }

  allow(key: string, now = Date.now()): boolean {
    this.checks += 1;
    if (this.checks % 256 === 0 || this.requests.size >= this.maxEntries) {
      for (const [entryKey, entry] of this.requests) {
        if (entry.resetAt <= now) this.requests.delete(entryKey);
      }
    }

    const entry = this.requests.get(key);
    if (!entry || entry.resetAt <= now) {
      if (this.requests.size >= this.maxEntries) return false;
      this.requests.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    if (entry.count >= this.limit) return false;
    entry.count += 1;
    return true;
  }
}

class HttpError extends Error {
  readonly statusCode: number;

  constructor(
    statusCode: number,
    message: string,
  ) {
    super(message);
    this.statusCode = statusCode;
  }
}

function sendJson(
  response: ServerResponse,
  statusCode: number,
  value: unknown,
): void {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(value));
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += buffer.byteLength;
    if (length > maxBodyBytes) {
      throw new HttpError(413, "Request body is too large.");
    }
    chunks.push(buffer);
  }
  if (!request.headers["content-type"]?.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "Content-Type must be application/json.");
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }
}

function setCorsHeaders(response: ServerResponse, origin: string): void {
  response.setHeader("Access-Control-Allow-Origin", origin);
  response.setHeader("Access-Control-Allow-Methods", allowedMethods);
  response.setHeader("Access-Control-Allow-Headers", allowedHeaders);
  response.setHeader("Access-Control-Max-Age", "600");
  response.setHeader("Vary", "Origin");
}

async function siteForRequest(
  prisma: PrismaClient,
  request: IncomingMessage,
): Promise<{ siteId: string; origin: URL }> {
  const key = request.headers["x-site-key"];
  if (typeof key !== "string" || key.length < 20 || key.length > 80) {
    throw new HttpError(401, "A valid site key is required.");
  }
  const site = await prisma.site.findUnique({
    where: { publicKey: key },
    include: { domains: { select: { domain: true } } },
  });
  if (!site) {
    throw new HttpError(401, "A valid site key is required.");
  }
  const origin = parseOrigin(request.headers.origin);
  const domain = normalizeDomain(origin.hostname);
  if (!site.domains.some((entry) => entry.domain === domain)) {
    throw new HttpError(403, "This origin is not allowed for the site key.");
  }
  if (
    origin.protocol !== "https:" &&
    domain !== "localhost" &&
    domain !== "127.0.0.1"
  ) {
    throw new HttpError(403, "HTTPS is required for non-local origins.");
  }
  return { siteId: site.id, origin };
}

function isDuplicateEvent(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

export interface ApiServerOptions {
  prismaClient?: PrismaClient;
  requestsPerMinute?: number;
}

export function createApiServer(
  options: ApiServerOptions = {},
): Server {
  const database = options.prismaClient;
  if (!database) {
    throw new Error("A Prisma client must be provided to create the API server.");
  }
  const limiter = new MemoryRateLimiter(options.requestsPerMinute ?? 120, 60_000);

  return createHttpServer(async (request, response) => {
    const remoteAddress = request.socket.remoteAddress ?? "unknown";
    if (!limiter.allow(remoteAddress)) {
      sendJson(response, 429, { error: "Too many requests." });
      return;
    }

    try {
      let pathname: string;
      try {
        pathname = new URL(request.url ?? "/", "http://localhost").pathname;
      } catch {
        throw new HttpError(400, "Request path is invalid.");
      }

      if (request.method === "OPTIONS") {
        if (
          !["/v1/widgets/config", "/v1/events"].includes(pathname)
        ) {
          throw new HttpError(404, "Not found.");
        }
        const requestedMethod = request.headers["access-control-request-method"];
        if (
          requestedMethod &&
          !["GET", "POST"].includes(requestedMethod.toUpperCase())
        ) {
          throw new HttpError(405, "Requested CORS method is not allowed.");
        }
        const requestedHeaders = request.headers["access-control-request-headers"]
          ?.split(",")
          .map((header) => header.trim().toLowerCase())
          .filter(Boolean);
        if (
          requestedHeaders?.some(
            (header) => !allowedHeaders.split(",").includes(header),
          )
        ) {
          throw new HttpError(403, "Requested CORS headers are not allowed.");
        }
        const origin = parseOrigin(request.headers.origin);
        const domain = normalizeDomain(origin.hostname);
        const allowed = await database.siteDomain.findFirst({
          where: { domain },
          select: { id: true },
        });
        if (!allowed) {
          throw new HttpError(403, "This origin is not allowed.");
        }
        if (
          origin.protocol !== "https:" &&
          domain !== "localhost" &&
          domain !== "127.0.0.1"
        ) {
          throw new HttpError(403, "HTTPS is required for non-local origins.");
        }
        setCorsHeaders(response, origin.origin);
        response.writeHead(204);
        response.end();
        return;
      }

      if (
        request.method === "GET" &&
        pathname === "/v1/widgets/config"
      ) {
        const { origin } = await siteForRequest(database, request);
        setCorsHeaders(response, origin.origin);
        sendJson(response, 200, { enabled: true });
        return;
      }

      if (request.method === "POST" && pathname === "/v1/events") {
        const { siteId, origin } = await siteForRequest(database, request);
        setCorsHeaders(response, origin.origin);
        const input = await readJsonBody(request);
        const event = validateEvent(input, origin);
        try {
          await database.event.create({
            data: {
              eventId: event.eventId,
              pageViewId: event.pageViewId,
              recipeUrl: event.recipeUrl,
              type: event.type,
              time: event.time,
              siteId,
            },
            select: { id: true },
          });
          sendJson(response, 202, { accepted: true, duplicate: false });
        } catch (error) {
          if (isDuplicateEvent(error)) {
            sendJson(response, 202, { accepted: true, duplicate: true });
            return;
          }
          throw error;
        }
        return;
      }

      sendJson(response, 404, { error: "Not found." });
    } catch (error) {
      if (error instanceof InputError || error instanceof HttpError) {
        sendJson(response, error.statusCode, { error: error.message });
        return;
      }
      console.error("[Cooksy API] Request failed.");
      if (!response.headersSent) {
        sendJson(response, 503, { error: "The service is temporarily unavailable." });
      } else {
        response.end();
      }
    }
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const port = Number(process.env.API_PORT ?? "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("API_PORT must be a valid TCP port.");
  }
  const { prisma } = await import("./db.ts");
  createApiServer({ prismaClient: prisma }).listen(port, "0.0.0.0", () => {
    console.log(`[Cooksy API] Listening on port ${port}.`);
  });
}
