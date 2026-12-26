import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createWidgetAnalytics } from "../src/analytics.ts";

const pageUrl = "https://recipes.example/rice?servings=4&utm_source=newsletter";
const script = {
  getAttribute(name: string): string | null {
    if (name === "data-site-key") return "cooksy_pk_public-test-key";
    if (name === "data-api-url") return "https://api.example";
    return null;
  },
  src: "https://cdn.example/widget.js",
};

test("analytics sends no requests when the script has no site key", () => {
  let requests = 0;
  const noKeyScript = { ...script, getAttribute: () => null };
  const analytics = createWidgetAnalytics(
    noKeyScript,
    pageUrl,
    async () => {
      requests += 1;
      return new Response();
    },
  );
  assert.equal(analytics, null);
  assert.equal(requests, 0);
});

test("analytics failures do not block widget actions or reject", async (t) => {
  let requests = 0;
  const originalWarn = console.warn;
  console.warn = () => {};
  t.after(() => {
    console.warn = originalWarn;
  });

  const analytics = createWidgetAnalytics(script, pageUrl, async () => {
    requests += 1;
    throw new Error("backend unavailable");
  });
  assert.ok(analytics);
  assert.equal(await analytics.getOrderingAvailability(), "unavailable");
  assert.equal(analytics.track("list_copied"), undefined);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(requests, 1);
});

test("analytics payload contains only event metadata and a tracking-free recipe URL", async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const analytics = createWidgetAnalytics(
    script,
    pageUrl,
    async (input, init) => {
      requests.push({ url: String(input), init });
      if (requests.length === 1) {
        return new Response(JSON.stringify({ enabled: true }), {
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(null, { status: 202 });
    },
  );
  assert.ok(analytics);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));

  const eventRequests = requests.filter(
    ({ init }) => init?.method === "POST",
  );
  assert.equal(eventRequests.length, 1);
  const body = JSON.parse(String(eventRequests[0].init?.body)) as Record<
    string,
    unknown
  >;
  assert.deepEqual(Object.keys(body).sort(), [
    "eventId",
    "pageViewId",
    "recipeUrl",
    "time",
    "type",
  ]);
  assert.equal(body.recipeUrl, "https://recipes.example/rice?servings=4");
  assert.equal(body.type, "widget_view");
});

test("ordering is enabled only by site config and submits no analytics fields", async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const analytics = createWidgetAnalytics(
    script,
    pageUrl,
    async (input, init) => {
      requests.push({ url: String(input), init });
      if (String(input).endsWith("/v1/widgets/config")) {
        return new Response(
          JSON.stringify({ enabled: true, orderingEnabled: true }),
          { headers: { "content-type": "application/json" } },
        );
      }
      if (String(input).endsWith("/v1/orders")) {
        return new Response(
          JSON.stringify({ orderPath: `/order/#${"a".repeat(64)}` }),
          { status: 201, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(null, { status: 202 });
    },
  );
  assert.ok(analytics);
  assert.equal(await analytics.getOrderingAvailability(), "enabled");
  assert.equal(await analytics.isOrderingEnabled(), true);
  const result = await analytics.submitOrder({
    submissionKey: randomUUID(),
    privateToken: "a".repeat(64),
    name: "Reader",
    phone: "+91 98765 43210",
    address: "Market Road",
    shareConsent: true,
    recipeUrl: "https://recipes.example/rice",
    recipeName: "Rice",
    servings: "4 servings",
    ingredients: [{ text: "2 cups rice", notAdjusted: false }],
  });
  assert.equal(result.orderUrl, `https://api.example/order/#${"a".repeat(64)}`);
  const orderRequest = requests.find(({ url }) => url.endsWith("/v1/orders"));
  assert.ok(orderRequest);
  assert.equal(orderRequest.init?.referrerPolicy, "no-referrer");
  assert.equal(orderRequest.init?.credentials, "omit");
  const orderBody = JSON.parse(String(orderRequest.init?.body)) as {
    name: string;
    ingredients: unknown[];
  };
  assert.equal(orderBody.name, "Reader");
  assert.equal(orderBody.ingredients.length, 1);
  const eventRequest = requests.find(
    ({ url, init }) => url.endsWith("/v1/events") && init?.method === "POST",
  );
  assert.ok(eventRequest);
  assert.equal(
    Object.keys(JSON.parse(String(eventRequest.init?.body))).some((key) =>
      ["name", "phone", "address", "ingredients", "privateToken"].includes(key),
    ),
    false,
  );
});

test("ordering availability distinguishes a site with ordering turned off", async () => {
  const analytics = createWidgetAnalytics(
    script,
    pageUrl,
    async () =>
      new Response(
        JSON.stringify({ enabled: true, orderingEnabled: false }),
        { headers: { "content-type": "application/json" } },
      ),
  );
  assert.ok(analytics);
  assert.equal(await analytics.getOrderingAvailability(), "disabled");
});
