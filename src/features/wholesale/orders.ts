import { applyProductShippingDiscount, parseShippingTiers, productShippingDiscount } from "@/features/wholesale-v2/shipping-tiers";
import { MarketingEventType, OrderStatus, PaymentMethod, PaymentProvider, Prisma, SyncStatus, type WholesaleCustomer } from "@prisma/client";

import { ensureMarketingSessionSafely, logMarketingEvent } from "@/features/marketing/attribution-service";
import { calculateShippingQuote } from "@/features/cart/lib/shipping";
import { dateKeyToDbDate } from "@/features/logistics/business-days";
import { resolveCheckoutShipping } from "@/features/logistics/checkout";
import { createShipmentForOrder } from "@/features/logistics/shipments";
import { ensureMercadoPagoPreference } from "@/features/orders/services/mercado-pago-service";
import { syncOrder } from "@/features/orders/services/sync-service";
import { getTrustedWholesaleCustomerIds, trustWholesaleCustomer } from "@/features/wholesale/device";
import { sendWholesaleMetaPurchase } from "@/features/wholesale/meta-purchase";
import { sendWholesaleOrderConfirmationEmails } from "@/features/wholesale/confirmation-email";
import { buildOrderItemName, countComponentDisplays, resolveCustomSelection, wholesaleGoesAlone, wholesaleMaxPerOrder, wholesaleStepNumber, type WholesaleComponent } from "@/features/wholesale/bundles";
import { type WholesaleOrderEmailData } from "@/features/wholesale/order-email";
import {
  WHOLESALE_PAYMENT_METHOD_LABELS,
  buildWholesaleShippingSettings,
  calculateWholesalePricing,
  isSameDeliveryAddress,
  type WholesalePaymentMethod,
} from "@/features/wholesale/pricing";
import { getWholesaleSettings, getWholesaleShippingRule, type WholesaleSettingsData } from "@/features/wholesale/settings";
import { TAX_CONDITION_LABELS, getInvoiceType } from "@/features/wholesale/tax-condition";
import { prisma } from "@/lib/db/prisma";
import { canUseMercadoPagoCheckout } from "@/lib/integrations/mercadopago/client";
import { AppError } from "@/lib/errors/app-error";
import { formatCuit } from "@/lib/utils/cuit";
import { buildNextOrderNumber, buildOrderNumberPrefix } from "@/lib/utils/order-number";
import { wholesaleOrderSchema, type WholesaleOrderInput } from "@/lib/validations/wholesale-order";

type CreatedWholesaleOrder = { id: string; publicOrderNumber: string; paymentMethod: PaymentMethod };

// Lo que el pedido necesita del cliente. Un cliente nuevo todavía no existe: se da de alta junto con el pedido.
type OrderCustomer = Pick<
  WholesaleCustomer,
  "email" | "cuit" | "legalName" | "businessName" | "taxCondition" | "allowDeferredPayment" | "street" | "floor" | "city" | "province" | "postalCode"
> & { id: string | null; extraDiscountPercentage: number | Prisma.Decimal };

type ResolvedCustomer =
  | { isNewCustomer: false; customer: WholesaleCustomer; createData: null }
  | { isNewCustomer: true; customer: OrderCustomer; createData: Prisma.WholesaleCustomerUncheckedCreateInput };

// Mercado Pago necesita estar habilitado en Condiciones y configurado en el servidor.
export function isPaymentMethodEnabled(method: WholesalePaymentMethod, settings: Pick<WholesaleSettingsData, "enableMercadoPago" | "enableBankTransfer" | "enableEcheq">) {
  if (method === "MERCADO_PAGO") return settings.enableMercadoPago && canUseMercadoPagoCheckout();
  if (method === "BANK_TRANSFER") return settings.enableBankTransfer;
  if (method === "ECHEQ") return settings.enableEcheq;
  return true;
}

// El pedido de prueba es solo para quien nunca nos compró: ni pedidos mayoristas con ese CUIT o cliente, ni pedidos
// (mayoristas o de la tienda) con ese mail o teléfono. Los cancelados y vencidos no cuentan.
async function assertFirstPurchase(input: { customerId: string | null; cuit: string; email: string; phone: string }) {
  const phoneDigits = input.phone.replace(/\D/g, "").slice(-8);
  const [previous, samePhone] = await Promise.all([
    prisma.order.count({
      where: {
        orderStatus: { notIn: [OrderStatus.CANCELLED, OrderStatus.EXPIRED] },
        OR: [
          ...(input.customerId ? [{ wholesaleCustomerId: input.customerId }] : []),
          { wholesaleCustomer: { cuit: input.cuit } },
          { customerEmail: { equals: input.email, mode: "insensitive" as const } },
        ],
      },
    }),
    // El teléfono se guarda como lo escribió el cliente ("11 5555-0001", "+54 9 11 5555 0001"): se comparan los últimos 8 números.
    phoneDigits.length === 8
      ? prisma.$queryRaw<{ count: bigint }[]>`
          SELECT COUNT(*)::bigint AS count FROM "orders"
          WHERE "order_status"::text NOT IN ('CANCELLED', 'EXPIRED')
            AND RIGHT(REGEXP_REPLACE(COALESCE("customer_phone", ''), '[^0-9]', '', 'g'), 8) = ${phoneDigits}`.then((rows) => Number(rows[0]?.count ?? 0))
      : Promise.resolve(0),
  ]);
  if (previous + samePhone > 0) {
    throw new AppError(
      "El pedido de prueba es para quienes todavía no nos conocen, y vemos que ya nos compraste. ¡Gracias por volver! Elegí un bulto o escribinos por WhatsApp.",
      400,
      true,
    );
  }
}

function joinNonEmpty(parts: (string | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

function splitName(fullName: string) {
  const [firstName, ...rest] = fullName.trim().split(/\s+/);
  return { firstName: firstName ?? fullName, lastName: rest.join(" ") };
}

export async function createWholesaleOrder(payload: unknown) {
  const parsed = wholesaleOrderSchema.safeParse(payload);

  if (!parsed.success) {
    throw new AppError(parsed.error.issues[0]?.message ?? "Revisá los datos del pedido.", 400, true);
  }

  const input = parsed.data;
  const existingOrder = await prisma.order.findUnique({
    where: { checkoutRequestKey: input.checkoutRequestKey },
    select: { id: true, publicOrderNumber: true, paymentMethod: true },
  });

  if (existingOrder) {
    return buildResponse(existingOrder);
  }

  const [settings, shippingRule] = await Promise.all([getWholesaleSettings(), getWholesaleShippingRule()]);

  if (!isPaymentMethodEnabled(input.paymentMethod, settings)) {
    throw new AppError("Ese medio de pago no está disponible. Elegí otro.", 400, true);
  }

  // Productos: precio, composición y disponibilidad salen siempre de la base, nunca del navegador.
  const productIds = [...new Set(input.items.map((item) => item.wholesaleProductId))];
  const products = await prisma.wholesaleProduct.findMany({
    where: { id: { in: productIds }, active: true, soldOut: false, productId: { not: null } },
    include: {
      components: {
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        include: { product: { select: { name: true, weightGrams: true, lengthCm: true, widthCm: true, heightCm: true } } },
      },
    },
  });

  if (products.length !== productIds.length) {
    throw new AppError("Uno o más productos ya no están disponibles. Revisá tu pedido.", 400, true);
  }

  const lines = input.items.map((item) => {
    const product = products.find((entry) => entry.id === item.wholesaleProductId)!;
    const options = product.components.map((component) => ({ productId: component.productId, name: component.product.name, quantity: component.quantity }));
    let components: WholesaleComponent[];

    if (product.kind === "CUSTOM") {
      const resolved = resolveCustomSelection(item.selection ?? [], options, product.boxDisplays);
      if (!resolved.ok) {
        throw new AppError(`${product.name}: ${resolved.error}`, 400, true);
      }
      components = resolved.components;
    } else {
      components = options.filter((component) => component.quantity > 0);
    }

    if (components.length === 0) {
      throw new AppError(`${product.name} no está disponible por ahora. Sacalo del pedido.`, 400, true);
    }

    const displaysPerUnit = countComponentDisplays(components);
    return {
      product,
      components,
      quantity: item.quantity,
      priceArs: product.priceArs,
      displays: displaysPerUnit * item.quantity,
      name: buildOrderItemName(product, components),
    };
  });
  const displays = lines.reduce((sum, line) => sum + line.displays, 0);

  // Es un paso de la escalera por pedido.
  const stepsInOrder = [...new Set(lines.map((line) => wholesaleStepNumber(line.product)).filter((step): step is number => step != null))];
  if (stepsInOrder.length > 1) {
    throw new AppError(`Es un paso por pedido y el carrito tiene los pasos ${stepsInOrder.sort((a, b) => a - b).join(" y ")}. Dejá uno solo.`, 400, true);
  }

  // El Paso 1 (y el pedido de prueba) va de a una unidad por pedido.
  const overMax = lines.find((line) => {
    const max = wholesaleMaxPerOrder(line.product);
    return max != null && line.quantity > max;
  });
  if (overMax) {
    throw new AppError(`${overMax.product.name} va de a una unidad por pedido. Dejá una sola en el carrito.`, 400, true);
  }

  // Pedido de prueba (productos "solo primera compra" de la versión nueva): va solo, una unidad, y reemplaza al mínimo.
  // El Paso 1 también va solo, una unidad y sin mínimo.
  const aloneLines = lines.filter((line) => wholesaleGoesAlone(line.product));
  const trialLines = lines.filter((line) => line.product.firstPurchaseOnly);
  if (aloneLines.length > 0) {
    if (lines.length > 1 || aloneLines[0]!.quantity !== 1) {
      throw new AppError(`${aloneLines[0]!.product.name} va solo en el pedido y es una unidad. Sacá lo demás del pedido o elegí otra opción.`, 400, true);
    }
  } else if (displays < settings.minDisplays) {
    throw new AppError(`El pedido mínimo es de ${settings.minDisplays} displays (podés combinar productos).`, 400, true);
  }

  const { customer, isNewCustomer, createData } = await resolveCustomer(input);

  if (trialLines.length > 0) {
    await assertFirstPurchase({ customerId: isNewCustomer ? null : customer.id, cuit: customer.cuit, email: customer.email, phone: input.delivery.phone });
  }
  // Versión nueva: entrega en un expreso. El pedido va a la dirección del expreso (sin etiqueta de Andreani) con un
  // remito con los datos del destino final; el flete del expreso lo paga el cliente en destino.
  const expreso = input.deliveryMode === "EXPRESO" && input.expreso ? input.expreso : null;
  const isBranchSelection = !expreso && input.shipping?.deliveryType === "BRANCH";
  // Retirar en una sucursal no es "otra dirección" del cliente.
  const deliveryAddressChanged = !isNewCustomer && !isBranchSelection && !isSameDeliveryAddress(customer, input.delivery);


  const subtotalArs = lines.reduce((sum, line) => sum + line.priceArs * line.quantity, 0);
  const wholesaleShippingSettings = buildWholesaleShippingSettings(shippingRule, settings.freeShippingThresholdArs);
  const provinceShippingQuote = calculateShippingQuote(subtotalArs, input.delivery.province, wholesaleShippingSettings);
  // Con la integración logística prendida: la logística del cliente si tiene una cargada, si no la tabla de CP.
  const logistics = expreso
    ? ({ enabled: false } as const)
    : await resolveCheckoutShipping({
        channel: "WHOLESALE",
        postalCode: input.delivery.postalCode,
        province: input.delivery.province,
        locality: input.delivery.city,
        lines: lines.map((line) => ({
          quantity: line.quantity,
          unit: { weightGrams: line.product.weightGrams, lengthCm: line.product.lengthCm, widthCm: line.product.widthCm, heightCm: line.product.heightCm },
          components: line.components.map((component) => {
            const dims = line.product.components.find((entry) => entry.productId === component.productId)?.product;
            return {
              quantity: component.quantity,
              unit: { weightGrams: dims?.weightGrams ?? null, lengthCm: dims?.lengthCm ?? null, widthCm: dims?.widthCm ?? null, heightCm: dims?.heightCm ?? null },
            };
          }),
        })),
        declaredValueArs: subtotalArs,
        fallbackPriceArs: provinceShippingQuote.baseShippingArs,
        preferredCarrier: "preferredCarrier" in customer ? (customer.preferredCarrier ?? null) : null,
        customerShippingPriceArs: "shippingPriceArs" in customer ? (customer.shippingPriceArs ?? null) : null,
        selection: input.shipping,
      });
  if (input.paymentMethod === "DEFERRED") {
    if (!customer.allowDeferredPayment) {
      throw new AppError("El pago posterior a la entrega no está habilitado para tu cuenta. Elegí otro medio de pago.", 400, true);
    }
    if (deliveryAddressChanged) {
      throw new AppError("El pago posterior a la entrega solo está disponible para tu dirección habitual. Elegí otro medio de pago o usá esa dirección.", 400, true);
    }
  }
  const generalShippingQuote = logistics.enabled
    ? calculateShippingQuote(subtotalArs, input.delivery.province, wholesaleShippingSettings, subtotalArs, logistics.option.carrierPriceArs)
    : provinceShippingQuote;
  // Envío por publicación: si un producto del pedido tiene su envío cargado (gratis, % off o a cargo), manda ese.
  const productDiscount = productShippingDiscount(lines.map((line) => ({ tiers: parseShippingTiers(line.product.shippingTiers), quantity: line.quantity })));
  const shippingQuote = expreso
    ? { ...provinceShippingQuote, shippingArs: 0 }
    : productDiscount != null
      ? applyProductShippingDiscount(generalShippingQuote, productDiscount)
      : generalShippingQuote;
  // Retiro en sucursal: el pedido (planilla, app, mail) lleva la dirección de la sucursal.
  const branch = logistics.enabled ? logistics.branch : null;
  const finalDestination = [joinNonEmpty([input.delivery.street, input.delivery.floor]), input.delivery.city, input.delivery.province, `CP ${input.delivery.postalCode}`]
    .filter(Boolean)
    .join(", ");
  const orderAddress = expreso
    ? {
        province: expreso.province,
        locality: expreso.city,
        postalCode: expreso.postalCode ?? "",
        addressLine: expreso.street,
        addressExtra: [
          `ENTREGA EN EXPRESO ${expreso.name}${expreso.phone ? ` (tel. ${expreso.phone})` : ""}`,
          `Destino final: ${finalDestination}`,
          `Recibe ${input.delivery.contactName}${input.receiverDni ? `, DNI ${input.receiverDni}` : ""}, tel. ${input.delivery.phone}`,
          input.delivery.reference,
        ]
          .filter(Boolean)
          .join(" · "),
      }
    : branch
    ? {
        province: input.delivery.province,
        locality: branch.locality || input.delivery.city,
        postalCode: /^\d{4,8}$/.test(branch.postalCode ?? "") ? branch.postalCode : input.delivery.postalCode,
        addressLine: branch.address || input.delivery.street,
        addressExtra: [`Retira en sucursal ${logistics.enabled && logistics.option.carrier === "CORREO_AR" ? "Correo Argentino" : "Andreani"}: ${branch.name}`, input.delivery.reference]
          .filter(Boolean)
          .join(" · ")
          .slice(0, 200),
      }
    : {
        province: input.delivery.province,
        locality: input.delivery.city,
        postalCode: input.delivery.postalCode,
        addressLine: input.delivery.street,
        addressExtra: [input.delivery.floor, input.delivery.reference].filter(Boolean).join(" · ") || null,
      };
  const pricing = calculateWholesalePricing({
    lines,
    extraDiscountPercentage: Number(customer.extraDiscountPercentage),
    paymentMethod: input.paymentMethod,
    enableBankTransferDiscount: settings.enableBankTransferDiscount,
    bankTransferDiscountPercentage: settings.bankTransferDiscountPercentage,
    shippingArs: shippingQuote.shippingArs,
  });
  const { firstName, lastName } = splitName(input.delivery.contactName);
  // La sesión guarda los UTM con los que entró a la web, aunque ya no estén en la URL del carrito.
  const marketingSession = await ensureMarketingSessionSafely(input.marketing, customer.email);
  const paymentMethod = input.paymentMethod as PaymentMethod;
  let created: (CreatedWholesaleOrder & { customerId: string }) | null = null;

  for (let attempt = 0; attempt < 5 && !created; attempt += 1) {
    try {
      created = await prisma.$transaction(async (tx) => {
        // Si el pedido no llega a crearse, el cliente nuevo tampoco queda en el maestro.
        const customerId = createData ? (await tx.wholesaleCustomer.create({ data: createData })).id : customer.id!;
        const prefix = buildOrderNumberPrefix();
        const latest = await tx.order.findFirst({
          where: { publicOrderNumber: { startsWith: prefix } },
          orderBy: { createdAt: "desc" },
          select: { publicOrderNumber: true },
        });
        const order = await tx.order.create({
          data: {
            publicOrderNumber: buildNextOrderNumber(prefix, latest?.publicOrderNumber),
            checkoutRequestKey: input.checkoutRequestKey,
            channel: "WHOLESALE",
            wholesaleCustomerId: customerId,
            customerFirstName: firstName,
            customerLastName: lastName,
            customerEmail: customer.email,
            customerPhone: input.delivery.phone,
            customerTaxId: customer.cuit,
            customerBusinessName: customer.legalName || customer.businessName,
            customerTaxCondition: input.taxCondition,
            province: orderAddress.province,
            locality: orderAddress.locality,
            postalCode: orderAddress.postalCode,
            addressLine: orderAddress.addressLine,
            addressExtra: orderAddress.addressExtra,
            notes: input.notes,
            extraDiscountPercentage: pricing.extraDiscountArs > 0 ? pricing.extraDiscountPercentage : null,
            extraDiscountArs: pricing.extraDiscountArs,
            paymentMethodDiscountPercentage: pricing.transferDiscountArs > 0 ? pricing.transferDiscountPercentage : null,
            paymentMethodDiscountArs: pricing.transferDiscountArs,
            subtotalArs: pricing.subtotalArs,
            shippingArs: pricing.shippingArs,
            totalArs: pricing.totalArs,
            paymentMethod,
            paymentProvider: paymentMethod === "MERCADO_PAGO" ? PaymentProvider.MERCADO_PAGO : PaymentProvider.MANUAL_TRANSFER,
            paymentProviderStatus: paymentMethod === "MERCADO_PAGO" ? "pending" : null,
            paymentProviderStatusDetail: paymentMethod === "MERCADO_PAGO" ? "waiting_checkout" : null,
            deliveryAddressChanged,
            // Versión nueva: modo de entrega, DNI de quien recibe y expreso (para el remito). Vacío en la web actual.
            ...(input.deliveryMode || input.receiverDni
              ? {
                  wholesaleDelivery: {
                    mode: expreso ? "EXPRESO" : "HOME",
                    receiverDni: input.receiverDni,
                    expreso,
                    finalDestination: { ...input.delivery },
                  },
                }
              : {}),
            syncStatus: SyncStatus.PENDING,
            marketingSessionId: marketingSession?.id ?? null,
            marketingVisitorId: marketingSession?.visitorId ?? null,
            ...(logistics.enabled
              ? {
                  shippingCarrier: logistics.option.carrier,
                  shippingDeliveryType: logistics.option.deliveryType,
                  shippingBranchId: logistics.branch?.id ?? null,
                  shippingBranchName: logistics.branch?.name ?? null,
                  shippingBranchAddress: logistics.branch ? [logistics.branch.address, logistics.branch.locality].filter(Boolean).join(", ") : null,
                  shippingCarrierPriceArs: logistics.option.carrierPriceArs,
                  shippingPriceSource: logistics.option.priceSource,
                  shippingZoneName: logistics.option.zoneName,
                  estimatedDispatchDate: dateKeyToDbDate(logistics.dispatchDate),
                }
              : {}),
          },
        });

        if (logistics.enabled) {
          await createShipmentForOrder(tx, { orderId: order.id, carrier: logistics.option.carrier, deliveryType: logistics.option.deliveryType });
        }

        await tx.orderItem.createMany({
          data: lines.map((line) => ({
            orderId: order.id,
            // Un ítem de un solo producto de la tienda queda vinculado a él; un bulto mixto se abre al sincronizar.
            productId: line.components.length === 1 ? line.components[0]!.productId : null,
            wholesaleProductId: line.product.id,
            productNameSnapshot: line.name,
            unitPriceArs: line.priceArs,
            quantity: line.quantity,
            lineTotalArs: line.priceArs * line.quantity,
            wholesaleComponents: line.components.map(({ productId, name, quantity }) => ({ productId, name, quantity })),
          })),
        });

        await tx.orderStatusHistory.create({
          data: {
            orderId: order.id,
            status: OrderStatus.PENDING_PAYMENT,
            note: [
              `Pedido mayorista (${displays} displays) con ${WHOLESALE_PAYMENT_METHOD_LABELS[input.paymentMethod]}.`,
              isNewCustomer ? "Cliente nuevo." : null,
              pricing.extraDiscountArs > 0 ? `Descuento especial del CUIT ${pricing.extraDiscountPercentage}%.` : null,
              pricing.transferDiscountArs > 0 ? `Descuento por transferencia ${pricing.transferDiscountPercentage}%.` : null,
              deliveryAddressChanged ? "Dirección de entrega distinta a la del maestro." : null,
              expreso ? `Entrega en expreso ${expreso.name} (${expreso.street}, ${expreso.city}). Destino final: ${finalDestination}.` : null,
            ]
              .filter(Boolean)
              .join(" "),
            changedBy: "system",
          },
        });

        // La condición frente al IVA declarada en el pedido queda como la vigente del cliente.
        if (!createData && customer.taxCondition !== input.taxCondition) {
          await tx.wholesaleCustomer.update({ where: { id: customerId }, data: { taxCondition: input.taxCondition } });
        }

        return { id: order.id, publicOrderNumber: order.publicOrderNumber, paymentMethod: order.paymentMethod, customerId };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        // Otro pedido dio de alta el mismo CUIT en paralelo.
        if (String(error.meta?.target ?? "").includes("cuit")) {
          throw new AppError("Ese CUIT ya está registrado. Escribinos por WhatsApp y lo resolvemos.", 409, true);
        }
        const duplicated = await prisma.order.findUnique({
          where: { checkoutRequestKey: input.checkoutRequestKey },
          select: { id: true, publicOrderNumber: true, paymentMethod: true },
        });
        if (duplicated) return buildResponse(duplicated);
        continue;
      }
      throw error;
    }
  }

  if (!created) {
    throw new AppError("No pudimos generar el número de pedido. Probá de nuevo.", 500, true);
  }

  // Un cliente nuevo ya no necesita la cookie para este pedido: solo se graba si aceptó guardar sus datos.
  if (isNewCustomer && input.remember) {
    await trustWholesaleCustomer(created.customerId);
  }

  if (marketingSession) {
    await logMarketingEvent({
      marketingContext: input.marketing,
      eventType: MarketingEventType.ORDER_CREATED,
      email: customer.email,
      path: input.marketing?.pagePath ?? "/mayoristas/pedido",
      orderId: created.id,
      metadata: { channel: "WHOLESALE", paymentMethod: input.paymentMethod, subtotalArs: pricing.subtotalArs, totalArs: pricing.totalArs },
    }).catch((error) => console.error("No se pudo registrar el evento de marketing del pedido mayorista", error));
  }

  await syncOrder(created.id).catch(async (syncError) => {
    await prisma.order.update({
      where: { id: created.id },
      data: { syncStatus: SyncStatus.ERROR, syncLastError: syncError instanceof Error ? syncError.message : "Sync error" },
    });
  });

  await saveWholesaleOrderEmail({
    orderNumber: created.publicOrderNumber,
    orderId: created.id,
    data: {
      orderNumber: created.publicOrderNumber,
      createdAt: new Date(),
      contactName: input.delivery.contactName,
      email: customer.email,
      phone: input.delivery.phone,
      cuit: formatCuit(customer.cuit),
      businessName: customer.businessName || customer.legalName,
      taxConditionLabel: TAX_CONDITION_LABELS[input.taxCondition],
      invoiceType: getInvoiceType(input.taxCondition),
      address: expreso
        ? `Entrega en el expreso ${expreso.name}: ${[expreso.street, expreso.city, expreso.province].join(", ")}. Destino final: ${finalDestination}`
        : [input.delivery.street, input.delivery.floor, input.delivery.city, input.delivery.province, `CP ${input.delivery.postalCode}`].filter(Boolean).join(", "),
      reference: input.delivery.reference,
      notes: input.notes,
      paymentMethod: input.paymentMethod,
      items: lines.map((line) => ({
        name: line.name,
        quantity: line.quantity,
        unitPriceArs: line.priceArs,
        lineTotalArs: line.priceArs * line.quantity,
      })),
      subtotalArs: pricing.subtotalArs,
      extraDiscountArs: pricing.extraDiscountArs,
      extraDiscountPercentage: pricing.extraDiscountPercentage,
      transferDiscountArs: pricing.transferDiscountArs,
      shippingArs: pricing.shippingArs,
      totalArs: pricing.totalArs,
      isNewCustomer,
      deliveryAddressChanged,
    },
  });

  // El pago diferido no pasa por comprobante ni por Mercado Pago: la compra queda hecha al crear el pedido.
  if (input.paymentMethod === "DEFERRED") {
    await sendWholesaleOrderConfirmationEmails(created.id);
    const order = await prisma.order.findUnique({ where: { id: created.id }, include: { items: true } });
    if (order) await sendWholesaleMetaPurchase(order);
  }

  return buildResponse(created);
}

// Cliente existente: solo si este navegador ya lo identificó (email + CUIT). Cliente nuevo: se da de alta con pago anticipado.
async function resolveCustomer(input: WholesaleOrderInput): Promise<ResolvedCustomer> {
  if (input.customer.mode === "existing") {
    const trustedIds = await getTrustedWholesaleCustomerIds();
    const customer = trustedIds.includes(input.customer.customerId)
      ? await prisma.wholesaleCustomer.findUnique({ where: { id: input.customer.customerId } })
      : null;

    if (!customer) {
      throw new AppError("Volvé a identificarte con tu email y CUIT para confirmar el pedido.", 401, true);
    }
    if (!customer.active) {
      throw new AppError("Tu cuenta mayorista está pausada. Escribinos por WhatsApp y lo resolvemos.", 403, true);
    }

    return { customer, isNewCustomer: false, createData: null };
  }

  const { email, cuit, legalName, businessName, businessType } = input.customer;
  const [sameEmail, sameCuit] = await Promise.all([
    prisma.wholesaleCustomer.count({ where: { email } }),
    prisma.wholesaleCustomer.findUnique({ where: { cuit }, select: { email: true } }),
  ]);

  if (sameEmail > 0) {
    throw new AppError("Ese email ya está registrado. Volvé al paso anterior e identificate con tu CUIT.", 409, true);
  }
  if (sameCuit) {
    throw new AppError("Ese CUIT ya está registrado con otro email. Escribinos por WhatsApp y lo resolvemos.", 409, true);
  }

  const createData = {
    email,
    cuit,
    legalName,
    businessName,
    businessType,
    taxCondition: input.taxCondition,
    contactName: input.delivery.contactName,
    phone: input.delivery.phone,
    street: input.delivery.street,
    floor: input.delivery.floor,
    city: input.delivery.city,
    province: input.delivery.province,
    postalCode: input.delivery.postalCode,
    reference: input.delivery.reference,
  };

  return {
    isNewCustomer: true,
    customer: { ...createData, id: null, allowDeferredPayment: false, extraDiscountPercentage: 0 },
    createData,
  };
}

async function buildResponse(order: CreatedWholesaleOrder) {
  const mercadoPago = order.paymentMethod === PaymentMethod.MERCADO_PAGO ? await ensureMercadoPagoPreference(order.id) : null;
  return { orderNumber: order.publicOrderNumber, paymentMethod: order.paymentMethod, mercadoPago };
}

// Se guardan los datos del mail. El aviso interno y el mail al cliente salen recién con el pago confirmado o el
// comprobante subido (sendWholesaleOrderConfirmationEmails); con pago diferido, en el momento.
async function saveWholesaleOrderEmail({ orderNumber, orderId, data }: { orderNumber: string; orderId: string; data: WholesaleOrderEmailData }) {
  await prisma.order
    .update({ where: { id: orderId }, data: { wholesaleEmailPayload: { ...data, createdAt: data.createdAt.toISOString() } } })
    .catch((error) => console.error("No se pudo guardar el mail mayorista", { orderNumber, error }));
}
