"use client";

import Link from "next/link";
import { Minus, Plus } from "lucide-react";
import { useState } from "react";

import { resolveWholesaleTexts, type WholesaleSaleProduct } from "@/features/wholesale/bundles";
import { useHydratedWholesaleCart, useWholesaleCartStore } from "@/features/wholesale/cart-store";
import { getWholesaleProductTheme, type WholesaleProductTheme } from "@/features/wholesale/product-theme";
import { trackWholesaleAddToCart } from "@/lib/integrations/wholesale-commerce-tracking";
import { formatArs } from "@/lib/utils/currency";

export type V2Product = WholesaleSaleProduct & { theme: WholesaleProductTheme | null };

// La ficha (/mayoristas/productos/[id]) y el carrito (/mayoristas/carrito) son los mismos para toda la web mayorista.
const productHref = (id: string) => `/mayoristas/productos/${id}`;

// Los colores de sabor claros (amarillo, celeste) no se leen como texto: se oscurecen, como en el diseño.
const TAG_COLOR: Record<string, string> = { "#ffd35c": "#B98800", "#7bd8f7": "#2A9FCB" };

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function AddToCart({ product, trialIds }: { product: V2Product; trialIds: string[] }) {
  const { items } = useHydratedWholesaleCart();
  // Con el pedido de prueba en el carrito no se suma nada más: va solo.
  const blocked = items.some((item) => trialIds.includes(item.productId));
  const setQuantity = useWholesaleCartStore((state) => state.setQuantity);
  const quantity = items.find((item) => item.key === product.id)?.quantity ?? 0;
  const [added, setAdded] = useState(false);

  const addOne = () => {
    setQuantity(product.id, quantity + 1);
    trackWholesaleAddToCart({ productId: product.id, productName: product.name, priceArs: product.priceArs, quantity: 1 });
  };

  if (quantity === 0 && blocked) {
    return (
      <p className="flex min-h-12 items-center justify-center rounded-2xl bg-brand-ink/5 px-3 py-2 text-center text-xs font-bold text-brand-ink/55">
        Ya tenés el pedido de prueba en el carrito: va solo.
      </p>
    );
  }

  if (quantity === 0) {
    return (
      <button
        type="button"
        onClick={() => {
          addOne();
          setAdded(true);
          window.setTimeout(() => setAdded(false), 1200);
        }}
        className="flex h-12 w-full items-center justify-center rounded-2xl bg-brand-pink text-sm font-extrabold text-white shadow-soft transition hover:bg-[#ea737d]"
      >
        {added ? "¡Agregado!" : product.buttonLabel.trim() || "Agregar al carrito"}
      </button>
    );
  }

  return (
    <div className="flex h-12 items-center justify-between rounded-2xl border-2 border-brand-pink bg-white px-2">
      <button
        type="button"
        aria-label={`Quitar uno de ${product.name}`}
        onClick={() => setQuantity(product.id, quantity - 1)}
        className="flex h-9 w-9 items-center justify-center rounded-full text-brand-pink transition hover:bg-brand-pinkSoft"
      >
        <Minus className="h-4 w-4" aria-hidden="true" />
      </button>
      <span className="text-sm font-extrabold tabular-nums text-brand-ink" aria-live="polite">
        {quantity} en el carrito
      </span>
      <button
        type="button"
        aria-label={`Sumar uno de ${product.name}`}
        onClick={addOne}
        className="flex h-9 w-9 items-center justify-center rounded-full text-brand-pink transition hover:bg-brand-pinkSoft"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

function ProductCard({ product, bultoDisplays, trialIds }: { product: V2Product; bultoDisplays: number; trialIds: string[] }) {
  const theme = product.theme ?? getWholesaleProductTheme(product.name);
  const texts = resolveWholesaleTexts(product);
  const displays = Math.max(1, product.displays);
  const units = displays * Math.max(1, product.unitsPerDisplay);
  const bultos = displays / bultoDisplays;
  const isBultoMultiple = Number.isInteger(bultos) && bultos >= 1;
  const unitTag = isBultoMultiple
    ? `${plural(bultos, "bulto", "bultos")} · ${displays} displays`
    : plural(displays, "display", "displays");
  const perDisplay = Math.round(product.priceArs / displays);
  const perUnit = Math.round(product.priceArs / units);
  const href = productHref(product.id);

  return (
    <article
      className="flex min-w-0 flex-col overflow-hidden rounded-[1.75rem] border-2"
      style={{ backgroundColor: theme.surface, borderColor: `${theme.accent}55`, color: theme.text }}
    >
      <Link href={href} className="relative block h-52 overflow-hidden bg-white">
        {product.highlighted && !product.soldOut ? (
          <span className="absolute left-3.5 top-3.5 z-10 rounded-full bg-brand-pink px-3.5 py-1.5 text-[12px] font-extrabold uppercase tracking-[0.12em] text-white">
            Más elegido
          </span>
        ) : null}
        {product.soldOut ? (
          <span className="absolute left-3.5 top-3.5 z-10 rounded-full bg-brand-ink px-3.5 py-1.5 text-[12px] font-extrabold uppercase tracking-[0.12em] text-white">
            Sin stock
          </span>
        ) : null}
        {product.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- la foto sale del admin mayorista, igual que en /mayoristas.
          <img src={product.imageUrl} alt={product.imageAlt || product.name} className="h-full w-full object-cover" loading="lazy" />
        ) : null}
      </Link>
      <div className="flex flex-1 flex-col gap-1 px-6 pb-6 pt-5">
        <p className="text-xs font-extrabold uppercase tracking-[0.18em]" style={{ color: TAG_COLOR[theme.accent.toLowerCase()] ?? theme.accent }}>
          {product.kind === "CUSTOM" ? `Armá tu caja · ${displays} displays` : unitTag}
        </p>
        <Link href={href}>
          <h3 className="font-display text-[26px] leading-tight">{product.name}</h3>
        </Link>
        {texts.subtitle ? <p className="min-h-[3rem] whitespace-pre-line text-[15px] font-semibold leading-6">{texts.subtitle}</p> : null}
        {product.description ? <p className="whitespace-pre-line text-sm leading-6 text-brand-ink/70">{product.description}</p> : null}
        <p className="text-sm text-brand-ink/60">
          1 display = {product.unitsPerDisplay} barritas
          {isBultoMultiple && bultos === 1 ? ` · 1 bulto = ${units} barritas` : ` · ${units.toLocaleString("es-AR")} barritas en total`}
        </p>
        <p className="mt-1 text-[13.5px] font-bold">Compra mínima: {isBultoMultiple ? plural(bultos, "bulto", "bultos") : plural(displays, "display", "displays")}</p>
        <div className="flex-1" />
        <p className="mt-3 text-2xl font-extrabold tabular-nums">{formatArs(product.priceArs)}</p>
        <p className="min-h-[2.25rem] text-[11.5px] font-semibold uppercase tracking-[0.08em] text-brand-ink/50">
          {isBultoMultiple && bultos > 1 ? `${formatArs(Math.round(product.priceArs / bultos))} por bulto · ` : ""}
          {displays > 1 ? `${formatArs(perDisplay)} por display · ` : ""}
          {formatArs(perUnit)} por barrita
        </p>
        <div className="mt-2 grid gap-2.5">
          {product.soldOut ? (
            <p className="flex h-12 items-center justify-center rounded-2xl bg-brand-ink/5 text-sm font-extrabold text-brand-ink/50">Volvé pronto</p>
          ) : product.kind === "CUSTOM" ? (
            <Link
              href={href}
              className="flex h-12 items-center justify-center rounded-2xl bg-brand-pink text-sm font-extrabold text-white shadow-soft transition hover:bg-[#ea737d]"
            >
              {texts.buttonLabel}
            </Link>
          ) : (
            <AddToCart product={product} trialIds={trialIds} />
          )}
          {product.kind === "CUSTOM" ? null : (
            <Link
              href={href}
              className="flex h-12 items-center justify-center rounded-2xl border-2 border-brand-pink bg-white text-sm font-extrabold text-[#E8727C] transition hover:bg-[#fff6f7]"
            >
              {texts.linkLabel}
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}

export function WholesaleV2ProductCards({
  products,
  bultoDisplays,
  trialIds = [],
}: {
  products: V2Product[];
  bultoDisplays: number;
  trialIds?: string[];
}) {
  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {products.map((product) => (
        <ProductCard key={product.id} product={product} bultoDisplays={bultoDisplays} trialIds={trialIds} />
      ))}
    </div>
  );
}
