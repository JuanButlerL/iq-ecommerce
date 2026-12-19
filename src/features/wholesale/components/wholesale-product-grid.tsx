"use client";

import Link from "next/link";
import { ShoppingCart } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { HomeProductsScroller } from "@/features/catalog/components/home-products-scroller";
import { HOME_PRODUCTS_GRID_LIMIT } from "@/features/catalog/lib/home-products";
import { ProductCardActionsView } from "@/features/catalog/components/product-card-actions-view";
import { ProductPrice } from "@/features/catalog/components/product-price";
import { useHydratedWholesaleCart, useWholesaleCartStore } from "@/features/wholesale/cart-store";
import { trackWholesaleAddToCart } from "@/lib/integrations/wholesale-commerce-tracking";
import { cn } from "@/lib/utils/cn";
import { formatArs } from "@/lib/utils/currency";
import { getWholesaleProductTheme, type WholesaleProductTheme } from "@/features/wholesale/product-theme";
import { buildWholesaleCartRules, resolveCartLines, resolveWholesaleTexts, wholesaleAddBlockReason, type WholesaleCartRules, type WholesaleProductTextOverrides, type WholesaleSaleProduct } from "@/features/wholesale/bundles";

export type WholesaleGridProduct = WholesaleSaleProduct & {
  // Colores del producto de la tienda vinculado; sin vínculo se usan los del sabor.
  theme?: WholesaleProductTheme | null;
};

export function wholesaleProductHref(id: string) {
  return `/mayoristas/productos/${id}`;
}

type StepMap = WholesaleCartRules;

function WholesaleProductCardActions({ product, accent, texts, stepMap }: { product: WholesaleGridProduct; accent: string; texts: WholesaleProductTextOverrides; stepMap: StepMap }) {
  const { items } = useHydratedWholesaleCart();
  // Es un paso de la escalera por pedido: con otro paso en el carrito, este no se suma.
  const blocked = wholesaleAddBlockReason(product.id, stepMap, items.map((item) => item.productId));
  if (blocked && !items.some((item) => item.productId === product.id)) {
    return (
      <p className="flex min-h-11 items-center justify-center rounded-[0.9rem] bg-brand-ink/5 px-3 py-2 text-center text-xs font-bold leading-4 text-brand-ink/55">
        {blocked}
      </p>
    );
  }
  // La caja a elección se arma en su ficha: ahí se eligen los sabores.
  if (product.kind === "CUSTOM") {
    return (
      <Link
        href={wholesaleProductHref(product.id)}
        className="flex h-11 w-full items-center justify-center rounded-[0.9rem] bg-brand-pink text-sm font-extrabold text-white transition hover:bg-[#EA737D]"
      >
        {texts.buttonLabel}
      </Link>
    );
  }

  return <WholesaleFixedCardActions product={product} accent={accent} texts={texts} />;
}

function WholesaleFixedCardActions({ product, accent, texts }: { product: WholesaleGridProduct; accent: string; texts: WholesaleProductTextOverrides }) {
  const { items } = useHydratedWholesaleCart();
  const setQuantity = useWholesaleCartStore((state) => state.setQuantity);
  const quantity = items.find((item) => item.key === product.id)?.quantity ?? 0;
  const [added, setAdded] = useState(false);
  const addOne = () => {
    if (product.maxPerOrder && quantity >= product.maxPerOrder) return;
    setQuantity(product.id, quantity + 1);
    trackWholesaleAddToCart({ productId: product.id, productName: product.name, priceArs: product.priceArs, quantity: 1 });
  };

  return (
    <ProductCardActionsView
      quantity={quantity}
      added={added}
      accent={accent}
      buttonLabel={texts.linkLabel}
      // Solo si se cargó en el admin: el de siempre se achica solo en pantallas angostas.
      addLabel={product.buttonLabel.trim() || undefined}
      productHref={wholesaleProductHref(product.id)}
      onAdd={() => {
        addOne();
        setAdded(true);
        window.setTimeout(() => setAdded(false), 1200);
      }}
      onDecrease={() => setQuantity(product.id, quantity - 1)}
      onIncrease={addOne}
    />
  );
}

// Misma tarjeta que la home minorista (HomeFeaturedSlotCard): mismas medidas, foto a sangre y colores del producto.
function WholesaleProductCard({ product, inScroller, stepMap }: { product: WholesaleGridProduct; inScroller: boolean; stepMap: StepMap }) {
  const theme = product.theme ?? getWholesaleProductTheme(product.name);
  const href = wholesaleProductHref(product.id);
  // Cada texto sale del admin; si el campo está vacío, el automático de siempre.
  const texts = resolveWholesaleTexts(product);

  return (
    <article
      className={cn(
        "group flex h-auto w-[82%] min-w-0 shrink-0 snap-start self-stretch flex-col overflow-hidden rounded-[2rem] border bg-white transition-all duration-200 hover:-translate-y-1",
        inScroller ? "md:w-[calc((100%_-_1.25rem)/2)] xl:w-[calc((100%_-_3.75rem)/4)]" : "md:h-full md:w-auto md:shrink",
        product.highlighted ? "border-brand-pink/60 shadow-[0_20px_48px_rgba(244,137,145,0.2)] ring-1 ring-brand-pink/20" : "border-brand-ink/10 shadow-card",
      )}
      style={{ backgroundColor: theme.surface, color: theme.text }}
    >
      <Link href={href} className="relative aspect-[4/3] overflow-hidden">
        {product.highlighted && !product.soldOut ? (
          <span className="absolute left-4 top-4 z-10 rounded-full bg-brand-pink px-4 py-2 text-[11px] font-extrabold uppercase tracking-[0.16em] text-white shadow-soft">
            Más elegido
          </span>
        ) : null}
        {product.soldOut ? (
          <span className="absolute left-4 top-4 z-10 rounded-full bg-brand-ink px-4 py-2 text-[11px] font-extrabold uppercase tracking-[0.16em] text-white shadow-soft">
            Sin stock
          </span>
        ) : null}
        {product.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- misma imagen y comportamiento que la tarjeta de la tienda.
          <img
            src={product.imageUrl}
            alt={product.imageAlt || product.name}
            className="absolute inset-0 h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
          />
        ) : null}
      </Link>
      <div className="flex flex-1 flex-col gap-4 p-6">
        <div className="space-y-2">
          <p className="text-xs font-extrabold uppercase tracking-[0.22em]" style={{ color: theme.accent }}>
            {texts.label}
          </p>
          <Link href={href} className="block">
            <h3 className="font-display text-2xl leading-tight">{product.name}</h3>
          </Link>
          {texts.subtitle ? <p className="whitespace-pre-line text-sm font-bold leading-6 text-brand-ink">{texts.subtitle}</p> : null}
          {product.description ? <p className="whitespace-pre-line text-sm leading-6 text-brand-ink/80">{product.description}</p> : null}
        </div>
        <div className="mt-auto space-y-4">
          <div className="space-y-3">
            <div>
              <ProductPrice className="text-lg font-extrabold" priceArs={product.priceArs} />
              {texts.priceNote ? <p className="mt-1 text-xs font-semibold uppercase tracking-[0.14em] text-brand-ink/45">{texts.priceNote}</p> : null}
            </div>
            {product.soldOut ? (
              <p className="flex h-11 items-center justify-center rounded-[0.9rem] bg-brand-ink/5 text-sm font-extrabold text-brand-ink/50">Volvé pronto</p>
            ) : (
              <WholesaleProductCardActions product={product} accent={theme.accent} texts={texts} stepMap={stepMap} />
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

export function WholesaleProductGrid({ products, minDisplays, stepMap }: { products: WholesaleGridProduct[]; minDisplays: number; stepMap?: StepMap }) {
  const map = stepMap ?? buildWholesaleCartRules(products);
  return (
    <>
      <HomeProductsScroller itemCount={products.length}>
        {products.map((product) => (
          <WholesaleProductCard key={product.id} product={product} inScroller={products.length > HOME_PRODUCTS_GRID_LIMIT} stepMap={map} />
        ))}
      </HomeProductsScroller>
      <p className="mt-5 text-center text-sm text-brand-ink/60">
        Precios con IVA incluido. Pedido mínimo: {minDisplays} display{minDisplays === 1 ? "" : "s"} en total
        {products.some((product) => product.displays >= minDisplays) ? " (un bulto o una caja ya lo cumplen)" : ""}, podés combinar productos.
      </p>
    </>
  );
}

// Barra fija con el pedido en curso. Recibe todos los productos a la venta para calcular bien el subtotal.
export function WholesaleOrderBar({
  products,
  minDisplays,
  cartHref = "/mayoristas/carrito",
}: {
  products: WholesaleGridProduct[];
  minDisplays: number;
  cartHref?: string;
}) {
  const { items } = useHydratedWholesaleCart();
  const lines = resolveCartLines(items, products).filter((line) => !line.problem);
  const displays = lines.reduce((sum, line) => sum + line.displays, 0);
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotalArs, 0);
  // El Paso 1 / pedido de prueba va solo y no tiene mínimo.
  const isTrialOrder = lines.length === 1 && Boolean(lines[0]!.product.goesAlone);
  const missing = isTrialOrder ? 0 : Math.max(0, minDisplays - displays);
  const barRef = useRef<HTMLDivElement>(null);

  // Con la barra a la vista, el botón flotante de WhatsApp sube y queda arriba de ella (no se pisan).
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const root = document.documentElement;
    const update = () => root.style.setProperty("--order-bar-h", `${bar.offsetHeight}px`);
    update();
    root.classList.add("has-order-bar");
    const observer = new ResizeObserver(update);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.classList.remove("has-order-bar");
    };
  }, [displays]);

  if (displays === 0) {
    return null;
  }

  return (
    <>
      {/* Espacio para que la barra fija no tape el final de la página. */}
      <div aria-hidden="true" className="h-24" />
      <div ref={barRef} className="fixed inset-x-0 bottom-0 z-40 border-t border-brand-ink/10 bg-white/95 px-4 py-3 shadow-[0_-8px_24px_rgba(44,34,65,0.08)] backdrop-blur">
        <div className="mx-auto flex max-w-[1080px] items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-extrabold tabular-nums text-brand-ink">
              {displays} display{displays === 1 ? "" : "s"} · {formatArs(subtotal)}
            </p>
            <p role="status" aria-live="polite" className={cn("text-xs", missing > 0 ? "font-bold text-brand-pink" : "text-brand-ink/55")}>
              {missing > 0 ? (missing === 1 ? "Te falta 1 display para el mínimo" : `Te faltan ${missing} displays para el mínimo`) : isTrialOrder ? "Pedido de prueba" : "Llegaste al mínimo"}
            </p>
          </div>
          <Link
            href={cartHref}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-brand-pink px-5 py-3 text-sm font-extrabold text-white shadow-soft transition hover:bg-[#ea737d]"
          >
            <ShoppingCart className="h-4 w-4" aria-hidden="true" />
            Ver pedido
          </Link>
        </div>
      </div>
    </>
  );
}
