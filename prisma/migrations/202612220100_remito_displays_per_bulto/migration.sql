-- Displays por caja (bulto) para calcular los bultos del remito. Aditivo.
ALTER TABLE "wholesale_settings" ADD COLUMN "remito_displays_per_bulto" INTEGER NOT NULL DEFAULT 10;
