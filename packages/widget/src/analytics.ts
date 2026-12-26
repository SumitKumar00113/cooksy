import { normalizeRecipeUrl } from "../../shared/src/recipe-url.ts";

export type WidgetAnalyticsEvent =
  | "widget_view"
  | "widget_open"
  | "list_copied"
  | "list_shared";

export interface WidgetOrderSubmission {
  submissionKey: string;
  privateToken: string;
  name: string;
  phone: string;
  address: string;
  shareConsent: true;
  recipeUrl: string;
  recipeName: string;
  servings: string;
  ingredients: Array<{ text: string; notAdjusted: boolean }>;
}

interface AnalyticsScript {
  getAttribute(name: string): string | null;
  src: string;
}

export interface WidgetAnalytics {
  track: (type: WidgetAnalyticsEvent) => void;
  isOrderingEnabled: () => Promise<boolean>;
  getOrderingAvailability: () => Promise<"enabled" | "disabled" | "unavailable">;
  submitOrder: (
    order: WidgetOrderSubmission,
  ) => Promise<{ orderUrl: string }>;
}

export function createWidgetAnalytics(
  script: AnalyticsScript | null,
  pageUrl: string,
  fetcher: typeof fetch = globalThis.fetch,
): WidgetAnalytics | null {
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
  let configurationUnavailable = false;
  const warn = (): void => {
    if (warned) return;
    warned = true;
    console.warn("[Cooksy] Analytics is unavailable; the widget remains usable.");
  };
  let configRequest: Promise<{
    enabled: boolean;
    orderingEnabled: boolean;
  }> | undefined;

  function getConfiguration(): Promise<{
    enabled: boolean;
    orderingEnabled: boolean;
  }> {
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
          if (typeof config !== "object" || config === null) {
            throw new Error("Widget config response is invalid.");
          }
          return {
            enabled: "enabled" in config && config.enabled === true,
            orderingEnabled:
              "orderingEnabled" in config && config.orderingEnabled === true,
          };
        })
        .catch(() => {
          configurationUnavailable = true;
          warn();
          return { enabled: false, orderingEnabled: false };
        });
    }
    return configRequest;
  }

  async function send(type: WidgetAnalyticsEvent): Promise<void> {
    if (!(await getConfiguration()).enabled) return;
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

  async function submitOrder(
    order: WidgetOrderSubmission,
  ): Promise<{ orderUrl: string }> {
    if (!(await getConfiguration()).orderingEnabled) {
      throw new Error("Ordering is unavailable for this site.");
    }
    const response = await fetcher(new URL("/v1/orders", baseUrl), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-site-key": publicKey,
      },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      body: JSON.stringify(order),
      signal: AbortSignal.timeout(10_000),
    });
    const result: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const error =
        typeof result === "object" &&
        result !== null &&
        "error" in result &&
        typeof result.error === "string"
          ? result.error
          : "The order could not be submitted.";
      throw new Error(error);
    }
    if (
      typeof result !== "object" ||
      result === null ||
      !("orderPath" in result) ||
      typeof result.orderPath !== "string"
    ) {
      throw new Error("The order response is invalid.");
    }
    return { orderUrl: new URL(result.orderPath, baseUrl).href };
  }

  const analytics = {
    track: (type: WidgetAnalyticsEvent): void => void send(type),
    isOrderingEnabled: async (): Promise<boolean> =>
      (await getConfiguration()).orderingEnabled,
    getOrderingAvailability: async () => {
      const config = await getConfiguration();
      if (configurationUnavailable) return "unavailable";
      return config.orderingEnabled ? "enabled" : "disabled";
    },
    submitOrder,
  };
  analytics.track("widget_view");
  return analytics;
}
