import { z } from "zod";

// Textos e imágenes de /mayoristas, editables en Admin > Mayorista > Página. Se guardan en wholesale_page con
// id "v2" (la fila "default" es la de /mayoristas), así que no hace falta tabla nueva. Precios, mínimos, medios de pago
// y pasos NO viven acá: salen de los productos y condiciones del admin, para que nunca queden desactualizados.
//
// En los textos, {prueba} se reemplaza por los displays del paso más chico (hoy el Paso 1).

export const PROFILE_ICONS = ["dietetica", "kiosco", "bebes", "emprendedoras", "eventos", "almacen", "distribuidora"] as const;
export type ProfileIcon = (typeof PROFILE_ICONS)[number];
export const PROFILE_ICON_LABELS: Record<ProfileIcon, string> = {
  dietetica: "Frasco (dietética)",
  kiosco: "Local con toldo (kiosco)",
  bebes: "Mamadera (bebés)",
  emprendedoras: "Bolsa de compras",
  eventos: "Globos (eventos)",
  almacen: "Canasta (almacén)",
  distribuidora: "Camión (distribuidora)",
};

const text = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres.`);
const url = z
  .string()
  .trim()
  .max(500)
  .refine((value) => value === "" || value.startsWith("/") || /^https:\/\//.test(value), "Las imágenes y links tienen que empezar con / o https://.");

export const wholesaleV2ContentSchema = z.object({
  hero: z.object({
    title: text(200),
    subtitle: text(300),
    badges: z.array(text(60)).max(8),
    highlightBadge: text(60),
    primaryLabel: text(60),
    secondaryLabel: text(80),
    imageUrl: url,
    // Opcional: foto horizontal solo para la compu (1920 × 900). Vacía = usa la misma foto en todos lados.
    desktopImageUrl: url,
    imageAlt: text(200),
    // "fondo": la foto va de fondo de toda la portada con un velo, como en /mayoristas (lo que pidió Juan).
    // "costado": la foto va al lado del texto.
    imageLayout: z.enum(["fondo", "costado"]),
  }),
  stats: z.array(z.object({ value: text(20), label: text(140) })).max(6),
  products: z.object({
    title: text(120),
    lead: text(200),
    galleryTitle: text(120),
    gallery: z.array(z.object({ imageUrl: url, caption: text(80) })).max(8),
    ladderEyebrow: text(60),
    ladderTitle: text(120),
    ladderText: text(400),
    // Precio de venta al público sugerido por barrita: con él, las tarjetas muestran el margen del comercio.
    pvpPerBar: z.number().min(0).max(1_000_000),
    // Qué etiqueta muestran las tarjetas de los pasos: ahorro contra el Paso 1, margen sobre el PVP, o las dos.
    badgeMode: z.enum(["ahorro", "margen", "ambos"]),
    // % de margen que se muestra en un paso puntual (id del producto → %). Sin dato, se calcula con el PVP sugerido.
    markupByProduct: z.record(z.string().max(64), z.number().min(0).max(1000)),
  }),
  profiles: z.object({
    title: text(120),
    items: z.array(z.object({ icon: z.enum(PROFILE_ICONS), title: text(60), text: text(160), tag: text(30) })).max(8),
  }),
  reasons: z.object({
    title: text(120),
    items: z.array(z.object({ title: text(80), text: text(200) })).max(6),
    imageUrl: url,
    imageAlt: text(200),
  }),
  conditions: z.object({
    title: text(120),
    // Vacías = se escriben solas con los productos y las condiciones del admin.
    priceRow: text(400),
    minimumRow: text(400),
    paymentRow: text(400),
    shippingRow: text(400),
    extraRows: z.array(z.object({ label: text(40), value: text(300) })).max(8),
    quoteTitle: text(120),
    quoteText: text(200),
    quoteBullets: z.array(text(160)).max(8),
  }),
  start: z.object({
    title: text(120),
    items: z.array(z.object({ title: text(80), text: text(240) })).max(5),
  }),
  register: z.object({
    title: text(120),
    lead: text(200),
    boxTitle: text(80),
    chips: z.array(text(40)).max(5),
    text: text(400),
    buttonLabel: text(60),
  }),
  kit: z.object({
    title: text(120),
    lead: text(300),
    items: z.array(z.object({ imageUrl: url, title: text(60), note: text(60), downloadUrl: url })).max(12),
  }),
  faq: z.object({
    title: text(120),
    items: z.array(z.object({ question: text(160), answer: text(800) })).max(20),
  }),
});

export type WholesaleV2Content = z.infer<typeof wholesaleV2ContentSchema>;

const IMG = "/mayoristas-v2";

export const DEFAULT_WHOLESALE_V2_CONTENT: WholesaleV2Content = {
  hero: {
    title: "Sumá a tu local los snacks que las familias eligen para sus chicos.",
    subtitle: "Para dietéticas, almacenes, kioscos y distribuidoras.",
    badges: ["4 a 6 ingredientes", "Sin azúcar agregada", "Sin TACC", "Envío a todo el país"],
    highlightBadge: "Comprás directo en la web",
    primaryLabel: "Quiero vender iQ Kids →",
    secondaryLabel: "Ver más detalles",
    imageUrl: `${IMG}/hero-gondola.jpg`,
    desktopImageUrl: "",
    imageAlt: "Displays de iQ Kids Maní, Banana y Cacao abiertos, con las barritas a la vista, sobre una góndola",
    imageLayout: "fondo",
  },
  stats: [
    { value: "+5.000", label: "familias ya la probaron online y en más de 130 comercios" },
    { value: "4 a 6", label: "ingredientes reales según el sabor" },
    { value: "0 g", label: "de azúcar agregada en cada barrita" },
    { value: "Sin TACC", label: "con certificación en el envase" },
  ],
  products: {
    title: "Productos y precios",
    lead: "Precios con IVA incluido.",
    galleryTitle: "Mirá qué vas a vender",
    gallery: [
      { imageUrl: `${IMG}/barritas.jpg`, caption: "La barrita" },
      { imageUrl: `${IMG}/display-abierto.jpg`, caption: "El display abierto (12 barritas)" },
      { imageUrl: `${IMG}/bulto.jpg`, caption: "El bulto (10 displays)" },
      { imageUrl: `${IMG}/gondola.jpg`, caption: "En la góndola" },
    ],
    ladderEyebrow: "Los productos",
    ladderTitle: "Encontrá el combo ideal para tu comercio",
    ladderText:
      "Empezá con poco y, a medida que tus clientes las eligen, cada barrita te sale menos. Mientras más avanzás, mejor precio por unidad.",
    pvpPerBar: 0,
    badgeMode: "ahorro",
    markupByProduct: {},
  },
  profiles: {
    title: "Pensado para negocios como el tuyo",
    items: [
      { icon: "dietetica", title: "Dietéticas", text: "Sin TACC y sin azúcar agregada: justo lo que tu cliente viene a buscar.", tag: "Góndola saludable" },
      { icon: "kiosco", title: "Kioscos y minimercados", text: "El display se apoya al lado de la caja y se vende solo.", tag: "Impulso en caja" },
      { icon: "bebes", title: "Tiendas de mamás y bebés", text: "4 a 6 ingredientes a la vista, para la mochila del jardín.", tag: "Para el jardín" },
      { icon: "emprendedoras", title: "Emprendedoras y revendedoras", text: "Arrancás con el pedido de prueba y reponés cuando querés.", tag: "Sin stock grande" },
      { icon: "eventos", title: "Eventos y cotillón", text: "Barritas individuales para mesas dulces, cumples y souvenirs.", tag: "Mesas dulces" },
    ],
  },
  reasons: {
    title: "Por qué funciona en el punto de venta",
    items: [
      { title: "Demanda creada en redes", text: "Las familias ya conocen la marca antes de llegar a tu local." },
      { title: "Packaging que informa", text: "4 a 6 ingredientes visibles en el frente." },
      { title: "Comercios que reponen", text: "Más de un tercio recompró, cada 5 semanas en promedio." },
      { title: "Sin objeciones de etiqueta", text: "Sin TACC y sin azúcar agregada." },
    ],
    imageUrl: `${IMG}/gondola.jpg`,
    imageAlt: "Display de iQ Kids en una góndola de dietética",
  },
  conditions: {
    title: "Condiciones de compra",
    priceRow: "",
    minimumRow: "",
    paymentRow: "",
    shippingRow:
      "Todo el país; CABA y GBA con reparto propio. Costo y plazo se calculan con tu código postal. También podés elegir entrega en expreso o retiro en Perón 1966.",
    extraRows: [
      { label: "Vencimiento", value: "5 meses desde la elaboración." },
      { label: "Factura", value: "A o B, electrónica." },
    ],
    quoteTitle: "Cotizá tu envío antes de registrarte",
    quoteText: "Ingresá tu código postal y mirá costo y plazo.",
    quoteBullets: ["Entrega en expreso (Biletta, Punta Alta, combi a Lincoln y otros)", "Retiro en Perón 1966"],
  },
  start: {
    title: "Empezar es simple",
    items: [
      { title: "Elegí tu paso", text: "Desde el pedido de prueba hasta el precio de distribuidor. Los precios ya están en la web." },
      { title: "Elegí la entrega y pagá online", text: "A domicilio, en expreso o retiro. Ves el costo del envío antes de pagar." },
      { title: "Recibís y empezás a vender", text: "Kit de venta descargable y reposición por WhatsApp." },
    ],
  },
  register: {
    title: "Registrá tu negocio",
    lead: "Tres pasos cortos para cargar tus datos.",
    boxTitle: "Tus datos en 3 pasos",
    chips: ["1 · Datos", "2 · Datos fiscales", "3 · Envío"],
    text: "Con tu CUIT completamos la razón social y la condición frente al IVA. Después ya comprás con tus datos cargados.",
    buttonLabel: "Registrar mi negocio →",
  },
  kit: {
    title: "Kit para comercios",
    lead: "Material para tu local, tus redes y tu vidriera: placas, flyers y fotos del producto.",
    items: [
      { imageUrl: `${IMG}/placa-redes.jpg`, title: "Placa para redes", note: "JPG cuadrado", downloadUrl: "" },
      { imageUrl: `${IMG}/flyer-promo.jpg`, title: "Flyer de promo", note: "JPG 4:5", downloadUrl: "" },
      { imageUrl: `${IMG}/display-abierto.jpg`, title: "Foto del display", note: "JPG", downloadUrl: "" },
      { imageUrl: `${IMG}/barritas.jpg`, title: "Foto de producto", note: "JPG", downloadUrl: "" },
    ],
  },
  faq: {
    title: "Preguntas frecuentes",
    items: [
      { question: "¿Cómo se envía al interior?", answer: "Por Andreani o por el expreso que elijas. Calculá costo y plazo con tu código postal antes de registrarte." },
      { question: "¿Qué trae cada display?", answer: "12 barritas del mismo sabor. El display Mix trae los tres sabores." },
      { question: "¿Cuánto dura? ¿Es sin TACC?", answer: "Vence a los 5 meses de la elaboración. Es sin TACC." },
      { question: "¿Dónde retiro y qué factura reciben?", answer: "Retiro en Perón 1966. Factura A o B electrónica." },
    ],
  },
};

// Lo guardado se completa con los valores por defecto: si mañana se suma un campo, la página no se rompe.
export function parseWholesaleV2Content(value: unknown): WholesaleV2Content {
  if (!value || typeof value !== "object") return DEFAULT_WHOLESALE_V2_CONTENT;
  const stored = value as Record<string, unknown>;
  const merged = Object.fromEntries(
    Object.entries(DEFAULT_WHOLESALE_V2_CONTENT).map(([key, fallback]) => {
      const current = stored[key];
      if (Array.isArray(fallback)) return [key, Array.isArray(current) ? current : fallback];
      return [key, current && typeof current === "object" ? { ...fallback, ...(current as object) } : fallback];
    }),
  );
  const parsed = wholesaleV2ContentSchema.safeParse(merged);
  if (!parsed.success) {
    console.error("wholesale_page v2: contenido inválido, se usa el contenido por defecto.", parsed.error.issues[0]);
    return DEFAULT_WHOLESALE_V2_CONTENT;
  }
  return parsed.data;
}

export function fillTokens(value: string, tokens: { prueba: number }) {
  return value.replace(/\{prueba\}/g, String(tokens.prueba));
}
