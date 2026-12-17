-- Versión nueva de la web mayorista (/mayoristas-v2): escalera de pasos, primera compra y envío por producto.
-- Solo agrega columnas con valores por defecto: los productos existentes quedan igual y /mayoristas no cambia.
ALTER TABLE "wholesale_products" ADD COLUMN IF NOT EXISTS "v2_only" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "wholesale_products" ADD COLUMN IF NOT EXISTS "step_number" INTEGER;
ALTER TABLE "wholesale_products" ADD COLUMN IF NOT EXISTS "step_name" TEXT NOT NULL DEFAULT '';
ALTER TABLE "wholesale_products" ADD COLUMN IF NOT EXISTS "step_headline" TEXT NOT NULL DEFAULT '';
ALTER TABLE "wholesale_products" ADD COLUMN IF NOT EXISTS "first_purchase_only" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "wholesale_products" ADD COLUMN IF NOT EXISTS "shipping_tiers" JSONB NOT NULL DEFAULT '[]';
