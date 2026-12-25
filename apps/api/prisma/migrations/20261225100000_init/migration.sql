CREATE SCHEMA IF NOT EXISTS "public";

CREATE TYPE "EventType" AS ENUM ('widget_view', 'widget_open', 'list_copied', 'list_shared');

CREATE TABLE "sites" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "public_key" VARCHAR(80) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sites_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "site_domains" (
    "id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "domain" VARCHAR(253) NOT NULL,
    CONSTRAINT "site_domains_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "events" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "page_view_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "recipe_url" VARCHAR(2048) NOT NULL,
    "type" "EventType" NOT NULL,
    "time" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sites_public_key_key" ON "sites"("public_key");
CREATE INDEX "site_domains_domain_idx" ON "site_domains"("domain");
CREATE UNIQUE INDEX "site_domains_site_id_domain_key" ON "site_domains"("site_id", "domain");
CREATE UNIQUE INDEX "events_event_id_key" ON "events"("event_id");
CREATE INDEX "events_site_id_time_idx" ON "events"("site_id", "time");
CREATE INDEX "events_site_id_recipe_url_time_idx" ON "events"("site_id", "recipe_url", "time");

ALTER TABLE "site_domains"
    ADD CONSTRAINT "site_domains_site_id_fkey"
    FOREIGN KEY ("site_id") REFERENCES "sites"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "events"
    ADD CONSTRAINT "events_site_id_fkey"
    FOREIGN KEY ("site_id") REFERENCES "sites"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
