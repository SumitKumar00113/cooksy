# Cooksy

Cooksy is a recipe publishing and ingredient management platform organized as a
pnpm monorepo.

## Project layout

```text
cooksy/
├── apps/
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
