"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { announceCartItemAdded } from "@/features/cart/cart-feedback-event";
import { useCartStore } from "@/features/cart/store";
import { QuantitySelector } from "@/features/catalog/components/quantity-selector";
import {
  comboSelectionError,
  comboSelectionIsFixed,
  defaultComboSelection,
  describeComboSelection,
  type ComboOption,
} from "@/features/catalog/lib/combo";
import { trackAddToCart } from "@/lib/integrations/commerce-tracking";

type ComboPurchasePanelProps = {
  productId: string;
  productName: string;
  priceArs: number;
  comboDisplays: number;
  comboAllowRepeat: boolean;
  comboGiftLabel: string | null;
  options: ComboOption[];
  maxPerOrder: number | null;
  stockRemaining: number | null;
  soldOut: boolean;
};

// Ficha del combo con regalo: el cliente elige el sabor de cada display y lo suma al carrito como una sola línea.
export function ComboPurchasePanel({
  productId,
  productName,
  priceArs,
  comboDisplays,
  comboAllowRepeat,
  comboGiftLabel,
  options,
  maxPerOrder,
  stockRemaining,
  soldOut,
}: ComboPurchasePanelProps) {
  const config = { comboDisplays, comboAllowRepeat };
  const cartLine = useCartStore((state) => state.items.find((item) => item.productId === productId));
  const addItem = useCartStore((state) => state.addItem);
  const [selection, setSelection] = useState<string[]>(() =>
    cartLine?.selection?.length === comboDisplays ? cartLine.selection : defaultComboSelection(config, options),
  );
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const fixed = comboSelectionIsFixed(config, options);
  const error = comboSelectionError(config, selection, options.map((option) => option.id));
  const maxQuantity = Math.max(1, Math.min(maxPerOrder ?? 99, stockRemaining ?? 99));
  const giftLabel = comboGiftLabel?.trim();
  const summary = useMemo(() => describeComboSelection(selection, options), [selection, options]);

  function choose(slot: number, optionId: string) {
    setSelection((current) => {
      const next = [...current];
      // Sin repetir: si el sabor ya estaba en otro display, se intercambian.
      const previousSlot = comboAllowRepeat ? -1 : next.indexOf(optionId);
      if (previousSlot >= 0 && previousSlot !== slot) next[previousSlot] = next[slot];
      next[slot] = optionId;
      return next;
    });
  }

  return (
    <div className="space-y-4">
      {giftLabel ? (
        <div className="rounded-[2rem] border-2 border-dashed border-brand-pink/40 bg-brand-pink/5 p-5">
          <p className="text-lg font-extrabold text-brand-ink">🎁 {giftLabel}</p>
          <p className="mt-1 text-sm leading-6 text-brand-ink/70">
            {soldOut
              ? "Ya se entregaron todas. ¡Gracias por acompañarnos!"
              : stockRemaining != null
                ? `Unidades limitadas: ${stockRemaining === 1 ? "queda 1" : `quedan ${stockRemaining}`}. Va en la misma caja que tus displays.`
                : "Va en la misma caja que tus displays."}
          </p>
        </div>
      ) : null}

      {!soldOut ? (
        <div className="rounded-[2rem] bg-white p-5 shadow-card">
          <p className="mb-4 text-sm font-bold uppercase tracking-[0.16em] text-brand-ink/50">
            {fixed ? "Incluye" : "Elegí tus sabores"}
          </p>
          {fixed ? (
            <p className="text-base font-bold text-brand-ink">{summary}</p>
          ) : (
            <div className="space-y-3">
              {Array.from({ length: comboDisplays }, (_, slot) => (
                <div key={slot} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <span className="w-24 shrink-0 text-sm font-extrabold text-brand-ink/70">Display {slot + 1}</span>
                  <div className="flex flex-wrap gap-2">
                    {options.map((option) => {
                      const selected = selection[slot] === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => choose(slot, option.id)}
                          className={`rounded-full border px-4 py-2 text-sm font-extrabold transition ${
                            selected
                              ? "border-brand-pink bg-brand-pink text-white"
                              : "border-brand-ink/15 bg-white text-brand-ink hover:border-brand-pink/50"
                          }`}
                        >
                          {option.shortName}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              {!comboAllowRepeat ? (
                <p className="text-xs text-brand-ink/55">Cada display es de un sabor distinto.</p>
              ) : null}
            </div>
          )}
          {maxQuantity > 1 ? (
            <div className="mt-5">
              <p className="mb-3 text-sm font-bold uppercase tracking-[0.16em] text-brand-ink/50">Cantidad</p>
              <QuantitySelector value={quantity} onChange={setQuantity} max={maxQuantity} />
            </div>
          ) : maxPerOrder === 1 ? (
            <p className="mt-4 text-xs text-brand-ink/55">Un combo por pedido.</p>
          ) : null}
        </div>
      ) : null}

      {soldOut ? (
        <div className="space-y-3">
          <Button className="w-full" disabled>
            Agotado
          </Button>
          <Link href="/productos" className="block text-center text-sm font-bold text-brand-pink underline">
            Ver los displays sueltos
          </Link>
        </div>
      ) : (
        <>
          {error ? <p className="text-sm font-bold text-red-700">{error}</p> : null}
          <Button
            className="w-full"
            disabled={Boolean(error)}
            onClick={() => {
              addItem(productId, quantity, selection);
              announceCartItemAdded({ productName, quantity });
              trackAddToCart({ productId, productName, priceArs, quantity });
              setAdded(true);
              window.setTimeout(() => setAdded(false), 1200);
            }}
          >
            {added ? "Agregado al carrito" : cartLine ? "Actualizar combo en el carrito" : "Agregar al carrito"}
          </Button>
        </>
      )}
    </div>
  );
}
