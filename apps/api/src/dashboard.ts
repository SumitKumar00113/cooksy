import { Prisma, PrismaClient, type OrderStatus } from "./generated/prisma/client.ts";
import { createPrivateToken, hashPrivateToken, validatePrivateToken } from "./orders.ts";
import { InputError } from "./validation.ts";

export interface DashboardSummary {
  siteName: string;
  periodDays: 7 | 30;
  since: string;
  through: string;
  metrics: {
    pageViews: number;
    opens: number;
    copySharePageViews: number;
    copySharePercent: number;
  };
  orders: Record<OrderStatus, number>;
  topRecipes: Array<{ recipeUrl: string; pageViews: number }>;
}

interface RawRecipeSummary {
  recipeUrl: string;
  pageViews: bigint;
  opens: bigint;
  copySharePageViews: bigint;
}

interface RawOrderSummary {
  status: OrderStatus;
  count: bigint;
}

export function parseDashboardPeriod(value: string | null): 7 | 30 {
  if (value === null || value === "7") return 7;
  if (value === "30") return 30;
  throw new InputError("Choose a 7- or 30-day dashboard period.");
}

export async function createDashboardLink(
  prisma: PrismaClient,
  publicKey: string,
): Promise<{ siteName: string; privateToken: string }> {
  const site = await prisma.site.findUnique({
    where: { publicKey },
    select: { id: true, name: true, dashboardTokenHash: true },
  });
  if (!site) throw new InputError("No site matches that key.", 404);
  if (site.dashboardTokenHash) {
    throw new InputError("This site already has a dashboard link. Replace it instead.", 409);
  }

  const privateToken = createPrivateToken();
  const result = await prisma.site.updateMany({
    where: { id: site.id, dashboardTokenHash: null },
    data: { dashboardTokenHash: hashPrivateToken(privateToken) },
  });
  if (result.count !== 1) {
    throw new InputError("The dashboard link changed; try again.", 409);
  }
  return { siteName: site.name, privateToken };
}

export async function replaceDashboardLink(
  prisma: PrismaClient,
  publicKey: string,
): Promise<{ siteName: string; privateToken: string }> {
  const site = await prisma.site.findUnique({
    where: { publicKey },
    select: { id: true, name: true },
  });
  if (!site) throw new InputError("No site matches that key.", 404);

  const privateToken = createPrivateToken();
  await prisma.site.update({
    where: { id: site.id },
    data: { dashboardTokenHash: hashPrivateToken(privateToken) },
  });
  return { siteName: site.name, privateToken };
}

export async function revokeDashboardLink(
  prisma: PrismaClient,
  publicKey: string,
): Promise<void> {
  const site = await prisma.site.findUnique({
    where: { publicKey },
    select: { id: true, dashboardTokenHash: true },
  });
  if (!site) throw new InputError("No site matches that key.", 404);
  if (!site.dashboardTokenHash) {
    throw new InputError("This site has no active dashboard link.", 404);
  }

  const result = await prisma.site.updateMany({
    where: { id: site.id, dashboardTokenHash: site.dashboardTokenHash },
    data: { dashboardTokenHash: null },
  });
  if (result.count !== 1) {
    throw new InputError("The dashboard link changed; try again.", 409);
  }
}

export async function getDashboardSummary(
  prisma: PrismaClient,
  privateToken: string,
  periodDays: 7 | 30,
  now = new Date(),
): Promise<DashboardSummary> {
  validatePrivateToken(privateToken);
  const site = await prisma.site.findUnique({
    where: { dashboardTokenHash: hashPrivateToken(privateToken) },
    select: { id: true, name: true },
  });
  if (!site) throw new InputError("The private dashboard link is invalid.", 404);

  const since = new Date(now.getTime() - periodDays * 24 * 60 * 60_000);
  const [recipes, orderRows] = await Promise.all([
    prisma.$queryRaw<RawRecipeSummary[]>(Prisma.sql`
      WITH per_page AS (
        SELECT
          min("recipe_url") AS "recipeUrl",
          "page_view_id" AS "pageViewId",
          bool_or("type"::text = 'widget_view') AS "hasView",
          bool_or("type"::text = 'widget_open') AS "hasOpen",
          bool_or("type"::text IN ('list_copied', 'list_shared')) AS "hasAction"
        FROM "events"
        WHERE "site_id" = ${site.id}::uuid
          AND "time" >= ${since}
          AND "time" <= ${now}
        GROUP BY "page_view_id"
      )
      SELECT
        "recipeUrl",
        count(*) FILTER (WHERE "hasView") AS "pageViews",
        count(*) FILTER (WHERE "hasOpen") AS "opens",
        count(*) FILTER (WHERE "hasAction") AS "copySharePageViews"
      FROM per_page
      GROUP BY "recipeUrl"
    `),
    prisma.$queryRaw<RawOrderSummary[]>(Prisma.sql`
      SELECT "orders"."status"::text AS "status", count(*) AS "count"
      FROM "orders"
      INNER JOIN "shops" ON "shops"."id" = "orders"."shop_id"
      WHERE "shops"."site_id" = ${site.id}::uuid
        AND "orders"."created_at" >= ${since}
        AND "orders"."created_at" <= ${now}
      GROUP BY "orders"."status"
    `),
  ]);

  const pageViews = recipes.reduce((sum, row) => sum + Number(row.pageViews), 0);
  const opens = recipes.reduce((sum, row) => sum + Number(row.opens), 0);
  const copySharePageViews = recipes.reduce(
    (sum, row) => sum + Number(row.copySharePageViews),
    0,
  );
  const orders: Record<OrderStatus, number> = {
    requested: 0,
    priced: 0,
    accepted: 0,
    delivered: 0,
    rejected: 0,
    cancelled: 0,
  };
  for (const row of orderRows) {
    orders[row.status] = Number(row.count);
  }

  return {
    siteName: site.name,
    periodDays,
    since: since.toISOString(),
    through: now.toISOString(),
    metrics: {
      pageViews,
      opens,
      copySharePageViews,
      copySharePercent: opens === 0
        ? 0
        : Math.round((copySharePageViews / opens) * 1000) / 10,
    },
    orders,
    topRecipes: recipes
      .map((row) => ({
        recipeUrl: row.recipeUrl,
        pageViews: Number(row.pageViews),
      }))
      .sort((left, right) =>
        right.pageViews - left.pageViews ||
        left.recipeUrl.localeCompare(right.recipeUrl)
      )
      .slice(0, 10),
  };
}
