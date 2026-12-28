"use client";

import Link from "next/link";

import type { ProductAvailability } from "@/features/catalog/combo-stock";
import { comboSelectionError, comboSelectionIsFixed, defaultComboSelection, describeComboSelection, isComboProduct } from "@/features/catalog/lib/combo";

type CartComboProduct = ProductAvailability & {
  slug: string;
  manualSoldOut: boolean;
  maxPerOrder: number | null;
  comboDisplays: number | null;
  comboOptionProductIds: unknown;
  comboAllowRepeat: boolean;
  comboGiftLabel: string | null;
};

// Tope de la línea en el carrito: el máximo por pedido y lo que queda del cupo.
export function cartLineMaxQuantity(product: { maxPerOrder: number | null; stockRemaining: number | null }) {
  return Math.max(1, Math.min(99, product.maxPerOrder ?? 99, product.stockRemaining ?? 99));
}

// Sabores elegidos y regalo de un combo, o el aviso de que se agotó. Lo usan el carrito y el resumen del checkout.
export function CartComboDetails({ product, selection, compact = false }: { product: CartComboProduct; selection?: string[]; compact?: boolean }) {
  const textSize = compact ? "text-xs" : "text-xs md:text-sm";

  if (product.manualSoldOut) {
    return (
      <span className={`mt-1 block font-bold text-red-700 ${textSize}`}>
        {product.comboGiftLabel ? "Se agotó el cupo de esta promo." : "Sin stock."} Quitalo del carrito para seguir.
      </span>
    );
  }

  if (!isComboProduct(product)) return null;

  const options = product.comboOptions;
  const effective = selection?.length ? selection : comboSelectionIsFixed(product, options) ? defaultComboSelection(product, options) : [];
  const error = comboSelectionError(product, effective, options.map((option) => option.id));

  return (
    <span className={`mt-1 block ${textSize} text-brand-ink/70`}>
      {error ? (
        <Link href={`/productos/${product.slug}`} className="font-bold text-red-700 underline">
          Elegí los sabores del combo
        </Link>
      ) : (
        <span className="block">Sabores: {describeComboSelection(effective, options)}</span>
      )}
      {product.comboGiftLabel ? <span className="block font-bold text-emerald-700">🎁 {product.comboGiftLabel}</span> : null}
    </span>
  );
}
