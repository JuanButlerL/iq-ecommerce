import { MarketingEventType, OrderStatus, PaymentMethod, PaymentProvider, Prisma, SyncStatus, type WholesaleCustomer } from "@prisma/client";

import { sendEmail } from "@/features/email/provider";
import { ensureMarketingSessionSafely, logMarketingEvent } from "@/features/marketing/attribution-service";
import { calculateShippingQuote } from "@/features/cart/lib/shipping";
import { dateKeyToDbDate } from "@/features/logistics/business-days";
import { resolveCheckoutShipping } from "@/features/logistics/checkout";
import { createShipmentForOrder } from "@/features/logistics/shipments";
import { ensureMercadoPagoPreference } from "@/features/orders/services/mercado-pago-service";
import { syncOrder } from "@/features/orders/services/sync-service";
import { getTrustedWholesaleCustomerIds, trustWholesaleCustomer } from "@/features/wholesale/device";
import { sendWholesaleMetaPurchase } from "@/features/wholesale/meta-purchase";
import { sendWholesaleCustomerConfirmation } from "@/features/wholesale/confirmation-email";
import { buildOrderItemName, countComponentDisplays, resolveCustomSelection, type WholesaleComponent } from "@/features/wholesale/bundles";
import { buildWholesaleOrderAdminEmail, type WholesaleOrderEmailData } from "@/features/wholesale/order-email";
import {
  WHOLESALE_PAYMENT_METHOD_LABELS,
  buildWholesaleShippingSettings,
  calculateWholesalePricing,
  isSameDeliveryAddress,
  resolveWholesaleMinDisplays,
  resolveWholesaleUnitPrice,
  type WholesalePaymentMethod,
  type WholesalePriceListTerms,
} from "@/features/wholesale/pricing";
import { WHOLESALE_PRICE_LIST_INCLUDE, toPriceListTerms } from "@/features/wholesale/price-lists";
import { getWholesaleSettings, getWholesaleShippingRule, type WholesaleSettingsData } from "@/features/wholesale/settings";
import { TAX_CONDITION_LABELS, getInvoiceType } from "@/features/wholesale/tax-condition";
import { prisma } from "@/lib/db/prisma";
import { canUseMercadoPagoCheckout } from "@/lib/integrations/mercadopago/client";
import { env } from "@/lib/env";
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

// priceList: la lista de precios asignada al cliente (null = precio de cada producto y mínimo de Condiciones).
type ResolvedCustomer =
  | { isNewCustomer: false; customer: WholesaleCustomer; createData: null; priceList: WholesalePriceListTerms | null }
  | { isNewCustomer: true; customer: OrderCustomer; createData: Prisma.WholesaleCustomerUncheckedCreateInput; priceList: null };

// Mercado Pago necesita estar habilitado en Condiciones y configurado en el servidor.
export function isPaymentMethodEnabled(method: WholesalePaymentMethod, settings: Pick<WholesaleSettingsData, "enableMercadoPago" | "enableBankTransfer" | "enableEcheq">) {
  if (method === "MERCADO_PAGO") return settings.enableMercadoPago && canUseMercadoPagoCheckout();
  if (method === "BANK_TRANSFER") return settings.enableBankTransfer;
  if (method === "ECHEQ") return settings.enableEcheq;
  return true;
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

  // El cliente va antes que los precios: su lista define cuánto paga cada producto y el mínimo.
  const { customer, isNewCustomer, createData, priceList } = await resolveCustomer(input);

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
      priceArs: resolveWholesaleUnitPrice(product, priceList),
      displays: displaysPerUnit * item.quantity,
      name: buildOrderItemName(product, components),
    };
  });
  const displays = lines.reduce((sum, line) => sum + line.displays, 0);

  const minDisplays = resolveWholesaleMinDisplays(settings.minDisplays, priceList);

  if (displays < minDisplays) {
    throw new AppError(`El pedido mínimo es de ${minDisplays} displays (podés combinar productos).`, 400, true);
  }

  const isBranchSelection = input.shipping?.deliveryType === "BRANCH";
  // Retirar en una sucursal no es "otra dirección" del cliente.
  const deliveryAddressChanged = !isNewCustomer && !isBranchSelection && !isSameDeliveryAddress(customer, input.delivery);


  const subtotalArs = lines.reduce((sum, line) => sum + line.priceArs * line.quantity, 0);
  const wholesaleShippingSettings = buildWholesaleShippingSettings(shippingRule, settings.freeShippingThresholdArs);
  const provinceShippingQuote = calculateShippingQuote(subtotalArs, input.delivery.province, wholesaleShippingSettings);
  // Con la integración logística prendida: la logística del cliente si tiene una cargada, si no la tabla de CP.
  const logistics = await resolveCheckoutShipping({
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
  const shippingQuote = logistics.enabled
    ? calculateShippingQuote(subtotalArs, input.delivery.province, wholesaleShippingSettings, subtotalArs, logistics.option.carrierPriceArs)
    : provinceShippingQuote;
  // Retiro en sucursal: el pedido (planilla, app, mail) lleva la dirección de la sucursal.
  const branch = logistics.enabled ? logistics.branch : null;
  const orderAddress = branch
    ? {
        locality: branch.locality || input.delivery.city,
        postalCode: /^\d{4,8}$/.test(branch.postalCode ?? "") ? branch.postalCode : input.delivery.postalCode,
        addressLine: branch.address || input.delivery.street,
        addressExtra: [`Retira en sucursal ${logistics.enabled && logistics.option.carrier === "CORREO_AR" ? "Correo Argentino" : "Andreani"}: ${branch.name}`, input.delivery.reference]
          .filter(Boolean)
          .join(" · ")
          .slice(0, 200),
      }
    : {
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
            province: input.delivery.province,
            locality: orderAddress.locality,
            postalCode: orderAddress.postalCode,
            addressLine: orderAddress.addressLine,
            addressExtra: orderAddress.addressExtra,
            notes: input.notes,
            extraDiscountPercentage: pricing.extraDiscountArs > 0 ? pricing.extraDiscountPercentage : null,
            wholesalePriceListName: priceList?.name ?? null,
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
              priceList ? `Lista de precios ${priceList.name}.` : null,
              pricing.extraDiscountArs > 0 ? `Descuento especial del CUIT ${pricing.extraDiscountPercentage}%.` : null,
              pricing.transferDiscountArs > 0 ? `Descuento por transferencia ${pricing.transferDiscountPercentage}%.` : null,
              deliveryAddressChanged ? "Dirección de entrega distinta a la del maestro." : null,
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

  await notifyWholesaleOrder({
    orderNumber: created.publicOrderNumber,
    orderId: created.id,
    settings,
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
      address: [input.delivery.street, input.delivery.floor, input.delivery.city, input.delivery.province, `CP ${input.delivery.postalCode}`].filter(Boolean).join(", "),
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
    await sendWholesaleCustomerConfirmation(created.id);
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
      ? await prisma.wholesaleCustomer.findUnique({ where: { id: input.customer.customerId }, include: { priceList: { include: WHOLESALE_PRICE_LIST_INCLUDE } } })
      : null;

    if (!customer) {
      throw new AppError("Volvé a identificarte con tu email y CUIT para confirmar el pedido.", 401, true);
    }
    if (!customer.active) {
      throw new AppError("Tu cuenta mayorista está pausada. Escribinos por WhatsApp y lo resolvemos.", 403, true);
    }

    const { priceList, ...customerData } = customer;
    return { customer: customerData, isNewCustomer: false, createData: null, priceList: toPriceListTerms(priceList) };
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
    priceList: null,
  };
}

async function buildResponse(order: CreatedWholesaleOrder) {
  const mercadoPago = order.paymentMethod === PaymentMethod.MERCADO_PAGO ? await ensureMercadoPagoPreference(order.id) : null;
  return { orderNumber: order.publicOrderNumber, paymentMethod: order.paymentMethod, mercadoPago };
}

// Los avisos nunca hacen fallar el pedido: si un email no sale, queda en el log.
// Al crear el pedido sale el aviso interno. El mail al cliente sale recién con el pago confirmado o el
// comprobante subido (sendWholesaleCustomerConfirmation); con pago diferido, en el momento.
async function notifyWholesaleOrder({
  orderNumber,
  orderId,
  settings,
  data,
}: {
  orderNumber: string;
  orderId: string;
  settings: WholesaleSettingsData;
  data: WholesaleOrderEmailData;
}) {
  await prisma.order
    .update({ where: { id: orderId }, data: { wholesaleEmailPayload: { ...data, createdAt: data.createdAt.toISOString() } } })
    .catch((error) => console.error("No se pudo guardar el mail mayorista", { orderNumber, error }));

  if (!env.canSendEmail) {
    return;
  }

  const adminEmail = buildWholesaleOrderAdminEmail(data, { adminUrl: `${env.NEXT_PUBLIC_SITE_URL}/admin/pedidos/${orderId}` });
  const sends = settings.orderNotificationEmails.map((to) => ({ to, replyTo: data.email, ...adminEmail }));

  for (const message of sends) {
    try {
      await sendEmail({
        fromEmail: env.EMAIL_FROM_DEFAULT,
        senderName: "IQ Kids Mayoristas",
        replyToEmail: message.replyTo ?? undefined,
        to: message.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
      });
    } catch (error) {
      console.error("wholesale order email failed", { orderNumber, to: message.to, error });
    }
  }
}
