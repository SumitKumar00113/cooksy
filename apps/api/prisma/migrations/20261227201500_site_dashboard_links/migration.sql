ALTER TABLE "sites" ADD COLUMN "dashboard_token_hash" VARCHAR(64);

CREATE UNIQUE INDEX "sites_dashboard_token_hash_key"
ON "sites"("dashboard_token_hash");
