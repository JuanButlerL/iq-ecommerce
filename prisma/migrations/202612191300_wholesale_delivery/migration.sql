-- Versión nueva de la web mayorista: entrega en expreso y DNI de quien recibe. Columna nueva y vacía: no cambia ningún pedido.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "wholesale_delivery" JSONB;
