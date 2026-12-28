"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Product, ProductImage, ShippingRule, ShippingRuleProvince, StoreSettings } from "@prisma/client";
import { AlertCircle } from "lucide-react";

import { TrackEventOnView } from "@/components/analytics/track-event-on-view";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { announceCartItemAdded } from "@/features/cart/cart-feedback-event";
import { PRESET_CART_PARAM } from "@/features/cart/lib/preset-cart";
import { useCartStore } from "@/features/cart/store";
import type { ProductAvailability } from "@/features/catalog/combo-stock";
import { CartComboDetails, cartLineMaxQuantity } from "@/features/cart/components/cart-combo-details";
import { isComboProduct } from "@/features/catalog/lib/combo";
import { ProductPrice } from "@/features/catalog/components/product-price";
import { summarizeProductLines, type ProductPricing } from "@/features/catalog/lib/product-discount";
import { trackEvent } from "@/lib/integrations/google-analytics/client";
import { trackAddToCart } from "@/lib/integrations/commerce-tracking";
import { formatArs } from "@/lib/utils/currency";
import { calculateShippingQuote } from "@/features/cart/lib/shipping";
import { usePostalCodeInfo } from "@/features/logistics/components/use-postal-code";
import { useShippingOptions } from "@/features/logistics/components/shipping-picker";
import { FREE_SHIPPING_LINK_PARAM, FREE_SHIPPING_LINK_STORAGE_KEY } from "@/features/free-shipping-links/constants";
import { formatArgentinaDateTime } from "@/lib/utils/datetime";
import { getBrowserMarketingContext } from "@/lib/marketing/client";
import { WELCOME_POPUP_EMAIL_STORAGE_KEY } from "@/lib/marketing/welcome-popup-copy";

type ProductWithImages = Product & { images: ProductImage[] } & ProductPricing & ProductAvailability;
type SettingsWithRule = Omit<StoreSettings, "bankTransferDiscountPercentage"> & {
  bankTransferDiscountPercentage: number;
  activeShippingRule: (ShippingRule & { provinces: ShippingRuleProvince[] }) | null;
};

type CartPageProps = {
  products: ProductWithImages[];
  settings: SettingsWithRule;
  recoveryToken?: string;
  freeShippingLinkToken?: string;
  presetItems?: Array<{ productId: string; quantity: number }>;
};

type FreeShippingLink = {
  token: string;
  email: string;
  expiresAt: string;
};

const cartFallbackImageMap: Record<string, string> = {
  CACAO: "/home/cacao.webp",
  BANANA: "/home/banana.webp",
  PEANUT: "/home/mani.webp",
};

function cartSignature(items: Array<{ productId: string; quantity: number }>) {
  return [...items]
    .sort((left, right) => left.productId.localeCompare(right.productId))
    .map((item) => `${item.productId}:${item.quantity}`)
    .join("|");
}

export function CartPage({ products, settings, recoveryToken, freeShippingLinkToken, presetItems = [] }: CartPageProps) {
  const router = useRouter();
  const emailInputRef = useRef<HTMLInputElement>(null);
  const items = useCartStore((state) => state.items);
  const addItem = useCartStore((state) => state.addItem);
  const updateItem = useCartStore((state) => state.updateItem);
  const removeItem = useCartStore((state) => state.removeItem);
  const replaceItems = useCartStore((state) => state.replaceItems);
  const [province, setProvince] = useState("Buenos Aires");
  // El cliente carga su CP; la provincia sale de la tabla de CP (no tiene que elegirla ni adivinar).
  const [postalCode, setPostalCode] = useState("");
  const postalInfo = usePostalCodeInfo(postalCode);
  const [email, setEmail] = useState("");
  const [capturedEmail, setCapturedEmail] = useState("");
  const [captureError, setCaptureError] = useState("");
  const [isCapturing, setIsCapturing] = useState(false);
  const [isRecoveringCart, setIsRecoveringCart] = useState(Boolean(recoveryToken));
  const [freeShippingToken, setFreeShippingToken] = useState<string | null>(null);
  const [recoveryCartSignature, setRecoveryCartSignature] = useState("");
  const [freeShippingLink, setFreeShippingLink] = useState<FreeShippingLink | null>(null);

  const detailedItems = useMemo(
    () =>
      items
        .map((item) => ({
          cart: item,
          product: products.find((product) => product.id === item.productId),
        }))
        .filter((entry): entry is { cart: typeof items[number]; product: ProductWithImages } => Boolean(entry.product)),
    [items, products],
  );
  const suggestedProducts = useMemo(() => {
    const selectedProductIds = new Set(items.map((item) => item.productId));

    return products.filter(
      (product) =>
        product.active &&
        product.visible &&
        !product.manualSoldOut &&
        !isComboProduct(product) &&
        !selectedProductIds.has(product.id),
    );
  }, [items, products]);

  // Pre-filled cart link (ads): replace the cart once, after the saved cart was
  // read from the browser, then drop the parameter so a reload does not re-apply it.
  const presetApplied = useRef(false);
  useEffect(() => {
    if (presetApplied.current || presetItems.length === 0) {
      return;
    }

    const apply = () => {
      if (presetApplied.current) return;
      presetApplied.current = true;
      replaceItems(presetItems);
      const url = new URL(window.location.href);
      url.searchParams.delete(PRESET_CART_PARAM);
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    };

    if (useCartStore.persist.hasHydrated()) {
      apply();
      return;
    }

    return useCartStore.persist.onFinishHydration(apply);
  }, [presetItems, replaceItems]);

  useEffect(() => {
    if (!recoveryToken) {
      return;
    }

    let isMounted = true;
    const token = recoveryToken;

    async function recoverCart() {
      try {
        const response = await fetch(`/api/cart-recovery/${encodeURIComponent(token)}`);
        const payload = await response.json();

        if (!response.ok) {
          throw new Error(payload.error || "No se pudo recuperar el carrito.");
        }

        if (!isMounted) {
          return;
        }

        replaceItems(payload.data.items);
        setFreeShippingToken(payload.data.freeShippingToken ?? null);
        setRecoveryCartSignature(cartSignature(payload.data.items));
        setEmail(payload.data.email);
        setCapturedEmail(payload.data.email);
        window.localStorage.setItem(WELCOME_POPUP_EMAIL_STORAGE_KEY, payload.data.email);

        if (payload.data.province) {
          setProvince(payload.data.province);
        }

        setCaptureError("");
      } catch (error) {
        if (!isMounted) {
          return;
        }

        setCaptureError(error instanceof Error ? error.message : "No se pudo recuperar el carrito.");
      } finally {
        if (isMounted) {
          setIsRecoveringCart(false);
        }
      }
    }

    recoverCart();

    return () => {
      isMounted = false;
    };
  }, [recoveryToken, replaceItems]);

  // Free shipping link from the admin: keep the token in the browser while the
  // customer picks products, and check it is still valid before showing it.
  useEffect(() => {
    let storedToken: string | null = null;

    try {
      storedToken = window.localStorage.getItem(FREE_SHIPPING_LINK_STORAGE_KEY);

      if (freeShippingLinkToken) {
        window.localStorage.setItem(FREE_SHIPPING_LINK_STORAGE_KEY, freeShippingLinkToken);
      }
    } catch {
      // Storage unavailable: the link still works for this visit.
    }

    if (freeShippingLinkToken) {
      const url = new URL(window.location.href);
      url.searchParams.delete(FREE_SHIPPING_LINK_PARAM);
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }

    const token = freeShippingLinkToken ?? storedToken;

    if (!token) {
      return;
    }

    let isMounted = true;
    const linkToken = token;

    async function loadFreeShippingLink() {
      try {
        const response = await fetch(`/api/free-shipping-links/${encodeURIComponent(linkToken)}`);
        const payload = await response.json();

        if (!isMounted) {
          return;
        }

        if (!response.ok) {
          try {
            window.localStorage.removeItem(FREE_SHIPPING_LINK_STORAGE_KEY);
          } catch {}

          if (freeShippingLinkToken) {
            setCaptureError(payload.error || "El link de envío gratis venció o ya fue usado.");
          }
          return;
        }

        setFreeShippingLink({ token: linkToken, email: payload.data.email, expiresAt: payload.data.expiresAt });
        setEmail((current) => current || payload.data.email);
      } catch {
        // Network error: the checkout validates the link again anyway.
      }
    }

    void loadFreeShippingLink();

    return () => {
      isMounted = false;
    };
  }, [freeShippingLinkToken]);

  useEffect(() => {
    if (recoveryToken || capturedEmail) {
      return;
    }

    const storedEmail = window.localStorage.getItem(WELCOME_POPUP_EMAIL_STORAGE_KEY)?.trim().toLowerCase() ?? "";

    if (!storedEmail) {
      return;
    }

    setEmail((current) => current || storedEmail);
    setCapturedEmail(storedEmail);
  }, [capturedEmail, recoveryToken]);

  // Buy X pay Y product promos are resolved per line; free units may or may not count toward free shipping.
  const productTotals = summarizeProductLines(
    detailedItems.map((item) => ({ ...item.product, quantity: item.cart.quantity })),
  );
  const subtotal = productTotals.subtotalArs;
  const freeShippingSubtotal = productTotals.freeShippingSubtotalArs;
  useEffect(() => {
    if (postalInfo.status === "found" && postalInfo.province) setProvince(postalInfo.province);
  }, [postalInfo.status, postalInfo.province]);
  const shippingItems = useMemo(
    () => detailedItems.map(({ cart }) => ({ productId: cart.productId, quantity: cart.quantity })),
    [detailedItems],
  );
  const shippingState = useShippingOptions({
    enabled: postalInfo.status === "found" && Boolean(postalInfo.province),
    channel: "RETAIL",
    postalCode,
    province: postalInfo.province ?? province,
    locality: postalInfo.localities.length === 1 ? postalInfo.localities[0] : "",
    items: shippingItems,
  });
  // Con la logística prendida, el envío es la opción más barata para ese CP.
  const freshCheapest =
    shippingState.status === "ready" && shippingState.options.length
      ? shippingState.options.reduce((min, option) => (option.carrierPriceArs < min.carrierPriceArs ? option : min))
      : null;
  // Mientras recalcula (cambió la cantidad) se sigue mostrando el último precio, para que no titile.
  const cpDigits = postalCode.replace(/\D/g, "").slice(0, 4);
  const [lastCheapest, setLastCheapest] = useState<{ cp: string; option: NonNullable<typeof freshCheapest>; multiple: boolean } | null>(null);
  useEffect(() => {
    if (freshCheapest) setLastCheapest({ cp: cpDigits, option: freshCheapest, multiple: shippingState.status === "ready" && shippingState.options.length > 1 });
    else if (shippingState.status !== "loading") setLastCheapest(null);
  }, [freshCheapest, cpDigits, shippingState]);
  const cheapestOption = freshCheapest ?? (shippingState.status === "loading" && lastCheapest?.cp === cpDigits ? lastCheapest.option : null);
  const hasSeveralOptions =
    shippingState.status === "ready" ? shippingState.options.length > 1 : Boolean(cheapestOption && lastCheapest?.multiple);
  const shippingQuote = calculateShippingQuote(
    subtotal,
    province,
    settings,
    freeShippingSubtotal,
    cheapestOption ? cheapestOption.carrierPriceArs : null,
  );
  const hasRecoveryFreeShipping = Boolean(freeShippingToken) && recoveryCartSignature === cartSignature(items);
  const checkoutEmail = capturedEmail || email.trim();
  // The link only applies to the email it was generated for.
  const hasLinkFreeShipping =
    !hasRecoveryFreeShipping &&
    Boolean(freeShippingLink) &&
    (email.trim() || checkoutEmail).toLowerCase() === freeShippingLink?.email;
  // Hasta que carga el CP no hay precio de envío real: no se suma uno inventado.
  const shippingKnown = Boolean(cheapestOption) || (postalInfo.status === "found" && shippingState.status === "disabled");
  const displayedShippingArs =
    hasRecoveryFreeShipping || hasLinkFreeShipping || (!shippingKnown && !shippingQuote.freeShippingReached) ? 0 : shippingQuote.shippingArs;
  const total = subtotal + displayedShippingArs;
  const checkoutParams = new URLSearchParams({ province });
  if (postalInfo.status === "found") checkoutParams.set("cp", postalCode.replace(/\D/g, "").slice(0, 4));

  if (checkoutEmail) {
    checkoutParams.set("email", checkoutEmail);
  }
  if (hasRecoveryFreeShipping && freeShippingToken) {
    checkoutParams.set("recoveryBenefit", freeShippingToken);
  } else if (freeShippingLink) {
    checkoutParams.set("recoveryBenefit", freeShippingLink.token);
  }

  const checkoutHref = `/checkout?${checkoutParams.toString()}`;
  const amountToShippingDiscount = shippingQuote.shippingDiscountThresholdArs
    ? Math.max(0, shippingQuote.shippingDiscountThresholdArs - freeShippingSubtotal)
    : 0;
  const amountToFreeShipping = Math.max(0, settings.freeShippingThreshold - freeShippingSubtotal);
  const oneMoreUnitReachesFreeShipping =
    amountToFreeShipping > 0 &&
    products.some((product) => {
      const label = `${product.homeVarietyLabel ?? ""} ${product.name}`.toLocaleLowerCase("es");
      return !product.manualSoldOut && !label.includes("mix") && product.priceArs >= amountToFreeShipping;
    });
  const freeShippingNudge =
    amountToFreeShipping <= 0
      ? "Ya tenés envío gratis."
      : oneMoreUnitReachesFreeShipping
        ? "Sumá una unidad más para llegar al envío gratis y tener la semana resuelta."
        : `El pedido todavía no alcanza el envío gratis. Envío gratis desde: ${formatArs(settings.freeShippingThreshold)}.`;

  const shippingNudge = shippingQuote.freeShippingReached
    ? "Ya tenés envío gratis."
    : shippingQuote.shippingDiscountReached
      ? `Tenés ${shippingQuote.shippingDiscountPercentage}% off en el envío. Si llegás a ${formatArs(settings.freeShippingThreshold)}, el envío es gratis.`
      : amountToShippingDiscount > 0 && shippingQuote.shippingDiscountPercentage > 0
        ? `Sumá un producto más y activá ${shippingQuote.shippingDiscountPercentage}% off en el envío.`
        : freeShippingNudge;

  async function captureCartRecovery(emailToCapture: string, options: { silent?: boolean } = {}) {
    const trimmedEmail = emailToCapture.trim().toLowerCase();

    if (!trimmedEmail || detailedItems.length === 0) {
      return false;
    }

    if (!options.silent) {
      setIsCapturing(true);
      setCaptureError("");
    }

    try {
      const response = await fetch("/api/cart-recovery", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: trimmedEmail,
          province,
          marketing: getBrowserMarketingContext() ?? undefined,
          items: detailedItems.map(({ cart }) => ({
            productId: cart.productId,
            quantity: cart.quantity,
          })),
        }),
      });
      const payload = await response.json();

      if (!response.ok) {
        throw new Error(payload.error || "No pudimos guardar tu carrito.");
      }

      setCapturedEmail(payload.data.email);
      window.localStorage.setItem(WELCOME_POPUP_EMAIL_STORAGE_KEY, payload.data.email);
      return true;
    } catch (error) {
      if (!options.silent) {
        setCaptureError(error instanceof Error ? error.message : "No pudimos validar el email.");
      }

      return false;
    } finally {
      if (!options.silent) {
        setIsCapturing(false);
      }
    }
  }

  async function handleContinueCheckout() {
    const trimmedEmail = email.trim().toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setCaptureError("Ingresá un email válido para continuar con la compra.");
      emailInputRef.current?.focus();
      return;
    }

    const wasCaptured = await captureCartRecovery(trimmedEmail);

    if (!wasCaptured) {
      return;
    }

    router.push(checkoutHref);
  }

  useEffect(() => {
    if (!capturedEmail || detailedItems.length === 0) {
      return;
    }

    const timeout = window.setTimeout(() => {
      captureCartRecovery(capturedEmail, { silent: true });
    }, 900);

    return () => window.clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capturedEmail, province, items]);

  if (isRecoveringCart) {
    return (
      <EmptyState
        title="Estamos recuperando tu carrito"
        description="En unos segundos vas a ver los productos que habías seleccionado."
        actionHref="/#productos"
        actionLabel="Ver productos"
      />
    );
  }

  if (detailedItems.length === 0) {
    return freeShippingLink ? (
      <EmptyState
        title="Tenés envío gratis"
        description={`Elegí tus barritas y comprá con ${freeShippingLink.email}. El envío es gratis hasta el ${formatArgentinaDateTime(new Date(freeShippingLink.expiresAt))}`}
        actionHref="/#productos"
        actionLabel="Ver productos"
      />
    ) : (
      <EmptyState
        title="Tu carrito está vacío"
        description="Elegí una de nuestras barritas y avanzá con un checkout rápido por transferencia."
        actionHref="/#productos"
        actionLabel="Ver productos"
      />
    );
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1.4fr_0.8fr]">
      <TrackEventOnView
        eventName="view_cart"
        params={{
          currency: "ARS",
          value: subtotal,
          items: detailedItems.map(({ cart, product }) => ({
            item_id: product.id,
            item_name: product.name,
            item_category: "Productos",
            price: product.priceArs,
            quantity: cart.quantity,
          })),
        }}
      />
      <div className="space-y-4">
        {detailedItems.map(({ cart, product }) => (
          <Card key={product.id} className="p-4 md:p-5">
            <div className="grid grid-cols-[56px_minmax(0,1fr)] items-start gap-x-4 gap-y-2 md:grid-cols-[80px_minmax(0,1fr)_120px] md:items-center md:gap-5">
              <div className="relative mt-1 h-14 w-14 shrink-0 overflow-hidden bg-white md:h-20 md:w-20 md:rounded-[1.25rem]">
                <img
                  src={product.images[0]?.publicUrl ?? cartFallbackImageMap[product.colorTheme]}
                  alt={product.images[0]?.altText ?? product.name}
                  className="h-full w-full object-contain p-0.5 md:p-2"
                  onError={(event) => {
                    event.currentTarget.onerror = null;
                    event.currentTarget.src = cartFallbackImageMap[product.colorTheme];
                  }}
                />
              </div>

              <div className="min-w-0">
                <h2 className="text-[0.95rem] font-medium leading-[1.16] text-brand-ink md:text-lg md:font-extrabold md:leading-6">
                  {product.name}
                </h2>
                <p className="mt-1 break-words text-xs font-extrabold leading-4 text-emerald-700 md:leading-5 md:text-sm">Seleccionado por nutricionistas - Sin sellos</p>
                <CartComboDetails product={product} selection={cart.selection} />
                <p className="mt-2 text-[0.95rem] leading-none text-brand-ink md:mt-1 md:text-sm md:text-brand-ink/60">
                  <ProductPrice
                    priceArs={product.priceArs}
                    listPriceArs={product.listPriceArs}
                    discountPercentage={product.activeDiscountPercentage}
                    buyQuantity={product.activeBuyQuantity}
                    payQuantity={product.activePayQuantity}
                    quantity={cart.quantity}
                  />
                </p>
              </div>

              <div className="col-span-2 mt-1 flex flex-row-reverse items-center justify-between gap-3 border-t border-brand-ink/8 pt-3 md:col-span-1 md:mt-0 md:flex-col md:items-end md:justify-self-end md:border-0 md:pt-0">
                <button
                  type="button"
                  className="text-[0.95rem] font-normal leading-none text-brand-ink/70 underline underline-offset-2 hover:text-brand-pink"
                  onClick={() => {
                    trackEvent("remove_from_cart", {
                      currency: "ARS",
                      value: product.priceArs * cart.quantity,
                      items: [
                        {
                          item_id: product.id,
                          item_name: product.name,
                          item_category: "Productos",
                          price: product.priceArs,
                          quantity: cart.quantity,
                        },
                      ],
                    });
                    removeItem(product.id);
                  }}
                >
                  Borrar
                </button>

                <div className="inline-flex items-center border border-brand-ink/15 bg-white">
                  <button
                    type="button"
                    className="flex h-9 w-9 items-center justify-center text-xl font-light text-brand-ink/70"
                    onClick={() => updateItem(product.id, Math.max(cart.quantity - 1, 1))}
                  >
                    -
                  </button>
                  <span className="flex h-9 min-w-10 items-center justify-center text-base font-medium text-brand-ink">
                    {cart.quantity}
                  </span>
                  <button
                    type="button"
                    className="flex h-9 w-9 items-center justify-center text-xl font-light text-brand-ink/70"
                    onClick={() => {
                      if (cart.quantity >= cartLineMaxQuantity(product)) return;
                      updateItem(product.id, cart.quantity + 1);
                      trackAddToCart({
                        productId: product.id,
                        productName: product.name,
                        priceArs: product.priceArs,
                        quantity: 1,
                      });
                    }}
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
          </Card>
        ))}

        {suggestedProducts.length > 0 ? (
          <div className="rounded-[1.65rem] border border-brand-ink/8 bg-white p-4 shadow-[0_10px_26px_rgba(44,34,65,0.04)]">
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="text-sm font-extrabold leading-5 text-brand-ink">Sumar otro sabor</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {suggestedProducts.map((product) => {
                const productLabel = product.homeVarietyLabel?.trim() || product.name;
                const image = product.images[0];
                const fallbackImage = cartFallbackImageMap[product.colorTheme];

                return (
                  <div
                    key={product.id}
                    className="grid grid-cols-[58px_minmax(0,1fr)_92px] items-center gap-3 rounded-[1.25rem] border border-brand-ink/8 bg-brand-cream/35 p-3 transition hover:border-brand-pink/30 hover:bg-white hover:shadow-[0_12px_30px_rgba(44,34,65,0.06)]"
                  >
                    <div className="h-14 w-14 overflow-hidden rounded-[1rem] bg-white shadow-[0_8px_18px_rgba(44,34,65,0.06)]">
                      <img
                        src={image?.publicUrl ?? fallbackImage}
                        alt={image?.altText ?? product.name}
                        className="h-full w-full object-contain p-1.5"
                        onError={(event) => {
                          event.currentTarget.onerror = null;
                          event.currentTarget.src = fallbackImage;
                        }}
                      />
                    </div>

                    <div className="min-w-0">
                      <p className="truncate text-[0.92rem] font-extrabold leading-5 text-brand-ink">{productLabel}</p>
                      <p className="mt-1 text-sm font-bold text-brand-ink/55">
                        <ProductPrice
                          priceArs={product.priceArs}
                          listPriceArs={product.listPriceArs}
                          discountPercentage={product.activeDiscountPercentage}
                          buyQuantity={product.activeBuyQuantity}
                          payQuantity={product.activePayQuantity}
                          showBadge={false}
                        />
                      </p>
                    </div>

                    <div className="inline-flex items-center justify-self-end rounded-full border border-brand-ink/12 bg-white shadow-[0_8px_18px_rgba(44,34,65,0.05)]">
                      <button
                        type="button"
                        className="flex h-9 w-8 cursor-not-allowed items-center justify-center text-lg font-light text-brand-ink/25"
                        disabled
                        aria-label={`${productLabel} todavia no esta en el carrito`}
                      >
                        -
                      </button>
                      <span className="flex h-9 min-w-7 items-center justify-center text-sm font-extrabold text-brand-ink/55">
                        0
                      </span>
                      <button
                        type="button"
                        className="flex h-9 w-8 items-center justify-center text-lg font-light text-brand-pink transition hover:text-brand-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-pink/30"
                        aria-label={`Agregar ${productLabel} al carrito`}
                        onClick={() => {
                          addItem(product.id, 1);
                          announceCartItemAdded({ productName: product.name, quantity: 1 });
                          trackAddToCart({
                            productId: product.id,
                            productName: product.name,
                            priceArs: product.priceArs,
                            quantity: 1,
                          });
                        }}
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
            <Link
              href="/#productos"
              className="inline-flex w-full items-center justify-center rounded-full border border-brand-pink/28 bg-white px-4 py-2.5 text-sm font-extrabold text-brand-pink transition hover:border-brand-pink hover:bg-brand-pink/6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-pink/30"
            >Ver más productos</Link>
        )}
      </div>

      <Card className="h-fit space-y-5 p-5 md:p-6">
        <div>
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-brand-ink/50">Resumen</p>
          <div className="mt-4 space-y-3 text-sm text-brand-ink/70">
            <div className="flex items-center justify-between">
              <span>Subtotal</span>
              <span className="font-bold text-brand-ink">{formatArs(subtotal)}</span>
            </div>
            <div>
              <label htmlFor="cart-postal-code" className="mb-2 block text-sm font-bold text-brand-ink">Tu código postal</label>
              <input
                id="cart-postal-code"
                inputMode="numeric"
                autoComplete="postal-code"
                maxLength={8}
                placeholder="Ej: 1425"
                value={postalCode}
                onChange={(event) => {
                  const next = event.target.value.replace(/[^\d]/g, "");
                  setPostalCode(next);
                }}
                className="min-h-11 w-full rounded-full border border-brand-ink/12 bg-white px-4 text-sm font-bold text-brand-ink outline-none transition placeholder:text-brand-ink/30 focus:border-brand-pink/50 focus:ring-4 focus:ring-brand-pink/10"
              />
              <p className="mt-1.5 text-xs text-brand-ink/60">
                {postalInfo.status === "found"
                  ? `${postalInfo.localities.length === 1 ? `${postalInfo.localities[0]}, ` : ""}${postalInfo.province ?? ""}${
                      cheapestOption ? ` · ${cheapestOption.carrier === "OWN" ? "Reparto IQ Kids" : "Andreani"}${hasSeveralOptions ? " (a domicilio o sucursal)" : ""}` : ""
                    }`
                  : postalInfo.status === "unknown"
                    ? "No encontramos ese código postal. Revisalo o seguí: en el checkout lo confirmamos."
                    : postalInfo.status === "loading" || (shippingState.status === "loading" && !cheapestOption)
                      ? "Calculando el envío..."
                      : "Cargalo para ver el costo del envío a tu casa."}
              </p>
            </div>
            <div className="flex items-center justify-between">
              <span>{cheapestOption && hasSeveralOptions && !(hasRecoveryFreeShipping || hasLinkFreeShipping || shippingQuote.freeShippingReached) ? "Envío desde" : "Envío"}</span>
              {hasRecoveryFreeShipping || hasLinkFreeShipping || shippingQuote.freeShippingReached ? (
                <span className="flex items-center gap-2 font-bold">
                  {shippingKnown && shippingQuote.baseShippingArs > 0 ? (
                    <span className="text-brand-ink/35 line-through">{formatArs(shippingQuote.baseShippingArs)}</span>
                  ) : null}
                  <span className="text-emerald-700">{hasRecoveryFreeShipping ? "Bonificado" : "Gratis"}</span>
                </span>
              ) : !shippingKnown ? (
                <span className="text-sm font-bold text-brand-ink/45">Poné tu CP</span>
              ) : shippingQuote.shippingDiscountReached ? (
                <span className="flex items-center gap-2 font-bold">
                  <span className="text-brand-ink/35 line-through">{formatArs(shippingQuote.baseShippingArs)}</span>
                  <span className="text-emerald-700">{formatArs(shippingQuote.shippingArs)}</span>
                </span>
              ) : (
                <span className="font-bold text-brand-ink">{formatArs(shippingQuote.shippingArs)}</span>
              )}
            </div>
            <div className="flex items-center justify-between border-t border-brand-ink/10 pt-3">
              <span>{!shippingKnown && !shippingQuote.freeShippingReached && !hasRecoveryFreeShipping && !hasLinkFreeShipping ? "Total sin envío" : "Total"}</span>
              <span className="text-2xl font-extrabold text-brand-pink md:text-3xl">{formatArs(total)}</span>
            </div>
          </div>
        </div>
        <p className="text-sm italic leading-6 text-brand-ink/60">
          Revisamos cada ingrediente para que vos no tengas que hacerlo. Eso es lo que llega a tu casa.
        </p>
        <div className="border-t border-brand-ink/10 pt-4">
          <label htmlFor="cart-recovery-email" className="mb-2 block text-sm font-bold text-brand-ink">
            Email
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="cart-recovery-email"
              ref={emailInputRef}
              type="email"
              required
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                setCaptureError("");
              }}
              placeholder="nombre@correo.com"
              aria-invalid={captureError ? "true" : "false"}
              className={`min-h-11 flex-1 rounded-full bg-white px-4 text-sm font-bold text-brand-ink outline-none transition placeholder:text-brand-ink/30 ${
                captureError
                  ? "border border-red-300 focus:border-red-400 focus:ring-4 focus:ring-red-100"
                  : "border border-brand-ink/12 focus:border-brand-pink/50 focus:ring-4 focus:ring-brand-pink/10"
              }`}
            />
          </div>
          {captureError ? (
            <div className="mt-3 flex items-start gap-2 rounded-[1.15rem] border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-bold text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{captureError}</p>
            </div>
          ) : null}
        </div>
        {hasLinkFreeShipping ? null : <p className="text-sm font-bold leading-6 text-emerald-700">{shippingNudge}</p>}
        {hasRecoveryFreeShipping ? (
          <p className="rounded-2xl bg-emerald-50 px-3 py-2 text-xs font-bold leading-5 text-emerald-800">
            Recuperaste este carrito con envío bonificado. Se mantiene solo para este producto y este email al finalizar la compra.
          </p>
        ) : freeShippingLink ? (
          <p className="rounded-2xl bg-emerald-50 px-3 py-2 text-xs font-bold leading-5 text-emerald-800">
            {hasLinkFreeShipping
              ? `Tenés envío gratis con este email. Se aplica al finalizar la compra, hasta el ${formatArgentinaDateTime(new Date(freeShippingLink.expiresAt))}`
              : `Tu envío gratis es para ${freeShippingLink.email}. Usá ese email para que se aplique.`}
          </p>
        ) : null}
        <div className="pt-2">
          <Button type="button" className="w-full" disabled={isCapturing} onClick={handleContinueCheckout}>
            {isCapturing ? "Continuando..." : "Continuar compra"}
          </Button>
        </div>
      </Card>
    </div>
  );
}

