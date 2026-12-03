-- Etiquetas Andreani pedidas desde la app (AppSheet). Una por pedido de la app.
CREATE TABLE "app_shipments" (
  "id" UUID NOT NULL,
  "movement_id" TEXT NOT NULL,
  "carrier" TEXT NOT NULL DEFAULT 'ANDREANI',
  "status" TEXT NOT NULL DEFAULT 'PROCESSING',
  "tracking_number" TEXT,
  "carrier_shipment_id" TEXT,
  "label_storage_path" TEXT,
  "displays" INTEGER NOT NULL DEFAULT 0,
  "request_payload" JSONB,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "last_error" TEXT,
  "locked_until" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "app_shipments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "app_shipments_movement_id_key" ON "app_shipments"("movement_id");
