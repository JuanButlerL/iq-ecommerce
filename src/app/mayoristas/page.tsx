import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { AnnouncementMarquee } from "@/components/layout/announcement-marquee";
import { hasWholesaleAccess } from "@/features/wholesale/access";
import { WholesalePasswordGate } from "@/features/wholesale/components/wholesale-password-gate";
import { WholesaleCartPruner } from "@/features/wholesale/components/wholesale-cart-pruner";
import { WholesaleOrderBar } from "@/features/wholesale/components/wholesale-product-grid";
import { buildWholesaleProductTheme } from "@/features/wholesale/product-theme";
import { getPublicWholesaleProducts, toWholesaleSaleProduct } from "@/features/wholesale/products";
import { getWholesaleContent } from "@/features/wholesale/queries";
import { getWholesaleSettings } from "@/features/wholesale/settings";
import { getStoreSettings } from "@/features/settings/queries";
import { fillTokens } from "@/features/wholesale-v2/content";
import { getWholesaleV2Content } from "@/features/wholesale-v2/content-store";
import { WholesaleV2BusinessProfiles } from "@/features/wholesale-v2/components/business-profiles";
import { WholesaleV2BultoCalculator } from "@/features/wholesale-v2/components/bulto-calculator";
import { WholesaleV2ProductCards } from "@/features/wholesale-v2/components/product-cards";
import { WholesaleV2ShippingQuote } from "@/features/wholesale-v2/components/shipping-quote";
import { WholesaleV2StepLadder, type V2StepProduct } from "@/features/wholesale-v2/components/step-ladder";
import { parseShippingTiers } from "@/features/wholesale-v2/shipping-tiers";
import { buildWholesaleTiers } from "@/features/wholesale-v2/tiers";
import { cn } from "@/lib/utils/cn";
import { formatArs } from "@/lib/utils/currency";

// Web mayorista (diseño de Sari, 17/12/2026; reemplazó a la anterior el 20/12/2026, que quedó en /mayoristas-v1).
// Textos e imágenes: Admin > Mayorista > Página. Precios y pasos: Admin > Mayorista > Productos.

const FALLBACK_WHATSAPP = "5491173933235";

export async function generateMetadata(): Promise<Metadata> {
  const content = await getWholesaleContent();

  return {
    title: content.seoTitle,
    description: content.seoDescription || undefined,
    alternates: { canonical: "/mayoristas" },
    robots: content.enabled && !content.accessPasswordHash ? undefined : { index: false, follow: false },
  };
}

// Fondos como en la home minorista: blanco y, entre los de color, rosado / crema, alternados según las secciones
// que realmente se muestran (si una queda vacía en el admin, no quedan dos fondos iguales pegados).
type SectionTone = "white" | "pink" | "cream";
const TONE_BACKGROUND: Record<SectionTone, string> = { white: "bg-white", pink: "bg-[#FFF6F7]", cream: "bg-[#FFFAF0]" };

function Section({ id, tone, children, className }: { id?: string; tone: SectionTone; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cn("scroll-mt-24 px-5 py-10 md:py-12 lg:py-14", TONE_BACKGROUND[tone], className)}>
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

function Tile({ title, text }: { title: string; text?: string }) {
  return (
    <div className="rounded-[18px] border border-[#F4D5DA] bg-white p-[18px]">
      <h3 className="font-display text-[19px] leading-tight text-brand-ink">{title}</h3>
      {text ? <p className="mt-1 text-sm text-brand-ink/60">{text}</p> : null}
    </div>
  );
}

const primaryButton = "inline-flex items-center justify-center gap-1.5 rounded-2xl border-2 border-brand-pink bg-brand-pink px-[22px] py-[13px] text-[15px] font-bold text-white shadow-[0_8px_18px_rgba(245,141,149,.35)] transition hover:bg-[#ea737d]";
const outlineButton = "inline-flex items-center justify-center gap-1.5 rounded-2xl border-2 border-brand-pink bg-white px-[22px] py-[13px] text-[15px] font-bold text-[#E8727C] transition hover:bg-[#fff6f7]";

export default async function WholesalePage({ searchParams }: { searchParams: Promise<{ bienvenida?: string }> }) {
  const [content, page, storeSettings, wholesaleProducts, wholesaleSettings] = await Promise.all([
    getWholesaleContent(),
    getWholesaleV2Content(),
    getStoreSettings(),
    getPublicWholesaleProducts(),
    getWholesaleSettings(),
  ]);

  // Mismo interruptor y contraseña opcional que tenía la web anterior (Admin > Mayorista > Landing > Acceso).
  if (!content.enabled) {
    notFound();
  }
  if (!(await hasWholesaleAccess(content))) {
    return <WholesalePasswordGate />;
  }
  // Vuelta desde /mayoristas/registro: el navegador ya quedó recordado y puede comprar.
  const justRegistered = (await searchParams).bienvenida === "1";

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
  const trialIds = products.filter((product) => product.goesAlone).map((product) => product.id);
  const tiers = buildWholesaleTiers(products.filter((product) => !product.firstPurchaseOnly), wholesaleSettings.minDisplays);
  const bultoDisplays = tiers?.bultoDisplays ?? wholesaleSettings.minDisplays;
  const unitsPerDisplay = tiers?.unitsPerDisplay ?? 12;
  const mayorista = tiers?.tiers.find((tier) => tier.key === "mayorista");
  const distribuidor = tiers?.tiers.find((tier) => tier.key === "distribuidor");
  const quoteProduct = products.find((product) => product.id === mayorista?.productId) ?? products.find((product) => product.kind === "FIXED");
  const minBultos = Math.max(1, Math.round(wholesaleSettings.minDisplays / bultoDisplays));
  // Displays del pedido más chico que se puede hacer (hoy el Paso 1): reemplaza {prueba} en los textos del admin.
  const trialDisplays = steps.length > 0 ? Math.min(...steps.map((step) => Math.max(1, step.displays))) : 3;
  const t = (value: string) => fillTokens(value, { prueba: trialDisplays });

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

  // Con la escalera cargada, precio y mínimo se cuentan por paso (los escalones viejos no aplican).
  const perBar = (step: { priceArs: number; displays: number; unitsPerDisplay: number }) => step.priceArs / Math.max(1, step.displays * step.unitsPerDisplay);
  const cheapestStep = steps.reduce<(typeof steps)[number] | null>((min, step) => (!min || perBar(step) < perBar(min) ? step : min), null);
  const priciestStep = steps.reduce<(typeof steps)[number] | null>((max, step) => (!max || perBar(step) > perBar(max) ? step : max), null);
  const smallestStep = steps.reduce<(typeof steps)[number] | null>((min, step) => (!min || step.displays < min.displays ? step : min), null);
  const stepsPriceText =
    cheapestStep && priciestStep && cheapestStep.id !== priciestStep.id
      ? `Con IVA incluido. Por barrita, de ${formatArs(Math.round(perBar(priciestStep)))} (Paso ${priciestStep.stepNumber}) a ${formatArs(Math.round(perBar(cheapestStep)))} (Paso ${cheapestStep.stepNumber}), según el paso que elijas.`
      : null;
  const stepsMinimumText = smallestStep
    ? `Elegís un paso por pedido. El más chico es el Paso ${smallestStep.stepNumber}: ${smallestStep.displays} displays.`
    : null;
  const priceText = stepsPriceText ?? (mayorista
    ? distribuidor
      ? `Dos escalones, con IVA incluido: desde 1 bulto ${formatArs(mayorista.perBultoArs)} por bulto; desde ${distribuidor.minBultos} bultos ${formatArs(distribuidor.perBultoArs)} por bulto.`
      : `Con IVA incluido: ${formatArs(mayorista.perBultoArs)} por bulto.`
    : "Con IVA incluido, en cada producto.");

  // Blanco / color alternados; entre los de color, rosado y crema (como la home minorista).
  const sectionOrder = [
    ["productos", true],
    ["perfiles", page.profiles.items.length > 0],
    ["detalles", page.reasons.items.length > 0],
    ["envios", true],
    ["empezar", page.start.items.length > 0],
    ["registro", true],
    ["kit", page.kit.items.length > 0],
    ["faq", true],
  ] as const;
  const tones: Partial<Record<(typeof sectionOrder)[number][0], SectionTone>> = {};
  let toneIndex = 0;
  for (const [key, shown] of sectionOrder) {
    if (!shown) continue;
    tones[key] = toneIndex % 2 === 0 ? "white" : toneIndex % 4 === 1 ? "pink" : "cream";
    toneIndex += 1;
  }
  const tone = (key: (typeof sectionOrder)[number][0]) => tones[key] ?? "white";

  return (
    <div className="bg-white text-brand-ink">
      {/* Cartel de arriba (Admin > Mayorista > Landing), si está cargado. */}
      {content.topbar ? <AnnouncementMarquee text={content.topbar} className="wholesale-topbar bg-brand-pink" /> : null}

      {/* Hero: con la foto de fondo (por defecto), igual que la portada de la web anterior: texto centrado sobre un velo. */}
      {(() => {
        const asBackground = page.hero.imageLayout === "fondo" && Boolean(page.hero.imageUrl);
        const beside = page.hero.imageLayout === "costado" && Boolean(page.hero.imageUrl);
        return (
          <section className={cn("relative overflow-hidden px-5", asBackground ? "flex min-h-[420px] items-center py-14 md:min-h-[520px] md:py-20 lg:min-h-[620px] lg:bg-[#FFF6F7] lg:py-16" : "bg-[#FFF0F2] py-12")}>
            {asBackground ? (
              // En la compu la foto va en un recuadro de hasta 1400 px con bordes redondeados: no se estira más que su tamaño
              // real (no se ve borrosa ni tan zoomeada). En el celular ocupa todo el fondo.
              <div className="absolute inset-0 overflow-hidden lg:inset-y-6 lg:left-1/2 lg:w-[min(1400px,calc(100%-48px))] lg:-translate-x-1/2 lg:rounded-[32px]">
                {/* eslint-disable-next-line @next/next/no-img-element -- foto del admin (Página). */}
                <picture>
                  {page.hero.desktopImageUrl ? <source media="(min-width: 1024px)" srcSet={page.hero.desktopImageUrl} /> : null}
                  <img src={page.hero.imageUrl} alt={page.hero.imageAlt} className="absolute inset-0 h-full w-full object-cover object-[center_60%]" />
                </picture>
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,rgba(255,246,247,0.9)_0%,rgba(255,246,247,0.78)_45%,rgba(255,246,247,0.45)_100%)] lg:bg-[radial-gradient(ellipse_at_50%_50%,rgba(255,246,247,0.88)_0%,rgba(255,246,247,0.7)_40%,rgba(255,246,247,0.25)_100%)]"
                />
              </div>
            ) : null}
            <div className={cn("relative mx-auto grid w-full max-w-[1120px] items-center gap-9", beside && "md:grid-cols-[1.05fr_1fr]")}>
              <div className={cn("min-w-0 text-center", beside && "md:text-left", asBackground && "mx-auto max-w-[820px] lg:max-w-[1000px]")}>
                <h1 className="mb-3.5 text-balance font-display text-[34px] leading-[1.08] md:text-[54px] lg:mb-5 lg:text-[72px]">{t(page.hero.title)}</h1>
                {page.hero.subtitle ? (
                  <p className={cn("mx-auto max-w-[640px] text-brand-ink/70 lg:text-[21px]", beside && "md:mx-0")}>{t(page.hero.subtitle)}</p>
                ) : null}
                <ul className={cn("my-[18px] flex flex-wrap justify-center gap-2 lg:my-7 lg:gap-2.5", beside && "md:justify-start")}>
                  {page.hero.badges.map((badge) => (
                    <li key={badge} className="rounded-full border border-[#F4D5DA] bg-white px-[13px] py-[5px] text-[13.5px] font-medium lg:px-4 lg:py-2 lg:text-base">
                      {t(badge)}
                    </li>
                  ))}
                  {page.hero.highlightBadge ? (
                    <li className="rounded-full border border-[#F4D5DA] bg-white px-[13px] py-[5px] text-[13.5px] font-bold lg:px-4 lg:py-2 lg:text-base">{t(page.hero.highlightBadge)}</li>
                  ) : null}
                </ul>
                {/* Uno al lado del otro y centrados; cada texto en una sola línea (la flechita no baja sola). */}
                <div className={cn("mt-1.5 flex flex-wrap justify-center gap-2.5 md:gap-3", beside && "md:justify-start")}>
                  {page.hero.primaryLabel ? (
                    <a href="#productos" className={cn(primaryButton, "whitespace-nowrap px-3 text-[13px] min-[400px]:px-4 min-[400px]:text-sm md:px-[22px] md:text-[15px] lg:px-8 lg:py-4 lg:text-[17px]")}>
                      {t(page.hero.primaryLabel)}
                    </a>
                  ) : null}
                  {page.hero.secondaryLabel ? (
                    <a href="#detalles" className={cn(outlineButton, "whitespace-nowrap px-3 text-[13px] min-[400px]:px-4 min-[400px]:text-sm md:px-[22px] md:text-[15px] lg:px-8 lg:py-4 lg:text-[17px]")}>
                      {t(page.hero.secondaryLabel)}
                    </a>
                  ) : null}
                </div>
              </div>
              {beside ? (
                <div className="min-w-0">
                  {/* eslint-disable-next-line @next/next/no-img-element -- foto del admin (Página v2). */}
                  <img src={page.hero.imageUrl} alt={page.hero.imageAlt} className="aspect-[16/10] w-full rounded-3xl object-cover" />
                </div>
              ) : null}
            </div>
          </section>
        );
      })()}

      {/* Números: franja rosa, como en /mayoristas (Nico prefirió esa vista). */}
      {page.stats.length > 0 ? (
        <div className="bg-brand-pink px-4 py-7">
          <div className={cn("mx-auto grid max-w-[1080px] grid-cols-2 gap-6", page.stats.length >= 4 ? "md:grid-cols-4" : "md:grid-cols-3")}>
            {page.stats.map((stat, index) => (
              <div key={`${stat.value}-${index}`} className="text-center">
                <p className="font-display text-3xl leading-none text-white md:text-4xl lg:text-5xl">{t(stat.value)}</p>
                <p className="mt-2 whitespace-pre-line text-xs leading-5 text-white/90 md:text-sm lg:text-base lg:leading-6">{t(stat.label)}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Productos y precios */}
      <Section id="productos" tone={tone("productos")}>
        {justRegistered ? (
          <div role="status" className="mb-6 rounded-[22px] bg-brand-mint/40 px-6 py-5 text-brand-ink">
            <p className="text-base font-extrabold">¡Listo, ya estás registrado!</p>
            <p className="mt-1 text-sm leading-6 text-brand-ink/70">Elegí tu paso y armá el pedido: tus datos ya quedan cargados en el checkout.</p>
          </div>
        ) : null}
        <Heading title={t(page.products.title)} lead={t(page.products.lead) || undefined} />
        {page.products.gallery.length > 0 ? (
          <div className="mb-8">
            {page.products.galleryTitle ? <p className="mb-3 font-bold">{t(page.products.galleryTitle)}</p> : null}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {page.products.gallery.map((item, index) => (
                <figure key={`${item.imageUrl}-${index}`} className="overflow-hidden rounded-2xl border border-[#F4D5DA] bg-white">
                  {/* eslint-disable-next-line @next/next/no-img-element -- fotos del admin (Página v2). */}
                  <img src={item.imageUrl} alt={item.caption} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                  {item.caption ? <figcaption className="px-3 py-2 text-[13px] font-semibold">{t(item.caption)}</figcaption> : null}
                </figure>
              ))}
            </div>
          </div>
        ) : null}

        {steps.length > 0 ? (
          <>
            <div className="mb-4 flex flex-col gap-3">
              {page.products.ladderEyebrow ? (
                <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-brand-pink">{t(page.products.ladderEyebrow)}</p>
              ) : null}
              <h3 className="text-balance font-display text-[30px] font-normal leading-[1.1] md:text-[40px] lg:text-[44px]">{t(page.products.ladderTitle)}</h3>
              {page.products.ladderText ? <p className="max-w-[760px] text-[15px] leading-normal text-brand-ink/70">{t(page.products.ladderText)}</p> : null}
            </div>
            <WholesaleV2StepLadder
              steps={steps}
              freeShippingFromArs={wholesaleSettings.freeShippingThresholdArs ?? null}
              pvpPerBar={page.products.pvpPerBar}
              badgeMode={page.products.badgeMode}
              markupByProduct={page.products.markupByProduct}
            />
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
      </Section>

      {/* Perfiles */}
      {page.profiles.items.length > 0 ? (
        <Section tone={tone("perfiles")}>
          <Heading title={t(page.profiles.title)} />
          <WholesaleV2BusinessProfiles items={page.profiles.items.map((item) => ({ ...item, title: t(item.title), text: t(item.text), tag: t(item.tag) }))} />
        </Section>
      ) : null}

      {/* Razones */}
      {page.reasons.items.length > 0 ? (
        <Section id="detalles" tone={tone("detalles")}>
          <Heading title={t(page.reasons.title)} />
          <div className={cn("grid items-center gap-7", page.reasons.imageUrl && "md:grid-cols-2")}>
            <div className="grid gap-4 sm:grid-cols-2">
              {page.reasons.items.map((item) => (
                <Tile key={item.title} title={t(item.title)} text={t(item.text)} />
              ))}
            </div>
            {page.reasons.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- foto del admin (Página v2).
              <img src={page.reasons.imageUrl} alt={page.reasons.imageAlt} className="w-full rounded-[22px]" loading="lazy" />
            ) : null}
          </div>
        </Section>
      ) : null}

      {/* Condiciones */}
      <Section id="envios" tone={tone("envios")}>
        <Heading title={t(page.conditions.title)} />
        <div className="grid gap-6 md:grid-cols-2">
          <Box>
            <table className="w-full border-collapse text-left text-[14.5px]">
              <tbody>
                {[
                  ["Precio", t(page.conditions.priceRow) || priceText],
                  [
                    "Pedido mínimo",
                    t(page.conditions.minimumRow) ||
                      stepsMinimumText ||
                      `${minBultos} bulto${minBultos === 1 ? "" : "s"} (${wholesaleSettings.minDisplays} displays) para mayoristas, combinando sabores.${
                      distribuidor ? ` Distribuidores: ${distribuidor.minBultos} bultos.` : ""
                    }${steps.length > 0 ? ` Pedido de prueba desde ${trialDisplays} displays.` : ""}`,
                  ],
                  ["Pago", t(page.conditions.paymentRow) || paymentText],
                  ["Envíos", t(page.conditions.shippingRow)],
                  ...page.conditions.extraRows.map((row) => [row.label, t(row.value)]),
                ]
                  .filter(([label, value]) => label && value)
                  .map(([label, value]) => (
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
            <h3 className="mt-2.5 font-display text-[22px]">{t(page.conditions.quoteTitle)}</h3>
            {page.conditions.quoteText ? <p className="mt-1 text-[15px] text-brand-ink/60">{t(page.conditions.quoteText)}</p> : null}
            {quoteProduct ? <WholesaleV2ShippingQuote productId={quoteProduct.id} productLabel={quoteProduct.name} /> : null}
            <ul className="mt-3.5 grid gap-2 text-[14.5px]">
              {page.conditions.quoteBullets.map((bullet) => (
                <li key={bullet}>• {t(bullet)}</li>
              ))}
              {freeShippingText ? <li>• {freeShippingText}</li> : null}
            </ul>
          </Box>
        </div>
      </Section>

      {/* Pasos */}
      {page.start.items.length > 0 ? (
        <Section tone={tone("empezar")}>
          <Heading title={t(page.start.title)} />
          <ol className="grid gap-5 md:grid-cols-[repeat(auto-fit,minmax(240px,1fr))]">
            {page.start.items.map((step, index) => (
              <li key={`${step.title}-${index}`} className="rounded-[22px] border border-[#F4D5DA] bg-white p-6">
                <span className="font-display text-[44px] leading-none text-brand-pink">{index + 1}</span>
                <h3 className="mt-1 font-display text-[22px]">{t(step.title)}</h3>
                <p className="mt-1 text-brand-ink/70">{t(step.text)}</p>
              </li>
            ))}
          </ol>
        </Section>
      ) : null}

      {/* Registro */}
      <Section id="registro" tone={tone("registro")}>
        <Heading title={t(page.register.title)} lead={t(page.register.lead) || undefined} />
        {/* A todo el ancho: texto a la izquierda y botón a la derecha, sin dejar el costado vacío en la compu. */}
        <Box className="grid items-center gap-5 md:grid-cols-[1fr_auto] md:gap-10">
          <div className="min-w-0">
            <h3 className="font-display text-[22px]">{t(page.register.boxTitle)}</h3>
            {page.register.chips.length > 0 ? (
              <div className="my-3.5 flex flex-wrap gap-2">
                {page.register.chips.map((chip) => (
                  <span key={chip} className="rounded-full border-2 border-[#F4D5DA] bg-white px-3.5 py-1 text-[13.5px] font-semibold">
                    {t(chip)}
                  </span>
                ))}
              </div>
            ) : null}
            {page.register.text ? <p className="max-w-[640px] text-[15px] text-brand-ink/70">{t(page.register.text)}</p> : null}
          </div>
          <Link href="/mayoristas/registro" className={cn(primaryButton, "justify-self-start md:justify-self-end")}>
            {t(page.register.buttonLabel) || "Registrar mi negocio →"}
          </Link>
        </Box>
      </Section>

      {/* Kit */}
      {page.kit.items.length > 0 ? (
        <Section id="kit" tone={tone("kit")}>
          <Heading title={t(page.kit.title)} lead={t(page.kit.lead) || undefined} />
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {page.kit.items.map((item, index) => {
              const external = Boolean(item.downloadUrl);
              return (
                <a
                  key={`${item.imageUrl}-${index}`}
                  href={item.downloadUrl || item.imageUrl}
                  {...(external ? { target: "_blank", rel: "noopener noreferrer" } : { download: "" })}
                  className="group overflow-hidden rounded-[18px] border border-[#F4D5DA] bg-white transition hover:-translate-y-0.5 hover:shadow-[0_12px_24px_rgba(32,32,32,0.08)]"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- material descargable del admin. */}
                  <img src={item.imageUrl} alt={item.title} className="aspect-square w-full object-cover" loading="lazy" />
                  <div className="px-3.5 py-3 text-[14.5px] font-semibold">
                    {t(item.title)}
                    <small className="mt-0.5 flex items-center gap-1 font-bold text-[#E06A74]">
                      {item.note ? <span className="font-normal text-brand-ink/55">{item.note} ·</span> : null}
                      {external ? "Abrir ↗" : "Descargar ↓"}
                    </small>
                  </div>
                </a>
              );
            })}
          </div>
        </Section>
      ) : null}

      {/* FAQ */}
      <Section id="faq" tone={tone("faq")}>
        <Heading title={t(page.faq.title)} />
        <div className="space-y-2.5">
          {[
            {
              q: "¿Cuál es el pedido mínimo?",
              a: t(page.conditions.minimumRow) || stepsMinimumText || `Mayoristas: ${minBultos} bulto${minBultos === 1 ? "" : "s"} (${wholesaleSettings.minDisplays} displays, ${(wholesaleSettings.minDisplays * unitsPerDisplay).toLocaleString("es-AR")} barritas).${
                distribuidor ? ` Distribuidores: ${distribuidor.minBultos} bultos.` : ""
              }${steps.length > 0 ? ` Si recién empezás, podés hacer un pedido de prueba desde ${trialDisplays} displays.` : ""}`,
            },
            stepsPriceText || page.conditions.priceRow
              ? { q: "¿Cuánto sale cada barrita?", a: t(page.conditions.priceRow) || stepsPriceText! }
              : mayorista
              ? {
                  q: "¿Cuánto sale cada barrita?",
                  a: `${formatArs(mayorista.perUnitArs)} para comercios${distribuidor ? ` y ${formatArs(distribuidor.perUnitArs)} para distribuidores` : ""}.`,
                }
              : null,
            { q: "¿Cómo se paga?", a: t(page.conditions.paymentRow) || paymentText },
            ...page.faq.items.map((item) => ({ q: t(item.question), a: t(item.answer) })),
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

      <WholesaleCartPruner productIds={products.map((product) => product.id)} />
      <WholesaleOrderBar products={products} minDisplays={wholesaleSettings.minDisplays} />
    </div>
  );
}
