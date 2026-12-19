-- Versión nueva de la web mayorista: fotos y videos extra por publicación y ajuste de la foto en la tarjeta.
-- Columnas nuevas con valor por defecto: los productos quedan como están.
ALTER TABLE "wholesale_products" ADD COLUMN IF NOT EXISTS "media" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "wholesale_products" ADD COLUMN IF NOT EXISTS "image_fit" TEXT NOT NULL DEFAULT 'contain';
