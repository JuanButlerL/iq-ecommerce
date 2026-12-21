-- Remitos de ventas cargadas en la AppSheet (misma numeración que los remitos de la web). Tabla nueva, aditiva.
CREATE TABLE "app_remitos" (
    "id" UUID NOT NULL,
    "movement_id" TEXT NOT NULL,
    "point_of_sale" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "app_remitos_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "app_remitos_movement_id_key" ON "app_remitos"("movement_id");
CREATE UNIQUE INDEX "app_remitos_point_of_sale_number_key" ON "app_remitos"("point_of_sale", "number");
