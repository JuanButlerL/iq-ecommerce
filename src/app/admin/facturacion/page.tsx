import Link from "next/link";

import { Card } from "@/components/ui/card";
import { getInvoicingAdminState } from "@/features/invoicing/admin-settings";
import { InvoicingControl } from "@/features/invoicing/components/invoicing-control";
import { invoicePdfUrl } from "@/features/invoicing/pdf";
import { requireAdminSection } from "@/lib/auth/admin";
import { formatArs } from "@/lib/utils/currency";

export const dynamic = "force-dynamic";

const dateTime = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });
const dateOnly = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });

const SOURCE_LABELS: Record<string, string> = { WEB_ORDER: "Web", MERCADO_LIBRE: "Mercado Libre", APPSHEET: "AppSheet" };
const STATUS_LABELS: Record<string, string> = {
  PENDING: "Pendiente",
  ISSUING: "Emitiendo",
  AUTHORIZED: "Autorizada",
  ERROR: "Con error",
  SKIPPED: "Descartada",
};

export default async function AdminInvoicingPage() {
  await requireAdminSection("orders");
  const state = await getInvoicingAdminState();
  const { config } = state;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-extrabold uppercase tracking-[0.18em] text-brand-pink">ARCA</p>
        <h1 className="font-display text-3xl text-brand-ink md:text-5xl">Facturación</h1>
      </div>

      <InvoicingControl
        environmentLabel={config.isProduction ? "ARCA producción" : "ARCA homologación (prueba)"}
        isProduction={config.isProduction}
        pointOfSale={config.pointOfSale}
        cuit={config.cuit}
        enabled={config.enabled}
        switchedOn={config.switchedOn}
        forcedOff={config.forcedOff}
        since={config.invoicingSince ? dateTime.format(config.invoicingSince) : null}
        certificateSource={config.certificateSource}
        certificate={state.certificate ? { alias: state.certificate.alias, validTo: dateOnly.format(state.certificate.validTo) } : null}
        csrPem={state.csrPem}
        hasPendingRequest={state.hasPendingRequest}
        lastTest={state.lastTest ? { ...state.lastTest, at: dateTime.format(state.lastTest.at) } : null}
      />

      <Card className="space-y-4 p-4 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-brand-ink/50">Últimos comprobantes</p>
          <p className="text-xs text-brand-ink/50">
            {Object.entries(state.counts)
              .map(([status, count]) => `${STATUS_LABELS[status] ?? status}: ${count}`)
              .join(" · ") || "Todavía ninguno"}
          </p>
        </div>
        {state.recent.length === 0 ? (
          <p className="text-sm text-brand-ink/60">Cuando se prenda, acá aparecen las facturas y notas de crédito a medida que salen.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm text-brand-ink">
              <thead className="text-xs uppercase text-brand-ink/50">
                <tr>
                  <th className="py-2 pr-3">Fecha</th>
                  <th className="py-2 pr-3">Comprobante</th>
                  <th className="py-2 pr-3">Origen</th>
                  <th className="py-2 pr-3">Cliente</th>
                  <th className="py-2 pr-3 text-right">Total</th>
                  <th className="py-2 pr-3">Estado</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {state.recent.map((invoice) => {
                  const kind = invoice.kind === "CREDIT_NOTE" ? "NC" : "Factura";
                  const number = invoice.number ? `${String(invoice.pointOfSale).padStart(5, "0")}-${String(invoice.number).padStart(8, "0")}` : "";
                  return (
                    <tr key={invoice.id} className="border-t border-brand-ink/10 align-top">
                      <td className="py-2 pr-3 whitespace-nowrap">{dateTime.format(invoice.createdAt)}</td>
                      <td className="py-2 pr-3 whitespace-nowrap font-bold">
                        {kind} {invoice.letter} {number}
                      </td>
                      <td className="py-2 pr-3">
                        {invoice.order ? (
                          <Link href={`/admin/pedidos/${invoice.order.id}`} className="text-brand-pink hover:underline">
                            Web {invoice.order.publicOrderNumber}
                          </Link>
                        ) : (
                          `${SOURCE_LABELS[invoice.source] ?? invoice.source}${invoice.externalRef ? ` ${invoice.externalRef}` : ""}`
                        )}
                      </td>
                      <td className="py-2 pr-3">{invoice.receiverName}</td>
                      <td className="py-2 pr-3 text-right whitespace-nowrap">{formatArs(Number(invoice.totalArs))}</td>
                      <td className="py-2 pr-3">
                        {STATUS_LABELS[invoice.status] ?? invoice.status}
                        {invoice.lastError && invoice.status !== "AUTHORIZED" ? <span className="block text-xs text-red-600">{invoice.lastError}</span> : null}
                      </td>
                      <td className="py-2">
                        {invoice.status === "AUTHORIZED" ? (
                          <a href={invoicePdfUrl(invoice.id)} target="_blank" rel="noreferrer" className="font-bold text-brand-pink hover:underline">
                            PDF
                          </a>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
