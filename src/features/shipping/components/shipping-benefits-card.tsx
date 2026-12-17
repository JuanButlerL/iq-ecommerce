"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { ShippingBenefits } from "@/features/shipping/benefits";
import { formatArs } from "@/lib/utils/currency";

type Props = { benefits: ShippingBenefits; contractDiscountPct: number };

const text = (value: number | null) => (value ? String(value) : "");
const num = (value: string) => (value.trim() ? Number.parseInt(value, 10) || 0 : null);

// Lo único que hay que tocar para decidir cuánto paga el cliente de envío.
export function ShippingBenefitsCard({ benefits, contractDiscountPct }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [free, setFree] = useState(text(benefits.freeShippingThresholdArs));
  const [discountFrom, setDiscountFrom] = useState(text(benefits.discountThresholdArs));
  const [discountPct, setDiscountPct] = useState(text(benefits.discountPercentage));
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const wholesale = benefits.channel === "WHOLESALE";

  const freeValue = num(free);
  const discountFromValue = num(discountFrom);
  const discountPctValue = num(discountPct);
  const summary = [
    "El envío lo cotiza Andreani (o el reparto propio) con el CP del cliente.",
    freeValue ? `Gratis desde ${formatArs(freeValue)}.` : "Nunca es gratis.",
    discountFromValue && discountPctValue
      ? discountPctValue >= 100
        ? `También gratis desde ${formatArs(discountFromValue)} (descuento del 100%).`
        : `${discountPctValue}% menos desde ${formatArs(discountFromValue)}.`
      : null,
  ]
    .filter(Boolean)
    .join(" ");

  function save() {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const response = await fetch("/api/admin/shipping-benefits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: benefits.channel, freeShippingThresholdArs: freeValue, discountThresholdArs: discountFromValue, discountPercentage: discountPctValue }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(payload.error ?? "No se pudo guardar.");
        return;
      }
      setMessage("Guardado. Ya se aplica en la web.");
      router.refresh();
    });
  }

  return (
    <Card className="space-y-4 p-4 md:p-6">
      <div>
        <h1 className="font-display text-3xl text-brand-ink md:text-4xl">{wholesale ? "Envío mayorista" : "Envío tienda"}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-brand-ink/70">
          Todo lo que define cuánto paga el cliente de envío está acá. {summary}
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <label className="space-y-1">
          <span className="text-sm font-bold text-brand-ink">Envío gratis desde (ARS)</span>
          <Input inputMode="numeric" value={free} onChange={(event) => setFree(event.target.value.replace(/\D/g, ""))} placeholder={wholesale ? "Vacío = nunca gratis" : "Ej: 60000"} />
        </label>
        <label className="space-y-1">
          <span className="text-sm font-bold text-brand-ink">Descuento en el envío (%)</span>
          <Input inputMode="numeric" value={discountPct} onChange={(event) => setDiscountPct(event.target.value.replace(/\D/g, "").slice(0, 3))} placeholder="Vacío = sin descuento" />
        </label>
        <label className="space-y-1">
          <span className="text-sm font-bold text-brand-ink">…desde (ARS)</span>
          <Input inputMode="numeric" value={discountFrom} onChange={(event) => setDiscountFrom(event.target.value.replace(/\D/g, ""))} placeholder="Vacío = sin descuento" />
        </label>
      </div>
      <p className="text-xs leading-5 text-brand-ink/50">
        El precio de Andreani ya lleva el −{contractDiscountPct}% del contrato (eso es de la cuenta con Andreani, se cambia en{" "}
        <Link href="/admin/logistica" prefetch={false} className="font-bold text-brand-pink hover:underline">
          Logística
        </Link>
        ).{wholesale ? " Los clientes mayoristas con envío fijo cargado en su ficha pagan ese precio." : ""}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" onClick={save} disabled={isPending}>
          {isPending ? "Guardando…" : "Guardar"}
        </Button>
        {error ? <span className="text-sm font-bold text-red-600">{error}</span> : null}
        {message ? <span className="text-sm font-bold text-emerald-700">{message}</span> : null}
      </div>
    </Card>
  );
}
