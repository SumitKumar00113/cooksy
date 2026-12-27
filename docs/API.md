# Widget Analytics API

The standalone Node.js service is in `apps/api`; it uses PostgreSQL through
Prisma. Set `DATABASE_URL` in the repository-root `.env` file and run
`corepack pnpm --filter @cooksy/api dev` (default port `3000`).

## Site setup

Add a site and its allowlisted hostnames with:

```sh
corepack pnpm --filter @cooksy/api site:add -- --name "Recipe site" --domain example.com
```

Add `--domain localhost` for a local widget demo. The command prints a public
key for the script tag. Public keys are not authentication secrets; the API
also checks the browser `Origin` against that site's exact hostname allowlist.
Non-browser clients can forge an `Origin` header, so this is public telemetry
protection against accidental cross-site use, not user authentication.

## `GET /v1/widgets/config`

Required headers:

```http
Origin: https://example.com
X-Site-Key: cooksy_pk_...
```

Returns `200 {"enabled":true}` for a valid key and allowed origin, `401` for
an invalid key, or `403` for an origin that is not allowlisted. No cookies or
credentials are used. Preflight `OPTIONS` requests are accepted only for an
allowlisted origin and permit `GET, POST` plus `content-type,x-site-key`.

## `POST /v1/events`

Required headers are the same as the config endpoint, with
`Content-Type: application/json`. The body accepts exactly:

```json
{
  "eventId": "UUID",
  "pageViewId": "UUID",
  "recipeUrl": "https://example.com/recipes/rice",
  "type": "widget_view",
  "time": "2026-12-25T10:00:00.000Z"
}
```

`type` must be `widget_view`, `widget_open`, `list_copied`, or `list_shared`.
IDs and timestamps are validated, event bodies are limited to 8 KB, and
recipe URLs must match the request origin. Recognized tracking query
parameters and fragments are removed before storage. Extra fields (including
list text or ticked items) are rejected. An event ID is globally unique;
retries return `202` with `duplicate: true` and do not create another row.

Requests are rate-limited in process memory by the socket's remote address.
The default limit is 120 requests per minute. The address is neither
persisted nor logged. Rate-limit counters are ephemeral and reset when the
service restarts.

## Seven-day report

```sh
corepack pnpm --filter @cooksy/api report -- --site-key "cooksy_pk_..."
```

The report selects one site by its key and lists recipes with distinct
page-view counts for views, opens, copy/share actions, and completed
view→open→copy/share page views in the last seven days. Repeated events on
one page-view do not inflate these metrics; every query is constrained by
that site's database ID.

Telemetry calls from the widget are fire-and-forget and have short timeouts.
No site key means no config or event request. Analytics failures do not block
the recipe panel, copy, or share behavior.

## Local-shop ordering

Add one test shop for a site with ordering enabled:

```sh
corepack pnpm --filter @cooksy/api shop:add -- --site-key "cooksy_pk_..." --name "Local test shop"
```

The command prints the shop's private page URL once. Set `PUBLIC_BASE_URL` in
the repository `.env` to the origin users should use for private order/shop
links (locally, `http://localhost:3000`). Do not share or log private URLs.
If a shop link is lost or invalid, rotate it with the site's public key; this
revokes any previously issued shop link and prints a new one once:

```sh
corepack pnpm --filter @cooksy/api shop:rotate-link -- --site-key "cooksy_pk_..."
```

The widget asks for the reader's name, phone, address, and explicit consent.
It submits only checked ingredient lines, the selected servings, and the
recipe snapshot. The API does not write order/contact data to analytics. A
site's `orderingEnabled` config is false until its one test shop is added.
Order submission is limited to 10 requests per minute per client address,
in addition to the API's general request limit.

| Request | Purpose |
| --- | --- |
| `POST /v1/orders` with the site key | Create an order; a submission UUID makes retries idempotent |
| `GET /v1/orders` with `X-Order-Token` | Read the status and price from the reader's private link |
| `POST /v1/orders/accept` with `X-Order-Token` | Accept a priced order |
| `POST /v1/orders/cancel` with `X-Order-Token` | Cancel a requested or priced order |
| `GET /v1/shop/orders` with `X-Shop-Token` | List only the authenticated shop's orders |
| `POST /v1/shop/orders/{id}/price` with `X-Shop-Token` | Set a total rupee price on a requested order |
| `POST /v1/shop/orders/{id}/reject` with `X-Shop-Token` | Reject a requested order |
| `POST /v1/shop/orders/{id}/deliver` with `X-Shop-Token` | Mark an accepted order delivered |
| `GET /v1/shop/orders/{id}/sheet` with `X-Shop-Token` | Render the printable greeting, saved recipe/items, and recipe QR code |

The private links are `/shop/#<private-token>` and `/order/#<private-token>`.
Tokens live in URL fragments, so the browser does not send them in page
requests or referrers; the page scripts use private-token headers for API
requests. Pages send `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`,
and `Cache-Control: no-store`; tokens are stored as SHA-256 hashes. The server
accepts only `requested → priced|rejected|cancelled`,
`priced → accepted|cancelled`, and `accepted → delivered`. All other
transitions fail with `409`.

Remove a saved order's name, phone, address, and consent timestamp without
deleting the order:

```sh
corepack pnpm --filter @cooksy/api order:delete-personal-details -- --order-id "<order-uuid>"
```

Order integration tests use the configured PostgreSQL database and clean up
only the test sites they create; they do not reset the database.

## Private read-only dashboard

Create a private dashboard link for a site:

```sh
corepack pnpm --filter @cooksy/api dashboard:add -- --site-key "cooksy_pk_..."
```

The command prints the URL once; save it privately. The token is in the URL
fragment and only its SHA-256 hash is stored. Replace a lost or disclosed link
with a new one (which immediately invalidates the old link):

```sh
corepack pnpm --filter @cooksy/api dashboard:replace-link -- --site-key "cooksy_pk_..."
```

Revoke the active link without creating another:

```sh
corepack pnpm --filter @cooksy/api dashboard:revoke-link -- --site-key "cooksy_pk_..."
```

The dashboard page is `/dashboard/`. Its page script sends the fragment token
in the `X-Dashboard-Token` header to `GET /v1/dashboard?days=7` or
`GET /v1/dashboard?days=30`. The periods roll up to the current time. Page
views, opens and copy/share are counted once per page-view ID. Copy/share is
shown as a percentage of opens, and is `0%` when there are no opens. Orders are
counted by creation time in the period and grouped by their current status;
recipe rankings use unique page views. Responses contain no customer contact
details or private order links. The API reads and checks the active token on
each request, so revoked and replaced links stop authorizing immediately.

Dashboard browser and integration tests require PostgreSQL and clean up only
the unique test sites they create; they do not reset the database.
