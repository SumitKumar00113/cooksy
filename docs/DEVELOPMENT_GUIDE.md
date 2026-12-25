# Development Guide

## Prerequisites

- Node.js 22.13 or newer (the widget API uses Node's built-in TypeScript
  stripping and environment-file support)
- pnpm through Corepack
- Docker Compose for the local PostgreSQL integration test

## Workspace

This repository is a pnpm workspace. From the repository root, install
dependencies with `corepack pnpm install`. The widget-only checks are
`corepack pnpm test` and `corepack pnpm typecheck`.

For the API and real PostgreSQL setup, follow the
[local analytics API instructions](../README.md#analytics-api-pilot). API
integration tests require a running database and `DATABASE_URL` in the root
`.env`; they do not mock persistence.
