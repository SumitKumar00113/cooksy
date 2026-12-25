import { normalizeRecipeUrl } from "../../shared/src/recipe-url.ts";

export type WidgetAnalyticsEvent =
  | "widget_view"
  | "widget_open"
  | "list_copied"
  | "list_shared";

interface AnalyticsScript {
  getAttribute(name: string): string | null;
  src: string;
}

export function createWidgetAnalytics(
  script: AnalyticsScript | null,
  pageUrl: string,
  fetcher: typeof fetch = globalThis.fetch,
): { track: (type: WidgetAnalyticsEvent) => void } | null {
  if (!script) return null;
  const siteKey = script.getAttribute("data-site-key")?.trim();
  if (!siteKey) return null;
  const publicKey: string = siteKey;

  let baseUrl: URL;
  let recipeUrl: string;
  let pageViewId: string;
  try {
    baseUrl = new URL(
      script.getAttribute("data-api-url") || new URL(script.src, pageUrl).origin,
    );
    if (!["http:", "https:"].includes(baseUrl.protocol)) {
      throw new TypeError("Unsupported API URL protocol.");
    }
    if (baseUrl.username || baseUrl.password) {
      throw new TypeError("API URL must not contain credentials.");
    }
    recipeUrl = normalizeRecipeUrl(pageUrl);
    pageViewId = globalThis.crypto.randomUUID();
  } catch {
    console.warn("[Cooksy] Analytics is unavailable; the widget remains usable.");
    return null;
  }

  let warned = false;
  const warn = (): void => {
    if (warned) return;
    warned = true;
    console.warn("[Cooksy] Analytics is unavailable; the widget remains usable.");
  };
  let configRequest: Promise<boolean> | undefined;

  function isEnabled(): Promise<boolean> {
    if (!configRequest) {
      configRequest = Promise.resolve()
        .then(() =>
          fetcher(new URL("/v1/widgets/config", baseUrl), {
            headers: { "x-site-key": publicKey },
            credentials: "omit",
            referrerPolicy: "no-referrer",
            cache: "no-store",
            signal: AbortSignal.timeout(2_000),
          }),
        )
        .then(async (response) => {
          if (!response.ok) throw new Error("Widget config request failed.");
          const config: unknown = await response.json();
          return (
            typeof config === "object" &&
            config !== null &&
            "enabled" in config &&
            config.enabled === true
          );
        })
        .catch(() => {
          warn();
          return false;
        });
    }
    return configRequest;
  }

  async function send(type: WidgetAnalyticsEvent): Promise<void> {
    if (!(await isEnabled())) return;
    try {
      const response = await fetcher(new URL("/v1/events", baseUrl), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-site-key": publicKey,
        },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        body: JSON.stringify({
          eventId: globalThis.crypto.randomUUID(),
          pageViewId,
          recipeUrl,
          type,
          time: new Date().toISOString(),
        }),
        keepalive: true,
        signal: AbortSignal.timeout(2_000),
      });
      if (!response.ok) throw new Error("Widget event request failed.");
    } catch {
      warn();
    }
  }

  const analytics = { track: (type: WidgetAnalyticsEvent): void => void send(type) };
  analytics.track("widget_view");
  return analytics;
}
