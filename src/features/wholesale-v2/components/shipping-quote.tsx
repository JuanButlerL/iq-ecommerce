"use client";

import { useState, type FormEvent } from "react";

import type { CheckoutShippingOption } from "@/features/logistics/components/shipping-picker";
import { formatArs } from "@/lib/utils/currency";

type QuoteState =
  | { status: "idle" | "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; province: string; options: CheckoutShippingOption[]; dispatchDateLabel: string };

// Cotizador antes de registrarse: con el CP busca la provincia y pide las opciones de envío de un bulto,
// con el mismo cálculo que el checkout mayorista (Andreani, Correo o reparto propio).
export function WholesaleV2ShippingQuote({ productId, productLabel }: { productId: string; productLabel: string }) {
  const [postalCode, setPostalCode] = useState("");
  const [state, setState] = useState<QuoteState>({ status: "idle" });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cp = postalCode.replace(/\D/g, "").slice(0, 4);
    if (cp.length !== 4) {
      setState({ status: "error", message: "Ingresá los 4 números de tu código postal." });
      return;
    }
    setState({ status: "loading" });
    try {
      const lookup = await fetch(`/api/shipping/postal-code?cp=${cp}`);
      const place = await lookup.json().catch(() => null);
      const province: string | null = place?.data?.province ?? null;
      if (!lookup.ok || !province) {
        setState({ status: "error", message: place?.error ?? "No encontramos ese código postal. Revisalo o escribinos por WhatsApp." });
        return;
      }
      const response = await fetch("/api/shipping/options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "WHOLESALE",
          postalCode: cp,
          province,
          locality: place?.data?.localities?.[0] ?? "",
          items: [{ wholesaleProductId: productId, quantity: 1 }],
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        setState({ status: "error", message: payload?.error ?? "No pudimos calcular el envío. Probá de nuevo." });
        return;
      }
      if (!payload?.data?.enabled || payload.data.options.length === 0) {
        setState({ status: "error", message: "Para tu zona lo cotizamos a mano: escribinos por WhatsApp y te pasamos costo y plazo." });
        return;
      }
      setState({ status: "ready", province, options: payload.data.options, dispatchDateLabel: payload.data.dispatchDateLabel });
    } catch {
      setState({ status: "error", message: "No pudimos calcular el envío. Revisá tu conexión." });
    }
  }

  return (
    <div>
      <form onSubmit={handleSubmit} className="my-3 flex flex-wrap gap-2.5">
        <label htmlFor="v2-cp" className="sr-only">
          Código postal
        </label>
        <input
          id="v2-cp"
          inputMode="numeric"
          maxLength={8}
          placeholder="Tu código postal"
          value={postalCode}
          onChange={(event) => setPostalCode(event.target.value)}
          className="w-40 rounded-xl border-2 border-brand-pinkSoft px-3.5 py-2.5 text-base text-brand-ink outline-none focus:border-brand-pink"
        />
        <button
          type="submit"
          disabled={state.status === "loading"}
          className="inline-flex items-center justify-center rounded-2xl bg-brand-pink px-5 py-2.5 text-sm font-extrabold text-white shadow-soft transition hover:bg-[#ea737d] disabled:opacity-60"
        >
          {state.status === "loading" ? "Calculando…" : "Calcular envío"}
        </button>
      </form>
      <div aria-live="polite" className="text-[14.5px] text-brand-ink/70">
        {state.status === "idle" ? <p>Ingresá tu código postal para ver el costo y el plazo de un bulto ({productLabel}).</p> : null}
        {state.status === "error" ? <p className="font-semibold text-[#c0392b]">{state.message}</p> : null}
        {state.status === "ready" ? (
          <div>
            <p className="font-semibold text-brand-ink">
              {state.province} · 1 bulto · despacho {state.dispatchDateLabel}
            </p>
            <ul className="mt-2 space-y-1.5">
              {state.options.map((option) => (
                <li key={option.id} className="flex flex-wrap justify-between gap-x-3 rounded-xl bg-[#fff6f7] px-3 py-2">
                  <span>
                    {option.label}
                    {option.arrivalLabel ? <span className="block text-xs text-brand-ink/55">{option.arrivalLabel}</span> : null}
                  </span>
                  <span className="font-bold text-brand-ink tabular-nums">
                    {option.carrierPriceArs === 0 ? "Gratis" : formatArs(option.carrierPriceArs)}
                    {option.estimated ? <span className="block text-right text-[11px] font-normal text-brand-ink/50">estimado</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
