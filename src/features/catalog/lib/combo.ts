// Combo minorista con regalo (ej. "3 displays + lanchera de regalo"): el cliente elige los sabores de cada display.
// Sin dependencias de servidor: lo usan la ficha, el carrito, el checkout, el admin y el pedido.
import { shortProductName } from "@/features/wholesale/bundles";

export type ComboConfig = {
  comboDisplays?: number | null;
  comboOptionProductIds?: unknown;
  comboAllowRepeat?: boolean | null;
  comboGiftLabel?: string | null;
};

export type ComboOption = { id: string; name: string; shortName: string };

// Un display elegido: productId y cuántos lleva el combo de ese sabor.
export type ComboComponent = { productId: string; name: string; quantity: number };

export function parseComboOptionIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0))];
}

export function isComboProduct(product: ComboConfig) {
  return Boolean(product.comboDisplays && product.comboDisplays > 0 && parseComboOptionIds(product.comboOptionProductIds).length > 0);
}

export function isWithinSaleWindow(product: { saleStartsAt?: Date | string | null; saleEndsAt?: Date | string | null }, now = new Date()) {
  const startsAt = product.saleStartsAt ? new Date(product.saleStartsAt) : null;
  const endsAt = product.saleEndsAt ? new Date(product.saleEndsAt) : null;
  if (startsAt && startsAt > now) return false;
  if (endsAt && endsAt <= now) return false;
  return true;
}

// Selección propuesta: un sabor distinto por display, en el orden de las opciones (con repetición, vuelve a empezar).
export function defaultComboSelection(product: ComboConfig, options: ComboOption[]) {
  const displays = product.comboDisplays ?? 0;
  if (options.length === 0 || displays <= 0) return [];
  if (!product.comboAllowRepeat && options.length < displays) return [];
  return Array.from({ length: displays }, (_, index) => options[index % options.length].id);
}

// Si no hay nada que elegir (sabores sin repetir y tantas opciones como displays), la selección es siempre la misma.
export function comboSelectionIsFixed(product: ComboConfig, options: ComboOption[]) {
  return !product.comboAllowRepeat && options.length === (product.comboDisplays ?? 0);
}

// Por qué la selección no sirve (o null si está bien).
export function comboSelectionError(product: ComboConfig, selection: string[] | undefined, availableOptionIds: string[]) {
  const displays = product.comboDisplays ?? 0;
  if (!selection || selection.length !== displays) return `Elegí el sabor de los ${displays} displays del combo.`;
  if (selection.some((id) => !availableOptionIds.includes(id))) return "Uno de los sabores elegidos ya no está disponible.";
  if (!product.comboAllowRepeat && new Set(selection).size !== selection.length) {
    return "En el combo cada display tiene que ser de un sabor distinto.";
  }
  return null;
}

// [Maní, Cacao, Maní] → [{ Maní, 2 }, { Cacao, 1 }], en el orden de las opciones.
export function comboComponents(selection: string[], options: { id: string; name: string }[]): ComboComponent[] {
  return options
    .map((option) => ({ productId: option.id, name: option.name, quantity: selection.filter((id) => id === option.id).length }))
    .filter((component) => component.quantity > 0);
}

// "1 Maní · 1 Cacao · 1 Banana"
export function describeComboSelection(selection: string[], options: { id: string; name: string }[]) {
  return comboComponents(selection, options)
    .map((component) => `${component.quantity} ${shortProductName(component.name)}`)
    .join(" · ");
}

export function toComboOptions(products: { id: string; name: string }[], ids: string[]): ComboOption[] {
  return ids.flatMap((id) => {
    const product = products.find((entry) => entry.id === id);
    return product ? [{ id: product.id, name: product.name, shortName: shortProductName(product.name) }] : [];
  });
}
