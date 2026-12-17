-- Listas de precios mayoristas (Distribuidor, Cadena...) con precio por producto y mínimo propio.
-- Solo agrega tablas y columnas vacías: los clientes sin lista siguen pagando el precio de cada producto.
-- AlterTable
ALTER TABLE "wholesale_customers" ADD COLUMN     "price_list_id" UUID;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "wholesale_price_list_name" TEXT;

-- CreateTable
CREATE TABLE "wholesale_price_lists" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "min_displays" INTEGER,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wholesale_price_lists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wholesale_price_list_items" (
    "id" UUID NOT NULL,
    "price_list_id" UUID NOT NULL,
    "wholesale_product_id" UUID NOT NULL,
    "price_ars" INTEGER NOT NULL,

    CONSTRAINT "wholesale_price_list_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "wholesale_price_lists_name_key" ON "wholesale_price_lists"("name");

-- CreateIndex
CREATE INDEX "wholesale_price_list_items_product_idx" ON "wholesale_price_list_items"("wholesale_product_id");

-- CreateIndex
CREATE UNIQUE INDEX "wholesale_price_list_items_product_key" ON "wholesale_price_list_items"("price_list_id", "wholesale_product_id");

-- CreateIndex
CREATE INDEX "wholesale_customers_price_list_idx" ON "wholesale_customers"("price_list_id");

-- AddForeignKey
ALTER TABLE "wholesale_customers" ADD CONSTRAINT "wholesale_customers_price_list_id_fkey" FOREIGN KEY ("price_list_id") REFERENCES "wholesale_price_lists"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wholesale_price_list_items" ADD CONSTRAINT "wholesale_price_list_items_price_list_id_fkey" FOREIGN KEY ("price_list_id") REFERENCES "wholesale_price_lists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wholesale_price_list_items" ADD CONSTRAINT "wholesale_price_list_items_wholesale_product_id_fkey" FOREIGN KEY ("wholesale_product_id") REFERENCES "wholesale_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

