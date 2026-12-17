// Envío por producto de la versión nueva mayorista: cada producto dice cuánto descuento de envío tiene según
// cuántas unidades de él lleva el pedido. Ej. bulto: 1 → 0% (a cargo), 2 → 50%, 3 → 100% (gratis).
// Sin dependencias: lo usan el admin, la página y (más adelante) el checkout.

export type ShippingTier = { fromUnits: number; discountPercentage: number };

export function parseShippingTiers(value: unknown): ShippingTier[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => ({
      fromUnits: Math.floor(Number((entry as ShippingTier | null)?.fromUnits)),
      discountPercentage: Math.floor(Number((entry as ShippingTier | null)?.discountPercentage)),
    }))
    .filter((tier) => tier.fromUnits >= 1 && tier.discountPercentage >= 0 && tier.discountPercentage <= 100)
    .sort((a, b) => a.fromUnits - b.fromUnits);
}

// Descuento de envío (0 a 100) para una cantidad de unidades del producto.
export function shippingDiscountFor(tiers: ShippingTier[], units: number) {
  return [...tiers].reverse().find((tier) => units >= tier.fromUnits)?.discountPercentage ?? 0;
}

function discountText(percentage: number) {
  if (percentage >= 100) return "envío gratis";
  if (percentage <= 0) return "envío a cargo";
  return `envío ${percentage}% off`;
}

// Líneas para la tarjeta: "+ envío", "Envío gratis a todo el país" o una línea por escalón.
export function describeShippingTiers(tiers: ShippingTier[], unitName: { one: string; many: string }) {
  const effective = tiers.filter((tier, index) => index === 0 || tier.discountPercentage !== tiers[index - 1]!.discountPercentage);
  if (effective.length === 0 || (effective.length === 1 && effective[0]!.discountPercentage === 0)) {
    return { kind: "paid" as const, lines: ["+ envío"] };
  }
  if (effective.length === 1 && effective[0]!.fromUnits <= 1) {
    const percentage = effective[0]!.discountPercentage;
    return {
      kind: percentage >= 100 ? ("free" as const) : ("discount" as const),
      lines: [percentage >= 100 ? "Envío gratis a todo el país" : `Envío con ${percentage}% de descuento`],
    };
  }
  // Escalones: si el primero no arranca en 1, la primera unidad va con envío a cargo.
  const steps = effective[0]!.fromUnits > 1 ? [{ fromUnits: 1, discountPercentage: 0 }, ...effective] : effective;
  return {
    kind: "tiers" as const,
    lines: steps.map((tier, index) => {
      const next = steps[index + 1];
      const label =
        next && next.fromUnits - tier.fromUnits > 1
          ? `${tier.fromUnits} a ${next.fromUnits - 1} ${unitName.many}`
          : `${tier.fromUnits}${next ? "" : "+"} ${tier.fromUnits === 1 && next ? unitName.one : unitName.many}`;
      return `${label}: ${discountText(tier.discountPercentage)}`;
    }),
  };
}
