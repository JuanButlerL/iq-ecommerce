// Escalones de precio de /mayoristas-v2, calculados con los productos y precios cargados en el admin mayorista.
// No hay precios escritos a mano: el escalón "mayorista" sale del bulto más elegido (o del más chico) y el
// escalón "distribuidor" del bulto más grande con mejor precio por display (hoy, el Combo Distribuidor de 100).
// Sin dependencias: lo usan la página (servidor) y la calculadora (navegador).

export type TierProduct = {
  id: string;
  name: string;
  kind: "FIXED" | "CUSTOM";
  priceArs: number;
  displays: number;
  unitsPerDisplay: number;
  highlighted: boolean;
  soldOut: boolean;
};

export type WholesaleTier = {
  key: "mayorista" | "distribuidor";
  label: string;
  minBultos: number;
  perBultoArs: number;
  perDisplayArs: number;
  perUnitArs: number;
  // Producto con el que se compra este escalón en la web.
  productId: string;
  productName: string;
};

export type WholesaleTiers = {
  bultoDisplays: number;
  unitsPerDisplay: number;
  tiers: WholesaleTier[];
};

function perDisplay(product: TierProduct) {
  return product.priceArs / Math.max(1, product.displays);
}

export function buildWholesaleTiers(products: TierProduct[], minDisplays: number): WholesaleTiers | null {
  const bultos = products.filter((product) => product.kind === "FIXED" && product.displays > 1 && !product.soldOut);
  if (bultos.length === 0) return null;

  const base =
    bultos.find((product) => product.highlighted) ??
    [...bultos].sort((a, b) => a.displays - b.displays || perDisplay(b) - perDisplay(a))[0]!;
  const bultoDisplays = Math.max(1, base.displays || minDisplays);
  const unitsPerDisplay = Math.max(1, base.unitsPerDisplay);

  const tier = (key: WholesaleTier["key"], label: string, product: TierProduct, minBultos: number): WholesaleTier => {
    const perDisplayArs = perDisplay(product);
    return {
      key,
      label,
      minBultos,
      perBultoArs: Math.round(perDisplayArs * bultoDisplays),
      perDisplayArs: Math.round(perDisplayArs),
      perUnitArs: Math.round(perDisplayArs / unitsPerDisplay),
      productId: product.id,
      productName: product.name,
    };
  };

  const tiers: WholesaleTier[] = [tier("mayorista", "Mayorista", base, 1)];

  // El distribuidor es el bulto más grande que sea al menos 3 veces el bulto base y tenga mejor precio por display.
  const distributor = bultos
    .filter((product) => product.displays >= bultoDisplays * 3 && perDisplay(product) < perDisplay(base))
    .sort((a, b) => b.displays - a.displays)[0];
  if (distributor) {
    tiers.push(tier("distribuidor", "Distribuidor", distributor, Math.ceil(distributor.displays / bultoDisplays)));
  }

  return { bultoDisplays, unitsPerDisplay, tiers };
}

// El escalón que corresponde a una cantidad de bultos.
export function tierForBultos(tiers: WholesaleTier[], bultos: number) {
  return [...tiers].reverse().find((tier) => bultos >= tier.minBultos) ?? tiers[0]!;
}
