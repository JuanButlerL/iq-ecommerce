"use client";

import Link from "next/link";
import { useState } from "react";

import { useHydratedWholesaleCart, useWholesaleCartStore } from "@/features/wholesale/cart-store";
import { trackWholesaleAddToCart } from "@/lib/integrations/wholesale-commerce-tracking";
import { cn } from "@/lib/utils/cn";
import { formatArs } from "@/lib/utils/currency";
import { proposedBoxSelection } from "@/features/wholesale/bundles";
import { describeShippingTiers, type ShippingTier } from "@/features/wholesale-v2/shipping-tiers";
import type { V2Product } from "@/features/wholesale-v2/components/product-cards";
import { WholesaleMediaCarousel } from "@/features/wholesale-v2/components/media-carousel";

export type BadgeMode = "ahorro" | "margen" | "ambos";

export type V2StepProduct = V2Product & {
  stepNumber: number;
  stepName: string;
  stepHeadline: string;
  firstPurchaseOnly: boolean;
  shippingTiers: ShippingTier[];
};

// La ficha (/mayoristas/productos/[id]) y el carrito (/mayoristas/carrito) son los mismos para toda la web mayorista.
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
  freeShippingFromArs,
  pvpPerBar,
  badgeMode,
  markupOverride,
}: {
  product: V2StepProduct;
  basePerUnit: number;
  isBest: boolean;
  blockedReason: string | null;
  freeShippingFromArs: number | null;
  pvpPerBar: number;
  badgeMode: BadgeMode;
  markupOverride?: number;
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
  // Sin envío propio cargado en el paso, vale el envío gratis general de la web mayorista (Admin > Envíos).
  const shipping =
    product.shippingTiers.length === 0 && freeShippingFromArs && product.priceArs >= freeShippingFromArs
      ? { kind: "free" as const, lines: ["Envío gratis a todo el país"] }
      : describeShippingTiers(product.shippingTiers, isBulto ? { one: "bulto", many: "bultos" } : { one: "unidad", many: "unidades" });
  const maxQuantity = product.maxPerOrder ?? Infinity;

  // Margen del comercio sobre el PVP sugerido (markup sobre el costo por barrita), o el % que Nico cargó para este paso.
  const hasOverride = markupOverride != null;
  const markup = hasOverride ? Math.round(markupOverride) : pvpPerBar > 0 && perUnit > 0 ? Math.round(((pvpPerBar - perUnit) / perUnit) * 100) : 0;
  const showSaving = badgeMode !== "margen" && saving > 0;
  const showMarkup = badgeMode !== "ahorro" && markup > 0;

  const add = () => {
    if (quantity >= maxQuantity) return;
    if (isCustom) {
      // Bulto propuesto (los sabores repartidos parejo): se suma así y en la ficha se puede cambiar.
      useWholesaleCartStore.getState().addItem({ productId: product.id, quantity: 1, selection: proposedBoxSelection(product) });
    } else {
      setQuantity(product.id, quantity + 1);
    }
    trackWholesaleAddToCart({ productId: product.id, productName: product.name, priceArs: product.priceArs, quantity: 1 });
    setAdded(true);
    window.setTimeout(() => setAdded(false), 1200);
  };

  const firstPurchase = product.firstPurchaseOnly;
  const unitsLabel = isBulto && product.displays === 10 ? `Bulto de 10 displays · ${units.toLocaleString("es-AR")} barritas` : `${product.displays} display${product.displays === 1 ? "" : "s"} · ${units.toLocaleString("es-AR")} barritas`;

  return (
    // Cada tarjeta usa las 10 filas de la grilla de la escalera (subgrid): foto, paso, título, composición, displays,
    // etiqueta, precio, total, envío y botones quedan a la misma altura en todos los pasos aunque los textos midan distinto.
    <article
      className={cn(
        "row-span-10 grid snap-start grid-rows-subgrid overflow-hidden rounded-[28px] border-[0.8px]",
        product.highlighted ? "border-[rgba(244,137,145,0.6)] bg-[#FFF3F4]" : "border-[rgba(244,137,145,0.45)] bg-white",
      )}
    >
      <WholesaleMediaCarousel
        imageUrl={product.imageUrl}
        imageAlt={product.imageAlt || product.name}
        media={product.media}
        imageFit={product.imageFit}
        href={productHref(product.id)}
        className="aspect-[16/10] sm:aspect-[4/3]"
      >
        {product.highlighted && !product.soldOut ? (
          <span className="pointer-events-none absolute left-3.5 top-3.5 z-10 rounded-full bg-brand-pink px-3.5 py-2 text-[11px] font-extrabold uppercase tracking-[0.16em] text-white">
            Más elegido
          </span>
        ) : null}
      </WholesaleMediaCarousel>
      <p className="px-4 pt-3.5 text-xs font-extrabold uppercase tracking-[0.2em] text-[#E06A74] sm:px-[18px] sm:pt-[18px]">
        Paso {product.stepNumber}
        {product.stepName ? ` · ${product.stepName}` : ""}
      </p>
      <h3 className="px-4 pt-1.5 font-display text-[20px] font-normal leading-[1.2] text-brand-ink sm:px-[18px] sm:pt-2 sm:text-[22px]">{product.stepHeadline || product.name}</h3>
      <p className="whitespace-pre-line px-4 pt-1.5 text-[13px] font-bold leading-snug text-brand-ink sm:px-[18px] sm:pt-2 sm:text-sm">{product.subtitle}</p>
      <p className="px-4 pt-1 text-[13px] leading-snug text-brand-ink/80 sm:px-[18px] sm:text-sm">{unitsLabel}</p>
      <div className="flex flex-wrap items-end gap-1.5 px-4 pt-3 sm:px-[18px] sm:pt-4">
        {firstPurchase || showSaving || showMarkup ? (
          <>
            {firstPurchase ? <span className="rounded-full bg-[#FFF6F7] px-2.5 py-1 text-xs font-extrabold text-brand-ink/75">Pedido de prueba</span> : null}
            {!firstPurchase && showSaving ? (
              <span className={cn("rounded-full px-2.5 py-1 text-xs font-extrabold", isBest ? "bg-brand-ink text-white" : "bg-[#FFE3E6] text-[#B8414D]")}>
                {isBest ? `${saving}% menos · mejor precio` : `${saving}% menos por barrita`}
              </span>
            ) : null}
            {showMarkup ? (
              <span className="rounded-full bg-[#E7F6EE] px-2.5 py-1 text-xs font-extrabold text-[#1F7A55]">
                Ganás {markup}%{!hasOverride && pvpPerBar > 0 ? ` · PVP ${formatUnitPrice(pvpPerBar)}` : ""}
              </span>
            ) : null}
          </>
        ) : (
          // Sin etiqueta, igual ocupa su lugar para que el precio quede a la misma altura que en los otros pasos.
          <span aria-hidden="true" className="py-1 text-xs">
            &nbsp;
          </span>
        )}
      </div>
      <p className="flex items-baseline gap-1.5 px-4 pt-2 sm:px-[18px]">
        <span className="font-display text-[30px] leading-none text-brand-ink tabular-nums sm:text-[34px]">{formatUnitPrice(perUnit)}</span>
        <span className="text-[13px] font-bold text-brand-ink/70">por barrita</span>
      </p>
      <p className="px-4 pt-1 text-xs font-semibold tracking-[0.06em] text-brand-ink/55 tabular-nums sm:px-[18px] sm:pt-1.5">
        {formatArs(product.priceArs)} {isBulto && product.displays === 10 ? "por bulto" : "total"}
      </p>
      {/* Envío: una línea corta con ícono, sin caja; los escalones van como lista chica. */}
      <div className="flex flex-col justify-start gap-1 px-4 pt-2.5 text-[12.5px] leading-snug sm:px-[18px] sm:pt-3">
        {shipping.kind === "paid" ? (
          <span className="inline-flex items-center gap-1.5 text-brand-ink/55">
            <TruckIcon />
            Envío según tu código postal
          </span>
        ) : shipping.kind === "tiers" ? (
          <>
            <span className="inline-flex items-center gap-1.5 font-bold text-brand-ink/70">
              <TruckIcon />
              Envío
            </span>
            {shipping.lines.map((line) => {
              const [head, ...rest] = line.split(": ");
              const free = /gratis/i.test(line);
              return (
                <span key={line} className="pl-[22px] text-brand-ink/60">
                  {head}: <b className={free ? "text-[#1F7A55]" : "text-brand-ink"}>{rest.join(": ")}</b>
                </span>
              );
            })}
          </>
        ) : (
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[#E7F6EE] px-2.5 py-1 font-extrabold text-[#1F7A55]">
            <TruckIcon />
            {shipping.lines[0]}
          </span>
        )}
      </div>
      {/* Botones uno al lado del otro: la tarjeta queda más baja y entra entera en el celular. */}
      <div className="grid grid-cols-2 gap-2 px-4 pb-4 pt-3 sm:px-[18px] sm:pb-5">
        {product.soldOut ? (
          <p className="col-span-2 flex min-h-11 items-center justify-center rounded-[14px] bg-brand-ink/5 text-sm font-extrabold text-brand-ink/50">Volvé pronto</p>
        ) : blockedReason && quantity === 0 ? (
          <p className="col-span-2 flex min-h-11 items-center justify-center rounded-[14px] bg-brand-ink/5 px-3 py-2 text-center text-xs font-bold leading-4 text-brand-ink/55">
            {blockedReason}
          </p>
        ) : quantity > 0 && !isCustom ? (
          <div className="flex min-h-11 items-center justify-between rounded-[14px] border-[0.8px] border-brand-pink bg-white px-1">
            <button
              type="button"
              aria-label={`Quitar uno de ${product.name}`}
              onClick={() => setQuantity(product.id, quantity - 1)}
              className="h-8 w-8 rounded-full text-lg font-bold text-brand-pink hover:bg-brand-pinkSoft"
            >
              −
            </button>
            <span className="text-sm font-extrabold text-brand-ink tabular-nums" aria-live="polite" aria-label={`${quantity} en el carrito`}>
              {quantity}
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
            className="flex min-h-11 items-center justify-center rounded-[14px] bg-brand-pink px-2 text-[13px] font-extrabold leading-tight text-white transition hover:bg-[#ea737d]"
          >
            {added ? "¡Agregado!" : isCustom && quantity > 0 ? `Sumar otro (${quantity})` : product.buttonLabel.trim() || "Agregar"}
          </button>
        )}
        {product.soldOut || (blockedReason && quantity === 0) ? null : (
          <Link
            href={productHref(product.id)}
            className="flex min-h-11 items-center justify-center rounded-[14px] border-[0.8px] border-brand-pink px-2 text-center text-[13px] font-extrabold leading-tight text-[#E06A74] transition hover:bg-[#fff6f7]"
          >
            {product.linkLabel.trim() || (isCustom ? "Elegir sabores" : "Ver producto")}
          </Link>
        )}
      </div>
    </article>
  );
}

function TruckIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h11v10H3zM14 10h4l3 3v3h-7" />
      <circle cx="7" cy="17.5" r="1.8" />
      <circle cx="17" cy="17.5" r="1.8" />
    </svg>
  );
}

// Escalera "Optimizá tu compra" (propuesta de Nico): cada paso es un producto del admin con su número de paso.
// Se elige UN paso por pedido: con un paso en el carrito, los demás se bloquean hasta quitarlo. El pedido de prueba
// (solo primera compra) además va solo, sin otros productos.
export function WholesaleV2StepLadder({
  steps,
  freeShippingFromArs = null,
  pvpPerBar = 0,
  badgeMode = "ahorro",
  markupByProduct = {},
}: {
  steps: V2StepProduct[];
  freeShippingFromArs?: number | null;
  pvpPerBar?: number;
  badgeMode?: BadgeMode;
  markupByProduct?: Record<string, number>;
}) {
  const { items } = useHydratedWholesaleCart();
  const trialIds = new Set(steps.filter((step) => step.goesAlone || step.firstPurchaseOnly).map((step) => step.id));
  const stepInCart = steps.find((step) => items.some((item) => item.productId === step.id)) ?? null;
  const cartHasNonSteps = items.some((item) => !steps.some((step) => step.id === item.productId));
  const base = steps[0] ? perUnitPrice(steps[0]) : 0;
  const best = steps.reduce<V2StepProduct | null>((min, step) => (!min || perUnitPrice(step) < perUnitPrice(min) ? step : min), null);

  const blockedReason = (step: V2StepProduct) => {
    if (stepInCart && stepInCart.id !== step.id) {
      return `Ya elegiste el Paso ${stepInCart.stepNumber}. Es un paso por pedido: quitalo del carrito para cambiar.`;
    }
    if (trialIds.has(step.id) && cartHasNonSteps) {
      return `El Paso ${step.stepNumber} va solo en el pedido: vaciá el carrito para elegirlo.`;
    }
    return null;
  };

  return (
    <div>
      {/* Como el diseño de Nico: todos los pasos en una fila; si no entran, scroll lateral. */}
      <div className="-mx-5 snap-x snap-mandatory scroll-px-5 overflow-x-auto px-5 pb-2 pt-4 [scrollbar-width:thin]">
        <div
          className="grid gap-x-4 gap-y-0"
          style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(min(74vw, 270px), 1fr))`, gridTemplateRows: "repeat(10, auto)" }}
        >
          {steps.map((step) => (
            <StepCard
              key={step.id}
              product={step}
              basePerUnit={base}
              isBest={steps.length > 2 && best?.id === step.id}
              blockedReason={blockedReason(step)}
              freeShippingFromArs={freeShippingFromArs}
              pvpPerBar={pvpPerBar}
              badgeMode={badgeMode}
              markupOverride={markupByProduct[step.id]}
            />
          ))}
        </div>
      </div>
      {steps.length > 1 ? <p className="mt-1 text-center text-xs font-semibold text-brand-ink/45 md:hidden">Deslizá para ver todos los pasos →</p> : null}
      <p className="mt-4 text-center text-xs leading-normal text-brand-ink/60">
        Precios con IVA incluido. Cada display trae {steps[0]?.unitsPerDisplay ?? 12} barritas. Elegí un paso por pedido.
        {badgeMode !== "margen" ? ` El porcentaje de ahorro se compara con el precio por barrita del Paso ${steps[0]?.stepNumber ?? 1}.` : ""}
        {badgeMode !== "ahorro" && pvpPerBar > 0 ? ` "Ganás" es tu margen sobre el costo vendiendo cada barrita a ${formatUnitPrice(pvpPerBar)} (PVP sugerido).` : badgeMode !== "ahorro" && Object.keys(markupByProduct).length > 0 ? ` "Ganás" es tu margen sobre el costo.` : ""}
      </p>
    </div>
  );
}
