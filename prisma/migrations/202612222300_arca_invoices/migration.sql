-- Facturación electrónica ARCA: tabla de facturas y notas de crédito, ticket de acceso y marca de pedido de prueba. Aditiva.
CREATE TYPE "InvoiceKind" AS ENUM ('INVOICE', 'CREDIT_NOTE');
CREATE TYPE "InvoiceStatus" AS ENUM ('PENDING', 'ISSUING', 'AUTHORIZED', 'ERROR', 'SKIPPED');
CREATE TYPE "InvoiceSource" AS ENUM ('WEB_ORDER', 'MERCADO_LIBRE', 'APPSHEET');

ALTER TABLE "orders" ADD COLUMN "is_test_order" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "source" "InvoiceSource" NOT NULL DEFAULT 'WEB_ORDER',
    "order_id" UUID,
    "external_ref" TEXT,
    "kind" "InvoiceKind" NOT NULL DEFAULT 'INVOICE',
    "status" "InvoiceStatus" NOT NULL DEFAULT 'PENDING',
    "environment" TEXT NOT NULL,
    "letter" TEXT NOT NULL,
    "cbte_type" INTEGER NOT NULL,
    "point_of_sale" INTEGER NOT NULL,
    "number" INTEGER,
    "cbte_date" TEXT,
    "cae" TEXT,
    "cae_expires_at" DATE,
    "issued_at" TIMESTAMP(3),
    "doc_type" INTEGER NOT NULL,
    "doc_number" TEXT NOT NULL,
    "receiver_iva_condition_id" INTEGER NOT NULL,
    "receiver_name" TEXT NOT NULL,
    "receiver_address" TEXT,
    "sale_condition" TEXT,
    "total_ars" DECIMAL(14,2) NOT NULL,
    "net_ars" DECIMAL(14,2) NOT NULL,
    "iva_ars" DECIMAL(14,2) NOT NULL,
    "lines" JSONB NOT NULL,
    "credited_invoice_id" UUID,
    "reason" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "next_attempt_at" TIMESTAMP(3),
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "invoices_number_key" ON "invoices"("environment", "point_of_sale", "cbte_type", "number");
CREATE INDEX "invoices_order_idx" ON "invoices"("order_id");
CREATE INDEX "invoices_status_idx" ON "invoices"("status", "next_attempt_at");
CREATE INDEX "invoices_external_idx" ON "invoices"("source", "external_ref");
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_credited_invoice_id_fkey" FOREIGN KEY ("credited_invoice_id") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "arca_access_tickets" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "sign" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "arca_access_tickets_pkey" PRIMARY KEY ("id")
);

-- Interruptor de la facturación automática (Admin > Facturación).
CREATE TABLE "invoicing_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "since" TIMESTAMP(3),
    "private_key_pem" TEXT,
    "csr_pem" TEXT,
    "certificate_pem" TEXT,
    "last_test_at" TIMESTAMP(3),
    "last_test_ok" BOOLEAN,
    "last_test_message" TEXT,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "invoicing_settings_pkey" PRIMARY KEY ("id")
);
