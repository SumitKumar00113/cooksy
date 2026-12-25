# Analytics API database

The Prisma schema is `apps/api/prisma/schema.prisma`.

- `sites`: site name and public site key.
- `site_domains`: exact allowed hostnames per site, cascade-deleted with the
  site.
- `events`: globally unique event ID, temporary page-view ID, site foreign
  key, tracking-free recipe URL, event type, and event time. The schema does
  not contain cookies, personal details, IP addresses, checked items, or list
  text.

Indexes support time-window and per-site/per-recipe reporting. Report queries
always filter by site ID and count distinct page-view IDs for each metric.
Run `corepack pnpm --filter @cooksy/api db:migrate` to create/apply local
migrations after setting `DATABASE_URL` in `.env`.
