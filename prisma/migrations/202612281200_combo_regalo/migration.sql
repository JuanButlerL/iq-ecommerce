-- Combo minorista con regalo y cupo (ej. 3 displays + lanchera de regalo, 20 unidades). Aditiva.
ALTER TABLE "products" ADD COLUMN "combo_displays" INTEGER;
ALTER TABLE "products" ADD COLUMN "combo_option_product_ids" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "products" ADD COLUMN "combo_allow_repeat" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "products" ADD COLUMN "combo_gift_label" TEXT;
ALTER TABLE "products" ADD COLUMN "combo_allow_coupons" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "products" ADD COLUMN "stock_limit" INTEGER;
ALTER TABLE "products" ADD COLUMN "max_per_order" INTEGER;
ALTER TABLE "products" ADD COLUMN "sale_starts_at" TIMESTAMP(3);
ALTER TABLE "products" ADD COLUMN "sale_ends_at" TIMESTAMP(3);

ALTER TABLE "order_items" ADD COLUMN "gift_label" TEXT;
