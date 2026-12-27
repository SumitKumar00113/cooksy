# Cooksy

Cooksy is a recipe publishing and ingredient management platform organized as a
pnpm monorepo.

## Project layout

```text
cooksy/
├── apps/
│   ├── api/                 # Widget config, privacy-minimal events and reports
│   ├── analytics-service/   # Analytics API
│   ├── api-gateway/         # API gateway
│   ├── auth-service/        # Authentication API
│   ├── dashboard/           # Dashboard application
│   ├── ingredient-service/  # Ingredient management API
│   ├── publisher-service/   # Publishing API
│   ├── recipe-service/      # Recipe management API
│   └── site-service/        # Public site API
├── packages/
│   ├── api-client/          # API client library
│   ├── sdk/                 # Cooksy SDK
│   ├── shared/              # Ingredient parsing and serving scaling
│   │   ├── src/
│   │   └── test/
│   └── widget/              # Embeddable "Shop This Recipe" widget
│       ├── demo/
│       │   ├── index.html                 # Vegetable biryani
│       │   ├── paneer-butter-masala.html
│       │   ├── gulab-jamun.html
│       │   ├── recipes.css
│       │   └── serve.mjs
│       ├── src/
│       └── test/
├── integrations/
│   └── wordpress/           # WordPress integration
├── docs/
│   ├── API.md
│   ├── DATABASE_SCHEMA.md
│   ├── DEVELOPMENT_GUIDE.md
│   ├── MICROSERVICES.md
│   ├── PRD.md
│   └── SYSTEM_DESIGN.md
├── .env.example
├── .gitignore
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
└── README.md
```

See [docs/DEVELOPMENT_GUIDE.md](docs/DEVELOPMENT_GUIDE.md) for the initial
development setup.

## Analytics API pilot

The separate `apps/api` service records only widget event IDs, temporary
page-view IDs, site, recipe URL, event type and time. It does not collect
cookies, visitor details, IP addresses, checked ingredients or list text.
Other `apps/` services remain unchanged.

### Start locally (PowerShell)

1. Install dependencies, create `.env` if needed, and replace its placeholder
   values. Keep `.env` private; it is ignored by Git.

   ```powershell
   corepack pnpm install
   if (!(Test-Path .env)) { Copy-Item .env.example .env }
   ```

   Keep the PostgreSQL settings and `DATABASE_URL` in sync if you change the
   placeholder user, password, database name, or port.

2. Start local PostgreSQL:

   ```sh
   docker compose up -d --wait postgres
   ```

3. Generate the Prisma client and apply migrations:

   ```sh
   corepack pnpm --filter @cooksy/api db:generate
   corepack pnpm --filter @cooksy/api db:migrate
   ```

4. Add a pilot site and copy the printed public key:

   ```sh
   corepack pnpm --filter @cooksy/api site:add -- --name "Local demo" --domain localhost --domain 127.0.0.1
   ```

   The command stores exact allowed hostnames; it accepts repeated `--domain`
   options. To enable the local-shop order demo for that site, add its one test
   shop:

   ```sh
   corepack pnpm --filter @cooksy/api shop:add -- --site-key "<printed-key>" --name "Local test shop"
   ```

   Keep the private shop URL printed by this command private. The reader's
   private order URL is shown after submission and has a **Copy link** button.
   Ordering is only shown for sites with a test shop. For the demo, temporarily
   add `data-site-key="<printed-key>"` and
   `data-api-url="http://localhost:3000"` to the widget script tag. No key means
   the widget makes no analytics requests.

5. In separate terminals, run the API and widget demo:

   ```sh
   corepack pnpm --filter @cooksy/api dev
   corepack pnpm --filter @cooksy/widget build
   corepack pnpm --filter @cooksy/widget serve:demo
   ```

   Open `http://localhost:4174/`. Localhost is allowed only when it is on the
   site's allowlist; production origins must use HTTPS.

6. Print the seven-day report for one site:

   ```sh
   corepack pnpm --filter @cooksy/api report -- --site-key "<printed-key>"
   ```

   Each recipe row counts distinct page views with a view, an open, and a
   copy/share action. Repeated copies or shares on one page-view count once.
   Orders are not included in analytics. See [docs/API.md](docs/API.md) for the
   private shop/order/dashboard pages, allowed status transitions, and
   commands for private dashboard links and deleting an order's personal details.

### Tests and type checks

With the local database running and `.env` configured, the API integration
test exercises the HTTP endpoints and Prisma against PostgreSQL:

```sh
corepack pnpm test
corepack pnpm --filter @cooksy/api test
corepack pnpm typecheck
```

The API tests create unique temporary sites and remove only those records;
they do not reset the database. To run the browser tests for the order page and
private dashboard, install Playwright's Chromium once and run:

```sh
corepack pnpm --filter @cooksy/api exec playwright install chromium
corepack pnpm --filter @cooksy/api test:browser
```

The API integration test is skipped when `DATABASE_URL` is not configured;
it never substitutes a mock database. See [docs/API.md](docs/API.md) for the
request contract and [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) for
the persisted data model.

## Shop This Recipe demo

The widget is a TypeScript web component that reads Recipe JSON-LD from the
page and displays a shopping list without a backend, database, or login. The
static demo includes three original recipes: vegetable biryani, paneer butter
masala, and gulab jamun. Use the recipe links in the page header to switch
between them. Gulab jamun intentionally has no serving count to demonstrate
the 1x, 2x, and 3x options.

### Run locally

Install dependencies and build the standalone widget bundle:

```sh
corepack pnpm install
corepack pnpm --filter @cooksy/widget build
```

Start the static demo server:

```sh
corepack pnpm --filter @cooksy/widget serve:demo
```

Open [http://127.0.0.1:4174/](http://127.0.0.1:4174/). The server also serves
the recipe pages directly:

- [Paneer Butter Masala](http://127.0.0.1:4174/paneer-butter-masala.html)
- [Gulab Jamun](http://127.0.0.1:4174/gulab-jamun.html)

Each demo page loads the built `cooksy-widget.js` bundle with one script tag.
The `build` command copies the bundle into `packages/widget/demo/`.

### Checks

Run the shared parser, scaler, and widget JSON-LD tests and strict TypeScript
checks from the repository root:

```sh
corepack pnpm test
corepack pnpm typecheck
```
