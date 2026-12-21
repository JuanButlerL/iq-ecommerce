// Bultos mayoristas: un producto mayorista siempre se compone de displays de la tienda (banana, cacao, maní, mix…).
// Sin dependencias: lo usan el admin, la página, el carrito, el servidor y la sincronización con la planilla.

export type WholesaleKind = "FIXED" | "CUSTOM";

// Un display base dentro de una unidad del producto mayorista.
export type WholesaleComponent = { productId: string; name: string; quantity: number };

// Tope de seguridad para un producto armado (combo o caja). Un pedido de 130 displays tiene que poder cargarse:
// logística ya lo parte en bultos de 100 + una caja con el resto. Coincide con el máximo de cantidad del pedido.
export const WHOLESALE_MAX_BOX_DISPLAYS = 1000;

// El Paso 1 de la escalera (número de paso 1, o un nombre que empieza con "Paso 1") y el pedido de prueba van de a una
// unidad por pedido: llevar dos "pruebas" no tiene sentido. Lo usan las tarjetas, el carrito y el servidor.
export function wholesaleMaxPerOrder(product: { name: string; stepNumber?: number | null; firstPurchaseOnly?: boolean }) {
  if (product.firstPurchaseOnly) return 1;
  return wholesaleStepNumber(product) === 1 ? 1 : undefined;
}

// Número de paso de la escalera: el cargado en el admin o, si no, el del nombre ("Paso 3 · Optimizá" → 3).
export function wholesaleStepNumber(product: { name: string; stepNumber?: number | null }) {
  if (product.stepNumber != null) return product.stepNumber;
  const fromName = /^\s*paso\s*(\d{1,2})\b/i.exec(product.name);
  return fromName ? Number(fromName[1]) : null;
}

// El Paso 1 (y el pedido de prueba) va solo en el pedido: sin otros pasos ni otros productos.
export function wholesaleGoesAlone(product: { name: string; stepNumber?: number | null; firstPurchaseOnly?: boolean }) {
  return Boolean(product.firstPurchaseOnly) || wholesaleStepNumber(product) === 1;
}

// Reglas del carrito que necesitan los botones de agregar: qué productos son pasos y cuáles van solos.
export type WholesaleCartRules = { steps: Record<string, number>; alone: string[] };

// Bulto propuesto de una caja a elección, para sumarlo de un toque y que el cliente lo cambie si quiere: los sabores
// repartidos parejo y el Mix con lo que sobra (10 displays con Mix, Maní, Cacao y Banana → 1 Mix + 3 + 3 + 3, como
// arma Nico sus bultos). Sin Mix, el resto va a los primeros sabores.
export function proposedBoxSelection(product: { components: WholesaleComponent[]; boxDisplays: number }) {
  const count = product.components.length;
  if (count === 0) return [];
  const mixIndex = count > 1 ? product.components.findIndex((component) => /\bmix\b/i.test(component.name)) : -1;
  if (mixIndex >= 0) {
    const each = Math.floor(product.boxDisplays / (count - 1));
    const rest = product.boxDisplays - each * (count - 1);
    // Si no sobra nada, el Mix lleva uno y se le saca al primer sabor, así el bulto propuesto lo incluye.
    const mix = rest > 0 ? rest : each > 1 ? 1 : 0;
    let firstOther = true;
    return product.components.map((component, index) => {
      if (index === mixIndex) return { productId: component.productId, quantity: mix };
      const quantity = each - (rest === 0 && mix === 1 && firstOther ? 1 : 0);
      firstOther = false;
      return { productId: component.productId, quantity };
    });
  }
  return product.components.map((component, index) => ({
    productId: component.productId,
    quantity: Math.floor(product.boxDisplays / count) + (index < product.boxDisplays % count ? 1 : 0),
  }));
}

export function buildWholesaleCartRules(products: { id: string; name: string; stepNumber?: number | null; firstPurchaseOnly?: boolean }[]): WholesaleCartRules {
  const steps: Record<string, number> = {};
  const alone: string[] = [];
  for (const product of products) {
    const step = wholesaleStepNumber(product);
    if (step != null) steps[product.id] = step;
    if (wholesaleGoesAlone(product)) alone.push(product.id);
  }
  return { steps, alone };
}

// Por qué no se puede sumar este producto con lo que ya hay en el carrito (o null si se puede).
export function wholesaleAddBlockReason(productId: string, rules: WholesaleCartRules, cartProductIds: string[]) {
  const others = cartProductIds.filter((id) => id !== productId);
  if (others.length === 0) return null;
  const aloneInCart = others.find((id) => rules.alone.includes(id));
  if (aloneInCart) {
    const step = rules.steps[aloneInCart];
    return `${step != null ? `El Paso ${step}` : "El pedido de prueba"} va solo en el pedido: quitalo del carrito para sumar otra cosa.`;
  }
  if (rules.alone.includes(productId)) {
    const step = rules.steps[productId];
    return `${step != null ? `El Paso ${step}` : "Este pedido de prueba"} va solo: vaciá el carrito para elegirlo.`;
  }
  if (rules.steps[productId] != null) {
    const otherStep = others.find((id) => rules.steps[id] != null);
    if (otherStep) return `Ya elegiste el Paso ${rules.steps[otherStep]}. Es un paso por pedido: quitalo del carrito para cambiar.`;
  }
  return null;
}

// "Caja Barritas Cacao x 12 unidades" → "Cacao". Para mostrar composiciones cortas y claras.
export function shortProductName(name: string) {
  const short = name
    .replace(/^\s*(caja|display|pack)\s+(de\s+)?(barritas?\s+)?/i, "")
    .replace(/\s*x\s*\d+\s*(unidades|unid\.?|u\.?)?\s*$/i, "")
    .trim();
  return short || name.trim();
}

export function countComponentDisplays(components: Pick<WholesaleComponent, "quantity">[]) {
  return components.reduce((sum, component) => sum + Math.max(0, component.quantity), 0);
}

// Displays que trae una unidad de venta: la suma de la composición fija o el tamaño de la caja a elección.
export function displaysPerUnit(product: { kind: WholesaleKind; boxDisplays: number; components: Pick<WholesaleComponent, "quantity">[] }) {
  return product.kind === "CUSTOM" ? product.boxDisplays : countComponentDisplays(product.components);
}

// "3 Banana · 3 Cacao · 3 Maní · 1 Mix"
export function describeComposition(components: Pick<WholesaleComponent, "name" | "quantity">[]) {
  return components
    .filter((component) => component.quantity > 0)
    .map((component) => `${component.quantity} ${shortProductName(component.name)}`)
    .join(" · ");
}

// Cómo se llama la unidad de venta en la página: un display suelto o un bulto/caja con N displays.
export function saleUnitLabel(product: { kind: WholesaleKind; boxDisplays: number; components: Pick<WholesaleComponent, "quantity">[] }) {
  const displays = displaysPerUnit(product);
  if (product.kind === "CUSTOM") return `Armá tu caja · ${displays} displays`;
  if (displays === 0) return "Sin composición";
  return displays === 1 ? "Display" : `Bulto · ${displays} displays`;
}

// Textos que se pueden pisar desde el admin. Vacío = el automático.
export type WholesaleProductTextOverrides = {
  label: string;
  subtitle: string;
  priceNote: string;
  buttonLabel: string;
  linkLabel: string;
};

// Igual que formatArs (src/lib/utils/currency.ts), copiado para que este módulo siga sin dependencias.
const arsFormatter = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const formatArs = (value: number) => arsFormatter.format(value);


// Los textos automáticos de la tarjeta y la ficha. El admin los muestra como ejemplo en cada campo vacío.
export function defaultWholesaleTexts(product: {
  kind: WholesaleKind;
  boxDisplays: number;
  priceArs: number;
  unitsPerDisplay: number;
  components: Pick<WholesaleComponent, "name" | "quantity">[];
}): WholesaleProductTextOverrides {
  const displays = displaysPerUnit(product);
  const single = product.kind === "FIXED" && displays === 1;
  const unitPrice = formatArs(Math.round(product.priceArs / Math.max(1, product.unitsPerDisplay * displays)));
  return {
    label: single ? `Display x ${product.unitsPerDisplay}` : saleUnitLabel(product),
    subtitle:
      product.kind === "CUSTOM"
        ? product.components.length > 0
          ? `Elegí entre ${product.components.map((component) => shortProductName(component.name)).join(", ")}`
          : ""
        : displays > 1
          ? describeComposition(product.components)
          : "",
    priceNote: `${displays > 1 ? `${formatArs(Math.round(product.priceArs / displays))} por display · ` : ""}${unitPrice} por unidad`,
    buttonLabel: product.kind === "CUSTOM" ? "Armar mi caja →" : "Agregar al carrito",
    linkLabel: "Ver producto →",
  };
}

// El texto final de cada campo: lo cargado en el admin o, si está vacío, el automático.
export function resolveWholesaleTexts(
  product: Parameters<typeof defaultWholesaleTexts>[0] & Partial<WholesaleProductTextOverrides>,
): WholesaleProductTextOverrides {
  const defaults = defaultWholesaleTexts(product);
  const pick = (key: keyof WholesaleProductTextOverrides) => product[key]?.trim() || defaults[key];
  return { label: pick("label"), subtitle: pick("subtitle"), priceNote: pick("priceNote"), buttonLabel: pick("buttonLabel"), linkLabel: pick("linkLabel") };
}

export function isSingleDisplay(product: { kind: WholesaleKind; components: Pick<WholesaleComponent, "quantity">[] }) {
  return product.kind === "FIXED" && product.components.length === 1 && product.components[0]!.quantity === 1;
}

// Nombre que queda en el pedido (y en la planilla, el email y Mercado Pago), con la composición a la vista.
export function buildOrderItemName(product: { name: string; kind: WholesaleKind; unitsPerDisplay: number }, components: WholesaleComponent[]) {
  if (product.kind === "FIXED" && components.length === 1 && components[0]!.quantity === 1) {
    return `${product.name} (display x${product.unitsPerDisplay})`;
  }
  return `${product.name} (${countComponentDisplays(components)} displays: ${describeComposition(components)})`;
}

// La elección del cliente en "armá tu caja": productId → displays.
export type WholesaleSelection = { productId: string; quantity: number }[];

// Normaliza la elección: solo cantidades positivas, sin repetidos y en el orden de los sabores del admin.
export function normalizeSelection(selection: WholesaleSelection, allowed: Pick<WholesaleComponent, "productId">[]) {
  const totals = new Map<string, number>();
  for (const entry of selection) {
    const quantity = Math.floor(Number(entry.quantity));
    if (!Number.isFinite(quantity) || quantity <= 0) continue;
    totals.set(entry.productId, (totals.get(entry.productId) ?? 0) + quantity);
  }
  const order = allowed.map((component) => component.productId);
  return [...totals.entries()]
    .map(([productId, quantity]) => ({ productId, quantity }))
    .sort((a, b) => order.indexOf(a.productId) - order.indexOf(b.productId));
}

// Valida la caja armada contra los sabores habilitados y su tamaño. Devuelve la composición o el motivo del rechazo.
export function resolveCustomSelection(
  selection: WholesaleSelection,
  allowed: Pick<WholesaleComponent, "productId" | "name">[],
  boxDisplays: number,
): { ok: true; components: WholesaleComponent[] } | { ok: false; error: string } {
  const normalized = normalizeSelection(selection, allowed);
  const components: WholesaleComponent[] = [];

  for (const entry of normalized) {
    const option = allowed.find((component) => component.productId === entry.productId);
    if (!option) {
      return { ok: false, error: "Uno de los sabores elegidos ya no está disponible para armar la caja." };
    }
    components.push({ productId: option.productId, name: option.name, quantity: entry.quantity });
  }

  const total = countComponentDisplays(components);
  if (total !== boxDisplays) {
    return { ok: false, error: `Cada caja lleva ${boxDisplays} displays y elegiste ${total}. Revisá la caja.` };
  }

  return { ok: true, components };
}

// Clave de la línea del carrito: el mismo producto con otra elección de sabores es otra línea.
export function buildCartKey(productId: string, selection?: WholesaleSelection | null) {
  if (!selection || selection.length === 0) return productId;
  const signature = [...selection]
    .filter((entry) => entry.quantity > 0)
    .sort((a, b) => a.productId.localeCompare(b.productId))
    .map((entry) => `${entry.productId}=${entry.quantity}`)
    .join(",");
  return `${productId}|${signature}`;
}

// Lee la composición guardada en el ítem del pedido. Algo mal formado se ignora (el ítem viaja como antes).
export function parseComponentsSnapshot(value: unknown): WholesaleComponent[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const components: WholesaleComponent[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return null;
    const { productId, name, quantity } = entry as Record<string, unknown>;
    if (typeof productId !== "string" || !productId || typeof quantity !== "number" || !Number.isInteger(quantity) || quantity <= 0) return null;
    components.push({ productId, name: typeof name === "string" ? name : "", quantity });
  }
  return components;
}

export type ExplodedItemRow = {
  key: string;
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
};

function roundCents(value: number) {
  return Math.round(value * 100) / 100;
}

// Abre un ítem mayorista en sus displays base para la planilla y la app de operaciones.
// El precio del bulto se reparte igual entre sus displays (todos traen las mismas barritas), y la suma de las
// líneas da exactamente el total del ítem: el redondeo de centavos lo absorbe la última línea.
export function explodeOrderItem(item: {
  id: string;
  quantity: number;
  unitPriceArs: number;
  lineTotalArs: number;
  productNameSnapshot: string;
  components: WholesaleComponent[];
}): ExplodedItemRow[] {
  const displaysPerItemUnit = countComponentDisplays(item.components);
  const totalDisplays = displaysPerItemUnit * item.quantity;

  if (displaysPerItemUnit <= 0 || totalDisplays <= 0) {
    return [];
  }

  const pricePerDisplay = roundCents(item.lineTotalArs / totalDisplays);
  const single = item.components.length === 1;
  // "Bulto Mix (10 displays: …)" → "Bulto Mix": la composición ya la dice cada línea.
  const bundleName = item.productNameSnapshot.replace(/\s*\([^()]*\)\s*$/, "").trim() || item.productNameSnapshot;
  let allocated = 0;

  return item.components.map((component, index) => {
    const quantity = component.quantity * item.quantity;
    const isLast = index === item.components.length - 1;
    const lineTotal = isLast ? roundCents(item.lineTotalArs - allocated) : roundCents(pricePerDisplay * quantity);
    allocated = roundCents(allocated + lineTotal);

    return {
      // Un solo componente conserva el id del ítem, igual que antes de los bultos.
      key: single ? item.id : `${item.id}-${index + 1}`,
      productId: component.productId,
      name: single && component.quantity === 1 ? item.productNameSnapshot : `${component.name} · ${bundleName}`,
      quantity,
      unitPrice: isLast ? roundCents(lineTotal / quantity) : pricePerDisplay,
      lineTotal,
    };
  });
}

// Lo que la página, la ficha y el carrito necesitan de cada producto mayorista a la venta.
export type WholesaleSaleProduct = {
  id: string;
  name: string;
  description: string;
  imageUrl: string;
  imageAlt: string;
  priceArs: number;
  unitsPerDisplay: number;
  soldOut: boolean;
  // Textos cargados en el admin (vacío = automático).
  label: string;
  subtitle: string;
  priceNote: string;
  buttonLabel: string;
  linkLabel: string;
  // Lleva la etiqueta "Más elegido".
  highlighted: boolean;
  kind: WholesaleKind;
  boxDisplays: number;
  // Displays que trae cada unidad de venta.
  displays: number;
  // FIXED: la composición. CUSTOM: los sabores que se pueden elegir (quantity 0).
  components: WholesaleComponent[];
  // Pedido de prueba de la versión nueva: va solo y no exige el mínimo. Opcional: los productos de siempre no lo traen.
  firstPurchaseOnly?: boolean;
  // Número de paso de la escalera (null si no es un paso). Es un paso por pedido.
  stepNumber?: number | null;
  // Va solo en el pedido (Paso 1 / pedido de prueba): sin otros productos y sin pedido mínimo.
  goesAlone?: boolean;
  // Máximo de unidades por pedido (el Paso 1 y el pedido de prueba van de a uno). Sin valor, no hay tope.
  maxPerOrder?: number;
  // Versión nueva: fotos y videos extra y cómo entra la foto en la tarjeta.
  media?: { type: "image" | "video"; url: string }[];
  imageFit?: "contain" | "cover";
  // Envío propio del producto (escalones por unidades). Si está cargado, manda sobre el envío gratis general.
  shippingTiers?: { fromUnits: number; discountPercentage: number }[];
};

export type WholesaleCartLine<P extends WholesaleSaleProduct = WholesaleSaleProduct> = {
  key: string;
  product: P;
  quantity: number;
  // Displays de cada unidad (la composición fija o la caja armada).
  components: WholesaleComponent[];
  displaysPerUnit: number;
  displays: number;
  lineTotalArs: number;
  // Si la línea no se puede comprar (sin stock, o una caja que ya no coincide con lo que se vende), el motivo.
  problem: string | null;
};

// Cruza el carrito guardado en el navegador con lo que hoy está a la venta.
export function resolveCartLines<P extends WholesaleSaleProduct>(
  items: { key: string; productId: string; quantity: number; selection?: WholesaleSelection }[],
  products: P[],
): WholesaleCartLine<P>[] {
  const lines: WholesaleCartLine<P>[] = [];
  // Es un paso por pedido: si se coló un segundo paso (por la ficha o la lista vieja), queda marcado y no entra.
  let stepInCart: number | null = null;

  for (const item of items) {
    const product = products.find((entry) => entry.id === item.productId);
    if (!product || item.quantity <= 0) continue;

    let components = product.components;
    let problem: string | null = product.soldOut ? "Sin stock: no se incluye en el pedido" : null;

    if (product.kind === "CUSTOM") {
      const resolved = resolveCustomSelection(item.selection ?? [], product.components, product.boxDisplays);
      if (resolved.ok) {
        components = resolved.components;
      } else {
        components = [];
        problem = problem ?? "Esta caja cambió: sacala y volvé a armarla";
      }
    }

    const step = product.stepNumber ?? null;
    if (step != null) {
      if (stepInCart != null && stepInCart !== step) {
        problem = problem ?? `Es un paso por pedido y ya tenés el Paso ${stepInCart}: sacá uno de los dos`;
      } else if (!problem) {
        stepInCart = step;
      }
    }

    const perUnit = product.kind === "CUSTOM" ? product.boxDisplays : countComponentDisplays(components);
    lines.push({
      key: item.key,
      product,
      quantity: item.quantity,
      components,
      displaysPerUnit: perUnit,
      displays: perUnit * item.quantity,
      lineTotalArs: product.priceArs * item.quantity,
      problem,
    });
  }

  // El Paso 1 (o el pedido de prueba) va solo: si se coló algo más, eso queda marcado y no entra.
  const aloneLine = lines.find((line) => !line.problem && line.product.goesAlone);
  if (aloneLine && lines.length > 1) {
    const label = aloneLine.product.stepNumber != null ? `El Paso ${aloneLine.product.stepNumber}` : "El pedido de prueba";
    for (const line of lines) {
      if (line !== aloneLine && !line.problem) line.problem = `${label} va solo en el pedido: sacá uno de los dos`;
    }
  }

  return lines;
}
