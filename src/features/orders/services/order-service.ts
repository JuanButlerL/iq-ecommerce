import { NewsletterConsentSource, OrderStatus, PaymentMethod, PaymentProvider, PaymentStatus, Prisma, SyncStatus } from "@prisma/client";
import { MarketingEventType } from "@prisma/client";

import {
  applyProductDiscount,
  COUPON_EXCLUDES_DISCOUNTED_MESSAGE,
  getCouponEligibleLines,
  getProductLinePricing,
  summarizeProductLines,
} from "@/features/catalog/lib/product-discount";
import {
  comboComponents,
  comboSelectionError,
  comboSelectionIsFixed,
  defaultComboSelection,
  describeComboSelection,
  isComboProduct,
  isWithinSaleWindow,
  parseComboOptionIds,
  toComboOptions,
  type ComboComponent,
} from "@/features/catalog/lib/combo";
import { countReservedUnits, DEFAULT_STOCK_HOLD_HOURS, lockProductStock } from "@/features/catalog/combo-stock";
import { getCouponDiscountLabel } from "@/features/coupons/lib/coupon-pricing";
import { getCouponPreviewForLines } from "@/features/coupons/queries";
import { recordReferralOrder } from "@/features/referrals/checkout";
import { syncOrder } from "@/features/orders/services/sync-service";
import { subscribeToNewsletter } from "@/features/email/newsletter-service";
import { markCartRecoveryCheckoutStarted, markCartRecoveryConverted } from "@/features/cart-recovery/services";
import {
  canUseCartRecoveryFreeShippingBenefit,
  redeemCartRecoveryFreeShippingBenefit,
} from "@/features/cart-recovery/free-shipping-service";
import { canUseFreeShippingLink, redeemFreeShippingLink } from "@/features/free-shipping-links/service";
import { getStoreSettings } from "@/features/settings/queries";
import { calculateShippingQuote } from "@/features/cart/lib/shipping";
import { resolveCheckoutShipping } from "@/features/logistics/checkout";
import { dateKeyToDbDate } from "@/features/logistics/business-days";
import { cancelShipmentForOrder, createShipmentForOrder, releaseShipment } from "@/features/logistics/shipments";
import { getShippingSettings } from "@/features/logistics/settings";
import { sendWholesaleOrderConfirmationEmails } from "@/features/wholesale/confirmation-email";
import { calculateCheckoutPricing } from "@/features/checkout/lib/pricing";
import { prisma } from "@/lib/db/prisma";
import { AppError } from "@/lib/errors/app-error";
import { buildMetaPurchaseEventId } from "@/lib/meta-event-id";
import { buildMetaPurchaseData } from "@/lib/meta-commerce";
import { sendMetaConversionsApiEvent } from "@/lib/integrations/meta-conversions-api";
import { sendWholesaleMetaPurchase } from "@/features/wholesale/meta-purchase";
import { sendGoogleAnalyticsPurchaseForOrder } from "@/lib/integrations/google-analytics/server";
import { uploadPaymentProof } from "@/lib/storage/payment-proofs";
import type { CheckoutInput } from "@/lib/validations/checkout";
import { buildNextOrderNumber, buildOrderNumberPrefix } from "@/lib/utils/order-number";
import { ensureMercadoPagoPreference } from "@/features/orders/services/mercado-pago-service";
import { ensureMarketingSession, logMarketingEvent, logOrderConfirmedFromStoredAttribution } from "@/features/marketing/attribution-service";
import { queueOrderInvoice } from "@/features/invoicing/invoice-service";

function buildProductPromoNote(lines: Array<Parameters<typeof getProductLinePricing>[0] & { name: string }>) {
  const promos = lines.flatMap((line) => {
    const pricing = getProductLinePricing(line);
    return pricing.promoLabel ? [`${line.name} ${pricing.promoLabel} (${pricing.freeUnits} sin cargo)`] : [];
  });

  return promos.length ? ` Promos por producto: ${promos.join(", ")}.` : "";
}

function soldOutMessage(product: { name: string; comboGiftLabel?: string | null }) {
  return product.comboGiftLabel?.trim()
    ? `Se agotó el cupo de "${product.name}". Quitalo del carrito para seguir con tu compra.`
    : `Se agotó "${product.name}". Quitalo del carrito para seguir con tu compra.`;
}

// Sabores de cada combo del carrito, validados contra los que están a la venta.
async function resolveComboLines(
  items: CheckoutInput["items"],
  products: Array<{ id: string; name: string; comboDisplays: number | null; comboOptionProductIds: Prisma.JsonValue; comboAllowRepeat: boolean }>,
) {
  const lines = new Map<string, { components: ComboComponent[]; description: string }>();
  const combos = products.filter((product) => isComboProduct(product));
  if (combos.length === 0) return lines;

  const optionIds = [...new Set(combos.flatMap((product) => parseComboOptionIds(product.comboOptionProductIds)))];
  const optionProducts = await prisma.product.findMany({
    where: { id: { in: optionIds }, active: true, manualSoldOut: false },
    select: { id: true, name: true },
  });

  for (const product of combos) {
    const item = items.find((entry) => entry.productId === product.id);
    if (!item) continue;
    const options = toComboOptions(optionProducts, parseComboOptionIds(product.comboOptionProductIds));
    // Sin nada que elegir (un display de cada sabor) o desde un carrito recuperado sin sabores: la propuesta.
    const selection = item.selection?.length ? item.selection : comboSelectionIsFixed(product, options) ? defaultComboSelection(product, options) : undefined;
    const error = comboSelectionError(product, selection, options.map((option) => option.id));
    if (error || !selection) {
      throw new AppError(`${product.name}: ${error ?? "elegí los sabores."}`, 400);
    }
    lines.set(product.id, {
      components: comboComponents(selection, options),
      description: describeComboSelection(selection, options),
    });
  }

  return lines;
}

type CreatedCheckoutOrder = {
  id: string;
  publicOrderNumber: string;
  paymentMethod: PaymentMethod;
};

export async function createOrderFromCheckout(input: CheckoutInput) {
  const existingOrder = await prisma.order.findUnique({
    where: {
      checkoutRequestKey: input.checkoutRequestKey,
    },
    select: {
      id: true,
      publicOrderNumber: true,
      paymentMethod: true,
    },
  });

  if (existingOrder) {
    return buildCheckoutResponse({
      id: existingOrder.id,
      publicOrderNumber: existingOrder.publicOrderNumber,
      paymentMethod: existingOrder.paymentMethod,
    });
  }

  const marketingSession = await ensureMarketingSession(input.marketing, input.email);

  const settings = await getStoreSettings();

  if (!settings) {
    throw new AppError("La configuracion de tienda no esta disponible.", 500);
  }

  if (!settings.isStoreOpen) {
    throw new AppError("La tienda se encuentra momentaneamente cerrada.", 400);
  }

  if (!input.taxId?.trim()) {
    throw new AppError("Ingresa tu documento o DNI para continuar.", 400);
  }

  if (input.paymentMethod === PaymentMethod.BANK_TRANSFER && !settings.enableBankTransfer) {
    throw new AppError("La transferencia no esta disponible en este momento.", 400);
  }

  if (input.paymentMethod === PaymentMethod.MERCADO_PAGO && !settings.enableMercadoPago) {
    throw new AppError("Mercado Pago no esta disponible en este momento.", 400);
  }

  const productIds = input.items.map((item) => item.productId);
  const products = (
    await prisma.product.findMany({
      where: {
        id: { in: productIds },
        active: true,
        visible: true,
        manualSoldOut: false,
      },
    })
  ).map((product) => applyProductDiscount(product));

  if (products.length !== productIds.length) {
    throw new AppError("Uno o mas productos ya no estan disponibles.", 400);
  }

  if (products.some((product) => !isWithinSaleWindow(product))) {
    throw new AppError("Uno o mas productos ya no estan disponibles.", 400);
  }

  // Combos: sabores elegidos, tope por pedido y cupo. El cupo se vuelve a contar con bloqueo al crear el pedido.
  const stockHoldHours = settings.orderReservationHours ?? DEFAULT_STOCK_HOLD_HOURS;
  const comboLines = await resolveComboLines(input.items, products);

  for (const item of input.items) {
    const product = products.find((entry) => entry.id === item.productId);
    if (!product) continue;
    if (product.maxPerOrder != null && item.quantity > product.maxPerOrder) {
      throw new AppError(`${product.name}: podés llevar hasta ${product.maxPerOrder} por pedido.`, 400);
    }
    if (product.stockLimit != null) {
      const reserved = await countReservedUnits(prisma, product.id, stockHoldHours);
      if (reserved + item.quantity > product.stockLimit) {
        throw new AppError(soldOutMessage(product), 409);
      }
    }
  }

  const cartLines = input.items.flatMap((item) => {
    const product = products.find((entry) => entry.id === item.productId);
    return product ? [{ ...product, quantity: item.quantity }] : [];
  });
  // Product buy X pay Y promos are resolved per line; percentage discounts are already in priceArs.
  const productTotals = summarizeProductLines(cartLines);
  const subtotalArs = productTotals.subtotalArs;
  const couponEligibleLines = getCouponEligibleLines(cartLines).map((line) => ({
    productId: line.id,
    unitPriceArs: line.priceArs,
    quantity: line.quantity,
  }));
  const couponEligibleSubtotalArs = couponEligibleLines.reduce(
    (total, line) => total + line.unitPriceArs * line.quantity,
    0,
  );

  if (input.couponCode?.trim() && couponEligibleSubtotalArs <= 0) {
    throw new AppError(COUPON_EXCLUDES_DISCOUNTED_MESSAGE, 400);
  }

  const coupon = input.couponCode?.trim()
    ? await getCouponPreviewForLines({
        code: input.couponCode,
        subtotalArs: couponEligibleSubtotalArs,
        eligibleLines: couponEligibleLines,
        taxId: input.taxId,
        customer: {
          taxId: input.taxId,
          email: input.email,
          phone: input.phone,
          addressLine: input.addressLine,
          addressNumber: input.addressWithoutNumber ? null : input.addressNumber,
          postalCode: input.postalCode,
        },
      })
    : null;
  // The free shipping threshold is checked against the products value; free promo units count
  // only when the promo (product or coupon) is configured that way.
  const freeShippingSubtotalArs = Math.max(
    productTotals.freeShippingSubtotalArs - (coupon?.freeShippingDeductionArs ?? 0),
    0,
  );
  const provinceShippingQuote = calculateShippingQuote(subtotalArs, input.province, settings, freeShippingSubtotalArs);
  // Con la integración logística prendida, el precio base sale del transportista o de la zona propia;
  // el envío gratis y el descuento parcial se aplican igual que siempre.
  const logistics = await resolveCheckoutShipping({
    channel: "RETAIL",
    postalCode: input.postalCode,
    province: input.province,
    locality: input.locality,
    lines: cartLines.map((line) => ({
      quantity: line.quantity,
      unit: { weightGrams: line.weightGrams, lengthCm: line.lengthCm, widthCm: line.widthCm, heightCm: line.heightCm },
    })),
    declaredValueArs: subtotalArs,
    fallbackPriceArs: provinceShippingQuote.baseShippingArs,
    selection: input.shipping,
  });
  // Retiro en sucursal: no se pide domicilio; el pedido (planilla, app, mail) lleva la dirección de la sucursal.
  const branch = logistics.enabled ? logistics.branch : null;
  const delivery = branch
    ? {
        locality: branch.locality || input.locality,
        postalCode: /^\d{4,8}$/.test(branch.postalCode ?? "") ? branch.postalCode : input.postalCode,
        addressLine: branch.address || input.addressLine,
        addressNumber: null,
        addressWithoutNumber: true,
        addressExtra: `Retira en sucursal ${logistics.enabled && logistics.option.carrier === "CORREO_AR" ? "Correo Argentino" : "Andreani"}: ${branch.name}`.slice(0, 120),
      }
    : {
        locality: input.locality,
        postalCode: input.postalCode,
        addressLine: input.addressLine,
        addressNumber: input.addressWithoutNumber ? null : input.addressNumber || null,
        addressWithoutNumber: input.addressWithoutNumber,
        addressExtra: input.addressExtra || null,
      };
  const shippingQuote = logistics.enabled
    ? calculateShippingQuote(subtotalArs, input.province, settings, freeShippingSubtotalArs, logistics.option.carrierPriceArs)
    : provinceShippingQuote;
  const hasRecoveryFreeShipping = await canUseCartRecoveryFreeShippingBenefit({
    token: input.cartRecoveryFreeShippingToken,
    email: input.email,
    items: input.items,
  });
  // The same checkout token can also be a free shipping link generated from the admin.
  const hasFreeShippingLink =
    !hasRecoveryFreeShipping &&
    (await canUseFreeShippingLink({ token: input.cartRecoveryFreeShippingToken, email: input.email }));
  const shippingArs = hasRecoveryFreeShipping || hasFreeShippingLink ? 0 : shippingQuote.shippingArs;
  const pricing = calculateCheckoutPricing({
    paymentMethod: input.paymentMethod,
    subtotalArs,
    couponDiscountArs: coupon?.discountArs ?? 0,
    shippingArs,
    enableBankTransferDiscount: settings.enableBankTransferDiscount,
    bankTransferDiscountPercentage: Number(settings.bankTransferDiscountPercentage ?? 0),
  });
  const reservationExpiresAt = settings.orderReservationHours
    ? new Date(Date.now() + settings.orderReservationHours * 60 * 60 * 1000)
    : null;

  let createdOrder: CreatedCheckoutOrder | null = null;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      createdOrder = await prisma.$transaction(async (tx) => {
        const orderNumberPrefix = buildOrderNumberPrefix();
        const latestMonthlyOrder = await tx.order.findFirst({
          where: {
            publicOrderNumber: {
              startsWith: orderNumberPrefix,
            },
          },
          orderBy: {
            createdAt: "desc",
          },
          select: {
            publicOrderNumber: true,
          },
        });
        const publicOrderNumber = buildNextOrderNumber(orderNumberPrefix, latestMonthlyOrder?.publicOrderNumber);

        const order = await tx.order.create({
          data: {
            publicOrderNumber,
            checkoutRequestKey: input.checkoutRequestKey,
            customerFirstName: input.firstName,
            customerLastName: input.lastName,
            customerEmail: input.email,
            customerPhone: input.phone,
            customerTaxId: input.taxId || null,
            province: input.province,
            locality: delivery.locality,
            postalCode: delivery.postalCode,
            addressLine: delivery.addressLine,
            addressNumber: delivery.addressNumber,
            addressWithoutNumber: delivery.addressWithoutNumber,
            addressExtra: delivery.addressExtra,
            notes: input.notes || null,
            newsletterOptIn: input.newsletterOptIn,
            newsletterOptInAt: input.newsletterOptIn ? new Date() : null,
            couponId: coupon?.couponId,
            couponCode: coupon?.couponCode,
            discountPercentage: coupon?.discountPercentage,
            discountArs: coupon?.discountArs ?? 0,
            subtotalArs,
            shippingArs,
            paymentMethodDiscountPercentage:
              pricing.paymentMethodDiscountPercentage > 0 ? pricing.paymentMethodDiscountPercentage : null,
            paymentMethodDiscountArs: pricing.paymentMethodDiscountArs,
            totalArs: pricing.totalArs,
            paymentMethod: input.paymentMethod,
            paymentProvider:
              input.paymentMethod === PaymentMethod.MERCADO_PAGO
                ? PaymentProvider.MERCADO_PAGO
                : PaymentProvider.MANUAL_TRANSFER,
            paymentProviderStatus: input.paymentMethod === PaymentMethod.MERCADO_PAGO ? "pending" : null,
            paymentProviderStatusDetail:
              input.paymentMethod === PaymentMethod.MERCADO_PAGO ? "waiting_checkout" : null,
            syncStatus: SyncStatus.PENDING,
            reservationExpiresAt,
            marketingSessionId: marketingSession?.id ?? null,
            marketingVisitorId: marketingSession?.visitorId ?? null,
            ...(logistics.enabled
              ? {
                  shippingCarrier: logistics.option.carrier,
                  shippingDeliveryType: logistics.option.deliveryType,
                  shippingBranchId: logistics.branch?.id ?? null,
                  shippingBranchName: logistics.branch?.name ?? null,
                  shippingBranchAddress: logistics.branch
                    ? [logistics.branch.address, logistics.branch.locality].filter(Boolean).join(", ")
                    : null,
                  shippingCarrierPriceArs: logistics.option.carrierPriceArs,
                  shippingPriceSource: logistics.option.priceSource,
                  shippingZoneName: logistics.option.zoneName,
                  estimatedDispatchDate: dateKeyToDbDate(logistics.dispatchDate),
                }
              : {}),
          },
        });

        if (logistics.enabled) {
          await createShipmentForOrder(tx, {
            orderId: order.id,
            carrier: logistics.option.carrier,
            deliveryType: logistics.option.deliveryType,
          });
        }

        for (const product of products.filter((entry) => entry.stockLimit != null)) {
          const quantity = input.items.find((item) => item.productId === product.id)?.quantity ?? 0;
          await lockProductStock(tx, product.id);
          const reserved = await countReservedUnits(tx, product.id, stockHoldHours);
          if (reserved + quantity > (product.stockLimit as number)) {
            throw new AppError(soldOutMessage(product), 409);
          }
        }

        await tx.orderItem.createMany({
          data: input.items.map((item) => {
            const product = products.find((entry) => entry.id === item.productId);

            if (!product) {
              throw new AppError("Producto no encontrado.", 400);
            }

            const linePricing = getProductLinePricing({ ...product, quantity: item.quantity });

            const combo = comboLines.get(product.id);

            return {
              orderId: order.id,
              productId: product.id,
              // Combo: "Combo 3 displays + lanchera (1 Maní · 1 Cacao · 1 Banana)". La sincronización lo abre
              // en sus displays, igual que un bulto mayorista.
              productNameSnapshot: combo ? `${product.name} (${combo.description})` : product.name,
              unitPriceArs: product.priceArs,
              quantity: item.quantity,
              lineTotalArs: linePricing.lineTotalArs,
              freeUnits: linePricing.freeUnits,
              promoLabel: linePricing.promoLabel,
              ...(combo
                ? { wholesaleComponents: combo.components as Prisma.InputJsonValue, giftLabel: product.comboGiftLabel?.trim() || null }
                : {}),
            };
          }),
        });

        if (coupon?.referral) {
          // Friend code: tracks the credit for the referrer. Credit code: spends the balance.
          await recordReferralOrder(tx, {
            referral: coupon.referral,
            orderId: order.id,
            taxId: input.taxId,
            discountArs: coupon.discountArs,
          });
        }

        if (hasRecoveryFreeShipping) {
          const redeemed = await redeemCartRecoveryFreeShippingBenefit(tx, {
            token: input.cartRecoveryFreeShippingToken!,
            email: input.email,
            items: input.items,
            orderId: order.id,
          });

          if (!redeemed) {
            throw new AppError("El envío bonificado ya no está disponible. Volvé a cargar el checkout para actualizar el total.", 409);
          }
        }

        if (hasFreeShippingLink) {
          const redeemed = await redeemFreeShippingLink(tx, {
            token: input.cartRecoveryFreeShippingToken!,
            email: input.email,
            orderId: order.id,
          });

          if (!redeemed) {
            throw new AppError("El link de envío gratis ya no está disponible. Volvé a cargar el checkout para actualizar el total.", 409);
          }
        }

        await tx.orderStatusHistory.create({
          data: {
            orderId: order.id,
            status: OrderStatus.PENDING_PAYMENT,
            note: `${coupon
              ? pricing.paymentMethodDiscountArs > 0
                ? `Pedido generado desde checkout web con cupon ${coupon.couponCode} (${getCouponDiscountLabel({
                    discountType: coupon.discountType,
                    discountPercentage: coupon.discountPercentage,
                    fixedDiscountArs: coupon.fixedDiscountArs,
                    buyQuantity: coupon.buyQuantity,
                    payQuantity: coupon.payQuantity,
                  })}) y descuento por transferencia ${pricing.paymentMethodDiscountPercentage}%.`
                : `Pedido generado desde checkout web con cupon ${coupon.couponCode} (${getCouponDiscountLabel({
                    discountType: coupon.discountType,
                    discountPercentage: coupon.discountPercentage,
                    fixedDiscountArs: coupon.fixedDiscountArs,
                    buyQuantity: coupon.buyQuantity,
                    payQuantity: coupon.payQuantity,
                  })}).`
              : pricing.paymentMethodDiscountArs > 0
                ? `Pedido generado desde checkout web con descuento por transferencia ${pricing.paymentMethodDiscountPercentage}%.`
                : "Pedido generado desde checkout web."}${hasRecoveryFreeShipping ? " Envío bonificado por recuperación de carrito." : ""}${hasFreeShippingLink ? " Envío gratis por link personal." : ""}${buildProductPromoNote(cartLines)}`,
            changedBy: "system",
          },
        });

        if (input.newsletterOptIn) {
          await subscribeToNewsletter(tx, { email: input.email, source: NewsletterConsentSource.CHECKOUT });
        }

        return {
          id: order.id,
          publicOrderNumber: order.publicOrderNumber,
          paymentMethod: order.paymentMethod,
        };
      });

      break;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const duplicatedOrder = await prisma.order.findUnique({
          where: {
            checkoutRequestKey: input.checkoutRequestKey,
          },
          select: {
            id: true,
            publicOrderNumber: true,
            paymentMethod: true,
          },
        });

        if (duplicatedOrder) {
          return buildCheckoutResponse({
            id: duplicatedOrder.id,
            publicOrderNumber: duplicatedOrder.publicOrderNumber,
            paymentMethod: duplicatedOrder.paymentMethod,
          });
        }

        if (attempt < 4) {
          continue;
        }
      }

      throw error;
    }
  }

  if (!createdOrder) {
    throw new AppError("No pudimos generar el numero de pedido.", 500, false);
  }

  await logMarketingEvent({
    marketingContext: input.marketing,
    eventType: MarketingEventType.ORDER_CREATED,
    email: input.email,
    path: input.marketing?.pagePath ?? "/checkout",
    orderId: createdOrder.id,
    metadata: { paymentMethod: input.paymentMethod, subtotalArs, totalArs: pricing.totalArs, couponCode: coupon?.couponCode ?? null },
  });

  await markCartRecoveryCheckoutStarted({
    id: createdOrder.id,
    publicOrderNumber: createdOrder.publicOrderNumber,
    customerEmail: input.email,
  });

  await syncOrder(createdOrder.id).catch(async (syncError) => {
    const message = syncError instanceof Error ? syncError.message : "Sync error";

    await prisma.order.update({
      where: { id: createdOrder.id },
      data: {
        syncStatus: SyncStatus.ERROR,
        syncLastError: message,
      },
    });
  });

  return buildCheckoutResponse(createdOrder);
}

export async function getOrderByNumber(orderNumber: string) {
  return prisma.order.findUnique({
    where: { publicOrderNumber: orderNumber },
    include: {
      coupon: true,
      items: true,
      mercadoPagoPreference: true,
      mercadoPagoPayments: {
        orderBy: {
          createdAt: "desc",
        },
      },
      paymentProofs: {
        orderBy: {
          uploadedAt: "desc",
        },
      },
      statusHistory: {
        orderBy: {
          createdAt: "desc",
        },
      },
      syncJobs: {
        include: {
          logs: {
            orderBy: {
              createdAt: "desc",
            },
          },
        },
        orderBy: {
          createdAt: "desc",
        },
      },
    },
  });
}

type PaymentProofDetails = {
  transferSenderName?: string;
  transferDate?: string;
  transferReference?: string;
  customerNote?: string;
};

type RequestContext = {
  clientIpAddress?: string | null;
  clientUserAgent?: string | null;
};

export async function attachPaymentProof(orderNumber: string, file: File, details: PaymentProofDetails, requestContext?: RequestContext) {
  const order = await prisma.order.findUnique({
    where: { publicOrderNumber: orderNumber },
    include: {
      items: true,
    },
  });

  if (!order) {
    throw new AppError("Pedido no encontrado.", 404);
  }

  const isWholesale = order.channel === "WHOLESALE";
  // Los pedidos mayoristas también aceptan el comprobante del eCheq.
  if (order.paymentMethod !== PaymentMethod.BANK_TRANSFER && !(isWholesale && order.paymentMethod === PaymentMethod.ECHEQ)) {
    throw new AppError("Este pedido no requiere comprobante manual.", 400);
  }

  // Un pedido ya aprobado (o cancelado) no vuelve a "comprobante subido": se generaría otra revisión y el
  // envío ya está en marcha.
  if (order.paymentStatus === PaymentStatus.PAID || order.orderStatus === OrderStatus.CANCELLED || order.orderStatus === OrderStatus.EXPIRED) {
    throw new AppError(
      order.paymentStatus === PaymentStatus.PAID ? "Este pedido ya tiene el pago confirmado." : "Este pedido está cancelado. Escribinos por WhatsApp.",
      409,
    );
  }

  const transferSenderName = details.transferSenderName || order.customerTaxId || null;

  const uploaded = await uploadPaymentProof(file, orderNumber);

  await prisma.$transaction(async (tx) => {
    await tx.paymentProof.create({
      data: {
        orderId: order.id,
        storagePath: uploaded.storagePath,
        publicUrl: uploaded.publicUrl,
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type,
        transferSenderName,
        transferDate: details.transferDate ? new Date(details.transferDate) : null,
        transferReference: details.transferReference || null,
        customerNote: details.customerNote || null,
      },
    });

    await tx.order.update({
      where: { id: order.id },
      data: {
        paymentStatus: PaymentStatus.PROOF_UPLOADED,
        orderStatus: OrderStatus.PROOF_UPLOADED,
        syncStatus: SyncStatus.PENDING,
        syncLastError: null,
      },
    });

    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        status: OrderStatus.PROOF_UPLOADED,
        note: `${order.paymentMethod === PaymentMethod.ECHEQ ? "Comprobante de eCheq" : "Comprobante"} subido por el cliente${transferSenderName ? ` - ${isWholesale ? "CUIT" : "DNI"}: ${transferSenderName}` : ""}${details.transferReference ? ` - Ref: ${details.transferReference}` : ""}.`,
        changedBy: "customer",
      },
    });
  });

  // Factura electrónica: sale con el comprobante subido, sin esperar aprobación (Nico, 22/12/2026).
  queueOrderInvoice(order.id, "customer");

  const syncResult = await syncOrder(order.id).catch(async (syncError) => {
    const message = syncError instanceof Error ? syncError.message : "Sync error";

    await prisma.order.update({
      where: { id: order.id },
      data: {
        syncStatus: SyncStatus.ERROR,
        syncLastError: message,
      },
    });

    return null;
  });

  // Sin aprobación de comprobantes (opción en Admin > Logística), la etiqueta sale apenas suben el comprobante,
  // en la tienda y en mayoristas.
  {
    const shippingSettings = await getShippingSettings().catch(() => null);
    if (shippingSettings && !shippingSettings.requireProofApproval) {
      await releaseShipment(order.id, "customer").catch((error) => {
        console.error("[logistica] no se pudo liberar el envío al subir el comprobante", { orderId: order.id, error });
      });
    }
  }

  // Recuperación de carrito, GA y las compras de Meta miden la tienda. Los pedidos mayoristas mandan su propio evento.
  if (isWholesale) {
    await sendWholesaleOrderConfirmationEmails(order.id);
    await sendWholesaleMetaPurchase(order, requestContext);
    return {
      orderNumber: order.publicOrderNumber,
      syncResult,
    };
  }

  await markCartRecoveryConverted({
    id: order.id,
    publicOrderNumber: order.publicOrderNumber,
    customerEmail: order.customerEmail,
  });

  await logOrderConfirmedFromStoredAttribution(order.id);

  await sendMetaConversionsApiEvent({
    eventName: "Purchase",
    eventId: buildMetaPurchaseEventId(order.publicOrderNumber),
    eventSourceUrl: `${process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"}/checkout/confirmacion/${order.publicOrderNumber}`,
    clientIpAddress: requestContext?.clientIpAddress,
    clientUserAgent: requestContext?.clientUserAgent,
    userData: {
      email: order.customerEmail,
      phone: order.customerPhone,
      firstName: order.customerFirstName,
      lastName: order.customerLastName,
      city: order.locality,
      state: order.province,
      zip: order.postalCode,
      country: "ar",
    },
    customData: buildMetaPurchaseData({
      orderNumber: order.publicOrderNumber,
      totalArs: order.totalArs,
      shippingArs: order.shippingArs,
      items: order.items.map((item) => ({
        id: item.productId ?? item.id,
        name: item.productNameSnapshot,
        quantity: item.quantity,
        itemPrice: item.unitPriceArs,
      })),
    }),
  }).catch((error) => {
    console.error("Meta Conversions API transfer purchase event failed", error);
  });

  await sendGoogleAnalyticsPurchaseForOrder(order.id).catch((error) => {
    console.error("Google Analytics transfer purchase event failed", error);
  });

  return {
    orderNumber: order.publicOrderNumber,
    syncResult,
  };
}

export async function updateOrderStatus(orderId: string, status: OrderStatus, note?: string, changedBy = "admin") {
  await prisma.$transaction(async (tx) => {
    await tx.order.update({
      where: { id: orderId },
      data: {
        orderStatus: status,
        paymentStatus:
          status === OrderStatus.PAID
            ? PaymentStatus.PAID
            : status === OrderStatus.PROOF_UPLOADED
              ? PaymentStatus.PROOF_UPLOADED
              : status === OrderStatus.CANCELLED
                ? PaymentStatus.CANCELLED
                : status === OrderStatus.EXPIRED
                  ? PaymentStatus.EXPIRED
                  : status === OrderStatus.PENDING_PAYMENT
                    ? PaymentStatus.PENDING
                    : undefined,
      },
    });

    await tx.orderStatusHistory.create({
      data: {
        orderId,
        status,
        note,
        changedBy,
      },
    });

    // Pagado a mano desde el admin con un comprobante sin revisar: el comprobante queda aprobado.
    if (status === OrderStatus.PAID) {
      await tx.paymentProof.updateMany({
        where: { orderId, reviewStatus: "PENDING" },
        data: { reviewStatus: "APPROVED", reviewedAt: new Date(), reviewedBy: changedBy },
      });
    }
  });
  if (status === OrderStatus.PAID || status === OrderStatus.PROOF_UPLOADED) {
    await logOrderConfirmedFromStoredAttribution(orderId);
  }
  // Factura electrónica (si el pedido todavía no tiene una): pagado, comprobante o cuenta corriente en preparación.
  if (status === OrderStatus.PAID || status === OrderStatus.PROOF_UPLOADED || status === OrderStatus.PREPARING) {
    queueOrderInvoice(orderId, changedBy);
  }

  // El cambio de estado hecho desde el admin también tiene que llegar a la planilla.
  await prisma.order.update({
    where: { id: orderId },
    data: { syncStatus: SyncStatus.PENDING, syncLastError: null },
  });

  await syncOrder(orderId).catch(async (syncError) => {
    const message = syncError instanceof Error ? syncError.message : "Sync error";

    await prisma.order.update({
      where: { id: orderId },
      data: {
        syncStatus: SyncStatus.ERROR,
        syncLastError: message,
      },
    });
  });

  // Pago confirmado (o pedido mayorista aprobado para preparar): se genera la etiqueta.
  // Pagado o en preparación: sale la etiqueta. Comprobante subido (también si lo marcan a mano): sale la etiqueta
  // salvo que en Admin > Logística pidan aprobar los comprobantes antes.
  const releaseOnProof =
    status === OrderStatus.PROOF_UPLOADED && !((await getShippingSettings().catch(() => null))?.requireProofApproval ?? true);
  if (status === OrderStatus.PAID || status === OrderStatus.PREPARING || releaseOnProof) {
    await releaseShipment(orderId, changedBy).catch((error) => {
      console.error("[logistica] no se pudo liberar el envío", { orderId, error });
    });
  }
  // Pedido mayorista marcado a mano como pago o con comprobante: salen sus mails si todavía no salieron.
  if (status === OrderStatus.PAID || status === OrderStatus.PREPARING || status === OrderStatus.PROOF_UPLOADED) {
    await sendWholesaleOrderConfirmationEmails(orderId);
  }
  if (status === OrderStatus.CANCELLED || status === OrderStatus.EXPIRED) {
    await cancelShipmentForOrder(orderId, changedBy, note || "Pedido cancelado desde el admin.").catch((error) => {
      console.error("[logistica] no se pudo cancelar el envío", { orderId, error });
    });
  }
}


async function buildCheckoutResponse(order: CreatedCheckoutOrder) {
  if (order.paymentMethod === PaymentMethod.MERCADO_PAGO) {
    const mercadoPago = await ensureMercadoPagoPreference(order.id);

    return {
      id: order.id,
      publicOrderNumber: order.publicOrderNumber,
      paymentMethod: order.paymentMethod,
      mercadoPago,
    };
  }

  return {
    id: order.id,
    publicOrderNumber: order.publicOrderNumber,
    paymentMethod: order.paymentMethod,
  };
}
