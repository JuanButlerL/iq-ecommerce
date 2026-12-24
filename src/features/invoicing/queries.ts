import { InvoiceKind, InvoiceStatus } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { formatArs } from "@/lib/utils/currency";

import { getActiveArcaConfig } from "./arca/config";
import type { OrderInvoiceRow } from "./components/order-invoice-panel";
import { invoicePdfUrl } from "./pdf";
import { cbteTypeLabel, formatCbteNumber } from "./rules";

// Datos del panel de facturación del detalle del pedido.
export async function getOrderInvoicePanelData(orderId: string) {
  const config = await getActiveArcaConfig();
  const invoices = await prisma.invoice.findMany({
    where: { orderId },
    orderBy: { createdAt: "asc" },
    include: { creditNotes: { select: { status: true } } },
  });
  const rows: OrderInvoiceRow[] = invoices.map((invoice) => {
    const label = cbteTypeLabel(invoice.cbteType);
    const authorized = invoice.status === InvoiceStatus.AUTHORIZED;
    return {
      id: invoice.id,
      kind: invoice.kind,
      status: invoice.status,
      title: `${label.name === "FACTURA" ? "Factura" : "Nota de crédito"} ${label.letter}${invoice.environment === "produccion" ? "" : " (prueba)"}`,
      number: invoice.number ? formatCbteNumber(invoice.pointOfSale, invoice.number) : null,
      cae: invoice.cae,
      total: formatArs(invoice.totalArs.toNumber()),
      date: invoice.cbteDate ? `${invoice.cbteDate.slice(6, 8)}/${invoice.cbteDate.slice(4, 6)}/${invoice.cbteDate.slice(0, 4)}` : null,
      lastError: invoice.lastError,
      pdfUrl: authorized ? invoicePdfUrl(invoice.id) : null,
      canCreditNote:
        authorized &&
        invoice.kind === InvoiceKind.INVOICE &&
        invoice.environment === config.environment &&
        !invoice.creditNotes.some((note) => note.status !== InvoiceStatus.SKIPPED),
    };
  });
  const hasActiveInvoice = invoices.some(
    (invoice) =>
      invoice.kind === InvoiceKind.INVOICE &&
      invoice.environment === config.environment &&
      invoice.status !== InvoiceStatus.SKIPPED &&
      !invoice.creditNotes.some((note) => note.status === InvoiceStatus.AUTHORIZED),
  );
  return {
    enabled: config.enabled,
    environmentLabel: config.isProduction ? "ARCA producción" : "ARCA homologación (prueba)",
    invoices: rows,
    canIssue: !hasActiveInvoice,
  };
}
