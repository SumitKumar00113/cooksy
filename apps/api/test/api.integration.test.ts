import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.ts";
import { createApiServer } from "../src/server.ts";
import { createSite } from "../src/sites.ts";
import { getSevenDayReport } from "../src/report.ts";

const databaseUrl = process.env.DATABASE_URL;

test(
  "PostgreSQL widget analytics flow validates, deduplicates, and isolates sites",
  { skip: !databaseUrl && "Set DATABASE_URL and run PostgreSQL to execute integration tests." },
  async (t) => {
    const prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl! }),
    });
    const siteIds: string[] = [];
    const server = createApiServer({ prismaClient: prisma });

    try {
      await prisma.$connect();
      const firstSite = await createSite(prisma, `Integration A ${randomUUID()}`, [
        "localhost",
      ]);
      const secondSite = await createSite(prisma, `Integration B ${randomUUID()}`, [
        "localhost",
      ]);
      siteIds.push(firstSite.id, secondSite.id);

      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const apiUrl = `http://127.0.0.1:${address.port}`;
      const origin = `http://localhost:${address.port}`;
      const recipeUrl = `${origin}/recipes/rice?servings=4&utm_source=test#ingredients`;
      const cleanRecipeUrl = `${origin}/recipes/rice?servings=4`;

      async function sendEvent(
        siteKey: string,
        event: Record<string, unknown>,
        eventOrigin = origin,
      ): Promise<Response> {
        return fetch(`${apiUrl}/v1/events`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: eventOrigin,
            "x-site-key": siteKey,
          },
          body: JSON.stringify(event),
        });
      }

      function event(
        type: string,
        pageViewId: string,
        extra: Record<string, unknown> = {},
      ): Record<string, unknown> {
        return {
          eventId: randomUUID(),
          pageViewId,
          recipeUrl,
          type,
          time: new Date().toISOString(),
          ...extra,
        };
      }

      const configResponse = await fetch(`${apiUrl}/v1/widgets/config`, {
        headers: { origin, "x-site-key": firstSite.publicKey },
      });
      assert.equal(configResponse.status, 200);
      assert.equal(configResponse.headers.get("access-control-allow-origin"), origin);

      const preflight = await fetch(`${apiUrl}/v1/events`, {
        method: "OPTIONS",
        headers: {
          origin,
          "access-control-request-method": "POST",
          "access-control-request-headers": "content-type,x-site-key",
        },
      });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
      assert.equal(
        preflight.headers.get("access-control-allow-headers"),
        "content-type,x-site-key",
      );

      const invalidKey = await fetch(`${apiUrl}/v1/widgets/config`, {
        headers: { origin, "x-site-key": "cooksy_pk_not-a-valid-key" },
      });
      assert.equal(invalidKey.status, 401);

      const wrongDomain = await fetch(`${apiUrl}/v1/widgets/config`, {
        headers: {
          origin: "https://not-allowed.example",
          "x-site-key": firstSite.publicKey,
        },
      });
      assert.equal(wrongDomain.status, 403);

      const invalidEvent = await sendEvent(
        firstSite.publicKey,
        event("widget_view", randomUUID(), { listText: "must not be accepted" }),
      );
      assert.equal(invalidEvent.status, 400);

      const pageWithActions = randomUUID();
      const firstView = event("widget_view", pageWithActions);
      const firstViewResponse = await sendEvent(firstSite.publicKey, firstView);
      assert.equal(firstViewResponse.status, 202);
      assert.deepEqual(await firstViewResponse.json(), {
        accepted: true,
        duplicate: false,
      });
      const duplicateResponse = await sendEvent(firstSite.publicKey, firstView);
      assert.deepEqual(await duplicateResponse.json(), {
        accepted: true,
        duplicate: true,
      });
      assert.equal(
        await prisma.event.count({
          where: { eventId: firstView.eventId as string },
        }),
        1,
      );

      for (const type of ["widget_open", "list_copied", "list_copied", "list_copied", "list_shared"]) {
        const response = await sendEvent(
          firstSite.publicKey,
          event(type, pageWithActions),
        );
        assert.equal(response.status, 202);
      }
      assert.equal(
        (await sendEvent(firstSite.publicKey, event("widget_view", randomUUID()))).status,
        202,
      );

      const otherSitePage = randomUUID();
      for (const type of ["widget_view", "widget_open", "list_copied"]) {
        assert.equal(
          (await sendEvent(secondSite.publicKey, event(type, otherSitePage))).status,
          202,
        );
      }

      const firstReport = await getSevenDayReport(prisma, firstSite.id);
      assert.deepEqual(firstReport, [
        {
          recipeUrl: cleanRecipeUrl,
          views: 2,
          opens: 1,
          copiesOrShares: 1,
          completedPageViews: 1,
        },
      ]);
      const secondReport = await getSevenDayReport(prisma, secondSite.id);
      assert.deepEqual(secondReport, [
        {
          recipeUrl: cleanRecipeUrl,
          views: 1,
          opens: 1,
          copiesOrShares: 1,
          completedPageViews: 1,
        },
      ]);

      const deniedPost = await sendEvent(
        firstSite.publicKey,
        event("widget_view", randomUUID()),
        "https://not-allowed.example",
      );
      assert.equal(deniedPost.status, 403);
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
