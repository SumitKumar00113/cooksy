# Analytics API database

The Prisma schema is `apps/api/prisma/schema.prisma`.

- `sites`: site name and public site key.
- `site_domains`: exact allowed hostnames per site, cascade-deleted with the
  site.
- `events`: globally unique event ID, temporary page-view ID, site foreign
  key, tracking-free recipe URL, event type, and event time. The schema does
  not contain cookies, personal details, IP addresses, checked items, or list
  text.
- `shops`: one test shop per site, an ordering-enabled site flag, and only the
  SHA-256 hash of its private link token.
- `orders`: shop-scoped order status, idempotency key, only the SHA-256 hash
  of the reader's private link token, consent timestamp, recipe/servings/item
  snapshot, total price in paise, and contact details that can be removed with
  the personal-details CLI command. Order contact details and token hashes are
  not part of analytics events.

Indexes support time-window and per-site/per-recipe reporting as well as
shop-scoped order lists and duplicate-submission prevention. Report queries
always filter by site ID and count distinct page-view IDs for each metric.
Run `corepack pnpm --filter @cooksy/api db:migrate` to apply additive local
migrations after setting `DATABASE_URL` in `.env`. Migrations do not reset
existing data.
