-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('requested', 'priced', 'accepted', 'delivered', 'rejected', 'cancelled');

-- AlterTable
ALTER TABLE "sites" ADD COLUMN     "ordering_enabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "shops" (
    "id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "private_token_hash" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shops_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "submission_key" UUID NOT NULL,
    "private_token_hash" VARCHAR(64) NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'requested',
    "name" VARCHAR(120),
    "phone" VARCHAR(32),
    "address" VARCHAR(500),
    "share_consent_at" TIMESTAMPTZ(3),
    "recipe_url" VARCHAR(2048) NOT NULL,
    "recipe_name" VARCHAR(200) NOT NULL,
    "website_name" VARCHAR(120) NOT NULL,
    "servings" VARCHAR(80) NOT NULL,
    "ingredients" JSONB NOT NULL,
    "price_paise" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shops_site_id_key" ON "shops"("site_id");

-- CreateIndex
CREATE UNIQUE INDEX "shops_private_token_hash_key" ON "shops"("private_token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "orders_submission_key_key" ON "orders"("submission_key");

-- CreateIndex
CREATE UNIQUE INDEX "orders_private_token_hash_key" ON "orders"("private_token_hash");

-- CreateIndex
CREATE INDEX "orders_shop_id_status_created_at_idx" ON "orders"("shop_id", "status", "created_at");

-- AddForeignKey
ALTER TABLE "shops" ADD CONSTRAINT "shops_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
