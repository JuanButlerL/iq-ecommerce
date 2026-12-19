import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { AnnouncementMarquee } from "@/components/layout/announcement-marquee";
import { WholesaleOrderBar } from "@/features/wholesale/components/wholesale-product-grid";
import { buildWholesaleProductTheme } from "@/features/wholesale/product-theme";
import { getPublicWholesaleProducts, toWholesaleSaleProduct } from "@/features/wholesale/products";
import { getWholesaleContent } from "@/features/wholesale/queries";
import { getWholesaleSettings } from "@/features/wholesale/settings";
import { getStoreSettings } from "@/features/settings/queries";
import { hasWholesaleV2Access, isWholesaleV2Enabled } from "@/features/wholesale-v2/access";
import { WholesaleV2BultoCalculator } from "@/features/wholesale-v2/components/bulto-calculator";
import { WholesaleV2ProductCards } from "@/features/wholesale-v2/components/product-cards";
import { WholesaleV2ShippingQuote } from "@/features/wholesale-v2/components/shipping-quote";
import { WholesaleV2StepLadder, type V2StepProduct } from "@/features/wholesale-v2/components/step-ladder";
import { parseShippingTiers } from "@/features/wholesale-v2/shipping-tiers";
import { WholesaleV2PasswordGate } from "@/features/wholesale-v2/password-gate";
import { buildWholesaleTiers } from "@/features/wholesale-v2/tiers";
import { cn } from "@/lib/utils/cn";
import { formatArs } from "@/lib/utils/currency";

// Versión nueva de la web mayorista (diseño de Sari, 17/12/2026), en revisión con contraseña.
// Usa los mismos productos, precios, carrito y checkout que /mayoristas: no cambia nada de la web actual.

const FALLBACK_WHATSAPP = "5491173933235";
const IMG = "/mayoristas-v2";

export const metadata: Metadata = {
  title: "Mayoristas (versión nueva)",
  robots: { index: false, follow: false },
};

function Section({ id, white, children, className }: { id?: string; white?: boolean; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cn("scroll-mt-24 px-5 py-10 md:py-14", white ? "bg-white" : "bg-[#FFF8F9]", className)}>
      <div className="mx-auto max-w-[1120px]">{children}</div>
    </section>
  );
}

function Heading({ title, lead }: { title: string; lead?: string }) {
  return (
    <div className="mb-6 flex flex-wrap items-baseline gap-x-4 gap-y-1.5">
      <h2 className="text-balance font-display text-[28px] leading-[1.08] text-brand-ink md:text-[40px]">{title}</h2>
      {lead ? <p className="max-w-2xl text-brand-ink/60">{lead}</p> : null}
    </div>
  );
}

function Box({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("min-w-0 overflow-x-auto rounded-[22px] border border-[#F4D5DA] bg-white p-6", className)}>{children}</div>;
}

function Tile({ title, text, icon }: { title: string; text?: string; icon?: string }) {
  return (
    <div className="rounded-[18px] border border-[#F4D5DA] bg-white p-[18px]">
      {icon ? (
        <div aria-hidden="true" className="mb-2.5 grid h-[42px] w-[42px] place-items-center rounded-xl bg-[#FFF0F2] font-display text-xl text-[#E8727C]">
          {icon}
        </div>
      ) : null}
      <h3 className="font-display text-[19px] leading-tight text-brand-ink">{title}</h3>
      {text ? <p className="mt-1 text-sm text-brand-ink/60">{text}</p> : null}
    </div>
  );
}

const primaryButton = "inline-flex items-center justify-center gap-1.5 rounded-2xl border-2 border-brand-pink bg-brand-pink px-[22px] py-[13px] text-[15px] font-bold text-white shadow-[0_8px_18px_rgba(245,141,149,.35)] transition hover:bg-[#ea737d]";
const outlineButton = "inline-flex items-center justify-center gap-1.5 rounded-2xl border-2 border-brand-pink bg-white px-[22px] py-[13px] text-[15px] font-bold text-[#E8727C] transition hover:bg-[#fff6f7]";

export default async function WholesaleV2Page() {
  if (!isWholesaleV2Enabled()) {
    notFound();
  }

  if (!(await hasWholesaleV2Access())) {
    return <WholesaleV2PasswordGate />;
  }

  const [content, storeSettings, wholesaleProducts, wholesaleSettings] = await Promise.all([
    getWholesaleContent(),
    getStoreSettings(),
    getPublicWholesaleProducts(),
    getWholesaleSettings(),
  ]);

  const whatsappNumber = (content.whatsappNumber || storeSettings?.whatsappNumber || FALLBACK_WHATSAPP).replace(/\D/g, "");
  const whatsappHref = (text: string) => `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(text)}`;

  const products = wholesaleProducts.map((product) => ({
    ...toWholesaleSaleProduct(product),
    theme: buildWholesaleProductTheme(product.product),
  }));
  // Escalera "Optimizá tu compra": los productos con número de paso. Si no se cargó el número en el admin pero el nombre
  // empieza con "Paso N" ("Paso 1 - Probá"), se toma de ahí. El resto va en "Otras opciones".
  const steps: V2StepProduct[] = wholesaleProducts
    .map((product) => {
      const fromName = /^\s*paso\s*(\d{1,2})\s*[-–—·:.]?\s*(.*)$/i.exec(product.name);
      const stepNumber = product.stepNumber ?? (fromName ? Number(fromName[1]) : null);
      return { product, stepNumber, displayName: product.stepNumber == null && fromName ? fromName[2]!.trim() || product.name : product.name };
    })
    .filter((entry): entry is typeof entry & { stepNumber: number } => entry.stepNumber != null)
    .sort((a, b) => a.stepNumber - b.stepNumber || a.product.sortOrder - b.product.sortOrder)
    .map(({ product, stepNumber, displayName }) => ({
      ...products.find((entry) => entry.id === product.id)!,
      stepNumber,
      stepName: product.stepName,
      stepHeadline: product.stepHeadline || displayName,
      firstPurchaseOnly: product.firstPurchaseOnly,
      shippingTiers: parseShippingTiers(product.shippingTiers),
    }));
  const stepIds = new Set(steps.map((step) => step.id));
  const otherProducts = products.filter((product) => !stepIds.has(product.id));
  const trialIds = products.filter((product) => product.firstPurchaseOnly).map((product) => product.id);
  const tiers = buildWholesaleTiers(products.filter((product) => !product.firstPurchaseOnly), wholesaleSettings.minDisplays);
  const bultoDisplays = tiers?.bultoDisplays ?? wholesaleSettings.minDisplays;
  const unitsPerDisplay = tiers?.unitsPerDisplay ?? 12;
  const mayorista = tiers?.tiers.find((tier) => tier.key === "mayorista");
  const distribuidor = tiers?.tiers.find((tier) => tier.key === "distribuidor");
  const quoteProduct = products.find((product) => product.id === mayorista?.productId) ?? products.find((product) => product.kind === "FIXED");
  const minBultos = Math.max(1, Math.round(wholesaleSettings.minDisplays / bultoDisplays));

  const paymentMethods = [
    wholesaleSettings.enableMercadoPago ? "Mercado Pago" : null,
    wholesaleSettings.enableBankTransfer ? "transferencia" : null,
    wholesaleSettings.enableEcheq ? "eCheq" : null,
  ].filter((method): method is string => Boolean(method));
  const paymentText =
    paymentMethods.length === 0
      ? "Te pasamos las opciones al confirmar el pedido."
      : `${paymentMethods.length === 1 ? paymentMethods[0] : `${paymentMethods.slice(0, -1).join(", ")} o ${paymentMethods[paymentMethods.length - 1]}`}.${
          wholesaleSettings.enableEcheq ? ` El plazo de ${wholesaleSettings.echeqMaxDays} días aplica solo a eCheq.` : ""
        }`;
  const freeShippingText = wholesaleSettings.freeShippingThresholdArs
    ? `Envío gratis en pedidos desde ${formatArs(wholesaleSettings.freeShippingThresholdArs)}`
    : null;

  const priceText = mayorista
    ? distribuidor
      ? `Dos escalones, con IVA incluido: desde 1 bulto ${formatArs(mayorista.perBultoArs)} por bulto; desde ${distribuidor.minBultos} bultos ${formatArs(distribuidor.perBultoArs)} por bulto.`
      : `Con IVA incluido: ${formatArs(mayorista.perBultoArs)} por bulto.`
    : "Con IVA incluido, en cada producto.";

  return (
    <div className="bg-[#FFF8F9] text-brand-ink">
      {/* Mismo cartel de arriba que /mayoristas (Admin > Mayoristas > Página), si está cargado. */}
      {content.topbar ? <AnnouncementMarquee text={content.topbar} className="wholesale-topbar bg-brand-pink" /> : null}

      {/* Hero */}
      <section className="bg-[#FFF0F2] px-5 py-12">
        <div className="mx-auto grid max-w-[1120px] items-center gap-9 md:grid-cols-[1.05fr_1fr]">
          <div className="min-w-0">
            <h1 className="mb-3.5 text-balance font-display text-[34px] leading-[1.08] md:text-[54px]">
              Sumá a tu local los snacks que las familias eligen para sus chicos.
            </h1>
            <p className="max-w-[640px] text-brand-ink/60">Para dietéticas, almacenes, kioscos y distribuidoras.</p>
            <ul className="my-[18px] flex flex-wrap gap-2">
              {["4 a 6 ingredientes", "Sin azúcar agregada", "Sin TACC", "Envío a todo el país"].map((badge) => (
                <li key={badge} className="rounded-full border border-[#F4D5DA] bg-white px-[13px] py-[5px] text-[13.5px] font-medium">
                  {badge}
                </li>
              ))}
              <li className="rounded-full border border-[#F4D5DA] bg-white px-[13px] py-[5px] text-[13.5px] font-bold">Comprás directo en la web</li>
            </ul>
            <div className="mt-1.5 flex flex-wrap gap-3">
              <Link href="/mayoristas/registro" className={primaryButton}>
                Quiero vender iQ Kids →
              </Link>
              <a href="#productos" className={outlineButton}>
                Ver precios y pedir desde 3 displays
              </a>
            </div>
          </div>
          <div className="min-w-0">
            {/* eslint-disable-next-line @next/next/no-img-element -- foto fija del diseño, ya optimizada. */}
            <img
              src={`${IMG}/hero-gondola.jpg`}
              alt="Displays de iQ Kids Maní, Banana y Cacao abiertos, con las barritas a la vista, sobre una góndola"
              className="aspect-[16/10] w-full rounded-3xl object-cover"
            />
          </div>
        </div>
      </section>

      {/* Números */}
      <section className="px-5 pb-10 pt-9 md:pb-14">
        <div className="mx-auto grid max-w-[1120px] grid-cols-1 gap-3.5 sm:grid-cols-2 md:grid-cols-4">
          {[
            { value: "+5.000", label: "familias ya la probaron online y en más de 130 comercios" },
            { value: "4 a 6", label: "ingredientes reales según el sabor" },
            { value: "0 g", label: "de azúcar agregada en cada barrita" },
            { value: "Sin TACC", label: "con certificación en el envase" },
          ].map((stat) => (
            <div key={stat.value} className="rounded-[18px] border border-[#F4D5DA] bg-white p-[18px]">
              <b className="block font-display text-[30px] leading-tight text-[#E8727C]">{stat.value}</b>
              <span className="text-sm text-brand-ink/60">{stat.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Productos y precios */}
      <Section id="productos" white>
        <Heading title="Productos y precios" lead="Precios con IVA incluido." />
        <div className="mb-8">
          <p className="mb-3 font-bold">Mirá qué vas a vender</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
            {[
              { src: "barritas.jpg", alt: "Barritas iQ Kids de Maní, Banana y Cacao", caption: "La barrita" },
              { src: "display-abierto.jpg", alt: "Displays abiertos con barritas", caption: `El display abierto (${unitsPerDisplay} barritas)` },
              { src: "bulto.jpg", alt: `Bulto con ${bultoDisplays} displays`, caption: `El bulto (${bultoDisplays} displays)` },
              { src: "gondola.jpg", alt: "Displays de iQ Kids en una góndola real", caption: "En la góndola" },
            ].map((item) => (
              <figure key={item.src} className="overflow-hidden rounded-2xl border border-[#F4D5DA] bg-white">
                {/* eslint-disable-next-line @next/next/no-img-element -- fotos fijas del diseño. */}
                <img src={`${IMG}/${item.src}`} alt={item.alt} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                <figcaption className="px-3 py-2 text-[13px] font-semibold">{item.caption}</figcaption>
              </figure>
            ))}
          </div>
        </div>

        {steps.length > 0 ? (
          <>
            <div className="mb-4 flex max-w-[640px] flex-col gap-3">
              <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-brand-pink">Los productos</p>
              <h3 className="font-display text-[32px] font-normal leading-[1.1] md:text-[48px]">Encontrá el combo ideal para tu comercio</h3>
              <p className="text-[15px] leading-normal text-brand-ink/70">
                Empezá con poco y, a medida que tus clientes las eligen, cada barrita te sale menos. Mientras más avanzás, mejor precio por unidad.
              </p>
            </div>
            <WholesaleV2StepLadder steps={steps} freeShippingFromArs={wholesaleSettings.freeShippingThresholdArs ?? null} />
            {otherProducts.length > 0 ? (
              <div className="mt-12">
                <h3 className="mb-5 font-display text-[22px] md:text-[26px]">Otras opciones</h3>
                <WholesaleV2ProductCards products={otherProducts} bultoDisplays={bultoDisplays} trialIds={trialIds} />
              </div>
            ) : null}
          </>
        ) : products.length > 0 ? (
          <WholesaleV2ProductCards products={products} bultoDisplays={bultoDisplays} trialIds={trialIds} />
        ) : (
          <p className="rounded-2xl bg-[#FFF0F2] p-6 text-center">Estamos actualizando los productos. Escribinos por WhatsApp y te pasamos la lista.</p>
        )}

        {/* Con la escalera cargada, el pack de prueba y los escalones ya están en los pasos. */}
        <div className={cn("mt-8 grid gap-6 md:grid-cols-2", steps.length > 0 && "hidden")}>
          <Box>
            <h3 className="mt-2.5 font-display text-[22px]">Pack de prueba</h3>
            <p className="mt-1 text-[15px] text-brand-ink/60">
              Para el comercio que quiere probar antes de comprar un bulto: 3 a 5 displays surtidos (por ejemplo 1 Mix + 1 de cada sabor).
            </p>
            <p className="my-3 font-display text-2xl leading-tight md:text-[34px]">Precio por display: a confirmar</p>
            <a
              href={whatsappHref("Hola! Tengo un comercio y quiero pedir el pack de prueba de iQ Kids.")}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(primaryButton, "mt-3.5")}
            >
              Pedir pack de prueba por WhatsApp
            </a>
          </Box>
          {tiers ? (
            <Box>
              <h3 className="mt-2.5 font-display text-[22px]">Elegí cuántos bultos</h3>
              <p className="mt-1 text-[15px] text-brand-ink/60">
                {distribuidor
                  ? `El precio baja solo al llegar a ${distribuidor.minBultos} bultos: se puede comprar el escalón de distribuidor desde la web.`
                  : "Calculá cuánto sale tu pedido según la cantidad de bultos."}
              </p>
              <WholesaleV2BultoCalculator tiers={tiers} />
            </Box>
          ) : null}
        </div>
        <WholesaleOrderBar products={products} minDisplays={wholesaleSettings.minDisplays} cartHref="/mayoristas-v2/carrito" />
      </Section>

      {/* Perfiles */}
      <Section>
        <Heading title="Pensado para negocios como el tuyo" />
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 md:grid-cols-5">
          <Tile icon="D" title="Dietéticas" />
          <Tile icon="K" title="Kioscos y minimercados" />
          <Tile icon="M" title="Tiendas de mamás y bebés" />
          <Tile icon="E" title="Emprendedoras y revendedoras" />
          <Tile icon="F" title="Eventos y cotillón" />
        </div>
      </Section>

      {/* Razones */}
      <Section white>
        <Heading title="Por qué funciona en el punto de venta" />
        <div className="grid items-center gap-7 md:grid-cols-2">
          <div className="grid gap-4 sm:grid-cols-2">
            <Tile title="Demanda creada en redes" text="Las familias ya conocen la marca antes de llegar a tu local." />
            <Tile title="Packaging que informa" text="4 a 6 ingredientes visibles en el frente." />
            <Tile title="Comercios que reponen" text="Más de un tercio recompró, cada 5 semanas en promedio." />
            <Tile title="Sin objeciones de etiqueta" text="Sin TACC y sin azúcar agregada." />
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- foto fija del diseño. */}
          <img src={`${IMG}/gondola.jpg`} alt="Display de iQ Kids en una góndola de dietética" className="w-full rounded-[22px]" loading="lazy" />
        </div>
      </Section>

      {/* Condiciones */}
      <Section id="envios">
        <Heading title="Condiciones de compra" />
        <div className="grid gap-6 md:grid-cols-2">
          <Box>
            <table className="w-full border-collapse text-left text-[14.5px]">
              <tbody>
                {[
                  ["Precio", priceText],
                  [
                    "Pedido mínimo",
                    `${minBultos} bulto${minBultos === 1 ? "" : "s"} (${wholesaleSettings.minDisplays} displays) para mayoristas, combinando sabores.${
                      distribuidor ? ` Distribuidores: ${distribuidor.minBultos} bultos.` : ""
                    } Pack de prueba desde 3 displays.`,
                  ],
                  ["Pago", paymentText],
                  [
                    "Envíos",
                    "Todo el país; CABA y GBA con reparto propio. Costo y plazo se calculan con tu código postal (cotizador). Entrega en expreso en CABA. Retiro en Perón 1966.",
                  ],
                  ["Vencimiento", "5 meses desde la elaboración."],
                  ["Factura", "A o B, electrónica."],
                ].map(([label, value]) => (
                  <tr key={label}>
                    <th className="w-[120px] border-b border-[#F4D5DA] px-2.5 py-2.5 align-top text-xs font-semibold uppercase tracking-[0.08em] text-brand-ink/55">
                      {label}
                    </th>
                    <td className="border-b border-[#F4D5DA] px-2.5 py-2.5 align-top">{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Box>
          <Box>
            <h3 className="mt-2.5 font-display text-[22px]">Cotizá tu envío antes de registrarte</h3>
            <p className="mt-1 text-[15px] text-brand-ink/60">Ingresá tu código postal y mirá costo y plazo.</p>
            {quoteProduct ? <WholesaleV2ShippingQuote productId={quoteProduct.id} productLabel={quoteProduct.name} /> : null}
            <ul className="mt-3.5 grid gap-2 text-[14.5px]">
              <li>
                • Entrega en expreso en CABA <span className="text-brand-ink/55">(Biletta, Punta Alta, combi a Lincoln)</span>
              </li>
              <li>• Retiro en Perón 1966</li>
              {freeShippingText ? <li>• {freeShippingText}</li> : null}
            </ul>
          </Box>
        </div>
      </Section>

      {/* Pasos */}
      <Section white>
        <Heading title="Empezar es simple" />
        <ol className="grid gap-5 md:grid-cols-3">
          {[
            { title: "Elegí tu pack", text: `Pack de prueba, bulto${distribuidor ? ` o ${distribuidor.minBultos} bultos` : ""}. Los precios ya están en la web.` },
            { title: "Calculá el envío y pagá online", text: "El total del carrito coincide con el precio de la ficha, con el envío ya incluido." },
            { title: "Recibís y empezás a vender", text: "Envío nacional, kit de venta descargable y reposición por WhatsApp." },
          ].map((step, index) => (
            <li key={step.title} className="rounded-[22px] border border-[#F4D5DA] bg-white p-6">
              <span className="font-display text-[44px] leading-none text-brand-pink">{index + 1}</span>
              <h3 className="mt-1 font-display text-[22px]">{step.title}</h3>
              <p className="mt-1 text-brand-ink/70">{step.text}</p>
            </li>
          ))}
        </ol>
      </Section>

      {/* Registro */}
      <Section id="registro">
        <Heading title="Registrá tu negocio" lead="Tres pasos cortos para cargar tus datos." />
        <Box className="max-w-[640px]">
          <h3 className="font-display text-[22px]">Tus datos en 3 pasos</h3>
          <div className="my-3.5 flex flex-wrap gap-2">
            {["1 · Datos", "2 · Datos fiscales", "3 · Envío"].map((step) => (
              <span key={step} className="rounded-full border-2 border-[#F4D5DA] bg-white px-3.5 py-1 text-[13.5px] font-semibold">
                {step}
              </span>
            ))}
          </div>
          <p className="text-[15px] text-brand-ink/70">Con tu CUIT completamos la razón social y la condición frente al IVA. Después ya comprás con tus datos cargados.</p>
          <Link href="/mayoristas/registro" className={cn(primaryButton, "mt-4")}>
            Registrar mi negocio →
          </Link>
        </Box>
      </Section>

      {/* Kit */}
      <Section id="kit">
        <Heading title="Kit para comercios" lead="Material para tu local, tus redes y tu vidriera: placas, flyers y fotos del producto." />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-4">
          {[
            { src: "placa-redes.jpg", alt: "Placa para redes de iQ Kids", title: "Placa para redes", note: "JPG cuadrado" },
            { src: "flyer-promo.jpg", alt: "Flyer de promoción de iQ Kids", title: "Flyer de promo", note: "JPG 4:5" },
            { src: "display-abierto.jpg", alt: "Render del display de iQ Kids", title: "Foto del display", note: "JPG" },
            { src: "barritas.jpg", alt: "Barritas de iQ Kids", title: "Foto de producto", note: "JPG" },
          ].map((item) => (
            <a
              key={item.src}
              href={`${IMG}/${item.src}`}
              download
              className="group overflow-hidden rounded-[18px] border border-[#F4D5DA] bg-white transition hover:-translate-y-0.5"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- material descargable. */}
              <img src={`${IMG}/${item.src}`} alt={item.alt} className="aspect-square w-full object-cover" loading="lazy" />
              <div className="px-3.5 py-3 text-[14.5px] font-semibold">
                {item.title}
                <small className="block font-normal text-brand-ink/55">{item.note} · Descargar</small>
              </div>
            </a>
          ))}
        </div>
      </Section>

      {/* FAQ */}
      <Section id="faq">
        <Heading title="Preguntas frecuentes" />
        <div className="space-y-2.5">
          {[
            {
              q: "¿Cuál es el pedido mínimo?",
              a: `Mayoristas: ${minBultos} bulto${minBultos === 1 ? "" : "s"} (${wholesaleSettings.minDisplays} displays, ${(wholesaleSettings.minDisplays * unitsPerDisplay).toLocaleString("es-AR")} barritas).${
                distribuidor ? ` Distribuidores: ${distribuidor.minBultos} bultos.` : ""
              } Si recién empezás, podés pedir un pack de prueba desde 3 displays.`,
            },
            mayorista
              ? {
                  q: "¿Cuánto sale cada barrita?",
                  a: `${formatArs(mayorista.perUnitArs)} para comercios${distribuidor ? ` y ${formatArs(distribuidor.perUnitArs)} para distribuidores` : ""}.`,
                }
              : null,
            { q: "¿Cómo se envía al interior?", a: "Por transporte o Andreani. Calculá costo y plazo con tu código postal antes de registrarte." },
            { q: "¿Cómo se paga?", a: paymentText },
            { q: "¿Qué trae cada display?", a: `${unitsPerDisplay} barritas del mismo sabor. El display Mix trae los tres sabores.` },
            { q: "¿Cuánto dura? ¿Es sin TACC?", a: "Vence a los 5 meses de la elaboración. Es sin TACC." },
            { q: "¿Dónde retiro y qué factura reciben?", a: "Retiro en Perón 1966. Factura A o B electrónica." },
          ]
            .filter((item): item is { q: string; a: string } => Boolean(item))
            .map((item) => (
              <details key={item.q} className="rounded-2xl border border-[#F4D5DA] bg-white px-[18px] py-3.5">
                <summary className="cursor-pointer font-semibold">{item.q}</summary>
                <p className="mt-2 text-[15px] text-brand-ink/65">{item.a}</p>
              </details>
            ))}
        </div>
      </Section>
    </div>
  );
}
