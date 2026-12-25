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
