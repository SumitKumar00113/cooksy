import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createDashboardLink } from "../../src/dashboard.ts";
import { createApiServer } from "../../src/server.ts";
import { createSite } from "../../src/sites.ts";
import { expect, test } from "@playwright/test";

const databaseUrl = process.env.DATABASE_URL;

test("site owner can read the private rolling dashboard in a browser", async ({ page }) => {
  assert.ok(databaseUrl, "Set DATABASE_URL to a PostgreSQL test database.");

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
  });
  const siteIds: string[] = [];
  const server = createApiServer({
    prismaClient: prisma,
    requestsPerMinute: 100,
  });

  try {
    await prisma.$connect();
    const site = await createSite(prisma, `Dashboard browser ${randomUUID()}`, [
      "localhost",
    ]);
    siteIds.push(site.id);
    const link = await createDashboardLink(prisma, site.publicKey);
    const emptySite = await createSite(
      prisma,
      `Dashboard empty ${randomUUID()}`,
      ["localhost"],
    );
    siteIds.push(emptySite.id);
    const emptyLink = await createDashboardLink(prisma, emptySite.publicKey);
    const now = new Date();
    const recipeUrl = "https://recipes.example/dashboard-test";
    const olderRecipeUrl = "https://recipes.example/older-dashboard-test";
    const events: Array<{
      eventId: string;
      pageViewId: string;
      recipeUrl: string;
      type: "widget_view" | "widget_open" | "list_copied";
      time: Date;
      siteId: string;
    }> = [];

    function addPage(
      url: string,
      types: Array<"widget_view" | "widget_open" | "list_copied">,
      time: Date,
    ): void {
      const pageViewId = randomUUID();
      for (const type of types) {
        events.push({
          eventId: randomUUID(),
          pageViewId,
          recipeUrl: url,
          type,
          time,
          siteId: site.id,
        });
      }
    }

    addPage(recipeUrl, [
      "widget_view",
      "widget_open",
      "list_copied",
      "list_copied",
    ], new Date(now.getTime() - 60_000));
    addPage(recipeUrl, ["widget_view", "widget_open"], new Date(now.getTime() - 30_000));
    addPage(olderRecipeUrl, ["widget_view"], new Date(now.getTime() - 8 * 24 * 60 * 60_000));
    await prisma.event.createMany({ data: events });

    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const apiUrl = `http://127.0.0.1:${address.port}`;

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${apiUrl}/dashboard/#${link.privateToken}`);
    await expect(page.getByRole("heading", { name: `${site.name} dashboard` }))
      .toBeVisible();
    const metricValues = page.locator("#metrics .dashboard-value");
    await expect(metricValues.nth(0)).toHaveText("2");
    await expect(metricValues.nth(1)).toHaveText("2");
    await expect(page.getByText("50%", { exact: true })).toBeVisible();
    await expect(page.getByText(recipeUrl, { exact: true })).toBeVisible();
    await expect(page.getByText(olderRecipeUrl, { exact: true })).toHaveCount(0);

    await page.getByLabel("Reporting period").selectOption("30");
    await expect(metricValues.nth(0)).toHaveText("3");
    await expect(page.getByText(olderRecipeUrl, { exact: true })).toBeVisible();
    await expect(page.getByText("Last 30 days")).toHaveCount(1);
    await expect(page.locator("body")).not.toContainText("PRIVATE_PHONE");

    await page.goto(`${apiUrl}/dashboard/?view=empty#${emptyLink.privateToken}`);
    await expect(page.getByText("0%", { exact: true })).toBeVisible();
    await expect(page.getByText("No activity or orders during this period yet."))
      .toBeVisible();
    await expect(page.getByText("No tracked recipe views in this period."))
      .toBeVisible();
    await page.goto(`${apiUrl}/dashboard/?view=invalid#${"f".repeat(64)}`);
    await expect(page.getByRole("alert")).toHaveText(
      "The private dashboard link is invalid.",
    );
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  } finally {
    if (server.listening) {
      server.close();
      await once(server, "close");
    }
    if (siteIds.length > 0) {
      await prisma.site.deleteMany({ where: { id: { in: siteIds } } });
    }
    await prisma.$disconnect();
  }
});
