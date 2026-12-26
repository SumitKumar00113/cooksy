import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createApiServer } from "../../src/server.ts";
import {
  createPrivateToken,
  createShop,
} from "../../src/orders.ts";
import { createSite } from "../../src/sites.ts";
import { expect, test } from "@playwright/test";

const databaseUrl = process.env.DATABASE_URL;

test("reader can accept a shop price on the private order page", async ({ page }) => {
  assert.ok(databaseUrl, "Set DATABASE_URL to a PostgreSQL test database.");

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
  });
  const siteIds: string[] = [];
  const server = createApiServer({
    prismaClient: prisma,
    orderRequestsPerMinute: 100,
  });

  try {
    await prisma.$connect();
    const site = await createSite(prisma, `Browser order ${randomUUID()}`, [
      "localhost",
    ]);
    siteIds.push(site.id);
    const shop = await createShop(prisma, site.publicKey, "Browser test shop");

    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const apiUrl = `http://127.0.0.1:${address.port}`;
    const origin = "http://localhost:4174";
    const payload = {
      submissionKey: randomUUID(),
      privateToken: createPrivateToken(),
      name: "Browser Test Reader",
      phone: "+1 555 010 0199",
      address: "1 Example Lane",
      shareConsent: true,
      recipeUrl: `${origin}/recipes/test-rice`,
      recipeName: "Browser Test Rice",
      servings: "2 servings",
      ingredients: [{ text: "1 cup rice", notAdjusted: false }],
    };
    const createdResponse = await fetch(`${apiUrl}/v1/orders`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        "x-site-key": site.publicKey,
      },
      body: JSON.stringify(payload),
    });
    assert.equal(createdResponse.status, 201);
    const created = await createdResponse.json() as {
      id: string;
      orderPath: string;
    };

    const priceResponse = await fetch(
      `${apiUrl}/v1/shop/orders/${created.id}/price`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-shop-token": shop.privateToken,
        },
        body: JSON.stringify({ priceRupees: "125.50" }),
      },
    );
    assert.equal(priceResponse.status, 200);

    await page.goto(new URL(created.orderPath, apiUrl).href);
    await expect(page.getByRole("heading", { name: "Browser Test Rice" }))
      .toBeVisible();
    await expect(page.locator("#status")).toHaveText("priced");
    await page.getByRole("button", { name: "Accept price" }).click();
    await expect(page.locator("#status")).toHaveText("accepted");
    await expect(page.getByText("Your order is updated.")).toBeVisible();

    const order = await prisma.order.findUniqueOrThrow({
      where: { id: created.id },
      select: { status: true },
    });
    assert.equal(order.status, "accepted");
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
