import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.ts";
import { createApiServer } from "../src/server.ts";
import {
  createPrivateToken,
  createShop,
  deleteOrderPersonalDetails,
  hashPrivateToken,
  rotateShopPrivateToken,
} from "../src/orders.ts";
import { createSite } from "../src/sites.ts";

const databaseUrl = process.env.DATABASE_URL;

test(
  "PostgreSQL order API enforces the lifecycle and scopes shop access",
  { skip: !databaseUrl && "Set DATABASE_URL and run PostgreSQL to execute integration tests." },
  async (t) => {
    const prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl! }),
    });
    const siteIds: string[] = [];
    const server = createApiServer({
      prismaClient: prisma,
      orderRequestsPerMinute: 100,
    });

    try {
      await prisma.$connect();
      const firstSite = await createSite(prisma, `Order A ${randomUUID()}`, [
        "localhost",
      ]);
      const secondSite = await createSite(prisma, `Order B ${randomUUID()}`, [
        "localhost",
      ]);
      siteIds.push(firstSite.id, secondSite.id);

      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const apiUrl = `http://127.0.0.1:${address.port}`;
      const origin = "http://localhost:4174";

      const disabledSite = await createSite(prisma, `Order disabled ${randomUUID()}`, [
        "localhost",
      ]);
      siteIds.push(disabledSite.id);
      const disabledConfig = await fetch(`${apiUrl}/v1/widgets/config`, {
        headers: { origin, "x-site-key": disabledSite.publicKey },
      });
      assert.deepEqual(await disabledConfig.json(), {
        enabled: true,
        orderingEnabled: false,
      });

      let firstShop = await createShop(prisma, firstSite.publicKey, "Market A");
      const secondShop = await createShop(prisma, secondSite.publicKey, "Market B");
      const firstShopRow = await prisma.shop.findUniqueOrThrow({
        where: { siteId: firstSite.id },
      });
      assert.equal(firstShopRow.privateTokenHash, hashPrivateToken(firstShop.privateToken));
      assert.notEqual(firstShopRow.privateTokenHash, firstShop.privateToken);
      await assert.rejects(
        createShop(prisma, firstSite.publicKey, "Duplicate shop"),
        /already has a test shop/,
      );
      const rotatedShop = await rotateShopPrivateToken(prisma, firstSite.publicKey);
      assert.equal(rotatedShop.name, firstShop.name);
      assert.notEqual(rotatedShop.privateToken, firstShop.privateToken);
      const oldShopLink = await fetch(`${apiUrl}/v1/shop/orders`, {
        headers: { "x-shop-token": firstShop.privateToken },
      });
      assert.equal(oldShopLink.status, 404);
      assert.equal(
        (await prisma.shop.findUniqueOrThrow({
          where: { siteId: firstSite.id },
          select: { privateTokenHash: true },
        })).privateTokenHash,
        hashPrivateToken(rotatedShop.privateToken),
      );
      firstShop = rotatedShop;

      function payload(
        overrides: Record<string, unknown> = {},
      ): Record<string, unknown> {
        return {
          submissionKey: randomUUID(),
          privateToken: createPrivateToken(),
          name: "Asha <img src=x onerror=alert(1)>",
          phone: "+91 98765 43210",
          address: "12 Market Road",
          shareConsent: true,
          recipeUrl: `${origin}/recipes/rice?utm_source=test#ingredients`,
          recipeName: "Lemon <script>alert(1)</script>",
          servings: "4 servings",
          ingredients: [
            { text: "2 cups rice", notAdjusted: false },
            { text: "<svg onload=alert(1)>", notAdjusted: true },
          ],
          ...overrides,
        };
      }

      async function submitOrder(
        siteKey: string,
        orderPayload: Record<string, unknown>,
      ): Promise<Response> {
        return fetch(`${apiUrl}/v1/orders`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin,
            "x-site-key": siteKey,
          },
          body: JSON.stringify(orderPayload),
        });
      }

      async function orderAction(
        token: string,
        action: "accept" | "cancel",
      ): Promise<Response> {
        return fetch(`${apiUrl}/v1/orders/${action}`, {
          method: "POST",
          headers: { "x-order-token": token },
        });
      }

      async function shopAction(
        token: string,
        orderId: string,
        action: "price" | "reject" | "deliver",
        body?: unknown,
      ): Promise<Response> {
        return fetch(`${apiUrl}/v1/shop/orders/${orderId}/${action}`, {
          method: "POST",
          headers: {
            "x-shop-token": token,
            ...(body ? { "content-type": "application/json" } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
      }

      const config = await fetch(`${apiUrl}/v1/widgets/config`, {
        headers: { origin, "x-site-key": firstSite.publicKey },
      });
      assert.deepEqual(await config.json(), {
        enabled: true,
        orderingEnabled: true,
      });

      const noConsent = await submitOrder(
        firstSite.publicKey,
        payload({ shareConsent: false }),
      );
      assert.equal(noConsent.status, 400);
      const orderPayload = payload();
      const createdResponse = await submitOrder(firstSite.publicKey, orderPayload);
      assert.equal(createdResponse.status, 201);
      const created = await createdResponse.json() as {
        id: string;
        status: string;
        orderPath: string;
        duplicate: boolean;
      };
      assert.equal(created.status, "requested");
      assert.equal(created.duplicate, false);
      const orderToken = created.orderPath.split("#").pop();
      assert.ok(orderToken);

      const persisted = await prisma.order.findUniqueOrThrow({
        where: { id: created.id },
      });
      assert.equal(
        persisted.privateTokenHash,
        hashPrivateToken(orderPayload.privateToken as string),
      );
      assert.notEqual(persisted.privateTokenHash, orderPayload.privateToken);
      assert.equal(persisted.websiteName, firstSite.name);
      assert.equal(persisted.servings, "4 servings");
      assert.deepEqual(persisted.ingredients, orderPayload.ingredients);
      assert.equal(await prisma.event.count({ where: { siteId: firstSite.id } }), 0);

      const duplicate = await submitOrder(firstSite.publicKey, orderPayload);
      assert.equal(duplicate.status, 200);
      assert.equal((await duplicate.json() as { duplicate: boolean }).duplicate, true);
      assert.equal(
        await prisma.order.count({ where: { submissionKey: orderPayload.submissionKey as string } }),
        1,
      );
      const reusedSubmission = await submitOrder(
        firstSite.publicKey,
        payload({ submissionKey: orderPayload.submissionKey }),
      );
      assert.equal(reusedSubmission.status, 409);

      assert.equal((await orderAction(orderToken, "accept")).status, 409);
      assert.equal(
        (
          await shopAction(firstShop.privateToken, created.id, "price", {
            priceRupees: "0",
          })
        ).status,
        400,
      );
      const priced = await shopAction(firstShop.privateToken, created.id, "price", {
        priceRupees: "125.50",
      });
      assert.equal(priced.status, 200);
      assert.deepEqual(await priced.json(), {
        id: created.id,
        status: "priced",
        pricePaise: 12550,
      });
      assert.equal(
        (await shopAction(firstShop.privateToken, created.id, "price", {
          priceRupees: "125.50",
        })).status,
        409,
      );

      const orderPage = await fetch(`${apiUrl}/v1/orders`, {
        headers: { "x-order-token": orderToken },
      });
      assert.equal(orderPage.status, 200);
      assert.equal(orderPage.headers.get("referrer-policy"), "no-referrer");
      assert.match(orderPage.headers.get("x-robots-tag") ?? "", /noindex/);
      assert.equal(orderPage.headers.get("cache-control"), "no-store");
      assert.deepEqual(await orderPage.json(), {
        id: created.id,
        status: "priced",
        recipeName: "Lemon <script>alert(1)</script>",
        websiteName: firstSite.name,
        pricePaise: 12550,
      });

      const privateOrderPage = await fetch(`${apiUrl}${created.orderPath}`);
      assert.equal(privateOrderPage.status, 200);
      assert.equal(privateOrderPage.headers.get("referrer-policy"), "no-referrer");
      assert.match(privateOrderPage.headers.get("x-robots-tag") ?? "", /noindex/);
      assert.match(await privateOrderPage.text(), /name="robots"/);

      const privateShopPage = await fetch(
        `${apiUrl}/shop/#${firstShop.privateToken}`,
      );
      assert.equal(privateShopPage.status, 200);
      assert.equal(privateShopPage.headers.get("referrer-policy"), "no-referrer");
      assert.match(privateShopPage.headers.get("x-robots-tag") ?? "", /noindex/);
      assert.match(await privateShopPage.text(), /Incoming orders/);

      const printSheet = await fetch(
        `${apiUrl}/v1/shop/orders/${created.id}/sheet`,
        { headers: { "x-shop-token": firstShop.privateToken } },
      );
      assert.equal(printSheet.status, 200);
      assert.equal(printSheet.headers.get("referrer-policy"), "no-referrer");
      const printHtml = await printSheet.text();
      assert.match(printHtml, /Hello Asha &lt;img/);
      assert.match(printHtml, /Lemon &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
      assert.match(printHtml, /&lt;svg onload=alert\(1\)&gt;/);
      assert.match(printHtml, /<svg/);

      assert.equal(
        (await shopAction(secondShop.privateToken, created.id, "deliver")).status,
        404,
      );
      const secondShopOrders = await fetch(`${apiUrl}/v1/shop/orders`, {
        headers: { "x-shop-token": secondShop.privateToken },
      });
      const secondShopBody = await secondShopOrders.json() as {
        orders: Array<{ id: string }>;
      };
      assert.equal(secondShopBody.orders.some((order) => order.id === created.id), false);

      assert.equal((await orderAction(orderToken, "accept")).status, 200);
      assert.equal((await orderAction(orderToken, "cancel")).status, 409);
      assert.equal(
        (await shopAction(firstShop.privateToken, created.id, "deliver")).status,
        200,
      );
      assert.equal(
        (await shopAction(firstShop.privateToken, created.id, "deliver")).status,
        409,
      );

      const cancelPricedPayload = payload();
      const cancelPricedResponse = await submitOrder(
        firstSite.publicKey,
        cancelPricedPayload,
      );
      const cancelPricedOrder = await cancelPricedResponse.json() as {
        id: string;
        orderPath: string;
      };
      assert.equal(
        (
          await shopAction(firstShop.privateToken, cancelPricedOrder.id, "price", {
            priceRupees: "42",
          })
        ).status,
        200,
      );
      const cancelPricedToken = cancelPricedOrder.orderPath.split("#").pop();
      assert.ok(cancelPricedToken);
      assert.equal((await orderAction(cancelPricedToken, "cancel")).status, 200);
      assert.equal(
        (await shopAction(firstShop.privateToken, cancelPricedOrder.id, "deliver")).status,
        409,
      );

      await deleteOrderPersonalDetails(prisma, created.id);
      const personalDetailsDeleted = await prisma.order.findUniqueOrThrow({
        where: { id: created.id },
      });
      assert.equal(personalDetailsDeleted.name, null);
      assert.equal(personalDetailsDeleted.phone, null);
      assert.equal(personalDetailsDeleted.address, null);
      assert.equal(personalDetailsDeleted.shareConsentAt, null);

      const cancelRequested = payload();
      const requestedResponse = await submitOrder(firstSite.publicKey, cancelRequested);
      const requested = await requestedResponse.json() as {
        id: string;
        orderPath: string;
      };
      const requestedToken = requested.orderPath.split("#").pop();
      assert.ok(requestedToken);
      assert.equal((await orderAction(requestedToken, "cancel")).status, 200);
      assert.equal((await orderAction(requestedToken, "cancel")).status, 409);

      const rejectRequested = payload();
      const rejectResponse = await submitOrder(firstSite.publicKey, rejectRequested);
      const rejectedOrder = await rejectResponse.json() as { id: string };
      assert.equal(
        (await shopAction(firstShop.privateToken, rejectedOrder.id, "reject")).status,
        200,
      );
      assert.equal(
        (await shopAction(firstShop.privateToken, rejectedOrder.id, "price", {
          priceRupees: "10",
        })).status,
        409,
      );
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
