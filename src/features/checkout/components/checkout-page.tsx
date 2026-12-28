"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { Product, ProductImage, ShippingRule, ShippingRuleProvince, StoreSettings } from "@prisma/client";
import { AlertCircle, CheckCircle2, Plus, TicketPercent } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { TrackEventOnView } from "@/components/analytics/track-event-on-view";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCartStore } from "@/features/cart/store";
import type { ProductAvailability } from "@/features/catalog/combo-stock";
import { CartComboDetails, cartLineMaxQuantity } from "@/features/cart/components/cart-combo-details";
import { isComboProduct } from "@/features/catalog/lib/combo";
import { announceCartItemAdded } from "@/features/cart/cart-feedback-event";
import { ProductPrice } from "@/features/catalog/components/product-price";
import {
  COUPON_EXCLUDES_DISCOUNTED_MESSAGE,
  getCouponEligibleSubtotal,
  getProductLinePricing,
  hasActiveProductPromo,
  summarizeProductLines,
  type ProductPricing,
} from "@/features/catalog/lib/product-discount";
import { calculateCheckoutPricing } from "@/features/checkout/lib/pricing";
import { calculateShippingQuote } from "@/features/cart/lib/shipping";
import { AddressMapPreview, buildAddressPreview } from "@/features/checkout/components/address-map-preview";
import { FieldShell } from "@/features/checkout/components/field-shell";
import { PaymentMethodSelector } from "@/features/checkout/components/payment-method-selector";
import { ShippingPicker, useShippingOptions, type Branch, type ShippingSelectionValue } from "@/features/logistics/components/shipping-picker";
import { usePostalCodeInfo } from "@/features/logistics/components/use-postal-code";
import { getCouponDiscountLabel } from "@/features/coupons/lib/coupon-pricing";
import { productFallbackImageMap } from "@/features/catalog/product-theme";
import { trackAddToCart } from "@/lib/integrations/commerce-tracking";
import { trackEvent } from "@/lib/integrations/google-analytics/client";
import { ARGENTINA_PROVINCES } from "@/lib/constants/provinces";
import { event as trackMetaEvent } from "@/lib/pixel";
import { checkoutCustomerSchema, type CheckoutCustomerInput } from "@/lib/validations/checkout";
import { formatArs } from "@/lib/utils/currency";
import { getBrowserMarketingContext } from "@/lib/marketing/client";

type ProductWithImages = Product & { images: ProductImage[] } & ProductPricing & ProductAvailability;
type SettingsWithRule = Omit<StoreSettings, "bankTransferDiscountPercentage"> & {
  bankTransferDiscountPercentage: number;
  activeShippingRule: (ShippingRule & { provinces: ShippingRuleProvince[] }) | null;
};

type CheckoutPageProps = {
  products: ProductWithImages[];
  settings: SettingsWithRule;
  mercadoPagoEnabled: boolean;
  initialProvince?: string;
  initialPostalCode?: string;
  initialEmail?: string;
  initialCartRecoveryFreeShippingToken?: string;
};

type CouponPreview = {
  couponId: string;
  couponCode: string;
  discountType: "PERCENTAGE" | "FIXED_AMOUNT" | "BUY_X_PAY_Y";
  discountPercentage: number | null;
  fixedDiscountArs: number | null;
  buyQuantity?: number | null;
  payQuantity?: number | null;
  freeUnits?: number;
  freeShippingDeductionArs?: number;
  discountArs: number;
  subtotalWithDiscountArs: number;
};

type ErrorSummaryProps = {
  messages: Array<{ label: string; message?: string }>;
  className?: string;
};

const REMOVED_CHECKOUT_MESSAGES = new Set([
  "Podes comprar por debajo del minimo, pero en ese caso se agrega envio segun la configuracion vigente.",
  "Podés comprar por debajo del mínimo, pero en ese caso se agrega envío según la configuración vigente.",
]);

function normalizeCheckoutMessage(message: string | null | undefined) {
  if (!message) {
    return null;
  }

  if (REMOVED_CHECKOUT_MESSAGES.has(message)) {
    return null;
  }

  return message;
}

function formatCheckoutProductLabel(label: string) {
  const normalizedLabel = label.trim();

  if (normalizedLabel.toUpperCase() === "MANI") {
    return "Maní";
  }

  return normalizedLabel;
}

function ErrorSummary({ messages, className }: ErrorSummaryProps) {
  const invalidMessages = messages.filter((entry): entry is { label: string; message: string } => Boolean(entry.message));

  if (invalidMessages.length === 0) {
    return null;
  }

  return (
    <div
      className={`flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700 ${className ?? ""}`}
      role="alert"
    >
      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <p>Revisá los campos marcados en rojo.</p>
    </div>
  );
}

// "SAN ISIDRO" -> "San Isidro" (la tabla de CP viene en mayúsculas).
function toTitleCase(value: string) {
  return value.toLowerCase().replace(/(^|[\s(-])(\p{L})/gu, (_, sep: string, letter: string) => sep + letter.toUpperCase());
}

export function CheckoutPage({
  products,
  settings,
  mercadoPagoEnabled,
  initialProvince: requestedProvince,
  initialPostalCode = "",
  initialEmail = "",
  initialCartRecoveryFreeShippingToken,
}: CheckoutPageProps) {
  const router = useRouter();
  const [checkoutRequestKey] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<CouponPreview | null>(null);
  const [recoveryFreeShippingActive, setRecoveryFreeShippingActive] = useState(false);
  const [freeShippingSource, setFreeShippingSource] = useState<"cart_recovery" | "free_shipping_link" | null>(null);
  const [isPending, startTransition] = useTransition();
  const [isApplyingCoupon, startApplyingCoupon] = useTransition();
  const hasTrackedCheckoutRef = useRef(false);
  const couponRequestVersionRef = useRef(0);
  const items = useCartStore((state) => state.items);
  const addItem = useCartStore((state) => state.addItem);
  const allowBankTransfer = settings.enableBankTransfer;
  const allowMercadoPago = settings.enableMercadoPago && mercadoPagoEnabled;
  const checkoutMessage = normalizeCheckoutMessage(settings.checkoutMessage);
  const initialProvince = requestedProvince && ARGENTINA_PROVINCES.some((province) => province.name === requestedProvince)
    ? requestedProvince
    : "Buenos Aires";

  const productItems = useMemo(
    () =>
      items
        .map((item) => ({
          ...item,
          product: products.find((product) => product.id === item.productId),
        }))
        .filter((entry): entry is typeof entry & { product: ProductWithImages } => Boolean(entry.product)),
    [items, products],
  );
  const suggestedProducts = useMemo(() => {
    const selectedProductIds = new Set(items.map((item) => item.productId));

    return products
      .filter((product) => {
        const productLabel = `${product.homeVarietyLabel ?? ""} ${product.name}`.toLocaleLowerCase("es");
        return !selectedProductIds.has(product.id) && !product.manualSoldOut && !isComboProduct(product) && !productLabel.includes("mix");
      })
      .slice(0, 3);
  }, [items, products]);

  const form = useForm<CheckoutCustomerInput>({
    resolver: zodResolver(checkoutCustomerSchema),
    mode: "onBlur",
    reValidateMode: "onChange",
    defaultValues: {
      firstName: "",
      lastName: "",
      email: initialEmail,
      phone: "",
      province: initialProvince,
      locality: "",
      postalCode: initialPostalCode,
      addressLine: "",
      addressNumber: "",
      addressWithoutNumber: false,
      addressExtra: "",
      couponCode: "",
      checkoutRequestKey,
      paymentMethod: "BANK_TRANSFER",
      notes: "",
      newsletterOptIn: true,
    },
  });

  const errors = form.formState.errors;
  const province = form.watch("province");
  const paymentMethod = form.watch("paymentMethod");
  const watchedAddressLine = form.watch("addressLine");
  const watchedAddressNumber = form.watch("addressNumber");
  const watchedAddressWithoutNumber = form.watch("addressWithoutNumber");
  const watchedAddressExtra = form.watch("addressExtra");
  const watchedNewsletterOptIn = form.watch("newsletterOptIn");
  const watchedEmail = form.watch("email");
  const watchedLocality = form.watch("locality");
  const watchedPostalCode = form.watch("postalCode");
  const streetMayContainHeight = Boolean(
    !watchedAddressWithoutNumber &&
      !watchedAddressNumber?.trim() &&
      /(?:^|\s)\d{3,8}\s*(?:bis|[a-z])?\s*$/i.test(watchedAddressLine?.trim() ?? ""),
  );
  const cartLines = productItems.map((item) => ({ ...item.product, quantity: item.quantity }));
  const productTotals = summarizeProductLines(cartLines);
  const subtotal = productTotals.subtotalArs;
  const couponEligibleSubtotal = getCouponEligibleSubtotal(cartLines);
  // Buy X pay Y coupons depend on the units, not only on the amount, so refresh on any cart change.
  const couponCartKey = productItems.map((item) => `${item.productId}:${item.quantity}`).join("|");
  const hasDiscountedItems = productItems.some((item) => hasActiveProductPromo(item.product));
  const freeShippingSubtotal = Math.max(
    productTotals.freeShippingSubtotalArs - (appliedCoupon?.freeShippingDeductionArs ?? 0),
    0,
  );
  // La provincia (y la localidad si el CP tiene una sola) se completan solas desde el CP: el cliente no tiene
  // que adivinar ni le aparece un error por elegir otra provincia.
  const postalInfo = usePostalCodeInfo(watchedPostalCode);
  useEffect(() => {
    if (postalInfo.status !== "found" || !postalInfo.province) return;
    if (form.getValues("province") !== postalInfo.province) {
      form.setValue("province", postalInfo.province, { shouldDirty: true, shouldValidate: true });
    }
    if (postalInfo.localities.length === 1 && !form.getValues("locality")) {
      form.setValue("locality", toTitleCase(postalInfo.localities[0]), { shouldDirty: true, shouldValidate: true });
    }
  }, [postalInfo.status, postalInfo.province, postalInfo.localities, form]);

  // Integración logística: opciones por CP (reparto propio, Andreani, Correo). Apagada, todo sigue como antes.
  const [shippingSelection, setShippingSelection] = useState<ShippingSelectionValue | null>(null);
  const [shippingError, setShippingError] = useState<string | null>(null);
  const shippingItems = useMemo(() => productItems.map((item) => ({ productId: item.productId, quantity: item.quantity })), [productItems]);
  const shippingState = useShippingOptions({
    enabled: true,
    channel: "RETAIL",
    postalCode: watchedPostalCode,
    province,
    locality: watchedLocality,
    items: shippingItems,
  });
  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);
  const selectedShippingOption =
    shippingState.status === "ready"
      ? shippingState.options.find((option) => option.carrier === shippingSelection?.carrier && option.deliveryType === shippingSelection?.deliveryType) ?? null
      : null;
  // Retiro en sucursal: no se pide domicilio (el servidor guarda la dirección de la sucursal).
  const isBranchPickup = selectedShippingOption?.deliveryType === "BRANCH";
  const shippingQuote = calculateShippingQuote(
    subtotal,
    province,
    settings,
    freeShippingSubtotal,
    selectedShippingOption ? selectedShippingOption.carrierPriceArs : null,
  );
  const displayedShippingArs = recoveryFreeShippingActive ? 0 : shippingQuote.shippingArs;
  const couponDiscountArs = appliedCoupon?.discountArs ?? 0;
  const pricing = calculateCheckoutPricing({
    paymentMethod,
    subtotalArs: subtotal,
    couponDiscountArs,
    shippingArs: displayedShippingArs,
    enableBankTransferDiscount: settings.enableBankTransferDiscount,
    bankTransferDiscountPercentage: Number(settings.bankTransferDiscountPercentage ?? 0),
  });
  const amountToFreeShipping = Math.max(0, settings.freeShippingThreshold - freeShippingSubtotal);
  const amountToShippingDiscount = shippingQuote.shippingDiscountThresholdArs
    ? Math.max(0, shippingQuote.shippingDiscountThresholdArs - freeShippingSubtotal)
    : 0;
  const checkoutShippingNudge = shippingQuote.freeShippingReached
    ? "Ya tenés envío gratis. Sumá otro sabor y dejá más días de la semana resueltos."
    : shippingQuote.shippingDiscountReached
      ? `Tenés ${shippingQuote.shippingDiscountPercentage}% off en el envío. Si llegás a ${formatArs(settings.freeShippingThreshold)}, el envío es gratis.`
      : amountToShippingDiscount > 0 && shippingQuote.shippingDiscountPercentage > 0
        ? `Sumá un producto más y activa ${shippingQuote.shippingDiscountPercentage}% off en el envío.`
        : `Sumá un segundo sabor para llegar al envío gratis. Te faltan ${formatArs(amountToFreeShipping)}.`;
  const addressPreview = useMemo(
    () =>
      buildAddressPreview({
        street: watchedAddressLine,
        number: watchedAddressNumber,
        withoutNumber: watchedAddressWithoutNumber,
        extra: watchedAddressExtra,
        locality: watchedLocality,
        province,
        postalCode: watchedPostalCode,
        hasAddressErrors: Boolean(
          errors.addressLine || errors.addressNumber || errors.locality || errors.postalCode || errors.province,
        ),
      }),
    [
      errors.addressLine,
      errors.addressNumber,
      errors.locality,
      errors.postalCode,
      errors.province,
      province,
      watchedAddressExtra,
      watchedAddressLine,
      watchedAddressNumber,
      watchedAddressWithoutNumber,
      watchedLocality,
      watchedPostalCode,
    ],
  );

  useEffect(() => {
    if (paymentMethod === "MERCADO_PAGO" && !allowMercadoPago && allowBankTransfer) {
      form.setValue("paymentMethod", "BANK_TRANSFER");
    }

    if (paymentMethod === "BANK_TRANSFER" && !allowBankTransfer && allowMercadoPago) {
      form.setValue("paymentMethod", "MERCADO_PAGO");
    }
  }, [allowBankTransfer, allowMercadoPago, form, paymentMethod]);

  useEffect(() => {
    if (!initialCartRecoveryFreeShippingToken || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(watchedEmail)) {
      setRecoveryFreeShippingActive(false);
      setFreeShippingSource(null);
      return;
    }

    const controller = new AbortController();

    async function validateRecoveryBenefit() {
      try {
        const response = await fetch("/api/cart-recovery/free-shipping/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            token: initialCartRecoveryFreeShippingToken,
            email: watchedEmail,
            items: productItems.map((item) => ({ productId: item.productId, quantity: item.quantity })),
          }),
        });
        const payload = await response.json();
        setRecoveryFreeShippingActive(Boolean(response.ok && payload.data?.eligible));
        setFreeShippingSource(response.ok && payload.data?.eligible ? payload.data.source ?? null : null);
      } catch (error) {
        if ((error as Error).name !== "AbortError") {
          setRecoveryFreeShippingActive(false);
          setFreeShippingSource(null);
        }
      }
    }

    void validateRecoveryBenefit();

    return () => controller.abort();
  }, [initialCartRecoveryFreeShippingToken, productItems, watchedEmail]);

  useEffect(() => {
    if (!appliedCoupon) {
      return;
    }

    void refreshCoupon(appliedCoupon.couponCode, false);
  }, [appliedCoupon?.couponCode, couponEligibleSubtotal, couponCartKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (hasTrackedCheckoutRef.current) {
      return;
    }

    const itemCount = items.reduce((totalItems, item) => totalItems + item.quantity, 0);

    if (itemCount === 0) {
      return;
    }

    const storageKey = `meta:initiate_checkout:${checkoutRequestKey}`;

    if (typeof window !== "undefined" && window.sessionStorage.getItem(storageKey)) {
      hasTrackedCheckoutRef.current = true;
      return;
    }

    trackMetaEvent("InitiateCheckout", {
      value: pricing.totalArs,
      currency: "ARS",
      num_items: itemCount,
    });

    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(storageKey, "1");
    }

    hasTrackedCheckoutRef.current = true;
  }, [checkoutRequestKey, items, pricing.totalArs]);

  async function refreshCoupon(code: string, updateInput = true) {
    const requestVersion = ++couponRequestVersionRef.current;

    if (couponEligibleSubtotal <= 0) {
      setAppliedCoupon(null);
      setCouponError(COUPON_EXCLUDES_DISCOUNTED_MESSAGE);
      form.setValue("couponCode", "");
      return;
    }

    const response = await fetch("/api/coupons/validate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        code,
        subtotalArs: couponEligibleSubtotal,
        taxId: form.getValues("taxId") ?? "",
        items: productItems.map((item) => ({ productId: item.productId, quantity: item.quantity })),
      }),
    });

    const payload = await response.json();

    if (requestVersion !== couponRequestVersionRef.current) {
      return;
    }

    if (!response.ok) {
      setAppliedCoupon(null);
      setCouponError(payload.error ?? "No pudimos validar el cupón.");
      form.setValue("couponCode", "");
      return;
    }

    setAppliedCoupon(payload.data);
    setCouponError(null);
    form.setValue("couponCode", payload.data.couponCode);

    if (updateInput) {
      setCouponInput(payload.data.couponCode);
    }
  }

  if (productItems.length === 0) {
    return (
      <EmptyState
        title="No hay productos en el checkout"
        description="Primero agrega al menos una caja al carrito para continuar."
        actionHref="/#productos"
        actionLabel="Volver a productos"
      />
    );
  }

  return (
    <form
      className="grid gap-8 lg:grid-cols-[1.2fr_0.8fr]"
      onSubmit={(event) => {
        // Con sucursal los campos de domicilio están ocultos: se completan con la sucursal para pasar la validación
        // (el servidor igual usa la dirección oficial de la sucursal elegida).
        if (isBranchPickup && selectedBranch) {
          const clean = (value: string, fallback: string) => {
            const out = value.replace(/[^\p{L}0-9'.,()/#° -]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 120);
            return out.length >= 2 ? out : fallback;
          };
          form.setValue("addressLine", clean(selectedBranch.address, "Sucursal"));
          form.setValue("addressNumber", "");
          form.setValue("addressWithoutNumber", true);
          form.setValue("addressExtra", "");
          if (!form.getValues("locality")?.trim()) form.setValue("locality", clean(selectedBranch.locality, "Sucursal"));
          form.clearErrors(["addressLine", "addressNumber", "locality"]);
        }
        return form.handleSubmit((values) => {
        setError(null);
        setShippingError(null);
        if (shippingState.status === "loading") {
          setShippingError("Esperá un segundo: estamos calculando el envío.");
          return;
        }
        if (shippingState.status === "ready") {
          if (!selectedShippingOption) {
            setShippingError("Elegí cómo querés recibir el pedido.");
            return;
          }
          if (selectedShippingOption.deliveryType === "BRANCH" && !shippingSelection?.branchId) {
            setShippingError("Elegí la sucursal donde vas a retirar el pedido.");
            return;
          }
        }
        startTransition(async () => {
          trackEvent("add_payment_info", {
            currency: "ARS",
            value: pricing.totalArs,
            payment_type: values.paymentMethod,
            coupon: appliedCoupon?.couponCode,
            items: productItems.map((item) => ({
              item_id: item.product.id,
              item_name: item.product.name,
              item_category: "Productos",
              price: item.product.priceArs,
              quantity: item.quantity,
            })),
          });

          const response = await fetch("/api/orders", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              ...values,
              cartRecoveryFreeShippingToken: recoveryFreeShippingActive ? initialCartRecoveryFreeShippingToken : undefined,
              couponCode: appliedCoupon?.couponCode ?? "",
              marketing: getBrowserMarketingContext() ?? undefined,
              shipping: shippingState.status === "ready" && shippingSelection ? shippingSelection : undefined,
              items: productItems.map((item) => ({
                productId: item.productId,
                quantity: item.quantity,
                ...(item.selection?.length ? { selection: item.selection } : {}),
              })),
            }),
          });

          const payload = await response.json();

          if (!response.ok) {
            setError(payload.error ?? "No pudimos generar el pedido.");
            return;
          }

          if (payload.data.paymentMethod === "MERCADO_PAGO" && payload.data.mercadoPago?.initPoint) {
            window.location.assign(payload.data.mercadoPago.initPoint);
            return;
          }

          router.push(`/checkout/transfer/${payload.data.orderNumber}`);
        });
        })(event);
      }}
    >
      <TrackEventOnView
        eventName="begin_checkout"
        dedupeKey={`begin_checkout:${checkoutRequestKey}`}
        params={{
          currency: "ARS",
          value: pricing.totalArs,
          coupon: appliedCoupon?.couponCode,
          items: productItems.map((item) => ({
            item_id: item.product.id,
            item_name: item.product.name,
            item_category: "Productos",
            price: item.product.priceArs,
            quantity: item.quantity,
          })),
        }}
      />
      <Card className="order-2 space-y-5 p-5 md:p-6 lg:order-1">
        <div>
          <p className="text-sm font-extrabold uppercase tracking-[0.18em] text-brand-pink">Paso 1 de 2</p>
          <h1 className="font-display text-3xl text-brand-ink md:text-4xl">Completa tu compra</h1>
          <p className="mt-2 text-sm leading-6 text-brand-ink/70 md:text-base">
            Cargá tus datos, elegí el medio de pago y generamos tu pedido.
          </p>
        </div>

        <div className="grid gap-x-4 gap-y-3 md:grid-cols-3">
          <div className="md:col-span-3">
            <p className="text-sm font-extrabold text-brand-ink">Tus datos</p>
            <p className="mt-1 text-sm text-brand-ink/60">Los usamos para confirmar y preparar tu pedido.</p>
          </div>
          <ErrorSummary
            className="md:col-span-3"
            messages={[
              { label: "Nombre", message: errors.firstName?.message },
              { label: "Apellido", message: errors.lastName?.message },
              { label: "Documento", message: errors.taxId?.message },
              { label: "Email", message: errors.email?.message },
              { label: "Telefono", message: errors.phone?.message },
            ]}
          />
          <FieldShell label="Nombre" error={errors.firstName?.message}>
            <Input
              placeholder="Ej: Maria"
              autoComplete="given-name"
              aria-invalid={errors.firstName ? "true" : "false"}
              {...form.register("firstName")}
            />
          </FieldShell>
          <FieldShell label="Apellido" error={errors.lastName?.message}>
            <Input
              placeholder="Ej: Gonzalez"
              autoComplete="family-name"
              aria-invalid={errors.lastName ? "true" : "false"}
              {...form.register("lastName")}
            />
          </FieldShell>
          <FieldShell
            label="Documento o DNI"
            error={errors.taxId?.message}
          >
            <Input
              placeholder="Ej: 30123456"
              inputMode="numeric"
              autoComplete="off"
              aria-invalid={errors.taxId ? "true" : "false"}
              {...form.register("taxId")}
            />
          </FieldShell>
          <FieldShell label="Email" error={errors.email?.message} className="md:col-span-2">
            <Input
              placeholder="nombre@dominio.com"
              type="email"
              autoComplete="email"
              inputMode="email"
              aria-invalid={errors.email ? "true" : "false"}
              {...form.register("email")}
            />
          </FieldShell>
          <FieldShell label="Teléfono" error={errors.phone?.message}>
            <Input
              placeholder="Ej: 11 4567 8901"
              autoComplete="tel"
              inputMode="tel"
              aria-invalid={errors.phone ? "true" : "false"}
              {...form.register("phone")}
            />
          </FieldShell>
        </div>

        <section className="border-t border-brand-ink/10 pt-5">
          <div className="mb-4">
            <p className="text-sm font-extrabold text-brand-ink">Envío</p>
            <p className="mt-1 text-sm text-brand-ink/60">Poné tu código postal y elegí cómo te llega.</p>
          </div>
          <ErrorSummary
            className="mb-4"
            messages={[
              { label: "Provincia", message: errors.province?.message },
              { label: "Localidad", message: errors.locality?.message },
              { label: "Codigo postal", message: errors.postalCode?.message },
              { label: "Calle", message: errors.addressLine?.message },
              { label: "Altura", message: errors.addressNumber?.message },
              { label: "Piso / Depto", message: errors.addressExtra?.message },
              { label: "Observaciones", message: errors.notes?.message },
            ]}
          />
          <div className="grid gap-x-4 gap-y-3 md:grid-cols-3">
          <FieldShell label="Código postal" error={errors.postalCode?.message}>
            <Input
              placeholder="Ej: 1425"
              autoComplete="postal-code"
              inputMode="numeric"
              aria-invalid={errors.postalCode ? "true" : "false"}
              {...form.register("postalCode")}
            />
            {postalInfo.status === "found" && postalInfo.province ? (
              <p className="mt-1.5 text-xs font-semibold text-brand-ink/60">
                {postalInfo.localities.length === 1 ? `${toTitleCase(postalInfo.localities[0])}, ` : ""}
                {postalInfo.province}
              </p>
            ) : postalInfo.status === "unknown" ? (
              <p className="mt-1.5 text-xs font-semibold text-brand-ink/60">No encontramos ese CP: elegí la provincia.</p>
            ) : null}
          </FieldShell>
          {/* La provincia sale del CP: solo se pide si el CP no está en la tabla. */}
          <FieldShell
            label="Provincia"
            error={errors.province?.message}
            className={postalInfo.status === "unknown" || (postalInfo.status === "found" && !postalInfo.province) ? undefined : "hidden"}
          >
            <Select
              autoComplete="address-level1"
              aria-invalid={errors.province ? "true" : "false"}
              {...form.register("province")}
            >
              {ARGENTINA_PROVINCES.map((provinceOption) => (
                <option key={provinceOption.code} value={provinceOption.name}>
                  {provinceOption.name}
                </option>
              ))}
            </Select>
          </FieldShell>
          </div>

          <div className="mt-4">
            <ShippingPicker
              state={shippingState}
              value={shippingSelection}
              onChange={(next) => {
                setShippingSelection(next);
                setShippingError(null);
                if (next?.deliveryType !== "BRANCH") setSelectedBranch(null);
              }}
              onBranchChange={setSelectedBranch}
              postalCode={watchedPostalCode}
              province={province}
              freeShipping={recoveryFreeShippingActive || shippingQuote.freeShippingReached}
              error={shippingError}
            />
          </div>

          {!isBranchPickup ? (
            <div className="mt-5">
              <p className="text-sm font-extrabold text-brand-ink">Datos de entrega</p>
              <p className="mb-3 mt-1 text-sm text-brand-ink/60">Completalos tal como deben figurar en el envío.</p>
              <div className="grid gap-x-4 gap-y-3 md:grid-cols-3">
          <FieldShell
            label="Calle"
            error={errors.addressLine?.message}
            className={watchedAddressWithoutNumber ? "md:col-span-3" : "md:col-span-2"}
          >
            <Input
              placeholder="Ej: Calle 11 o Amenábar"
              autoComplete="address-line1"
              aria-invalid={errors.addressLine ? "true" : "false"}
              {...form.register("addressLine")}
            />
            {streetMayContainHeight ? (
              <p className="mt-1.5 text-xs font-medium leading-5 text-brand-ink/55">
                Si ese número es la altura, cargalo en el campo de al lado. Las calles como &quot;Calle 11&quot; están permitidas.
              </p>
            ) : null}
          </FieldShell>
          {!watchedAddressWithoutNumber ? (
            <FieldShell label="Altura" error={errors.addressNumber?.message}>
              <Input
                placeholder="Ej: 2451"
                autoComplete="off"
                inputMode="numeric"
                aria-invalid={errors.addressNumber ? "true" : "false"}
                {...form.register("addressNumber")}
              />
            </FieldShell>
          ) : null}
          <label className="group md:col-span-3 -mt-1 inline-flex w-fit cursor-pointer items-center gap-2 text-left focus-within:outline-none focus-within:ring-2 focus-within:ring-brand-pink focus-within:ring-offset-2">
            <input
              type="checkbox"
              className="peer sr-only"
              {...form.register("addressWithoutNumber", {
                onChange: (event) => {
                  if (event.target.checked) {
                    form.setValue("addressNumber", "", { shouldDirty: true, shouldValidate: true });
                    form.clearErrors("addressNumber");
                  }
                },
              })}
            />
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-brand-ink/30 bg-white text-white transition-colors peer-checked:border-brand-pink peer-checked:bg-brand-pink">
              <CheckCircle2
                className={`h-3 w-3 transition-opacity ${watchedAddressWithoutNumber ? "opacity-100" : "opacity-0"}`}
              />
            </span>
            <span className="text-sm font-semibold text-brand-ink/70">La calle no tiene altura</span>
          </label>
          <FieldShell label="Localidad" error={errors.locality?.message}>
            <Input
              placeholder="Ej: Vicente López"
              autoComplete="address-level2"
              aria-invalid={errors.locality ? "true" : "false"}
              {...form.register("locality")}
            />
          </FieldShell>
          <FieldShell label="Piso / Depto" error={errors.addressExtra?.message} className="md:col-span-2">
            <Input
              placeholder="Ej: Piso 4 Depto B"
              autoComplete="address-line2"
              aria-invalid={errors.addressExtra ? "true" : "false"}
              {...form.register("addressExtra")}
            />
          </FieldShell>

          {addressPreview ? (
            <div className="md:col-span-3">
              <AddressMapPreview preview={addressPreview} />
            </div>
          ) : null}

              </div>
            </div>
          ) : null}

          <div className="mt-3 grid gap-x-4 gap-y-3">
          <div>
            <FieldShell label="Observaciones" error={errors.notes?.message}>
              <Textarea
                placeholder="Ej: Timbre roto. Tocar portería. Recibe Lucía por la tarde."
                aria-invalid={errors.notes ? "true" : "false"}
                {...form.register("notes")}
              />
            </FieldShell>
          </div>
          </div>
        </section>

        <PaymentMethodSelector
          value={form.watch("paymentMethod")}
          mercadoPagoEnabled={allowMercadoPago}
          bankTransferEnabled={allowBankTransfer}
          bankTransferDiscountPercentage={pricing.paymentMethodDiscountPercentage}
          onChange={(nextPaymentMethod) => form.setValue("paymentMethod", nextPaymentMethod, { shouldDirty: true })}
        />
        {error ? <p className="text-sm font-bold text-red-600">{error}</p> : null}
        <label className="group flex cursor-pointer items-center gap-2.5 px-1 text-left focus-within:outline-none focus-within:ring-2 focus-within:ring-brand-pink focus-within:ring-offset-2">
          <input type="checkbox" className="peer sr-only" {...form.register("newsletterOptIn")} />
          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-brand-pink/45 bg-white text-white transition-colors peer-checked:border-brand-pink peer-checked:bg-brand-pink">
            <CheckCircle2 className={`h-3 w-3 transition-opacity ${watchedNewsletterOptIn ? "opacity-100" : "opacity-0"}`} />
          </span>
          <span className="text-sm font-bold text-brand-ink/75 transition-colors group-hover:text-brand-ink">
            Quiero recibir novedades, beneficios y lanzamientos de IQ Kids.
          </span>
        </label>
        <Button type="submit" className="w-full" disabled={isPending}>
          {isPending
            ? paymentMethod === "MERCADO_PAGO"
              ? "Redirigiendo..."
              : "Generando pedido..."
            : paymentMethod === "MERCADO_PAGO"
              ? "Avanzar con el pago"
              : "Continuar con transferencia"}
        </Button>
      </Card>

      <Card className="order-1 h-fit space-y-5 p-5 md:p-6 lg:order-2 lg:sticky lg:top-28">
        <div>
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-brand-ink/50">Resumen</p>
        </div>
        <div className="space-y-2 text-sm text-brand-ink/70">
          {productItems.map((item) => (
            <div key={item.productId} className="flex items-start justify-between gap-3">
              <span className="pr-2">
                {item.product.name} x {item.quantity}
                <CartComboDetails product={item.product} selection={item.selection} compact />
                {(() => {
                  const linePricing = getProductLinePricing({ ...item.product, quantity: item.quantity });
                  return linePricing.promoLabel ? (
                    <span className="block text-xs font-bold text-emerald-700">
                      Promo {linePricing.promoLabel}: {linePricing.freeUnits} sin cargo
                    </span>
                  ) : null;
                })()}
              </span>
              <ProductPrice
                className="shrink-0 justify-end"
                priceArs={item.product.priceArs}
                listPriceArs={item.product.listPriceArs}
                discountPercentage={item.product.activeDiscountPercentage}
                buyQuantity={item.product.activeBuyQuantity}
                payQuantity={item.product.activePayQuantity}
                quantity={item.quantity}
                showBadge={false}
              />
            </div>
          ))}
        </div>

        <div className="rounded-[1.5rem] border border-brand-ink/10 bg-background p-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 rounded-full bg-brand-pink/10 p-2 text-brand-pink">
              <TicketPercent className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-brand-ink">Código de descuento</p>
              <p className="mt-1 text-sm text-brand-ink/60">Aplicalo antes de confirmar tu pedido.</p>
              <p className="mt-1 text-xs leading-5 text-brand-ink/55">
                Podés usar un solo cupón por compra.
                {hasDiscountedItems ? " No se suma a los productos que ya tienen descuento." : null}
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <Input
              value={couponInput}
              maxLength={40}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              placeholder="Ej: MICA10"
              onChange={(event) => {
                const nextValue = event.target.value.toUpperCase();
                setCouponInput(nextValue);
                setCouponError(null);

                if (appliedCoupon && nextValue.trim() !== appliedCoupon.couponCode) {
                  couponRequestVersionRef.current += 1;
                  setAppliedCoupon(null);
                  form.setValue("couponCode", "");
                }
              }}
            />
            <Button
              type="button"
              variant="secondary"
              className="sm:min-w-[132px]"
              disabled={isApplyingCoupon || couponInput.trim().length < 3}
              onClick={() => {
                setCouponError(null);
                startApplyingCoupon(async () => {
                  await refreshCoupon(couponInput);
                });
              }}
            >
              {isApplyingCoupon ? "Validando..." : "Aplicar"}
            </Button>
          </div>

          {appliedCoupon ? (
            <div className="mt-4 rounded-[1.25rem] bg-green-50 p-4 text-sm text-green-800">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-bold">Cupón {appliedCoupon.couponCode} aplicado</p>
                    <p className="mt-1">
                      Descuento:{" "}
                      {getCouponDiscountLabel({
                        discountType: appliedCoupon.discountType,
                        discountPercentage: appliedCoupon.discountPercentage,
                        fixedDiscountArs: appliedCoupon.fixedDiscountArs,
                        buyQuantity: appliedCoupon.buyQuantity,
                        payQuantity: appliedCoupon.payQuantity,
                      })}{" "}
                      ({formatArs(appliedCoupon.discountArs)})
                    </p>
                    {hasDiscountedItems ? (
                      <p className="mt-1 text-xs">No aplica a los productos que ya tienen descuento.</p>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  className="text-left font-bold text-green-800 underline underline-offset-2 sm:text-right"
                  onClick={() => {
                    couponRequestVersionRef.current += 1;
                    setAppliedCoupon(null);
                    setCouponInput("");
                    setCouponError(null);
                    form.setValue("couponCode", "");
                  }}
                >
                  Quitar
                </button>
              </div>
            </div>
          ) : null}

          {couponError ? <p className="mt-3 text-sm font-bold text-red-600">{couponError}</p> : null}
        </div>

        <div className="space-y-3 border-t border-brand-ink/10 pt-4 text-sm text-brand-ink/70">
          <div className="flex items-center justify-between">
            <span>Subtotal</span>
            <span className="font-bold text-brand-ink">{formatArs(subtotal)}</span>
          </div>
          {appliedCoupon ? (
            <div className="flex items-center justify-between">
              <span>
                Descuento{" "}
                {getCouponDiscountLabel({
                  discountType: appliedCoupon.discountType,
                  discountPercentage: appliedCoupon.discountPercentage,
                  fixedDiscountArs: appliedCoupon.fixedDiscountArs,
                  buyQuantity: appliedCoupon.buyQuantity,
                  payQuantity: appliedCoupon.payQuantity,
                })}
              </span>
              <span className="font-bold text-green-700">- {formatArs(appliedCoupon.discountArs)}</span>
            </div>
          ) : null}
          <div className="flex items-center justify-between">
            <span>Envío</span>
            {recoveryFreeShippingActive || shippingQuote.freeShippingReached ? (
              <span className="flex items-center gap-2 font-bold">
                {selectedShippingOption && shippingQuote.baseShippingArs > 0 ? (
                  <span className="text-brand-ink/35 line-through">{formatArs(shippingQuote.baseShippingArs)}</span>
                ) : null}
                <span className="text-emerald-700">{recoveryFreeShippingActive ? "Bonificado" : "Gratis"}</span>
              </span>
            ) : shippingQuote.shippingDiscountReached ? (
              <span className="flex items-center gap-2 font-bold">
                <span className="text-brand-ink/35 line-through">{formatArs(shippingQuote.baseShippingArs)}</span>
                <span className="text-emerald-700">{formatArs(pricing.shippingArs)}</span>
              </span>
            ) : (
              <span className="font-bold text-brand-ink">{formatArs(pricing.shippingArs)}</span>
            )}
          </div>
          {pricing.paymentMethodDiscountArs > 0 ? (
            <div className="flex items-center justify-between">
              <span>Descuento transferencia ({pricing.paymentMethodDiscountPercentage}%)</span>
              <span className="font-bold text-green-700">- {formatArs(pricing.paymentMethodDiscountArs)}</span>
            </div>
          ) : null}
          <div className="flex items-center justify-between border-t border-brand-ink/10 pt-3">
            <span>Total</span>
            <span className="text-2xl font-extrabold text-brand-pink md:text-3xl">{formatArs(pricing.totalArs)}</span>
          </div>
        </div>

        <div className="space-y-4 border-t border-brand-ink/10 pt-4">
          {recoveryFreeShippingActive ? (
            <p className="rounded-2xl bg-emerald-50 px-3 py-2 text-xs font-bold leading-5 text-emerald-800">
              {freeShippingSource === "free_shipping_link"
                ? "Envío gratis por tu link personal. Se confirma al crear el pedido con este email."
                : "Envío bonificado por recuperar este carrito. Se confirma al crear el pedido para este email y estos productos."}
            </p>
          ) : null}
          {freeShippingSource === "free_shipping_link" ? null : (
            <p className="text-sm font-bold leading-6 text-emerald-700">{checkoutShippingNudge}</p>
          )}

          {suggestedProducts.length > 0 ? (
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-brand-ink/50">Otros sabores</p>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {suggestedProducts.map((product) => {
                  const image = product.images.find((entry) => entry.isPrimary) ?? product.images[0];
                  const productLabel = product.homeVarietyLabel?.trim() || product.name;

                  return (
                    <button
                      key={product.id}
                      type="button"
                      className="group flex min-w-0 flex-col items-center rounded-[1.1rem] border border-brand-ink/10 bg-white p-2 text-center transition hover:-translate-y-0.5 hover:border-brand-pink/40 hover:shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-pink/50"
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
                      <span className="relative h-14 w-full overflow-hidden rounded-[0.8rem] bg-background">
                        <img
                          src={image?.publicUrl ?? productFallbackImageMap[product.colorTheme]}
                          alt=""
                          className="absolute inset-0 h-full w-full object-contain p-1 transition-transform group-hover:scale-105"
                          onError={(event) => {
                            event.currentTarget.onerror = null;
                            event.currentTarget.src = productFallbackImageMap[product.colorTheme];
                          }}
                        />
                      </span>
                      <span className="mt-2 line-clamp-1 max-w-full text-xs font-extrabold uppercase tracking-[0.08em] text-brand-ink">
                        {formatCheckoutProductLabel(productLabel)}
                      </span>
                      <ProductPrice
                        className="mt-1 justify-center text-[11px] font-semibold text-brand-ink/55"
                        priceArs={product.priceArs}
                        listPriceArs={product.listPriceArs}
                        showBadge={false}
                      />
                      <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-extrabold text-brand-pink">
                        <Plus className="h-3 w-3" /> Agregar
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>

        <div className="rounded-[1.5rem] bg-brand-peach p-4 text-sm text-brand-ink/70">
          <p>{checkoutMessage || "Elegiste una opción rica para ellos y simple para vos."}</p>
          <p className="mt-2">Envío gratis desde {formatArs(settings.freeShippingThreshold)}.</p>
        </div>
      </Card>
    </form>
  );
}
