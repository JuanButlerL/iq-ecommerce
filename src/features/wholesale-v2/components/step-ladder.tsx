"use client";

import Link from "next/link";
import { useState } from "react";

import { useHydratedWholesaleCart, useWholesaleCartStore } from "@/features/wholesale/cart-store";
import { trackWholesaleAddToCart } from "@/lib/integrations/wholesale-commerce-tracking";
import { cn } from "@/lib/utils/cn";
import { formatArs } from "@/lib/utils/currency";
import { describeShippingTiers, type ShippingTier } from "@/features/wholesale-v2/shipping-tiers";
import type { V2Product } from "@/features/wholesale-v2/components/product-cards";

export type V2StepProduct = V2Product & {
  stepNumber: number;
  stepName: string;
  stepHeadline: string;
  firstPurchaseOnly: boolean;
  shippingTiers: ShippingTier[];
};

// Mientras /mayoristas-v2 está en revisión, la ficha y el carrito son los de la web mayorista actual.
const productHref = (id: string) => `/mayoristas/productos/${id}`;

function perUnitPrice(product: V2Product) {
  return product.priceArs / Math.max(1, product.displays * Math.max(1, product.unitsPerDisplay));
}

// Precio por barrita con un decimal solo si lo tiene ($1.652,5), como lo carga Nico.
function formatUnitPrice(value: number) {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded)
    ? formatArs(rounded)
    : `$${rounded.toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
}

function StepCard({
  product,
  basePerUnit,
  isBest,
  blockedReason,
}: {
  product: V2StepProduct;
  basePerUnit: number;
  isBest: boolean;
  blockedReason: string | null;
}) {
  const { items } = useHydratedWholesaleCart();
  const setQuantity = useWholesaleCartStore((state) => state.setQuantity);
  const isCustom = product.kind === "CUSTOM";
  // La caja a elección puede estar varias veces en el carrito, con distintos sabores.
  const quantity = items.filter((item) => item.productId === product.id).reduce((sum, item) => sum + item.quantity, 0);
  const [added, setAdded] = useState(false);
  const perUnit = perUnitPrice(product);
  const saving = basePerUnit > 0 ? Math.round((1 - perUnit / basePerUnit) * 100) : 0;
  const units = product.displays * product.unitsPerDisplay;
  const isBulto = product.displays >= 10 && product.displays < 100 && product.displays % 10 === 0;
  const shipping = describeShippingTiers(product.shippingTiers, isBulto ? { one: "bulto", many: "bultos" } : { one: "unidad", many: "unidades" });
  const maxQuantity = product.firstPurchaseOnly ? 1 : Infinity;

  const add = () => {
    if (quantity >= maxQuantity) return;
    setQuantity(product.id, quantity + 1);
    trackWholesaleAddToCart({ productId: product.id, productName: product.name, priceArs: product.priceArs, quantity: 1 });
    setAdded(true);
    window.setTimeout(() => setAdded(false), 1200);
  };

  return (
    <article
      className={cn(
        "flex w-[270px] shrink-0 snap-start flex-col overflow-hidden rounded-[1.75rem] border-2 bg-white sm:w-[290px]",
        product.highlighted ? "border-brand-pink bg-[#fff6f7] shadow-[0_18px_40px_rgba(244,137,145,0.22)]" : "border-[#F4D5DA]",
      )}
    >
      <Link href={productHref(product.id)} className="relative block aspect-[4/3] overflow-hidden bg-white">
        {product.highlighted && !product.soldOut ? (
          <span className="absolute left-3 top-3 z-10 rounded-full bg-brand-pink px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-[0.12em] text-white">
            Más elegido
          </span>
        ) : null}
        {product.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- la foto sale del admin mayorista.
          <img src={product.imageUrl} alt={product.imageAlt || product.name} className="h-full w-full object-contain p-3" loading="lazy" />
        ) : null}
      </Link>
      <div className="flex flex-1 flex-col px-5 pb-5 pt-4">
        <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#E8727C]">
          Paso {product.stepNumber}
          {product.stepName ? ` · ${product.stepName}` : ""}
        </p>
        <h3 className="mt-1 font-display text-[21px] leading-tight text-brand-ink">{product.stepHeadline || product.name}</h3>
        {product.subtitle ? <p className="mt-2 whitespace-pre-line text-sm font-semibold leading-5 text-brand-ink">{product.subtitle}</p> : null}
        <p className="mt-2 text-sm text-brand-ink/60">
          {product.displays} display{product.displays === 1 ? "" : "s"} · {units.toLocaleString("es-AR")} barritas
          {product.description ? ` · ${product.description}` : ""}
        </p>
        <div className="flex-1" />
        <div className="mt-4">
          {product.firstPurchaseOnly ? (
            <span className="inline-block rounded-full bg-[#FFF0F2] px-2.5 py-1 text-xs font-bold text-brand-ink/80">Solo primera compra</span>
          ) : saving > 0 ? (
            <span
              className={cn(
                "inline-block rounded-full px-2.5 py-1 text-xs font-bold",
                isBest ? "bg-brand-ink text-white" : "bg-[#FFE3E6] text-[#C9505B]",
              )}
            >
              {saving}% menos por barrita{isBest ? " · mejor precio" : ""}
            </span>
          ) : null}
          <p className="mt-2 flex items-baseline gap-1.5">
            <span className="font-display text-[30px] leading-none text-brand-ink tabular-nums">{formatUnitPrice(perUnit)}</span>
            <span className="text-sm text-brand-ink/60">por barrita</span>
          </p>
          <p className="mt-1 text-[13px] text-brand-ink/55 tabular-nums">
            {formatArs(product.priceArs)} {isBulto && product.displays === 10 ? "por bulto" : "total"}
          </p>
        </div>
        <div
          className={cn(
            "mt-3 rounded-xl px-3 py-2.5 text-[13px] leading-5",
            shipping.kind === "paid" ? "bg-[#FFF8F9] text-brand-ink/60" : "bg-[#EAF7EF] font-semibold text-[#0a7a50]",
          )}
        >
          {shipping.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
        <div className="mt-3 grid gap-2">
          {product.soldOut ? (
            <p className="flex h-11 items-center justify-center rounded-2xl bg-brand-ink/5 text-sm font-extrabold text-brand-ink/50">Volvé pronto</p>
          ) : blockedReason && quantity === 0 ? (
            <p className="flex min-h-11 items-center justify-center rounded-2xl bg-brand-ink/5 px-3 py-2 text-center text-xs font-bold text-brand-ink/55">{blockedReason}</p>
          ) : isCustom ? (
            // La caja a elección se arma en su ficha, eligiendo los sabores.
            <Link
              href={productHref(product.id)}
              className="flex h-11 items-center justify-center rounded-2xl bg-brand-pink text-sm font-extrabold text-white shadow-soft transition hover:bg-[#ea737d]"
            >
              {quantity > 0 ? `${quantity} en el carrito · armar otra` : product.buttonLabel.trim() || "Armar mi caja →"}
            </Link>
          ) : quantity > 0 ? (
            <div className="flex h-11 items-center justify-between rounded-2xl border-2 border-brand-pink bg-white px-2">
              <button
                type="button"
                aria-label={`Quitar uno de ${product.name}`}
                onClick={() => setQuantity(product.id, quantity - 1)}
                className="h-8 w-8 rounded-full text-lg font-bold text-brand-pink hover:bg-brand-pinkSoft"
              >
                −
              </button>
              <span className="text-sm font-extrabold text-brand-ink" aria-live="polite">
                {quantity} en el carrito
              </span>
              <button
                type="button"
                aria-label={`Sumar uno de ${product.name}`}
                onClick={add}
                disabled={quantity >= maxQuantity}
                className="h-8 w-8 rounded-full text-lg font-bold text-brand-pink hover:bg-brand-pinkSoft disabled:opacity-30"
              >
                +
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={add}
              className="flex h-11 items-center justify-center rounded-2xl bg-brand-pink text-sm font-extrabold text-white shadow-soft transition hover:bg-[#ea737d]"
            >
              {added ? "¡Agregado!" : product.buttonLabel.trim() || "Agregar al carrito"}
            </button>
          )}
          {isCustom ? null : (
            <Link
              href={productHref(product.id)}
              className="flex h-11 items-center justify-center rounded-2xl border-2 border-brand-pink bg-white text-sm font-extrabold text-[#E8727C] transition hover:bg-[#fff6f7]"
            >
              {product.linkLabel.trim() || "Ver producto →"}
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}

// Escalera "Optimizá tu compra" (propuesta de Nico): cada paso es un producto del admin con su número de paso.
// Se elige UN paso por pedido: con un paso en el carrito, los demás se bloquean hasta quitarlo. El pedido de prueba
// (solo primera compra) además va solo, sin otros productos.
export function WholesaleV2StepLadder({ steps }: { steps: V2StepProduct[] }) {
  const { items } = useHydratedWholesaleCart();
  const trialIds = new Set(steps.filter((step) => step.firstPurchaseOnly).map((step) => step.id));
  const stepInCart = steps.find((step) => items.some((item) => item.productId === step.id)) ?? null;
  const cartHasNonSteps = items.some((item) => !steps.some((step) => step.id === item.productId));
  const base = steps[0] ? perUnitPrice(steps[0]) : 0;
  const best = steps.reduce<V2StepProduct | null>((min, step) => (!min || perUnitPrice(step) < perUnitPrice(min) ? step : min), null);

  const blockedReason = (step: V2StepProduct) => {
    if (stepInCart && stepInCart.id !== step.id) {
      return `Ya elegiste el Paso ${stepInCart.stepNumber}. Es un paso por pedido: quitalo del carrito para cambiar.`;
    }
    if (trialIds.has(step.id) && cartHasNonSteps) {
      return "Este paso es para tu primera compra y va solo: vaciá el carrito para elegirlo.";
    }
    return null;
  };

  return (
    <div>
      <div className="-mx-5 overflow-x-auto px-5 pb-4 [scrollbar-width:thin] snap-x snap-mandatory scroll-px-5">
        <div className="flex gap-4">
          {steps.map((step) => (
            <StepCard
              key={step.id}
              product={step}
              basePerUnit={base}
              isBest={steps.length > 2 && best?.id === step.id}
              blockedReason={blockedReason(step)}
            />
          ))}
        </div>
      </div>
      {steps.length > 1 ? <p className="mt-1 text-center text-xs font-semibold text-brand-ink/45 md:hidden">Deslizá para ver todos los pasos →</p> : null}
      <p className="mt-4 text-center text-sm text-brand-ink/55">
        Precios con IVA incluido. Cada display trae {steps[0]?.unitsPerDisplay ?? 12} barritas. Elegí un paso por pedido. El porcentaje de ahorro se compara
        con el precio por barrita del Paso {steps[0]?.stepNumber ?? 1}.
      </p>
    </div>
  );
}
