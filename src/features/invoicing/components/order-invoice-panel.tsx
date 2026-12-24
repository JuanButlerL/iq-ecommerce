"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";

export type OrderInvoiceRow = {
  id: string;
  kind: "INVOICE" | "CREDIT_NOTE";
  status: "PENDING" | "ISSUING" | "AUTHORIZED" | "ERROR" | "SKIPPED";
  title: string;
  number: string | null;
  cae: string | null;
  total: string;
  date: string | null;
  lastError: string | null;
  pdfUrl: string | null;
  canCreditNote: boolean;
};

type Props = {
  orderId: string;
  enabled: boolean;
  environmentLabel: string;
  isTestOrder: boolean;
  canIssue: boolean;
  invoices: OrderInvoiceRow[];
};

const STATUS_LABELS: Record<OrderInvoiceRow["status"], string> = {
  PENDING: "Pendiente",
  ISSUING: "Emitiendo",
  AUTHORIZED: "Autorizada",
  ERROR: "Con error",
  SKIPPED: "Descartada",
};

// Facturación del pedido en el admin: ver la factura, reintentar, anular con nota de crédito y marcar como prueba.
export function OrderInvoicePanel({ orderId, enabled, environmentLabel, isTestOrder, canIssue, invoices }: Props) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [creditFor, setCreditFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [isPending, startTransition] = useTransition();

  const run = (body: Record<string, unknown>, done: string) =>
    startTransition(async () => {
      setMessage(null);
      const response = await fetch(`/api/admin/orders/${orderId}/invoice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) setMessage(payload.error ?? "No se pudo completar la acción.");
      else if (payload.status && payload.status !== "AUTHORIZED" && payload.error) setMessage(`ARCA: ${payload.error}`);
      else setMessage(done);
      setCreditFor(null);
      setReason("");
      router.refresh();
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-brand-ink/50">Facturación</p>
        <span className="rounded-full bg-background px-3 py-1 text-xs font-bold text-brand-ink/60">
          {enabled ? environmentLabel : "Apagada (Admin > Facturación)"}
        </span>
      </div>

      {invoices.length === 0 ? (
        <p className="text-sm text-brand-ink/60">
          {isTestOrder ? "Pedido de prueba: no se factura." : "Todavía sin factura. Sale sola al pagarse o al subir el comprobante."}
        </p>
      ) : (
        <div className="space-y-3">
          {invoices.map((invoice) => (
            <div key={invoice.id} className="space-y-1 rounded-[1.25rem] bg-background p-4 text-sm text-brand-ink">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold">
                  {invoice.title}
                  {invoice.number ? ` ${invoice.number}` : ""}
                </p>
                <span className="text-xs font-bold uppercase text-brand-ink/60">{STATUS_LABELS[invoice.status]}</span>
              </div>
              <p className="text-brand-ink/70">
                {invoice.total}
                {invoice.date ? ` · ${invoice.date}` : ""}
                {invoice.cae ? ` · CAE ${invoice.cae}` : ""}
              </p>
              {invoice.lastError ? <p className="text-xs text-red-600">{invoice.lastError}</p> : null}
              <div className="flex flex-wrap gap-2 pt-1">
                {invoice.pdfUrl ? (
                  <a href={invoice.pdfUrl} target="_blank" rel="noreferrer" className="text-sm font-bold text-brand-pink hover:underline">
                    Ver PDF
                  </a>
                ) : null}
                {enabled && (invoice.status === "ERROR" || invoice.status === "PENDING" || invoice.status === "ISSUING") ? (
                  <button
                    type="button"
                    disabled={isPending}
                    className="text-sm font-bold text-brand-pink hover:underline disabled:opacity-50"
                    onClick={() => run({ action: "retry", invoiceId: invoice.id }, "Reintento hecho.")}
                  >
                    Reintentar
                  </button>
                ) : null}
                {enabled && invoice.canCreditNote ? (
                  <button
                    type="button"
                    disabled={isPending}
                    className="text-sm font-bold text-red-600 hover:underline disabled:opacity-50"
                    onClick={() => setCreditFor(creditFor === invoice.id ? null : invoice.id)}
                  >
                    Anular con nota de crédito
                  </button>
                ) : null}
              </div>
              {creditFor === invoice.id ? (
                <div className="space-y-2 pt-2">
                  <input
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    placeholder="Motivo (ej. pedido de prueba, cancelado por el cliente)"
                    className="w-full rounded-xl border border-brand-ink/15 bg-white px-3 py-2 text-sm"
                    maxLength={300}
                  />
                  <Button
                    variant="secondary"
                    disabled={isPending || reason.trim().length < 3}
                    onClick={() => run({ action: "credit-note", invoiceId: invoice.id, reason }, "Nota de crédito emitida.")}
                  >
                    {isPending ? "Emitiendo..." : "Confirmar nota de crédito por el total"}
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {enabled && canIssue ? (
          <Button variant="secondary" disabled={isPending} onClick={() => run({ action: "issue" }, "Factura pedida a ARCA.")}>
            {isPending ? "Facturando..." : "Facturar ahora"}
          </Button>
        ) : null}
        <label className="flex items-center gap-2 text-sm text-brand-ink/70">
          <input
            type="checkbox"
            checked={isTestOrder}
            disabled={isPending}
            onChange={(event) => run({ action: "test-flag", isTest: event.target.checked }, event.target.checked ? "Marcado como prueba." : "Ya no es de prueba.")}
          />
          Pedido de prueba (no se factura)
        </label>
      </div>
      {message ? <p className="text-sm text-brand-ink/60">{message}</p> : null}
    </div>
  );
}
