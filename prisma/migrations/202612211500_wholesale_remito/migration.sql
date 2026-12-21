-- Remitos automáticos para entregas en sucursal o expreso. Solo columnas nuevas (aditivo).
ALTER TABLE "wholesale_settings" ADD COLUMN "remito_point_of_sale" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "wholesale_settings" ADD COLUMN "remito_next_number" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "orders" ADD COLUMN "remito_point_of_sale" INTEGER;
ALTER TABLE "orders" ADD COLUMN "remito_number" INTEGER;
ALTER TABLE "orders" ADD COLUMN "remito_issued_at" TIMESTAMP(3);
CREATE UNIQUE INDEX "orders_remito_point_of_sale_remito_number_key" ON "orders"("remito_point_of_sale", "remito_number");
