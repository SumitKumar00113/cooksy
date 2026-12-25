import { Prisma, PrismaClient } from "./generated/prisma/client.ts";

export interface RecipeReport {
  recipeUrl: string;
  views: number;
  opens: number;
  copiesOrShares: number;
  completedPageViews: number;
}

interface RawRecipeReport {
  recipeUrl: string;
  views: bigint;
  opens: bigint;
  copiesOrShares: bigint;
  completedPageViews: bigint;
}

export async function getSevenDayReport(
  prisma: PrismaClient,
  siteId: string,
  now = new Date(),
): Promise<RecipeReport[]> {
  const since = new Date(now.getTime() - 7 * 24 * 60 * 60_000);
  const rows = await prisma.$queryRaw<RawRecipeReport[]>(Prisma.sql`
    WITH per_page AS (
      SELECT
        "recipe_url" AS "recipeUrl",
        "page_view_id" AS "pageViewId",
        bool_or("type"::text = 'widget_view') AS "hasView",
        bool_or("type"::text = 'widget_open') AS "hasOpen",
        bool_or("type"::text IN ('list_copied', 'list_shared')) AS "hasAction"
      FROM "events"
      WHERE "site_id" = ${siteId}::uuid
        AND "time" >= ${since}
      GROUP BY "recipe_url", "page_view_id"
    )
    SELECT
      "recipeUrl",
      count(*) FILTER (WHERE "hasView") AS "views",
      count(*) FILTER (WHERE "hasOpen") AS "opens",
      count(*) FILTER (WHERE "hasAction") AS "copiesOrShares",
      count(*) FILTER (WHERE "hasView" AND "hasOpen" AND "hasAction") AS "completedPageViews"
    FROM per_page
    GROUP BY "recipeUrl"
    ORDER BY "recipeUrl"
  `);
  return rows.map((row) => ({
    recipeUrl: row.recipeUrl,
    views: Number(row.views),
    opens: Number(row.opens),
    copiesOrShares: Number(row.copiesOrShares),
    completedPageViews: Number(row.completedPageViews),
  }));
}
