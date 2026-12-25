import { normalizeRecipeUrl } from "../../../packages/shared/src/recipe-url.ts";

const eventTypes = [
  "widget_view",
  "widget_open",
  "list_copied",
  "list_shared",
] as const;

export type WidgetEventType = (typeof eventTypes)[number];

export interface ValidatedEvent {
  eventId: string;
  pageViewId: string;
  recipeUrl: string;
  type: WidgetEventType;
  time: Date;
}

export class InputError extends Error {
  readonly statusCode: number;

  constructor(
    message: string,
    statusCode = 400,
  ) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function normalizeDomain(value: string): string {
  const domain = value.trim().toLowerCase();
  if (!domain || domain.includes("/") || domain.includes(":") || domain.includes("*")) {
    throw new InputError("Provide a hostname without a scheme, port, or path.");
  }
  let parsed: URL;
  try {
    parsed = new URL(`https://${domain}`);
  } catch {
    throw new InputError("The allowed domain is invalid.");
  }
  if (
    parsed.hostname !== domain ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    throw new InputError("The allowed domain is invalid.");
  }
  return parsed.hostname;
}

export function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
  );
}

export function validateEvent(
  input: unknown,
  origin: URL,
  now = new Date(),
): ValidatedEvent {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new InputError("The event must be a JSON object.");
  }
  const record = input as Record<string, unknown>;
  const allowedFields = new Set([
    "eventId",
    "pageViewId",
    "recipeUrl",
    "type",
    "time",
  ]);
  if (Object.keys(record).some((key) => !allowedFields.has(key))) {
    throw new InputError("The event contains unsupported fields.");
  }
  if (!isUuid(record.eventId) || !isUuid(record.pageViewId)) {
    throw new InputError("Event and page-view IDs must be UUIDs.");
  }
  if (
    typeof record.type !== "string" ||
    !eventTypes.includes(record.type as WidgetEventType)
  ) {
    throw new InputError("The event type is not supported.");
  }
  if (
    typeof record.time !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(
      record.time,
    )
  ) {
    throw new InputError("Event time must be an ISO-8601 UTC timestamp.");
  }
  const time = new Date(record.time);
  if (!Number.isFinite(time.getTime())) {
    throw new InputError("Event time is invalid.");
  }
  if (time.getTime() > now.getTime() + 5 * 60_000) {
    throw new InputError("Event time cannot be more than five minutes ahead.");
  }
  if (time.getTime() < now.getTime() - 90 * 24 * 60 * 60_000) {
    throw new InputError("Event time is too old.");
  }
  if (typeof record.recipeUrl !== "string" || record.recipeUrl.length > 4096) {
    throw new InputError("Recipe URL is missing or too long.");
  }
  let recipeUrl: string;
  try {
    recipeUrl = normalizeRecipeUrl(record.recipeUrl);
  } catch {
    throw new InputError("Recipe URL must be a valid HTTP or HTTPS URL.");
  }
  const parsedRecipeUrl = new URL(recipeUrl);
  if (parsedRecipeUrl.origin !== origin.origin) {
    throw new InputError("Recipe URL must use the allowed page origin.", 403);
  }
  return {
    eventId: record.eventId,
    pageViewId: record.pageViewId,
    recipeUrl,
    type: record.type as WidgetEventType,
    time,
  };
}

export function parseOrigin(value: string | undefined): URL {
  if (!value) {
    throw new InputError("An Origin header is required.", 403);
  }
  let origin: URL;
  try {
    origin = new URL(value);
  } catch {
    throw new InputError("The Origin header is invalid.", 403);
  }
  if (
    !["http:", "https:"].includes(origin.protocol) ||
    origin.origin !== value ||
    origin.username ||
    origin.password
  ) {
    throw new InputError("The Origin header is invalid.", 403);
  }
  return origin;
}
