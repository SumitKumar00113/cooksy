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
import {
  acceptPricedOrder,
  cancelReaderOrder,
  createOrder,
  deliverShopOrder,
  getPrivateOrder,
  getShopOrders,
  rejectShopOrder,
  setOrderPrice,
} from "./orders.ts";
import { getDashboardSummary, parseDashboardPeriod } from "./dashboard.ts";
import {
  renderDashboardPage,
  renderOrderPage,
  renderPrintSheet,
  renderShopPage,
} from "./private-pages.ts";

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
): Promise<{ siteId: string; origin: URL; orderingEnabled: boolean }> {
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
  return { siteId: site.id, origin, orderingEnabled: site.orderingEnabled };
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
  orderRequestsPerMinute?: number;
}

export function createApiServer(
  options: ApiServerOptions = {},
): Server {
  const database = options.prismaClient;
  if (!database) {
    throw new Error("A Prisma client must be provided to create the API server.");
  }
  const limiter = new MemoryRateLimiter(options.requestsPerMinute ?? 120, 60_000);
  const orderLimiter = new MemoryRateLimiter(
    options.orderRequestsPerMinute ?? 10,
    60_000,
  );

  return createHttpServer(async (request, response) => {
    const remoteAddress = request.socket.remoteAddress ?? "unknown";
    if (!limiter.allow(remoteAddress)) {
      sendJson(response, 429, { error: "Too many requests." });
      return;
    }

    try {
      let pathname: string;
      let requestUrl: URL;
      try {
        requestUrl = new URL(request.url ?? "/", "http://localhost");
        pathname = requestUrl.pathname;
      } catch {
        throw new HttpError(400, "Request path is invalid.");
      }

      if (
        pathname === "/shop/" ||
        pathname === "/order/" ||
        pathname === "/dashboard/" ||
        pathname.startsWith("/v1/orders") ||
        pathname.startsWith("/v1/shop/") ||
        pathname.startsWith("/v1/dashboard")
      ) {
        setPrivatePageHeaders(response);
      }

      if (request.method === "GET" && pathname === "/shop/") {
        sendPrivateHtml(response, renderShopPage());
        return;
      }

      if (request.method === "GET" && pathname === "/order/") {
        sendPrivateHtml(response, renderOrderPage());
        return;
      }

      if (request.method === "GET" && pathname === "/dashboard/") {
        sendPrivateHtml(response, renderDashboardPage());
        return;
      }

      if (request.method === "GET" && pathname === "/v1/dashboard") {
        const periods = requestUrl.searchParams.getAll("days");
        if (periods.length > 1) {
          throw new InputError("Choose a 7- or 30-day dashboard period.");
        }
        const periodDays = parseDashboardPeriod(periods[0] ?? null);
        const privateToken = requirePrivateTokenHeader(
          request,
          "x-dashboard-token",
        );
        const summary = await getDashboardSummary(
          database,
          privateToken,
          periodDays,
        );
        sendPrivateJson(response, 200, summary);
        return;
      }

      if (request.method === "POST" && pathname === "/v1/orders") {
        if (!orderLimiter.allow(remoteAddress)) {
          sendJson(response, 429, { error: "Too many order requests." });
          return;
        }
      }

      if (request.method === "OPTIONS") {
        if (
          !["/v1/widgets/config", "/v1/events", "/v1/orders"].includes(pathname)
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
        const { origin, orderingEnabled } = await siteForRequest(database, request);
        setCorsHeaders(response, origin.origin);
        sendJson(response, 200, { enabled: true, orderingEnabled });
        return;
      }

      if (request.method === "POST" && pathname === "/v1/orders") {
        const { siteId, origin } = await siteForRequest(database, request);
        setCorsHeaders(response, origin.origin);
        const input = await readJsonBody(request);
        const created = await createOrder(database, siteId, input, origin);
        sendPrivateJson(response, created.duplicate ? 200 : 201, created);
        return;
      }

      if (request.method === "GET" && pathname === "/v1/orders") {
        const privateToken = requirePrivateTokenHeader(request, "x-order-token");
        const order = await getPrivateOrder(database, privateToken);
        sendPrivateJson(response, 200, order);
        return;
      }

      const orderActionMatch = pathname.match(/^\/v1\/orders\/(accept|cancel)$/);
      if (request.method === "POST" && orderActionMatch) {
        const [, action] = orderActionMatch;
        const privateToken = requirePrivateTokenHeader(request, "x-order-token");
        const order =
          action === "accept"
            ? await acceptPricedOrder(database, privateToken)
            : await cancelReaderOrder(database, privateToken);
        sendPrivateJson(response, 200, order);
        return;
      }

      if (request.method === "GET" && pathname === "/v1/shop/orders") {
        const privateToken = requirePrivateTokenHeader(request, "x-shop-token");
        const orders = await getShopOrders(database, privateToken);
        sendPrivateJson(response, 200, { orders });
        return;
      }

      const shopOrderActionMatch = pathname.match(
        /^\/v1\/shop\/orders\/([a-f0-9-]{36})\/(price|reject|deliver|sheet)$/i,
      );
      if (request.method === "GET" && shopOrderActionMatch?.[2] === "sheet") {
        const [, orderId] = shopOrderActionMatch;
        const privateToken = requirePrivateTokenHeader(request, "x-shop-token");
        const html = await renderPrintSheet(database, privateToken, orderId);
        sendPrivateHtml(response, html);
        return;
      }
      if (
        request.method === "POST" &&
        shopOrderActionMatch &&
        shopOrderActionMatch[2] !== "sheet"
      ) {
        const [, orderId, action] = shopOrderActionMatch;
        const privateToken = requirePrivateTokenHeader(request, "x-shop-token");
        if (action === "price") {
          const input = await readJsonBody(request);
          if (
            !input ||
            typeof input !== "object" ||
            Array.isArray(input) ||
            Object.keys(input).length !== 1 ||
            !("priceRupees" in input)
          ) {
            throw new InputError("A total price in rupees is required.");
          }
          const result = await setOrderPrice(
            database,
            privateToken,
            orderId,
            input.priceRupees,
          );
          sendPrivateJson(response, 200, result);
          return;
        }
        const result =
          action === "reject"
            ? await rejectShopOrder(database, privateToken, orderId)
            : await deliverShopOrder(database, privateToken, orderId);
        sendPrivateJson(response, 200, result);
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

function sendPrivateJson(
  response: ServerResponse,
  statusCode: number,
  value: unknown,
): void {
  setPrivatePageHeaders(response);
  sendJson(response, statusCode, value);
}

function setPrivatePageHeaders(response: ServerResponse): void {
  response.setHeader("referrer-policy", "no-referrer");
  response.setHeader("x-robots-tag", "noindex, nofollow, noarchive");
  response.setHeader("cache-control", "no-store");
}

function sendPrivateHtml(response: ServerResponse, html: string): void {
  setPrivatePageHeaders(response);
  response.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
  });
  response.end(html);
}

function requirePrivateTokenHeader(
  request: IncomingMessage,
  name: string,
): string {
  const token = request.headers[name];
  if (typeof token !== "string") {
    throw new HttpError(401, "A valid private link is required.");
  }
  return token;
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
