"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AlertCircle, ArrowRight, CalendarClock, Check, CheckCircle2, ChevronDown, FileCheck2, Landmark, Trash2, type LucideIcon } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { calculateShippingQuote } from "@/features/cart/lib/shipping";
import { applyProductShippingDiscount, nextShippingTier, productShippingDiscount } from "@/features/wholesale-v2/shipping-tiers";
import { ShippingPicker, useShippingOptions, type Branch, type ShippingSelectionValue } from "@/features/logistics/components/shipping-picker";
import { usePostalCodeInfo } from "@/features/logistics/components/use-postal-code";
import { AddressMapPreview, buildAddressPreview } from "@/features/checkout/components/address-map-preview";
import { FieldShell } from "@/features/checkout/components/field-shell";
import { PaymentOptionCard } from "@/features/checkout/components/payment-option-card";
import { describeComposition, resolveCartLines, type WholesaleCartLine, type WholesaleSaleProduct } from "@/features/wholesale/bundles";
import { useHydratedWholesaleCart, useWholesaleCartStore } from "@/features/wholesale/cart-store";
import { joinStreet, splitStreet } from "@/features/wholesale/delivery-address";
import type { WholesaleCustomerProfile } from "@/features/wholesale/identify";
import {
  WHOLESALE_PAYMENT_METHOD_LABELS,
  buildWholesaleShippingSettings,
  calculateWholesalePricing,
  isSameDeliveryAddress,
  type WholesalePaymentMethod,
  type WholesaleShippingRule,
} from "@/features/wholesale/pricing";
import { TAX_CONDITION_LABELS, getInvoiceType } from "@/features/wholesale/tax-condition";
import { ARGENTINA_PROVINCES } from "@/lib/constants/provinces";
import { cn } from "@/lib/utils/cn";
import { formatArs } from "@/lib/utils/currency";
import { formatCuit, isValidCuit, normalizeCuit } from "@/lib/utils/cuit";
import { TAX_CONDITIONS } from "@/lib/validations/wholesale-customer";
import { trackWholesaleAddToCart } from "@/lib/integrations/wholesale-commerce-tracking";
import { getBrowserMarketingContext } from "@/lib/marketing/client";
import { customEvent } from "@/lib/pixel";
import { WHOLESALE_META_CHANNEL, WHOLESALE_META_EVENTS } from "@/lib/wholesale-meta-events";

type CheckoutProduct = WholesaleSaleProduct;

type CheckoutSettings = {
  minDisplays: number;
  enableMercadoPago: boolean;
  enableBankTransfer: boolean;
  enableEcheq: boolean;
  echeqInstructions: string | null;
  enableBankTransferDiscount: boolean;
  bankTransferDiscountPercentage: number;
  freeShippingThresholdArs: number | null;
};

type WholesaleCheckoutProps = {
  products: CheckoutProduct[];
  settings: CheckoutSettings;
  shippingRule: WholesaleShippingRule;
  businessTypes: string[];
  trustedCustomers: WholesaleCustomerProfile[];
};

type TaxCondition = (typeof TAX_CONDITIONS)[number];

// Mercado Pago usa su logo, igual que en la tienda; el resto, un icono.
const PAYMENT_ICONS: Partial<Record<WholesalePaymentMethod, LucideIcon>> = {
  BANK_TRANSFER: Landmark,
  ECHEQ: FileCheck2,
  DEFERRED: CalendarClock,
};

// "email": todavía no sabemos quién es. "cuit": el email existe pero este navegador no está recordado.
type Identity =
  | { stage: "email" }
  | { stage: "cuit" }
  | { stage: "new" }
  | { stage: "recognized"; customers: WholesaleCustomerProfile[]; customerId: string };

type Delivery = {
  contactName: string;
  phone: string;
  street: string;
  number: string;
  withoutNumber: boolean;
  floor: string;
  city: string;
  province: string;
  postalCode: string;
  reference: string;
};

const EMPTY_DELIVERY: Delivery = { contactName: "", phone: "", street: "", number: "", withoutNumber: false, floor: "", city: "", province: "", postalCode: "", reference: "" };

function deliveryFrom(customer: WholesaleCustomerProfile): Delivery {
  return {
    contactName: customer.contactName,
    phone: customer.phone,
    ...splitStreet(customer.street),
    floor: customer.floor ?? "",
    city: customer.city,
    province: customer.province,
    postalCode: customer.postalCode,
    reference: customer.reference ?? "",
  };
}

// "SAN ISIDRO" -> "San Isidro" (la tabla de CP viene en mayúsculas).
function titleCase(value: string) {
  return value.toLowerCase().replace(/(^|[\s(-])(\p{L})/gu, (_, sep: string, letter: string) => sep + letter.toUpperCase());
}

function customerLabel(customer: WholesaleCustomerProfile) {
  return `${customer.businessName || customer.legalName || customer.contactName} · CUIT ${formatCuit(customer.cuit)}`;
}

type CheckoutStepNumber = 1 | 2 | 3 | 4;
type StepStatus = "current" | "done" | "pending" | "locked";

const STEP_TITLES = ["Tu pedido", "Datos de entrega", "Datos de facturación", "Pago"] as const;

type DeliveryMode = "HOME" | "EXPRESO";
type Expreso = { name: string; street: string; city: string; province: string; postalCode: string; phone: string };
// Los expresos se entregan en CABA (pedido de Nico, 21/12/2026): la provincia queda fija.
const EXPRESO_PROVINCE = "CABA";
const EMPTY_EXPRESO: Expreso = { name: "", street: "", city: "", province: EXPRESO_PROVINCE, postalCode: "", phone: "" };

// Un paso abierto por vez: los completos quedan resumidos en una línea con "Editar", los que faltan, en gris.
function Step({
  id,
  number,
  title,
  status,
  summary,
  onEdit,
  children,
  aside,
}: {
  id: string;
  number: number;
  title: string;
  status: StepStatus;
  summary?: string | null;
  onEdit?: () => void;
  children: ReactNode;
  aside?: ReactNode;
}) {
  const open = status === "current";

  return (
    <section
      id={id}
      aria-current={open ? "step" : undefined}
      className={cn(
        "scroll-mt-28 rounded-[2rem] bg-white transition-shadow",
        open ? "p-5 shadow-[0_20px_48px_rgba(244,137,145,0.16)] ring-2 ring-brand-pink/35 sm:p-7" : "px-5 py-4 shadow-card sm:px-7",
        status === "locked" && "bg-white/60 shadow-none",
      )}
    >
      <div className={cn("flex items-center justify-between gap-3", open && "mb-5")}>
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-body text-sm font-extrabold",
              status === "done" ? "bg-emerald-500 text-white" : status === "locked" ? "bg-brand-ink/10 text-brand-ink/45" : "bg-brand-pink text-white",
            )}
          >
            {status === "done" ? <Check className="h-4 w-4" aria-label="Completo" /> : number}
          </span>
          <div className="min-w-0">
            <h2 className={cn("font-display leading-none", open ? "text-2xl text-brand-ink" : "text-xl", status === "locked" ? "text-brand-ink/45" : "text-brand-ink")}>
              {title}
            </h2>
            {!open && status !== "locked" ? (
              <p className={cn("mt-1 truncate text-sm", status === "pending" ? "font-bold text-brand-pink" : "text-brand-ink/60")}>
                {status === "pending" ? "Falta completar" : summary}
              </p>
            ) : null}
          </div>
        </div>
        {open ? (
          aside
        ) : status !== "locked" && onEdit ? (
          <button type="button" onClick={onEdit} className="shrink-0 rounded-full px-3 py-1.5 text-sm font-extrabold text-brand-pink transition hover:bg-brand-pink/10">
            {status === "pending" ? "Completar" : "Editar"}
          </button>
        ) : null}
      </div>
      {open ? children : null}
    </section>
  );
}

function Field({ label, htmlFor, children, className, error }: { label: string; htmlFor: string; children: ReactNode; className?: string; error?: string }) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1.5",
        error && "[&_input]:border-red-400 [&_input]:bg-red-50/30 [&_select]:border-red-400 [&_select]:bg-red-50/30",
        className,
      )}
    >
      <label htmlFor={htmlFor} className={cn("text-xs font-bold", error ? "text-red-600" : "text-brand-ink/70")}>
        {label}
      </label>
      {children}
      {error ? <p className="text-[11px] font-semibold leading-4 text-red-600">{error}</p> : null}
    </div>
  );
}

// Lo que falta para confirmar, en el orden en que aparece en la página (así se baja al primero).
type CheckoutErrorKey =
  | "products"
  | "email"
  | "cuit"
  | "contactName"
  | "dni"
  | "phone"
  | "province"
  | "city"
  | "postalCode"
  | "street"
  | "number"
  | "expresoName"
  | "expresoStreet"
  | "expresoCity"
  | "expresoProvince"
  | "billingCuit"
  | "taxCondition"
  | "payment";
type CheckoutErrors = Partial<Record<CheckoutErrorKey, string>>;

const ERROR_TARGETS: Record<CheckoutErrorKey, string> = {
  products: "w-products",
  email: "w-email",
  cuit: "w-verify-cuit",
  contactName: "w-contact",
  dni: "w-dni",
  phone: "w-phone",
  province: "w-province",
  city: "w-city",
  postalCode: "w-postal",
  street: "w-street",
  number: "w-number",
  expresoName: "w-expreso-name",
  expresoStreet: "w-expreso-street",
  expresoCity: "w-expreso-city",
  expresoProvince: "w-expreso-province",
  billingCuit: "w-cuit",
  taxCondition: "w-tax",
  payment: "w-payment",
};

const STEP_ERROR_KEYS: Record<CheckoutStepNumber, CheckoutErrorKey[]> = {
  1: ["products"],
  2: ["email", "cuit", "expresoName", "expresoStreet", "expresoCity", "expresoProvince", "contactName", "dni", "phone", "province", "city", "postalCode", "street", "number"],
  3: ["billingCuit", "taxCondition"],
  4: ["payment"],
};

function ErrorSummary({ show, className }: { show: boolean; className?: string }) {
  if (!show) return null;

  return (
    <div role="alert" className={cn("flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700", className)}>
      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <p>Revisá los campos marcados en rojo.</p>
    </div>
  );
}

const primaryButton =
  "inline-flex h-12 items-center justify-center rounded-full bg-brand-pink px-6 text-sm font-extrabold text-white shadow-soft transition hover:bg-[#ea737d] disabled:cursor-not-allowed disabled:bg-brand-ink/10 disabled:text-brand-ink/40 disabled:shadow-none";
const linkButton = "text-xs font-bold text-brand-pink hover:underline";
const stepButton =
  "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-brand-ink/15 text-base text-brand-ink transition hover:border-brand-pink hover:text-brand-pink";

async function postJson<T>(url: string, body: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      return { ok: false, error: result?.error ?? "Algo salió mal. Probá de nuevo." };
    }
    return { ok: true, data: result.data as T };
  } catch {
    return { ok: false, error: "No pudimos conectarnos. Revisá tu conexión y probá de nuevo." };
  }
}

// Checkout de /mayoristas/carrito (antes /mayoristas-v2/carrito), como lo pidió Nico en la reunión del 11/12: datos de entrega,
// datos de facturación y pago, en ese orden; entrega en el domicilio o en un expreso (con remito para Willy).
// Copia del checkout actual para no tocarlo: comparten carrito y API de pedidos.
export function WholesaleV2Checkout({ products, settings, shippingRule, businessTypes, trustedCustomers }: WholesaleCheckoutProps) {
  const router = useRouter();
  const { items, hydrated } = useHydratedWholesaleCart();
  const setQuantity = useWholesaleCartStore((state) => state.setQuantity);
  const clearCart = useWholesaleCartStore((state) => state.clear);

  const [identity, setIdentity] = useState<Identity>(() =>
    trustedCustomers.length > 0 ? { stage: "recognized", customers: trustedCustomers, customerId: trustedCustomers[0]!.id } : { stage: "email" },
  );
  const [email, setEmail] = useState(trustedCustomers[0]?.email ?? "");
  const [cuit, setCuit] = useState("");
  const [remember, setRemember] = useState(false);
  const [legalName, setLegalName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [businessType, setBusinessType] = useState("");
  const [taxCondition, setTaxCondition] = useState<TaxCondition | "">(trustedCustomers[0]?.taxCondition ?? "");
  const [delivery, setDelivery] = useState<Delivery>(() => (trustedCustomers[0] ? deliveryFrom(trustedCustomers[0]) : EMPTY_DELIVERY));
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("HOME");
  const [receiverDni, setReceiverDni] = useState("");
  const [expreso, setExpreso] = useState<Expreso>(EMPTY_EXPRESO);
  const isExpreso = deliveryMode === "EXPRESO";
  const [selectedPaymentMethod, setPaymentMethod] = useState<WholesalePaymentMethod | null>(null);
  const [notes, setNotes] = useState("");
  const [identifying, setIdentifying] = useState(false);
  const [identifyError, setIdentifyError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Paso abierto y el más lejano al que se llegó (los siguientes quedan bloqueados hasta pasar por los anteriores).
  const [step, setStep] = useState<CheckoutStepNumber>(1);
  const [reachedStep, setReachedStep] = useState<CheckoutStepNumber>(1);
  // Pasos en los que ya se tocó "Continuar" con datos faltantes: desde ahí se marcan en rojo.
  const [attemptedSteps, setAttemptedSteps] = useState<CheckoutStepNumber[]>([]);
  const [focusTarget, setFocusTarget] = useState<string | null>(null);
  // Al reconocer al cliente por su email se avanza solo si ya tiene todo cargado.
  const pendingAutoAdvance = useRef(false);
  // Una clave por intento de compra: si el pedido ya se creó y se reintenta, el servidor devuelve el mismo.
  const [checkoutRequestKey] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`));

  const customer = identity.stage === "recognized" ? identity.customers.find((item) => item.id === identity.customerId) ?? null : null;

  const lines = useMemo(() => resolveCartLines(items, products), [items, products]);
  // Sin stock o una caja que ya no coincide con lo que se vende: se muestran pero no entran en el pedido.
  const availableLines = lines.filter((line) => !line.problem);
  // Para sumar de un toque solo sirven los de composición fija; la caja a elección se arma en su ficha.
  // Con un paso de la escalera en el pedido no se sugieren otros pasos: es uno por pedido.
  // Con el Paso 1 (va solo) no se sugiere nada.
  const hasStep = availableLines.some((line) => line.product.stepNumber != null);
  const hasAlone = availableLines.some((line) => line.product.goesAlone);
  const suggestedProducts = hasAlone
    ? []
    : products.filter(
        (product) =>
          !product.soldOut &&
          product.kind === "FIXED" &&
          !items.some((item) => item.key === product.id) &&
          !(hasStep && product.stepNumber != null) &&
          !(availableLines.length > 0 && product.goesAlone),
      );
  const displays = availableLines.reduce((sum, line) => sum + line.displays, 0);
  // Un pedido de prueba (producto "solo primera compra", va solo) no exige el mínimo: el servidor lo valida igual.
  const isTrialOrder = availableLines.length === 1 && Boolean(availableLines[0]!.product.goesAlone);
  const missing = isTrialOrder ? 0 : Math.max(0, settings.minDisplays - displays);
  const subtotalArs = availableLines.reduce((sum, line) => sum + line.lineTotalArs, 0);

  const fullStreet = joinStreet(delivery);
  const addressChanged = customer ? !isSameDeliveryAddress(customer, { ...delivery, street: fullStreet, floor: delivery.floor || null }) : false;
  const streetMayContainHeight = !delivery.withoutNumber && !delivery.number.trim() && /(?:^|\s)\d{3,8}\s*(?:bis|[a-z])?\s*$/i.test(delivery.street.trim());
  const addressPreview = useMemo(
    () =>
      buildAddressPreview({
        street: delivery.street,
        number: delivery.number,
        withoutNumber: delivery.withoutNumber,
        extra: delivery.floor,
        locality: delivery.city,
        province: delivery.province,
        postalCode: delivery.postalCode,
      }),
    [delivery.street, delivery.number, delivery.withoutNumber, delivery.floor, delivery.city, delivery.province, delivery.postalCode],
  );
  const deferredAvailable = Boolean(customer?.allowDeferredPayment) && !addressChanged;

  const paymentOptions = (
    [
      settings.enableMercadoPago ? "MERCADO_PAGO" : null,
      settings.enableBankTransfer ? "BANK_TRANSFER" : null,
      settings.enableEcheq ? "ECHEQ" : null,
      deferredAvailable ? "DEFERRED" : null,
    ] as (WholesalePaymentMethod | null)[]
  ).filter((method): method is WholesalePaymentMethod => method !== null);

  // Si el medio elegido deja de estar disponible (por ejemplo, cambió la dirección), hay que volver a elegir.
  const paymentMethod = selectedPaymentMethod && paymentOptions.includes(selectedPaymentMethod) ? selectedPaymentMethod : null;

  // Integración logística: la logística del cliente (si tiene una cargada) o la tabla de CP.
  const [shippingSelection, setShippingSelection] = useState<ShippingSelectionValue | null>(null);
  const [shippingError, setShippingError] = useState<string | null>(null);
  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);
  // Igual que en la tienda: la provincia (y la localidad si el CP tiene una sola) salen del CP.
  const postalInfo = usePostalCodeInfo(delivery.postalCode);
  useEffect(() => {
    if (postalInfo.status !== "found" || !postalInfo.province) return;
    setDelivery((current) => ({
      ...current,
      province: postalInfo.province ?? current.province,
      city: !current.city.trim() && postalInfo.localities.length === 1 ? titleCase(postalInfo.localities[0]) : current.city,
    }));
  }, [postalInfo.status, postalInfo.province, postalInfo.localities]);
  const shippingItems = useMemo(
    () =>
      availableLines.map((line) => ({
        wholesaleProductId: line.product.id,
        quantity: line.quantity,
        ...(line.product.kind === "CUSTOM" ? { selection: line.components.map(({ productId, quantity }) => ({ productId, quantity })) } : {}),
      })),
    [availableLines],
  );
  const shippingState = useShippingOptions({
    // Con expreso no hay envío de Andreani: llevamos el pedido al expreso y el flete lo paga el cliente en destino.
    enabled: !isExpreso,
    channel: "WHOLESALE",
    postalCode: delivery.postalCode,
    province: delivery.province,
    locality: delivery.city,
    items: shippingItems,
    wholesaleCustomerId: identity.stage === "recognized" ? identity.customerId : null,
  });
  const selectedShippingOption =
    shippingState.status === "ready"
      ? shippingState.options.find((option) => option.carrier === shippingSelection?.carrier && option.deliveryType === shippingSelection?.deliveryType) ?? null
      : null;
  // Retiro en sucursal: no se piden calle ni altura (el pedido lleva la dirección de la sucursal).
  const isBranchPickup = !isExpreso && selectedShippingOption?.deliveryType === "BRANCH";
  // Con Andreani/Correo/reparto propio prendidos, el envío sale del CP: hasta que haya una opción elegida no se muestra
  // la tabla de respaldo por provincia (puede estar en $0 y se leía como "Gratis"). Solo con la logística apagada se usa la tabla.
  const logisticsEnabled = shippingState.status !== "disabled";
  // Envío por publicación: si un producto del pedido tiene su envío cargado, manda ese (igual que en el servidor).
  const productDiscount = productShippingDiscount(availableLines.map((line) => ({ tiers: line.product.shippingTiers ?? [], quantity: line.quantity })));
  const tieredLine = availableLines.find((line) => (line.product.shippingTiers ?? []).length > 0) ?? null;
  const nextTier = tieredLine ? nextShippingTier(tieredLine.product.shippingTiers ?? [], tieredLine.quantity) : null;
  const freeShippingThresholdReached =
    productDiscount != null ? productDiscount >= 100 : settings.freeShippingThresholdArs != null && subtotalArs >= settings.freeShippingThresholdArs;
  const generalShippingQuote = !isExpreso && delivery.province && (!logisticsEnabled || selectedShippingOption)
    ? calculateShippingQuote(
        subtotalArs,
        delivery.province,
        buildWholesaleShippingSettings(shippingRule, settings.freeShippingThresholdArs),
        subtotalArs,
        selectedShippingOption ? selectedShippingOption.carrierPriceArs : null,
      )
    : null;
  const shippingQuote = generalShippingQuote && productDiscount != null ? applyProductShippingDiscount(generalShippingQuote, productDiscount) : generalShippingQuote;
  const pricing = calculateWholesalePricing({
    lines: availableLines.map((line) => ({ priceArs: line.product.priceArs, quantity: line.quantity })),
    extraDiscountPercentage: customer?.extraDiscountPercentage ?? 0,
    paymentMethod,
    enableBankTransferDiscount: settings.enableBankTransferDiscount,
    bankTransferDiscountPercentage: settings.bankTransferDiscountPercentage,
    shippingArs: shippingQuote?.shippingArs ?? 0,
  });

  // Mismo aviso verde que el checkout de la tienda: cuánto falta para el descuento o el envío gratis.
  const freeShippingThreshold = settings.freeShippingThresholdArs;
  const amountToFreeShipping = freeShippingThreshold ? Math.max(0, freeShippingThreshold - subtotalArs) : 0;
  const amountToShippingDiscount = shippingRule.discountThresholdArs ? Math.max(0, shippingRule.discountThresholdArs - subtotalArs) : 0;
  const shippingDiscountPercentage = shippingRule.discountPercentage ?? 0;
  const tierUnit = tieredLine && tieredLine.product.displays >= 10 && tieredLine.product.displays < 100 ? "bulto" : "unidad";
  const productShippingNudge =
    productDiscount == null
      ? null
      : productDiscount >= 100
        ? "Ya tenés envío gratis."
        : nextTier
          ? `${productDiscount > 0 ? `Tenés ${productDiscount}% off en el envío. ` : ""}Con ${nextTier.fromUnits} ${tierUnit}${nextTier.fromUnits === 1 ? "" : "s"} ${
              nextTier.discountPercentage >= 100 ? "el envío es gratis" : `tenés ${nextTier.discountPercentage}% off en el envío`
            }.`
          : productDiscount > 0
            ? `Tenés ${productDiscount}% off en el envío.`
            : null;
  const shippingNudge = productDiscount != null ? productShippingNudge : !shippingQuote
    ? freeShippingThresholdReached
      ? "Ya tenés envío gratis."
      : shippingDiscountPercentage > 0 && amountToShippingDiscount === 0 && shippingRule.discountThresholdArs
      ? `Tu pedido tiene ${shippingDiscountPercentage}% off en el envío. Elegí la provincia para verlo.`
      : null
    : shippingQuote.freeShippingReached
      ? "Ya tenés envío gratis."
      : shippingQuote.shippingDiscountReached
        ? `Tenés ${shippingQuote.shippingDiscountPercentage}% off en el envío.${
            freeShippingThreshold && amountToFreeShipping > 0 ? ` Si llegás a ${formatArs(freeShippingThreshold)}, el envío es gratis.` : ""
          }`
        : shippingQuote.shippingArs > 0 && amountToShippingDiscount > 0 && shippingDiscountPercentage > 0
          ? `Sumá ${formatArs(amountToShippingDiscount)} más y activá ${shippingDiscountPercentage}% off en el envío.`
          : shippingQuote.shippingArs > 0 && freeShippingThreshold && amountToFreeShipping > 0
            ? `Te faltan ${formatArs(amountToFreeShipping)} para el envío gratis.`
            : null;

  // Una vez por intento de compra, como InitiateCheckout en la tienda.
  const trackedCheckoutRef = useRef(false);
  useEffect(() => {
    if (!hydrated || trackedCheckoutRef.current || displays === 0) return;
    trackedCheckoutRef.current = true;
    const storageKey = `meta:initiate_checkout_mayorista:${checkoutRequestKey}`;
    if (window.sessionStorage.getItem(storageKey)) return;
    window.sessionStorage.setItem(storageKey, "1");
    customEvent(WHOLESALE_META_EVENTS.initiateCheckout, {
      value: pricing.totalArs,
      currency: "ARS",
      num_items: displays,
      channel: WHOLESALE_META_CHANNEL,
    });
  }, [hydrated, displays, checkoutRequestKey, pricing.totalArs]);

  const addOne = (line: Pick<WholesaleCartLine, "key" | "product">, nextQuantity: number) => {
    if (line.product.maxPerOrder && nextQuantity > line.product.maxPerOrder) return;
    setQuantity(line.key, nextQuantity);
    trackWholesaleAddToCart({ productId: line.product.id, productName: line.product.name, priceArs: line.product.priceArs, quantity: 1 });
  };

  const selectCustomer = (next: WholesaleCustomerProfile) => {
    setTaxCondition(next.taxCondition ?? "");
    setDelivery(deliveryFrom(next));
  };

  const resetIdentity = () => {
    setIdentity({ stage: "email" });
    setCuit("");
    setIdentifyError(null);
    setTaxCondition("");
    setDelivery(EMPTY_DELIVERY);
  };

  const identify = async () => {
    if (identity.stage === "cuit" && !isValidCuit(normalizeCuit(cuit))) {
      setIdentifyError("El CUIT no es válido: revisá los 11 números.");
      return;
    }

    setIdentifying(true);
    setIdentifyError(null);
    const result = await postJson<{ status: "new" } | { status: "needs_cuit" } | { status: "recognized"; customers: WholesaleCustomerProfile[] }>(
      "/api/mayoristas/identificar",
      { email, cuit: identity.stage === "cuit" ? cuit : undefined, remember },
    );
    setIdentifying(false);

    if (!result.ok) {
      setIdentifyError(result.error);
      return;
    }

    if (result.data.status === "new") {
      setIdentity({ stage: "new" });
    } else if (result.data.status === "needs_cuit") {
      setIdentity({ stage: "cuit" });
    } else {
      // Si validó un CUIT, ese es el cliente del pedido; si no, el primero recordado.
      const normalized = normalizeCuit(cuit);
      const selected = result.data.customers.find((item) => item.cuit === normalized) ?? result.data.customers[0]!;
      pendingAutoAdvance.current = true;
      setIdentity({ stage: "recognized", customers: result.data.customers, customerId: selected.id });
      selectCustomer(selected);
    }
  };

  const updateDelivery = (key: Exclude<keyof Delivery, "withoutNumber">, value: string) => setDelivery((current) => ({ ...current, [key]: value }));

  // Igual que en la tienda: el botón siempre se puede tocar y, si falta algo, se marca en rojo.
  const checkoutErrors: CheckoutErrors = {};
  if (displays === 0) {
    checkoutErrors.products = "Sumá al menos un display al pedido.";
  } else if (missing > 0) {
    checkoutErrors.products = `El mínimo es de ${settings.minDisplays} displays: ${missing === 1 ? "te falta 1" : `te faltan ${missing}`}.`;
  }
  if (identity.stage === "email") {
    checkoutErrors.email = email.includes("@") ? "Tocá “Continuar” para validar tu email." : "Ingresá tu email.";
  } else if (identity.stage === "cuit") {
    checkoutErrors.cuit = "Confirmá el CUIT del negocio para seguir.";
  } else {
    if (identity.stage === "new") {
      if (!cuit.trim()) checkoutErrors.billingCuit = "Completá el CUIT.";
      else if (!isValidCuit(normalizeCuit(cuit))) checkoutErrors.billingCuit = "El CUIT no es válido: revisá los 11 números.";
    }
    if (!taxCondition) checkoutErrors.taxCondition = "Elegí tu condición frente al IVA.";
    if (isExpreso) {
      if (!expreso.name.trim()) checkoutErrors.expresoName = "Completá el nombre del expreso.";
      if (!expreso.street.trim()) checkoutErrors.expresoStreet = "Completá la dirección del expreso.";
      if (!expreso.city.trim()) checkoutErrors.expresoCity = "Completá la localidad del expreso.";
      if (!expreso.province) checkoutErrors.expresoProvince = "Elegí la provincia del expreso.";
    }
    if (!delivery.contactName.trim()) checkoutErrors.contactName = "Completá quién recibe.";
    if (!receiverDni.trim()) checkoutErrors.dni = "Completá el DNI de quien recibe.";
    else if (!/^\d{7,9}$/.test(receiverDni.replace(/\D/g, ""))) checkoutErrors.dni = "Revisá el DNI: son 7 u 8 números.";
    if (!delivery.phone.trim()) checkoutErrors.phone = "Completá el teléfono.";
    else if (delivery.phone.replace(/\D/g, "").length < 8) checkoutErrors.phone = "Revisá el teléfono: tiene que tener al menos 8 números.";
    if (!delivery.province) checkoutErrors.province = "Elegí la provincia.";
    if (!delivery.postalCode.trim()) checkoutErrors.postalCode = "Completá el código postal.";
    if (!isBranchPickup) {
      if (!delivery.city.trim()) checkoutErrors.city = "Completá la localidad.";
      if (!delivery.street.trim()) checkoutErrors.street = "Completá la calle.";
      if (!delivery.withoutNumber && !delivery.number.trim()) checkoutErrors.number = "Completá la altura.";
    }
    if (!paymentMethod) checkoutErrors.payment = "Elegí cómo vas a pagar.";
  }
  const errorKeys = Object.keys(checkoutErrors) as CheckoutErrorKey[];
  const identityReady = identity.stage === "recognized" || identity.stage === "new";
  // Un paso está completo cuando no le falta nada; entrega y pago necesitan además saber quién compra.
  const stepComplete = (step: CheckoutStepNumber) =>
    (step < 2 || identityReady) && STEP_ERROR_KEYS[step].every((key) => !checkoutErrors[key]);
  // Los errores de un paso se muestran recién después de intentar avanzar, y se van limpiando a medida que se completa.
  const errors: CheckoutErrors = {};
  for (const step of attemptedSteps) {
    for (const key of STEP_ERROR_KEYS[step]) {
      if (checkoutErrors[key]) errors[key] = checkoutErrors[key];
    }
  }
  const currentStepErrorKeys = STEP_ERROR_KEYS[step].filter((key) => errors[key]);
  const currentStepErrorMessage = currentStepErrorKeys.length > 0 ? errors[currentStepErrorKeys[0]!] : null;

  // Baja y enfoca el paso o el campo pedido una vez que ya está en pantalla.
  useEffect(() => {
    if (!focusTarget) return;
    const target = document.getElementById(focusTarget);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: focusTarget.startsWith("w-step-") ? "start" : "center" });
      if (!focusTarget.startsWith("w-step-")) target.focus({ preventScroll: true });
    }
    setFocusTarget(null);
  }, [focusTarget, step]);

  const openStep = (next: CheckoutStepNumber) => {
    setStep(next);
    setReachedStep((current) => (next > current ? next : current));
    setFocusTarget(`w-step-${next}`);
  };

  const showStepErrors = (target: CheckoutStepNumber) => {
    setAttemptedSteps((current) => (current.includes(target) ? current : [...current, target]));
    const firstKey = STEP_ERROR_KEYS[target].find((key) => checkoutErrors[key]);
    setStep(target);
    setFocusTarget(firstKey ? ERROR_TARGETS[firstKey] : `w-step-${target}`);
  };

  // "Continuar": si al paso le falta algo se marca en rojo; si no, se abre el siguiente que falte completar
  // (un cliente recordado salta directo al pago) y el pago siempre queda último para confirmar.
  const continueFrom = (from: CheckoutStepNumber) => {
    if (!stepComplete(from)) {
      showStepErrors(from);
      return;
    }
    const next = ([2, 3] as CheckoutStepNumber[]).find((candidate) => candidate > from && !stepComplete(candidate)) ?? 4;
    openStep(next);
  };

  // Después de validar el email: si ya conocemos al cliente y tiene todo cargado, se sigue solo.
  useEffect(() => {
    if (!pendingAutoAdvance.current || !identityReady) return;
    pendingAutoAdvance.current = false;
    if (identity.stage === "recognized" && stepComplete(2)) {
      continueFrom(2);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando cambia la identidad.
  }, [identity]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!hydrated || submitting) {
      return;
    }
    // Enter en un campo de un paso intermedio avanza, no confirma.
    if (step !== 4) {
      continueFrom(step);
      return;
    }
    const firstIncomplete = ([1, 2, 3, 4] as CheckoutStepNumber[]).find((candidate) => !stepComplete(candidate));
    if (firstIncomplete || errorKeys.length > 0 || !paymentMethod || !taxCondition) {
      showStepErrors(firstIncomplete ?? 4);
      return;
    }

    if (!isExpreso && shippingState.status === "loading") {
      setShippingError("Esperá un segundo: estamos calculando el envío.");
      return;
    }
    if (!isExpreso && shippingState.status === "ready" && (!selectedShippingOption || (selectedShippingOption.deliveryType === "BRANCH" && !shippingSelection?.branchId))) {
      setShippingError(!selectedShippingOption ? "Elegí cómo querés recibir el pedido." : "Elegí la sucursal donde vas a retirar el pedido.");
      openStep(2);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    const result = await postJson<{ orderNumber: string; paymentMethod: WholesalePaymentMethod }>("/api/mayoristas/pedidos", {
      checkoutRequestKey,
      remember,
      items: availableLines.map((line) => ({
        wholesaleProductId: line.product.id,
        quantity: line.quantity,
        ...(line.product.kind === "CUSTOM" ? { selection: line.components.map(({ productId, quantity }) => ({ productId, quantity })) } : {}),
      })),
      customer:
        identity.stage === "recognized"
          ? { mode: "existing", customerId: identity.customerId }
          : { mode: "new", email, cuit, legalName, businessName, businessType },
      taxCondition,
      delivery: {
        contactName: delivery.contactName,
        phone: delivery.phone,
        // Con sucursal, el servidor guarda la dirección oficial de la sucursal elegida.
        street: isBranchPickup ? fullStreet.trim() || selectedBranch?.address || "Retiro en sucursal" : fullStreet,
        floor: isBranchPickup ? "" : delivery.floor,
        city: isBranchPickup ? delivery.city.trim() || selectedBranch?.locality || delivery.province : delivery.city,
        province: delivery.province,
        postalCode: delivery.postalCode,
        reference: delivery.reference,
      },
      deliveryMode,
      receiverDni: receiverDni.replace(/\D/g, ""),
      expreso: isExpreso ? expreso : undefined,
      paymentMethod,
      notes,
      shipping: !isExpreso && shippingState.status === "ready" && shippingSelection ? shippingSelection : undefined,
      marketing: getBrowserMarketingContext() ?? undefined,
    });

    if (!result.ok) {
      setSubmitting(false);
      setSubmitError(result.error);
      return;
    }

    clearCart();
    router.push(
      result.data.paymentMethod === "MERCADO_PAGO" ? `/checkout/mercado-pago/${result.data.orderNumber}` : `/mayoristas/pedido/${result.data.orderNumber}`,
    );
  };

  if (!hydrated) {
    return <div className="min-h-[60vh] bg-[#fff6f7]" aria-busy="true" />;
  }

  if (lines.length === 0) {
    return (
      <div className="bg-[#fff6f7] px-4 py-20 text-center">
        <h1 className="font-display text-4xl leading-none text-brand-ink">Tu pedido está vacío</h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-brand-ink/65">
          Elegí bultos o displays en la página mayorista. El mínimo es de {settings.minDisplays} displays en total y podés combinar productos.
        </p>
        <Link href="/mayoristas#productos" className={cn(primaryButton, "mt-6")}>
          Ver productos y precios
        </Link>
      </div>
    );
  }

  const invoiceType = taxCondition ? getInvoiceType(taxCondition) : null;
  const stepStatus = (target: CheckoutStepNumber): StepStatus =>
    target === step ? "current" : target > reachedStep ? "locked" : stepComplete(target) ? "done" : "pending";
  const stepSummaries: Record<CheckoutStepNumber, string | null> = {
    1: `${displays} display${displays === 1 ? "" : "s"} · ${formatArs(subtotalArs)}`,
    2: delivery.street
      ? isExpreso
        ? `Expreso ${expreso.name} · destino ${delivery.city}, ${delivery.province}`
        : `${delivery.contactName} · ${fullStreet}, ${delivery.city}, ${delivery.province}`
      : null,
    3: customer ? customerLabel(customer) : identity.stage === "new" ? `${email}${cuit ? ` · CUIT ${formatCuit(normalizeCuit(cuit))}` : ""}` : null,
    4: paymentMethod ? WHOLESALE_PAYMENT_METHOD_LABELS[paymentMethod] : null,
  };
  const continueLabels: Record<1 | 2 | 3, string> = {
    1: "Continuar a la entrega",
    2: "Continuar a la facturación",
    3: "Continuar al pago",
  };
  const stepFooter = (from: 1 | 2 | 3) => (
    <div className="mt-6 border-t border-brand-ink/10 pt-5">
      {currentStepErrorMessage ? (
        <p role="alert" className="mb-3 flex items-start gap-2 text-sm font-bold text-red-600">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {currentStepErrorKeys.length > 1 ? `${currentStepErrorMessage} Revisá lo marcado en rojo.` : currentStepErrorMessage}
        </p>
      ) : null}
      <button type="button" onClick={() => continueFrom(from)} className={cn(primaryButton, "h-14 w-full text-base")}>
        {continueLabels[from]}
        <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );

  // Resumen informativo: sin botones, para que la única acción de la pantalla sea la del paso abierto.
  const summaryDetails = (
    <>
      <ul className="mb-4 space-y-2 border-b border-brand-ink/10 pb-4 text-sm">
        {availableLines.map((line) => (
          <li key={line.key} className="flex items-start justify-between gap-3">
            <span className="min-w-0 text-brand-ink/75">
              <span className="block truncate">
                <span className="font-extrabold text-brand-ink">{line.quantity}×</span> {line.product.name}
              </span>
              {line.displaysPerUnit > 1 ? <span className="block truncate text-xs text-brand-ink/50">{describeComposition(line.components)}</span> : null}
            </span>
            <span className="shrink-0 font-bold tabular-nums text-brand-ink">{formatArs(line.lineTotalArs)}</span>
          </li>
        ))}
      </ul>
      <dl className="space-y-2.5 text-sm tabular-nums">
        <div className="flex justify-between gap-3">
          <dt className="text-brand-ink/65">
            Subtotal ({displays} display{displays === 1 ? "" : "s"})
          </dt>
          <dd className="font-bold text-brand-ink">{formatArs(pricing.subtotalArs)}</dd>
        </div>
        {pricing.extraDiscountArs > 0 ? (
          <div className="flex justify-between gap-3">
            <dt className="text-brand-ink/65">Descuento especial ({pricing.extraDiscountPercentage}%)</dt>
            <dd className="font-bold text-green-700">- {formatArs(pricing.extraDiscountArs)}</dd>
          </div>
        ) : null}
        {pricing.transferDiscountArs > 0 ? (
          <div className="flex justify-between gap-3">
            <dt className="text-brand-ink/65">Descuento por transferencia ({pricing.transferDiscountPercentage}%)</dt>
            <dd className="font-bold text-green-700">- {formatArs(pricing.transferDiscountArs)}</dd>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-3">
          <dt className="text-brand-ink/65">Envío</dt>
          <dd className="font-bold text-brand-ink">
            {isExpreso ? (
              <span className="font-semibold text-brand-ink/60">Lo pagás en el expreso</span>
            ) : !shippingQuote ? (
              freeShippingThresholdReached ? (
                <span className="text-emerald-700">Gratis</span>
              ) : (
                <span className="font-semibold text-brand-ink/50">{logisticsEnabled ? "Se calcula con tu CP" : "Elegí la provincia"}</span>
              )
            ) : shippingQuote.freeShippingReached || (shippingQuote.shippingArs === 0 && shippingQuote.baseShippingArs > 0) ? (
              <span className="text-emerald-700">Gratis</span>
            ) : shippingQuote.shippingDiscountReached ? (
              <span className="flex items-center gap-2">
                <span className="text-brand-ink/35 line-through">{formatArs(shippingQuote.baseShippingArs)}</span>
                <span className="text-emerald-700">{formatArs(shippingQuote.shippingArs)}</span>
              </span>
            ) : shippingQuote.shippingArs > 0 ? (
              formatArs(shippingQuote.shippingArs)
            ) : (
              <span className="text-emerald-700">Sin cargo</span>
            )}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-brand-ink/10 pt-3">
          <dt className="font-extrabold text-brand-ink">Total</dt>
          <dd className="text-2xl font-extrabold text-brand-pink md:text-3xl">{formatArs(pricing.totalArs)}</dd>
        </div>
      </dl>
      <p className="mt-2 text-xs text-brand-ink/50">Precios con IVA incluido.</p>
      {shippingNudge ? <p className="mt-3 text-sm font-bold leading-6 text-emerald-700">{shippingNudge}</p> : null}
    </>
  );

  return (
    <div className="bg-[#fff6f7] px-4 py-8 md:px-6 md:py-12">
      <form onSubmit={submit} noValidate className="mx-auto grid max-w-[1080px] gap-6 lg:grid-cols-[1fr_340px] lg:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.28em] text-brand-pink">iQ Kids Mayoristas</p>
            <h1 className="mt-2 font-display text-4xl leading-none text-brand-ink md:text-5xl">Finalizá tu pedido</h1>
            <p className="mt-2 text-sm text-brand-ink/60">
              {STEP_TITLES.length} pasos cortos. Paso {step} de {STEP_TITLES.length}: <strong className="text-brand-ink">{STEP_TITLES[step - 1]}</strong>.
            </p>
            <div className="mt-4 grid grid-cols-4 gap-1.5" aria-hidden="true">
              {STEP_TITLES.map((title, index) => (
                <span key={title} className={cn("h-1.5 rounded-full transition-colors", index + 1 <= step ? "bg-brand-pink" : "bg-brand-ink/10")} />
              ))}
            </div>
          </div>

          {/* En celular el resumen va arriba y cerrado; en compu queda fijo al costado. */}
          <details className="group rounded-[1.6rem] bg-white px-5 py-4 shadow-card lg:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
              <span className="text-sm font-bold text-brand-ink/70">
                Resumen · {displays} display{displays === 1 ? "" : "s"}
              </span>
              <span className="flex items-center gap-2 text-lg font-extrabold tabular-nums text-brand-pink">
                {formatArs(pricing.totalArs)}
                <ChevronDown className="h-4 w-4 text-brand-ink/50 transition group-open:rotate-180" aria-hidden="true" />
              </span>
            </summary>
            <div className="mt-4">{summaryDetails}</div>
          </details>

          <Step
            id="w-step-1"
            number={1}
            title={STEP_TITLES[0]}
            status={stepStatus(1)}
            summary={stepSummaries[1]}
            onEdit={() => openStep(1)}
            aside={<Link href="/mayoristas#productos" className={linkButton}>Ver catálogo</Link>}
          >
            <ul className="divide-y divide-brand-ink/10">
              {lines.map((line) => {
                const { product, quantity } = line;
                const unit = product.kind === "CUSTOM" ? "caja" : line.displaysPerUnit === 1 ? "display" : "bulto";
                return (
                  <li key={line.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                    <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-2xl bg-[#fff6f7]">
                      {product.imageUrl ? <Image src={product.imageUrl} alt={product.imageAlt || product.name} fill sizes="56px" className="object-contain" /> : null}
                    </div>
                    {/* En celular los botones bajan a su propia fila para que el nombre y la composición se lean enteros. */}
                    <div className="min-w-0 flex-1 basis-[calc(100%-4.25rem)] sm:basis-0">
                      <p className="text-sm font-extrabold leading-5 text-brand-ink">{product.name}</p>
                      {line.displaysPerUnit > 1 && line.components.length > 0 ? (
                        <p className="text-xs font-bold leading-5 text-brand-ink/70">{describeComposition(line.components)}</p>
                      ) : null}
                      <p className={cn("text-xs tabular-nums", line.problem ? "font-bold text-brand-pink" : "text-brand-ink/55")}>
                        {line.problem ??
                          (line.displaysPerUnit === 1
                            ? `${formatArs(product.priceArs)} / display · ${product.unitsPerDisplay} barritas`
                            : `${formatArs(product.priceArs)} / ${unit} de ${line.displaysPerUnit} displays`)}
                      </p>
                    </div>
                    <div className="ml-[4.25rem] flex items-center gap-1.5 sm:ml-0">
                      {line.problem ? null : (
                        <div className="flex items-center gap-1.5">
                          <button type="button" aria-label={`Quitar un ${unit} de ${product.name}`} onClick={() => setQuantity(line.key, quantity - 1)} className={stepButton}>
                            −
                          </button>
                          <input
                            type="number"
                            min={0}
                            step={1}
                            aria-label={`Cantidad de ${product.name}`}
                            value={quantity}
                            onChange={(event) => setQuantity(line.key, Math.min(Number.parseInt(event.target.value, 10) || 0, product.maxPerOrder ?? Infinity))}
                            className="h-8 w-14 rounded-xl border border-brand-ink/15 text-center text-base tabular-nums text-brand-ink outline-none focus:border-brand-pink/40 focus:ring-2 focus:ring-brand-pink/20 md:text-sm"
                          />
                          <button type="button" aria-label={`Sumar un ${unit} de ${product.name}`} onClick={() => addOne(line, quantity + 1)} disabled={Boolean(product.maxPerOrder && quantity >= product.maxPerOrder)} className={cn(stepButton, "disabled:opacity-30")}>
                            +
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        aria-label={`Sacar ${product.name} del pedido`}
                        onClick={() => setQuantity(line.key, 0)}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-brand-ink/40 transition hover:text-brand-pink"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
            <p
              id="w-products"
              tabIndex={-1}
              role="status"
              aria-live="polite"
              className={cn("mt-3 text-sm outline-none", errors.products ? "font-bold text-red-600" : missing > 0 ? "font-bold text-brand-pink" : "text-brand-ink/60")}
            >
              {displays} display{displays === 1 ? "" : "s"} ·{" "}
              {missing > 0
                ? `El mínimo es de ${settings.minDisplays}: ${missing === 1 ? "te falta 1 display" : `te faltan ${missing} displays`}.`
                : isTrialOrder
                  ? "Pedido de prueba."
                  : "Llegaste al pedido mínimo."}
            </p>

            {suggestedProducts.length > 0 ? (
              <div className="mt-5 rounded-[1.65rem] border border-brand-ink/8 bg-white p-4 shadow-[0_10px_26px_rgba(44,34,65,0.04)]">
                <p className="mb-3 text-sm font-extrabold leading-5 text-brand-ink">Sumar otro producto</p>
                <div className="grid gap-3">
                  {suggestedProducts.map((product) => (
                    <div
                      key={product.id}
                      className="grid grid-cols-[58px_minmax(0,1fr)_92px] items-center gap-3 rounded-[1.25rem] border border-brand-ink/8 bg-brand-cream/35 p-3 transition hover:border-brand-pink/30 hover:bg-white hover:shadow-[0_12px_30px_rgba(44,34,65,0.06)]"
                    >
                      <div className="relative h-14 w-14 overflow-hidden rounded-[1rem] bg-white shadow-[0_8px_18px_rgba(44,34,65,0.06)]">
                        {product.imageUrl ? (
                          <Image src={product.imageUrl} alt={product.imageAlt || product.name} fill sizes="56px" className="object-contain p-1.5" />
                        ) : null}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-[0.92rem] font-extrabold leading-5 text-brand-ink">{product.name}</p>
                        <p className="mt-1 text-sm font-bold tabular-nums text-brand-ink/55">{formatArs(product.priceArs)}</p>
                      </div>
                      <div className="inline-flex items-center justify-self-end rounded-full border border-brand-ink/12 bg-white shadow-[0_8px_18px_rgba(44,34,65,0.05)]">
                        <button
                          type="button"
                          className="flex h-9 w-8 cursor-not-allowed items-center justify-center text-lg font-light text-brand-ink/25"
                          disabled
                          aria-label={`${product.name} todavía no está en el pedido`}
                        >
                          -
                        </button>
                        <span className="flex h-9 min-w-7 items-center justify-center text-sm font-extrabold text-brand-ink/55">0</span>
                        <button
                          type="button"
                          className="flex h-9 w-8 items-center justify-center text-lg font-light text-brand-pink transition hover:text-brand-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-pink/30"
                          aria-label={`Agregar ${product.name} al pedido`}
                          onClick={() => addOne({ key: product.id, product }, 1)}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            {stepFooter(1)}
          </Step>

          <Step
            id="w-step-2"
            number={2}
            title={STEP_TITLES[1]}
            status={stepStatus(2)}
            summary={stepSummaries[2]}
            onEdit={() => openStep(2)}
            aside={identity.stage !== "email" ? <button type="button" onClick={resetIdentity} className={linkButton}>Usar otro email</button> : null}
          >
            {identity.stage === "email" || identity.stage === "cuit" ? (
              <IdentifyFields
                stage={identity.stage}
                email={email}
                cuit={cuit}
                remember={remember}
                onEmail={setEmail}
                onCuit={setCuit}
                onRemember={setRemember}
                busy={identifying}
                error={identifyError}
                onSubmit={identify}
                emailError={errors.email}
                cuitError={errors.cuit}
              />
            ) : (
              <>
                <p className="mb-4 text-sm text-brand-ink/70">
                  {customer ? "¡Hola de nuevo! " : ""}Pedido a nombre de <strong className="text-brand-ink">{customer?.email ?? email}</strong>.
                </p>
            <div className="mb-5">
              <p className="mb-2 text-sm font-extrabold text-brand-ink">¿Dónde te lo entregamos?</p>
              <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Dónde te lo entregamos">
                {(
                  [
                    { mode: "HOME", title: "En mi local o domicilio", text: "Te lo enviamos a la dirección que cargues." },
                    { mode: "EXPRESO", title: "En un expreso o transporte", text: "Lo llevamos al expreso que elijas, con un remito con tus datos. El flete del expreso lo pagás en destino." },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.mode}
                    type="button"
                    role="radio"
                    aria-checked={deliveryMode === option.mode}
                    onClick={() => {
                      setDeliveryMode(option.mode);
                      setShippingError(null);
                    }}
                    className={cn(
                      "rounded-[1.4rem] border-2 p-4 text-left transition",
                      deliveryMode === option.mode
                        ? "border-brand-pink bg-[#fff6f7] shadow-[0_10px_24px_rgba(244,137,145,0.18)]"
                        : "border-brand-ink/10 bg-white opacity-80 hover:border-brand-pink/40 hover:opacity-100",
                    )}
                  >
                    <span className="flex items-center gap-2 text-sm font-extrabold text-brand-ink">
                      <span
                        aria-hidden="true"
                        className={cn("h-4 w-4 shrink-0 rounded-full border-2", deliveryMode === option.mode ? "border-brand-pink bg-brand-pink shadow-[inset_0_0_0_2px_white]" : "border-brand-ink/30")}
                      />
                      {option.title}
                    </span>
                    <span className="mt-1 block text-xs leading-5 text-brand-ink/60">{option.text}</span>
                  </button>
                ))}
              </div>
            </div>
            {isExpreso ? (
              <div className="mb-5 rounded-[1.4rem] bg-[#fff6f7] p-4">
                <p className="mb-3 text-sm font-extrabold text-brand-ink">Datos del expreso</p>
                <div className="grid gap-x-4 gap-y-3 md:grid-cols-2">
                  <FieldShell label="Nombre del expreso" error={errors.expresoName}>
                    <Input id="w-expreso-name" aria-invalid={errors.expresoName ? "true" : "false"} placeholder="Ej: Expreso Lujan" value={expreso.name} onChange={(event) => setExpreso((current) => ({ ...current, name: event.target.value }))} required />
                  </FieldShell>
                  <FieldShell label="Teléfono del expreso (opcional)">
                    <Input type="tel" value={expreso.phone} onChange={(event) => setExpreso((current) => ({ ...current, phone: event.target.value }))} />
                  </FieldShell>
                  <FieldShell label="Dirección del expreso (calle y altura)" className="md:col-span-2" error={errors.expresoStreet}>
                    <Input id="w-expreso-street" aria-invalid={errors.expresoStreet ? "true" : "false"} placeholder="Donde dejamos el paquete" value={expreso.street} onChange={(event) => setExpreso((current) => ({ ...current, street: event.target.value }))} required />
                  </FieldShell>
                  <FieldShell label="Localidad" error={errors.expresoCity}>
                    <Input id="w-expreso-city" aria-invalid={errors.expresoCity ? "true" : "false"} value={expreso.city} onChange={(event) => setExpreso((current) => ({ ...current, city: event.target.value }))} required />
                  </FieldShell>
                  <FieldShell label="Provincia" error={errors.expresoProvince}>
                    <Select id="w-expreso-province" value={EXPRESO_PROVINCE} onChange={() => undefined} disabled>
                      <option value={EXPRESO_PROVINCE}>CABA</option>
                    </Select>
                  </FieldShell>
                  <FieldShell label="CP del expreso (opcional)">
                    <Input inputMode="numeric" value={expreso.postalCode} onChange={(event) => setExpreso((current) => ({ ...current, postalCode: event.target.value }))} />
                  </FieldShell>
                </div>
              </div>
            ) : null}
            <ErrorSummary
              className="mb-4"
              show={Boolean(
                errors.contactName || errors.dni || errors.phone || errors.province || errors.city || errors.postalCode || errors.street || errors.number ||
                  errors.expresoName || errors.expresoStreet || errors.expresoCity || errors.expresoProvince,
              )}
            />
            {isExpreso ? <p className="mb-3 text-sm font-extrabold text-brand-ink">Destino final (a dónde lo lleva el expreso)</p> : null}
            <div className="grid gap-x-4 gap-y-3 md:grid-cols-3">
              <FieldShell label="Código postal" error={errors.postalCode}>
                <Input id="w-postal" aria-invalid={errors.postalCode ? "true" : "false"} placeholder="Ej: 1425" autoComplete="postal-code" inputMode="numeric" value={delivery.postalCode} onChange={(event) => updateDelivery("postalCode", event.target.value)} required />
                {postalInfo.status === "found" && postalInfo.province ? (
                  <p className="mt-1.5 text-xs font-semibold text-brand-ink/60">
                    {postalInfo.localities.length === 1 ? `${titleCase(postalInfo.localities[0])}, ` : ""}
                    {postalInfo.province}
                  </p>
                ) : postalInfo.status === "unknown" ? (
                  <p className="mt-1.5 text-xs font-semibold text-brand-ink/60">No encontramos ese CP: elegí la provincia.</p>
                ) : null}
              </FieldShell>
              <FieldShell
                label="Provincia"
                error={errors.province}
                className={postalInfo.status === "unknown" || !delivery.province || (postalInfo.status === "found" && !postalInfo.province) ? undefined : "hidden"}
              >
                <Select id="w-province" aria-invalid={errors.province ? "true" : "false"} autoComplete="address-level1" value={delivery.province} onChange={(event) => updateDelivery("province", event.target.value)} required>
                  <option value="">Elegí una provincia</option>
                  {ARGENTINA_PROVINCES.map((province) => (
                    <option key={province.code} value={province.name}>
                      {province.name}
                    </option>
                  ))}
                  {delivery.province && !ARGENTINA_PROVINCES.some((province) => province.name === delivery.province) ? (
                    <option value={delivery.province}>{delivery.province}</option>
                  ) : null}
                </Select>
              </FieldShell>
            </div>
            {isExpreso ? null : (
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
                postalCode={delivery.postalCode}
                province={delivery.province}
                freeShipping={freeShippingThresholdReached || Boolean(shippingQuote?.freeShippingReached)}
                error={shippingError}
              />
            </div>
            )}
            {isExpreso ? null : (
              <p className="mb-3 mt-5 text-sm font-extrabold text-brand-ink">{isBranchPickup ? "Quién retira" : "Quién recibe y dónde"}</p>
            )}
            <div className="grid gap-x-4 gap-y-3 md:grid-cols-3">
              <FieldShell label="Quién recibe" error={errors.contactName}>
                <Input id="w-contact" aria-invalid={errors.contactName ? "true" : "false"} autoComplete="name" placeholder="Nombre y apellido" value={delivery.contactName} onChange={(event) => updateDelivery("contactName", event.target.value)} required />
              </FieldShell>
              <FieldShell label="DNI de quien recibe" error={errors.dni}>
                <Input id="w-dni" aria-invalid={errors.dni ? "true" : "false"} inputMode="numeric" placeholder="Sin puntos" value={receiverDni} onChange={(event) => setReceiverDni(event.target.value.replace(/[^0-9.]/g, "").slice(0, 11))} required />
              </FieldShell>
              <FieldShell label="Teléfono / WhatsApp" error={errors.phone}>
                <Input id="w-phone" aria-invalid={errors.phone ? "true" : "false"} type="tel" autoComplete="tel" placeholder="Ej: 11 2345 6789" value={delivery.phone} onChange={(event) => updateDelivery("phone", event.target.value)} required />
              </FieldShell>
              {!isBranchPickup ? (
                <>
              <FieldShell label="Localidad" error={errors.city}>
                <Input id="w-city" aria-invalid={errors.city ? "true" : "false"} placeholder="Ej: Vicente López" autoComplete="address-level2" value={delivery.city} onChange={(event) => updateDelivery("city", event.target.value)} required />
              </FieldShell>
              <FieldShell label="Calle" className={delivery.withoutNumber ? "md:col-span-3" : "md:col-span-2"} error={errors.street}>
                <Input id="w-street" aria-invalid={errors.street ? "true" : "false"} placeholder="Ej: Calle 11 o Amenábar" autoComplete="address-line1" value={delivery.street} onChange={(event) => updateDelivery("street", event.target.value)} required />
                {streetMayContainHeight ? (
                  <p className="mt-1.5 text-xs font-medium leading-5 text-brand-ink/55">
                    Si ese número es la altura, cargalo en el campo de al lado. Las calles como &quot;Calle 11&quot; están permitidas.
                  </p>
                ) : null}
              </FieldShell>
              {!delivery.withoutNumber ? (
                <FieldShell label="Altura" error={errors.number}>
                  <Input id="w-number" aria-invalid={errors.number ? "true" : "false"} placeholder="Ej: 2451" autoComplete="off" inputMode="numeric" value={delivery.number} onChange={(event) => updateDelivery("number", event.target.value)} required />
                </FieldShell>
              ) : null}
              <label className="group -mt-1 inline-flex w-fit cursor-pointer items-center gap-2 text-left focus-within:outline-none focus-within:ring-2 focus-within:ring-brand-pink focus-within:ring-offset-2 md:col-span-3">
                <input
                  type="checkbox"
                  className="peer sr-only"
                  checked={delivery.withoutNumber}
                  onChange={(event) => setDelivery((current) => ({ ...current, withoutNumber: event.target.checked, number: event.target.checked ? "" : current.number }))}
                />
                <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-brand-ink/30 bg-white text-white transition-colors peer-checked:border-brand-pink peer-checked:bg-brand-pink">
                  <CheckCircle2 className={cn("h-3 w-3 transition-opacity", delivery.withoutNumber ? "opacity-100" : "opacity-0")} />
                </span>
                <span className="text-sm font-semibold text-brand-ink/70">La calle no tiene altura</span>
              </label>
              <FieldShell label="Piso / Depto" className="md:col-span-3">
                <Input placeholder="Ej: Piso 4 Depto B" autoComplete="address-line2" value={delivery.floor} onChange={(event) => updateDelivery("floor", event.target.value)} />
              </FieldShell>

              {addressPreview ? (
                <div className="md:col-span-3">
                  <AddressMapPreview preview={addressPreview} />
                </div>
              ) : null}

                </>
              ) : null}
              <div className="md:col-span-3">
                <FieldShell label="Observaciones">
                  <Textarea
                    placeholder="Ej: Timbre roto. Tocar portería. Recibe Lucía por la tarde."
                    maxLength={200}
                    value={delivery.reference}
                    onChange={(event) => updateDelivery("reference", event.target.value)}
                  />
                </FieldShell>
              </div>
            </div>
            {customer && addressChanged ? (
              <p className="mt-4 rounded-2xl bg-brand-yellow/40 px-4 py-3 text-sm text-brand-ink">
                Es una dirección distinta a la que tenemos cargada. Le avisamos al equipo con el pedido
                {customer.allowDeferredPayment ? " y, para esta entrega, el pago tiene que ser anticipado" : ""}.
                {" "}
                <button type="button" onClick={() => selectCustomer(customer)} className={linkButton}>
                  Volver a la dirección cargada
                </button>
              </p>
            ) : null}
                {stepFooter(2)}
              </>
            )}
          </Step>

          <Step id="w-step-3" number={3} title={STEP_TITLES[2]} status={stepStatus(3)} summary={stepSummaries[3]} onEdit={() => openStep(3)}>
            {identity.stage === "recognized" && customer ? (
              <div className="space-y-4">
                <p className="text-sm text-brand-ink/70">
                  ¡Hola de nuevo! Pedido a nombre de <strong className="text-brand-ink">{customer.email}</strong>.
                </p>
                {identity.customers.length > 1 ? (
                  <Field label="¿Para qué CUIT es el pedido?" htmlFor="w-customer">
                    <Select
                      id="w-customer"
                      value={identity.customerId}
                      onChange={(event) => {
                        const next = identity.customers.find((item) => item.id === event.target.value);
                        if (!next) return;
                        setIdentity({ ...identity, customerId: next.id });
                        selectCustomer(next);
                      }}
                    >
                      {identity.customers.map((item) => (
                        <option key={item.id} value={item.id}>
                          {customerLabel(item)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : (
                  <p className="rounded-2xl bg-[#fff6f7] px-4 py-3 text-sm font-bold text-brand-ink">{customerLabel(customer)}</p>
                )}
                {customer.extraDiscountPercentage > 0 ? (
                  <p className="text-sm font-bold text-brand-ink">Tenés un descuento especial del {customer.extraDiscountPercentage}% en este pedido.</p>
                ) : null}
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-brand-ink/70">
                  Es tu primer pedido con <strong className="text-brand-ink">{email}</strong>. Completá los datos para la factura.
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="CUIT *" htmlFor="w-cuit" error={errors.billingCuit}>
                    <Input
                      id="w-cuit"
                      inputMode="numeric"
                      placeholder="11 números"
                      value={cuit}
                      onChange={(event) => setCuit(event.target.value.replace(/[^0-9-]/g, "").slice(0, 13))}
                      required
                      aria-invalid={errors.billingCuit ? "true" : "false"}
                    />
                  </Field>
                  <Field label="Razón social" htmlFor="w-legal">
                    <Input id="w-legal" value={legalName} onChange={(event) => setLegalName(event.target.value)} placeholder="Como figura en AFIP" />
                  </Field>
                  <Field label="Nombre del negocio" htmlFor="w-business">
                    <Input id="w-business" value={businessName} onChange={(event) => setBusinessName(event.target.value)} />
                  </Field>
                  <Field label="Tipo de negocio" htmlFor="w-type">
                    <Select id="w-type" value={businessType} onChange={(event) => setBusinessType(event.target.value)}>
                      <option value="">Elegí una opción</option>
                      {businessTypes.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
              </div>
            )}

            {identity.stage === "recognized" || identity.stage === "new" ? (
              <div className="mt-4">
                <Field label="Condición frente al IVA *" htmlFor="w-tax" error={errors.taxCondition}>
                  <Select
                    id="w-tax"
                    value={taxCondition}
                    onChange={(event) => setTaxCondition(event.target.value as TaxCondition | "")}
                    required
                    aria-invalid={errors.taxCondition ? "true" : "false"}
                  >
                    <option value="">Elegí una opción</option>
                    {TAX_CONDITIONS.map((condition) => (
                      <option key={condition} value={condition}>
                        {TAX_CONDITION_LABELS[condition]}
                      </option>
                    ))}
                  </Select>
                </Field>
                {invoiceType ? <p className="mt-1.5 text-xs text-brand-ink/55">Te facturamos con factura {invoiceType}.</p> : null}
              </div>
            ) : null}
            {stepFooter(3)}
          </Step>

          <Step id="w-step-4" number={4} title={STEP_TITLES[3]} status={stepStatus(4)} summary={stepSummaries[4]} onEdit={() => openStep(4)}>
            <div
              id="w-payment"
              tabIndex={-1}
              className={cn("grid gap-3 rounded-[1.6rem] outline-none", errors.payment && "ring-2 ring-red-400 ring-offset-4")}
              role="radiogroup"
              aria-label="Medio de pago"
              aria-invalid={errors.payment ? "true" : undefined}
            >
              {paymentOptions.map((method) => (
                <PaymentOptionCard
                  key={method}
                  asRadio
                  title={WHOLESALE_PAYMENT_METHOD_LABELS[method]}
                  description={
                    method === "MERCADO_PAGO"
                      ? "Tarjeta, dinero en cuenta o lo que tengas en Mercado Pago."
                      : method === "BANK_TRANSFER"
                        ? "Te mostramos los datos al confirmar. Despachamos cuando se acredita."
                        : method === "ECHEQ"
                          ? settings.echeqInstructions || "Emitís el eCheq y subís el comprobante. Despachamos cuando lo recibimos."
                          : "Según las condiciones acordadas con tu cuenta. Pagás después de recibir el pedido."
                  }
                  note={
                    method === "BANK_TRANSFER" && settings.enableBankTransferDiscount && settings.bankTransferDiscountPercentage > 0
                      ? `${settings.bankTransferDiscountPercentage}% de descuento pagando por transferencia`
                      : null
                  }
                  selected={paymentMethod === method}
                  onSelect={() => setPaymentMethod(method)}
                  icon={PAYMENT_ICONS[method]}
                  logo={method === "MERCADO_PAGO" ? { src: "/brand/mercado-pago-logo.png", alt: "Mercado Pago" } : undefined}
                />
              ))}
            </div>
            {errors.payment ? <p className="mt-3 text-sm font-bold text-red-600">{errors.payment}</p> : null}
            <div className="mt-4">
              <Field label="Comentarios" htmlFor="w-notes">
                <Textarea id="w-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Algo que tengamos que saber del pedido" />
              </Field>
            </div>
            <div className="mt-6 rounded-[1.6rem] bg-[#fff6f7] p-4 sm:p-5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-bold text-brand-ink/70">Total a pagar</span>
                <span className="text-2xl font-extrabold tabular-nums text-brand-pink md:text-3xl">{formatArs(pricing.totalArs)}</span>
              </div>
              <p className="mt-1 text-xs text-brand-ink/50">
                {displays} display{displays === 1 ? "" : "s"} · IVA incluido{shippingQuote ? " · envío incluido" : ""}
              </p>
              <button type="submit" className={cn(primaryButton, "mt-4 h-14 w-full text-base")} disabled={submitting}>
                {submitting ? "Confirmando…" : paymentMethod === "MERCADO_PAGO" ? "Confirmar y pagar con Mercado Pago" : "Confirmar pedido"}
              </button>
              {submitError ? (
                <p role="alert" className="mt-3 text-center text-sm font-bold text-red-600">
                  {submitError}
                </p>
              ) : currentStepErrorMessage ? (
                <p role="alert" className="mt-3 text-center text-sm font-bold text-red-600">
                  {currentStepErrorMessage}
                </p>
              ) : (
                <p className="mt-3 text-center text-xs text-brand-ink/50">Revisá el resumen antes de confirmar. Te mandamos el detalle por email.</p>
              )}
            </div>
          </Step>
        </div>

        <aside className="hidden rounded-[2rem] bg-white p-6 shadow-card lg:sticky lg:top-24 lg:block">
          <h2 className="mb-4 font-display text-2xl leading-none text-brand-ink">Resumen</h2>
          {summaryDetails}
        </aside>
      </form>
    </div>
  );
}

function IdentifyFields({
  stage,
  email,
  cuit,
  remember,
  onEmail,
  onCuit,
  onRemember,
  busy,
  error,
  onSubmit,
  emailError,
  cuitError,
}: {
  stage: "email" | "cuit";
  email: string;
  cuit: string;
  remember: boolean;
  onEmail: (value: string) => void;
  onCuit: (value: string) => void;
  onRemember: (value: boolean) => void;
  busy: boolean;
  error: string | null;
  onSubmit: () => void;
  emailError?: string;
  cuitError?: string;
}) {
  // Va dentro del formulario del pedido: botones type="button" y Enter manejado a mano para no mandar el pedido.
  const send = onSubmit;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field label="Email *" htmlFor="w-email" error={emailError}>
          <Input
            id="w-email"
            type="email"
            autoComplete="email"
            placeholder="tu@email.com"
            value={email}
            readOnly={stage === "cuit"}
            onChange={(event) => onEmail(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && stage === "email") {
                event.preventDefault();
                send();
              }
            }}
          />
        </Field>
        {stage === "email" ? (
          <button type="button" className={primaryButton} disabled={busy || !email.includes("@")} onClick={send}>
            {busy ? "Buscando…" : "Continuar"}
          </button>
        ) : null}
      </div>
      <label className="group flex w-fit cursor-pointer items-start gap-2 text-left focus-within:outline-none focus-within:ring-2 focus-within:ring-brand-pink focus-within:ring-offset-2">
        <input type="checkbox" className="peer sr-only" checked={remember} onChange={(event) => onRemember(event.target.checked)} />
        <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border border-brand-ink/30 bg-white text-white transition-colors peer-checked:border-brand-pink peer-checked:bg-brand-pink">
          <CheckCircle2 className={cn("h-3 w-3 transition-opacity", remember ? "opacity-100" : "opacity-0")} />
        </span>
        <span className="text-sm font-semibold text-brand-ink/70">Recordarme en este dispositivo</span>
      </label>

      {stage === "cuit" ? (
        <>
          <p className="text-sm text-brand-ink/70">Ya compraste con este email. Confirmá tu CUIT para seguir.</p>
          <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
            <Field label="CUIT *" htmlFor="w-verify-cuit" error={cuitError}>
              <Input
                id="w-verify-cuit"
                inputMode="numeric"
                placeholder="11 números"
                value={cuit}
                onChange={(event) => onCuit(event.target.value.replace(/[^0-9-]/g, "").slice(0, 13))}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    send();
                  }
                }}
              />
            </Field>
            <button type="button" className={primaryButton} disabled={busy || normalizeCuit(cuit).length !== 11} onClick={send}>
              {busy ? "Verificando…" : "Confirmar"}
            </button>
          </div>
        </>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm font-bold text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}
