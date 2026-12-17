"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { TariffContext, TariffTable } from "@/features/logistics/andreani-tariff";
import type { AndreaniTariff } from "@/lib/integrations/logistics/andreani";
import { formatArs } from "@/lib/utils/currency";

type DeliveryType = "HOME" | "BRANCH";

type PostalResult = {
  postalCode: string;
  locality: string | null;
  province: string | null;
  cells: { displays: number; tariff: AndreaniTariff | null; raw: unknown; error: string | null }[];
};

type Props = { context: TariffContext; title: string };

async function callTariff(body: Record<string, unknown>) {
  const response = await fetch("/api/admin/andreani-tariff", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? "No se pudo consultar Andreani.");
  return payload.data;
}

const money = (value: number | null | undefined) => (typeof value === "number" ? formatArs(Math.ceil(value)) : "—");

function displaysLabel(displays: number) {
  return `${displays} display${displays === 1 ? "" : "s"}`;
}

export function AndreaniTariffPanel({ context, title }: Props) {
  const [deliveryType, setDeliveryType] = useState<DeliveryType>("HOME");
  // El valor declarado se recuerda en este navegador (por canal) y se puede cambiar; vacío = el sugerido.
  const storageKey = `iq-tarifario-declarado-${context.channel}`;
  const [declaredText, setDeclaredText] = useState<string>(String(context.declaredPerDisplayArs));
  const [ready, setReady] = useState(false);
  const requestId = useRef(0);
  const declared = Math.max(0, Math.round(Number(declaredText) || 0)) || context.declaredPerDisplayArs;
  const [table, setTable] = useState<TariffTable | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [postalCode, setPostalCode] = useState("");
  const [postal, setPostal] = useState<PostalResult | null>(null);
  const [postalLoading, setPostalLoading] = useState(false);
  const [postalError, setPostalError] = useState<string | null>(null);

  // Lo que cobra la web antes de envío gratis y descuento parcial: crudo - % de contrato + recargo (Admin > Logística).
  const webPrice = (raw: number) => Math.round(Math.ceil(raw) * (1 - context.discountPct / 100)) + context.surchargeArs;

  const load = useCallback(
    async (refresh: boolean) => {
      if (!context.configured) return;
      // Si se cambia algo mientras consulta, solo vale la última consulta.
      const id = ++requestId.current;
      setLoading(true);
      setError(null);
      try {
        const result = await callTariff({ channel: context.channel, deliveryType, declaredPerDisplayArs: declared, refresh });
        if (id === requestId.current) setTable(result);
      } catch (err) {
        if (id === requestId.current) setError(err instanceof Error ? err.message : "No se pudo consultar Andreani.");
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [context.channel, context.configured, deliveryType, declared],
  );

  useEffect(() => {
    const saved = window.localStorage.getItem(storageKey);
    if (saved && Number(saved) > 0) setDeclaredText(saved);
    setReady(true);
  }, [storageKey]);

  // Se carga sola al entrar y cada vez que cambia domicilio / sucursal o el valor declarado (con una pausa mientras se
  // escribe). El servidor guarda cada combinación una hora.
  useEffect(() => {
    if (!ready) return;
    if (declared === context.declaredPerDisplayArs) window.localStorage.removeItem(storageKey);
    else window.localStorage.setItem(storageKey, String(declared));
    const timer = window.setTimeout(() => void load(false), 700);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, deliveryType, declared]);

  async function lookupPostal() {
    setPostalLoading(true);
    setPostalError(null);
    setPostal(null);
    try {
      setPostal(await callTariff({ channel: context.channel, deliveryType, declaredPerDisplayArs: declared, postalCode }));
    } catch (err) {
      setPostalError(err instanceof Error ? err.message : "No se pudo consultar Andreani.");
    } finally {
      setPostalLoading(false);
    }
  }

  function downloadCsv() {
    if (!table) return;
    const header = ["Provincia", "Ciudad", "CP", ...table.sizes.flatMap((size) => [`${displaysLabel(size.displays)} con IVA`, `${displaysLabel(size.displays)} sin IVA`])];
    const lines = table.rows.map((row) => [
      row.province,
      row.city,
      row.postalCode,
      ...row.cells.flatMap((cell) => [cell.tariff ? String(cell.tariff.withTax.total) : "", cell.tariff?.withoutTax ? String(cell.tariff.withoutTax.total) : ""]),
    ]);
    const csv = [header, ...lines].map((line) => line.map((value) => `"${value.replace(/"/g, '""')}"`).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `tarifario-andreani-${context.channel === "WHOLESALE" ? "mayorista" : "minorista"}-${deliveryType === "BRANCH" ? "sucursal" : "domicilio"}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const failed = table ? table.rows.reduce((sum, row) => sum + row.cells.filter((cell) => !cell.tariff).length, 0) : 0;

  return (
    <Card className="space-y-5 p-4 md:p-6">
      <div>
        <h1 className="font-display text-3xl text-brand-ink md:text-4xl">{title}</h1>
        <div className="mt-2 max-w-3xl space-y-1 text-sm leading-6 text-brand-ink/70">
          <p>
            Precios crudos que devuelve hoy la API de Andreani, con IVA, por provincia (CP de la capital) y tamaño de pedido. Es solo para consultar: no cambia
            nada de lo que cobra la web.
          </p>
          <p>
            La web cobra el precio crudo <strong>−{context.discountPct}%</strong> de descuento de contrato
            {context.surchargeArs ? (
              <>
                {" "}
                <strong>+ {formatArs(context.surchargeArs)}</strong> de recargo
              </>
            ) : null}{" "}
            (se cambia en{" "}
            <Link href="/admin/logistica" prefetch={false} className="font-bold text-brand-pink hover:underline">
              Logística
            </Link>
            ), y después aplica envío gratis y descuento parcial. Ese precio va en gris debajo de cada valor.
          </p>
          {context.carrierPricing !== "LIVE" ? (
            <p className="font-bold text-amber-700">Ojo: en Logística el precio está en “tabla”, así que hoy la web cobra la tabla de respaldo, no estos valores.</p>
          ) : null}
          {!context.andreaniEnabled ? <p className="font-bold text-amber-700">Andreani está apagado en Logística.</p> : null}
          <p className="text-xs text-brand-ink/50">Ambiente de Andreani: {context.environment === "prod" ? "producción" : "pruebas (QA)"}.</p>
        </div>
      </div>

      {!context.configured ? (
        <p className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-bold text-red-700">Faltan las credenciales o el contrato de Andreani en el servidor.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="inline-flex rounded-full bg-brand-peach/60 p-1">
              {(["HOME", "BRANCH"] as DeliveryType[]).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setDeliveryType(type)}
                  disabled={loading}
                  className={`rounded-full px-4 py-2 text-sm font-extrabold transition ${deliveryType === type ? "bg-white text-brand-ink shadow-soft" : "text-brand-ink/60"}`}
                >
                  {type === "HOME" ? "A domicilio" : "Retiro en sucursal"}
                </button>
              ))}
            </div>
            <label className="text-xs font-bold text-brand-ink/60">
              Valor declarado por display
              <Input
                inputMode="numeric"
                value={declaredText}
                onChange={(event) => setDeclaredText(event.target.value.replace(/\D/g, "").slice(0, 8))}
                className="mt-1 w-40"
              />
              <span className="mt-1 block font-normal text-brand-ink/45">Sugerido: {formatArs(context.declaredPerDisplayArs)}</span>
            </label>
            <Button size="sm" onClick={() => load(true)} disabled={loading}>
              {loading ? "Consultando Andreani…" : "Actualizar"}
            </Button>
            <Button size="sm" variant="secondary" onClick={downloadCsv} disabled={!table || loading}>
              Descargar CSV
            </Button>
          </div>
          {deliveryType === "BRANCH" && !context.branchContract ? (
            <p className="text-xs text-brand-ink/50">No hay contrato de sucursal cargado: Andreani cotiza con el de domicilio (igual que la web).</p>
          ) : null}
          {error ? <p className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-bold text-red-700">{error}</p> : null}

          {loading && !table ? <p className="text-sm text-brand-ink/60">Consultando {context.destinations * context.sizes.length} precios a Andreani, tarda unos segundos…</p> : null}

          {table ? (
            <div className={`space-y-2 ${loading ? "opacity-50" : ""}`}>
              <div className="overflow-x-auto rounded-2xl ring-1 ring-brand-ink/10">
                <table className="min-w-full text-sm">
                  <thead className="bg-brand-peach/50 text-left text-xs uppercase tracking-wide text-brand-ink/60">
                    <tr>
                      <th className="px-3 py-2">Destino</th>
                      {table.sizes.map((size) => (
                        <th key={size.displays} className="px-3 py-2 text-right">
                          {displaysLabel(size.displays)}
                          <span className="block font-normal normal-case tracking-normal text-brand-ink/45">
                            {size.weightKg.toLocaleString("es-AR")} kg · {size.boxes} bulto{size.boxes === 1 ? "" : "s"}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.map((row) => (
                      <tr key={row.postalCode} className="border-t border-brand-ink/5">
                        <td className="px-3 py-2">
                          <span className="font-bold text-brand-ink">{row.province}</span>
                          <span className="block text-xs text-brand-ink/50">
                            {row.city} · CP {row.postalCode}
                          </span>
                        </td>
                        {row.cells.map((cell) => (
                          <td
                            key={cell.displays}
                            className="px-3 py-2 text-right tabular-nums"
                            title={
                              cell.tariff
                                ? `Con IVA: distribución ${money(cell.tariff.withTax.distribucion)} + seguro ${money(cell.tariff.withTax.seguro)}` +
                                  (cell.tariff.withoutTax ? `\nSin IVA: ${money(cell.tariff.withoutTax.total)}` : "") +
                                  (cell.tariff.chargedWeightKg ? `\nPeso aforado: ${cell.tariff.chargedWeightKg} kg` : "")
                                : (cell.error ?? "")
                            }
                          >
                            {cell.tariff ? (
                              <>
                                <span className="font-bold text-brand-ink">{money(cell.tariff.withTax.total)}</span>
                                <span className="block text-xs text-brand-ink/45">web {formatArs(webPrice(cell.tariff.withTax.total))}</span>
                              </>
                            ) : (
                              <span className="text-xs font-bold text-red-600">sin tarifa</span>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-brand-ink/50">
                Consultado {new Date(table.fetchedAt).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })} con valor declarado{" "}
                {formatArs(table.declaredPerDisplayArs)} por display. Pasá el mouse por un precio para ver distribución, seguro y sin IVA.
                {failed ? ` ${failed} precios no respondieron: probá Actualizar.` : ""}
              </p>
            </div>
          ) : null}

          <div className="space-y-3 rounded-2xl bg-brand-peach/30 p-4">
            <p className="text-sm font-extrabold text-brand-ink">Consultar un CP puntual</p>
            <div className="flex flex-wrap items-end gap-3">
              <Input
                value={postalCode}
                onChange={(event) => setPostalCode(event.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="CP (ej. 7600)"
                className="w-40"
                inputMode="numeric"
              />
              <Button size="sm" variant="secondary" onClick={lookupPostal} disabled={postalLoading || postalCode.length !== 4}>
                {postalLoading ? "Consultando…" : "Consultar"}
              </Button>
            </div>
            {postalError ? <p className="text-sm font-bold text-red-700">{postalError}</p> : null}
            {postal ? (
              <div className="space-y-2">
                <p className="text-sm text-brand-ink/70">
                  CP {postal.postalCode}
                  {postal.locality ? ` · ${postal.locality}` : ""}
                  {postal.province ? ` (${postal.province})` : ""} · {deliveryType === "HOME" ? "a domicilio" : "retiro en sucursal"}
                </p>
                <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-brand-ink/10">
                  <table className="min-w-full text-sm">
                    <thead className="text-left text-xs uppercase tracking-wide text-brand-ink/60">
                      <tr>
                        <th className="px-3 py-2">Pedido</th>
                        <th className="px-3 py-2 text-right">Con IVA</th>
                        <th className="px-3 py-2 text-right">Sin IVA</th>
                        <th className="px-3 py-2 text-right">Distribución</th>
                        <th className="px-3 py-2 text-right">Seguro</th>
                        <th className="px-3 py-2 text-right">Web</th>
                      </tr>
                    </thead>
                    <tbody>
                      {postal.cells.map((cell) => (
                        <tr key={cell.displays} className="border-t border-brand-ink/5 tabular-nums">
                          <td className="px-3 py-2 font-bold">{displaysLabel(cell.displays)}</td>
                          {cell.tariff ? (
                            <>
                              <td className="px-3 py-2 text-right font-bold">{money(cell.tariff.withTax.total)}</td>
                              <td className="px-3 py-2 text-right">{money(cell.tariff.withoutTax?.total)}</td>
                              <td className="px-3 py-2 text-right">{money(cell.tariff.withTax.distribucion)}</td>
                              <td className="px-3 py-2 text-right">{money(cell.tariff.withTax.seguro)}</td>
                              <td className="px-3 py-2 text-right text-brand-ink/60">{formatArs(webPrice(cell.tariff.withTax.total))}</td>
                            </>
                          ) : (
                            <td colSpan={5} className="px-3 py-2 text-right text-xs font-bold text-red-600">
                              {cell.error ?? "sin tarifa"}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <details className="text-xs text-brand-ink/60">
                  <summary className="cursor-pointer font-bold">Ver respuesta completa de Andreani</summary>
                  <pre className="mt-2 max-h-80 overflow-auto rounded-xl bg-white p-3">
                    {JSON.stringify(
                      postal.cells.map((cell) => ({ displays: cell.displays, respuesta: cell.raw })),
                      null,
                      2,
                    )}
                  </pre>
                </details>
              </div>
            ) : null}
          </div>
        </>
      )}
    </Card>
  );
}
