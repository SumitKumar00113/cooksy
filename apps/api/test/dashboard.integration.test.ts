import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.ts";
import { createApiServer } from "../src/server.ts";
import {
  createDashboardLink,
  getDashboardSummary,
  replaceDashboardLink,
  revokeDashboardLink,
} from "../src/dashboard.ts";
import { createPrivateToken, createShop, hashPrivateToken } from "../src/orders.ts";
import { createSite } from "../src/sites.ts";

const databaseUrl = process.env.DATABASE_URL;

test(
  "PostgreSQL dashboard links are private, site-scoped, revocable, and count rolling activity",
  { skip: !databaseUrl && "Set DATABASE_URL and run PostgreSQL to execute integration tests." },
  async () => {
    const prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl! }),
    });
    const siteIds: string[] = [];
    const server = createApiServer({
      prismaClient: prisma,
      requestsPerMinute: 200,
    });

    try {
      await prisma.$connect();
      const firstSite = await createSite(prisma, `Dashboard A ${randomUUID()}`, [
        "localhost",
      ]);
      const secondSite = await createSite(prisma, `Dashboard B ${randomUUID()}`, [
        "localhost",
      ]);
      const noOpenSite = await createSite(prisma, `Dashboard no opens ${randomUUID()}`, [
        "localhost",
      ]);
      siteIds.push(firstSite.id, secondSite.id, noOpenSite.id);
      await createShop(prisma, firstSite.publicKey, "Dashboard A shop");
      await createShop(prisma, secondSite.publicKey, "Dashboard B shop");
      const firstShop = await prisma.shop.findUniqueOrThrow({
        where: { siteId: firstSite.id },
        select: { id: true },
      });
      const secondShop = await prisma.shop.findUniqueOrThrow({
        where: { siteId: secondSite.id },
        select: { id: true },
      });
      const firstLink = await createDashboardLink(prisma, firstSite.publicKey);
      const secondLink = await createDashboardLink(prisma, secondSite.publicKey);
      const noOpenLink = await createDashboardLink(prisma, noOpenSite.publicKey);
      await assert.rejects(
        createDashboardLink(prisma, firstSite.publicKey),
        /already has a dashboard link/,
      );
      assert.equal(
        (await prisma.site.findUniqueOrThrow({
          where: { id: firstSite.id },
          select: { dashboardTokenHash: true },
        })).dashboardTokenHash,
        hashPrivateToken(firstLink.privateToken),
      );
      assert.notEqual(
        (await prisma.site.findUniqueOrThrow({
          where: { id: firstSite.id },
          select: { dashboardTokenHash: true },
        })).dashboardTokenHash,
        firstLink.privateToken,
      );

      const now = new Date("2026-12-27T12:00:00.000Z");
      const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60_000);
      const events: Array<{
        eventId: string;
        pageViewId: string;
        recipeUrl: string;
        type: "widget_view" | "widget_open" | "list_copied" | "list_shared";
        time: Date;
        siteId: string;
      }> = [];

      function addPage(
        siteId: string,
        recipeUrl: string,
        types: Array<"widget_view" | "widget_open" | "list_copied" | "list_shared">,
        time: Date,
      ): void {
        const pageViewId = randomUUID();
        for (const type of types) {
          events.push({
            eventId: randomUUID(),
            pageViewId,
            recipeUrl,
            type,
            time,
            siteId,
          });
        }
      }

      const recipeA = "https://recipes.example/recipes/rice";
      const recipeB = "https://recipes.example/recipes/dal";
      addPage(firstSite.id, recipeA, [
        "widget_view",
        "widget_open",
        "list_copied",
        "list_copied",
        "list_copied",
        "list_shared",
      ], new Date(now.getTime() - 60_000));
      addPage(firstSite.id, recipeA, ["widget_view"], new Date(now.getTime() - 30_000));
      addPage(firstSite.id, recipeB, ["widget_view", "widget_open"], new Date(now.getTime() - 10_000));
      addPage(firstSite.id, recipeA, [
        "widget_view",
        "widget_open",
        "list_shared",
      ], new Date(sevenDaysAgo.getTime() - 1));
      addPage(firstSite.id, recipeB, ["widget_view"], new Date(now.getTime() + 1));
      addPage(secondSite.id, "https://other.example/only-here", [
        "widget_view",
        "widget_open",
        "list_copied",
      ], new Date(now.getTime() - 5_000));
      addPage(noOpenSite.id, "https://no-open.example/only-view", [
        "widget_view",
      ], new Date(now.getTime() - 5_000));
      await prisma.event.createMany({ data: events });

      async function addOrder(
        shopId: string,
        status: "requested" | "priced" | "accepted" | "delivered" | "rejected" | "cancelled",
        createdAt: Date,
      ): Promise<void> {
        await prisma.order.create({
          data: {
            shopId,
            submissionKey: randomUUID(),
            privateTokenHash: hashPrivateToken(createPrivateToken()),
            status,
            name: "PRIVATE_NAME_MUST_NOT_APPEAR",
            phone: "PRIVATE_PHONE_MUST_NOT_APPEAR",
            address: "PRIVATE_ADDRESS_MUST_NOT_APPEAR",
            shareConsentAt: createdAt,
            recipeUrl: recipeA,
            recipeName: "Private recipe snapshot",
            websiteName: "Private website snapshot",
            servings: "2 servings",
            ingredients: [{ text: "1 cup rice", notAdjusted: false }],
            createdAt,
            updatedAt: createdAt,
          },
        });
      }

      for (const status of [
        "requested",
        "priced",
        "accepted",
        "delivered",
        "rejected",
        "cancelled",
      ] as const) {
        await addOrder(firstShop.id, status, new Date(now.getTime() - 60_000));
      }
      await addOrder(
        firstShop.id,
        "requested",
        new Date(now.getTime() - 8 * 24 * 60 * 60_000),
      );
      await addOrder(
        firstShop.id,
        "delivered",
        new Date(now.getTime() + 1_000),
      );
      await addOrder(secondShop.id, "rejected", new Date(now.getTime() - 60_000));

      const sevenDaySummary = await getDashboardSummary(
        prisma,
        firstLink.privateToken,
        7,
        now,
      );
      assert.deepEqual(sevenDaySummary.metrics, {
        pageViews: 3,
        opens: 2,
        copySharePageViews: 1,
        copySharePercent: 50,
      });
      assert.deepEqual(sevenDaySummary.topRecipes, [
        { recipeUrl: recipeA, pageViews: 2 },
        { recipeUrl: recipeB, pageViews: 1 },
      ]);
      assert.deepEqual(sevenDaySummary.orders, {
        requested: 1,
        priced: 1,
        accepted: 1,
        delivered: 1,
        rejected: 1,
        cancelled: 1,
      });
      const thirtyDaySummary = await getDashboardSummary(
        prisma,
        firstLink.privateToken,
        30,
        now,
      );
      assert.deepEqual(thirtyDaySummary.metrics, {
        pageViews: 4,
        opens: 3,
        copySharePageViews: 2,
        copySharePercent: 66.7,
      });
      assert.equal(thirtyDaySummary.orders.requested, 2);
      assert.equal(thirtyDaySummary.orders.delivered, 1);

      const secondSummary = await getDashboardSummary(
        prisma,
        secondLink.privateToken,
        7,
        now,
      );
      assert.deepEqual(secondSummary.metrics, {
        pageViews: 1,
        opens: 1,
        copySharePageViews: 1,
        copySharePercent: 100,
      });
      assert.deepEqual(secondSummary.topRecipes, [
        { recipeUrl: "https://other.example/only-here", pageViews: 1 },
      ]);
      assert.equal(secondSummary.orders.rejected, 1);
      const noOpenSummary = await getDashboardSummary(
        prisma,
        noOpenLink.privateToken,
        7,
        now,
      );
      assert.deepEqual(noOpenSummary.metrics, {
        pageViews: 1,
        opens: 0,
        copySharePageViews: 0,
        copySharePercent: 0,
      });
      assert.deepEqual(noOpenSummary.orders, {
        requested: 0,
        priced: 0,
        accepted: 0,
        delivered: 0,
        rejected: 0,
        cancelled: 0,
      });

      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const apiUrl = `http://127.0.0.1:${address.port}`;

      const page = await fetch(`${apiUrl}/dashboard/#${firstLink.privateToken}`);
      assert.equal(page.status, 200);
      assert.equal(page.headers.get("referrer-policy"), "no-referrer");
      assert.match(page.headers.get("x-robots-tag") ?? "", /noindex/);
      assert.equal(page.headers.get("cache-control"), "no-store");
      assert.match(await page.text(), /PRIVATE SITE DASHBOARD/);

      const missingToken = await fetch(`${apiUrl}/v1/dashboard?days=7`);
      assert.equal(missingToken.status, 401);
      const invalidToken = await fetch(`${apiUrl}/v1/dashboard?days=7`, {
        headers: { "x-dashboard-token": "invalid" },
      });
      assert.equal(invalidToken.status, 404);
      const invalidPeriod = await fetch(`${apiUrl}/v1/dashboard?days=14`, {
        headers: { "x-dashboard-token": firstLink.privateToken },
      });
      assert.equal(invalidPeriod.status, 400);
      const duplicatePeriod = await fetch(
        `${apiUrl}/v1/dashboard?days=7&days=30`,
        { headers: { "x-dashboard-token": firstLink.privateToken } },
      );
      assert.equal(duplicatePeriod.status, 400);

      const privateResponse = await fetch(`${apiUrl}/v1/dashboard?days=7`, {
        headers: { "x-dashboard-token": firstLink.privateToken },
      });
      assert.equal(privateResponse.status, 200);
      assert.equal(privateResponse.headers.get("referrer-policy"), "no-referrer");
      assert.equal(privateResponse.headers.get("cache-control"), "no-store");
      const privateJson = JSON.stringify(await privateResponse.json());
      assert.match(privateJson, new RegExp(firstSite.name));
      assert.doesNotMatch(privateJson, /PRIVATE_NAME|PRIVATE_PHONE|PRIVATE_ADDRESS/);
      assert.doesNotMatch(privateJson, /Private recipe snapshot|Private website snapshot/);
      assert.doesNotMatch(privateJson, new RegExp(secondSite.name));
      assert.doesNotMatch(privateJson, /only-here/);

      const replaced = await replaceDashboardLink(prisma, firstSite.publicKey);
      const oldLinkResponse = await fetch(`${apiUrl}/v1/dashboard?days=7`, {
        headers: { "x-dashboard-token": firstLink.privateToken },
      });
      assert.equal(oldLinkResponse.status, 404);
      const replacedResponse = await fetch(`${apiUrl}/v1/dashboard?days=7`, {
        headers: { "x-dashboard-token": replaced.privateToken },
      });
      assert.equal(replacedResponse.status, 200);
      await revokeDashboardLink(prisma, firstSite.publicKey);
      const revokedResponse = await fetch(`${apiUrl}/v1/dashboard?days=7`, {
        headers: { "x-dashboard-token": replaced.privateToken },
      });
      assert.equal(revokedResponse.status, 404);
      const otherSiteStillWorks = await fetch(`${apiUrl}/v1/dashboard?days=7`, {
        headers: { "x-dashboard-token": secondLink.privateToken },
      });
      assert.equal(otherSiteStillWorks.status, 200);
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
  },
);
