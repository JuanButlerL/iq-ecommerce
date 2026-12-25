import { InvoiceKind, InvoiceSource, InvoiceStatus, Prisma, type Invoice } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";

import { getActiveArcaConfig, type ArcaConfig } from "./arca/config";
import { ArcaRejectedError, getAuthorizedCbte, lastAuthorizedNumber, requestCae } from "./arca/wsfe";
import { PadronUnavailableError } from "./arca/padron";
import { ReceiverDataError, resolveInvoiceReceiver } from "./receiver";
import { ALIC_IVA_21_ID, arcaDate, buildOrderLines, creditNoteTypeFor, saleConditionFor, splitIvaIncluded } from "./rules";

// Facturación automática de los pedidos de la web (Nico, 22/12/2026): una factura por pedido, apenas se paga con
// Mercado Pago o se sube el comprobante de transferencia, sin esperar aprobación. Un pedido marcado como prueba no se
// factura, y una factura emitida sólo se anula con nota de crédito (botón del admin).

// Estados en los que el pedido ya se factura. Cuenta corriente (mayorista) factura al pasar a preparación.
const BILLABLE_STATUSES = new Set(["PAID", "PROOF_UPLOADED", "PREPARING", "SHIPPED", "DELIVERED"]);
const MAX_AUTOMATIC_ATTEMPTS = 8;
const LOCK_ID = "lock:wsfe";
const LOCK_LEASE_MS = 2 * 60 * 1000;

export async function isInvoicingEnabled() {
  return (await getActiveArcaConfig()).enabled;
}

function retryDelayMs(attempts: number) {
  // 1, 2, 4, 8... minutos, hasta 2 horas.
  return Math.min(2 * 60 * 60 * 1000, 60 * 1000 * 2 ** Math.max(0, attempts - 1));
}

// Un solo proceso pide números a ARCA a la vez: si dos pidieran el mismo número, ARCA rechaza uno. Es un "lease" en la base
// (vence solo si el proceso se corta), así no depende de que Prisma use siempre la misma conexión.
async function withWsfeLock<T>(work: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + 90_000;
  const owner = `${process.pid}-${Math.random().toString(36).slice(2)}`;
  await prisma.$executeRaw`
    INSERT INTO arca_access_tickets (id, token, sign, expires_at, updated_at)
    VALUES (${LOCK_ID}, '', '', to_timestamp(0), now())
    ON CONFLICT (id) DO NOTHING`;
  for (;;) {
    const acquired = await prisma.$executeRaw`
      UPDATE arca_access_tickets SET token = ${owner}, expires_at = now() + make_interval(secs => ${LOCK_LEASE_MS / 1000}), updated_at = now()
      WHERE id = ${LOCK_ID} AND expires_at < now()`;
    if (acquired === 1) break;
    if (Date.now() > deadline) throw new Error("La facturación está ocupada con otro comprobante; se reintenta en unos minutos.");
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  try {
    return await work();
  } finally {
    await prisma.$executeRaw`UPDATE arca_access_tickets SET expires_at = to_timestamp(0), updated_at = now() WHERE id = ${LOCK_ID} AND token = ${owner}`;
  }
}

// Crear la factura de una venta es "buscar si ya hay una y si no crearla": dos avisos casi juntos (el pago y el cron, el bot
// de la app disparado dos veces) podrían crear dos. Este candado por venta en Postgres hace que el segundo espere y
// encuentre la del primero.
export async function withSaleLock<T>(key: string, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`invoice:${key}`}))`;
      return work(tx);
    },
    { timeout: 30_000, maxWait: 30_000 },
  );
}

function toNumber(value: Prisma.Decimal | number) {
  return typeof value === "number" ? value : value.toNumber();
}

function arcaDateToDate(value: string) {
  return value ? new Date(`${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T00:00:00Z`) : null;
}

// Pide el CAE de un comprobante pendiente. Devuelve la factura actualizada.
export async function processInvoice(invoiceId: string): Promise<Invoice> {
  const result = await authorizeInvoice(invoiceId);
  // Recién autorizada: el pedido web viaja otra vez a la planilla con el PDF, y la app lo suma al movimiento.
  if (result.orderId && result.status === InvoiceStatus.AUTHORIZED && result.issuedAt && Date.now() - result.issuedAt.getTime() < 60_000) {
    void import("@/features/orders/services/sync-service")
      .then(({ syncOrder }) => syncOrder(result.orderId!))
      .catch((error) => console.error("No se pudo sincronizar el pedido con la factura", result.orderId, error));
  }
  return result;
}

async function authorizeInvoice(invoiceId: string): Promise<Invoice> {
  const config = await getActiveArcaConfig();
  return withWsfeLock(async () => {
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { creditedInvoice: true } });
    if (invoice.status === InvoiceStatus.AUTHORIZED || invoice.status === InvoiceStatus.SKIPPED) return invoice;
    if (invoice.environment !== config.environment) {
      return prisma.invoice.update({
        where: { id: invoice.id },
        data: { status: InvoiceStatus.ERROR, lastError: `Creada en ${invoice.environment} y el servidor está en ${config.environment}.`, nextAttemptAt: null },
      });
    }

    try {
      const last = await lastAuthorizedNumber(config, invoice.pointOfSale, invoice.cbteType);

      // Un intento anterior se cortó después de pedir el número: si ARCA lo autorizó, lo recuperamos en vez de emitir otro.
      if (invoice.status === InvoiceStatus.ISSUING && invoice.number && last >= invoice.number) {
        const existing = await getAuthorizedCbte(config, invoice.pointOfSale, invoice.cbteType, invoice.number);
        if (existing && existing.cae && existing.docNumber === invoice.docNumber && Math.abs(existing.total - toNumber(invoice.totalArs)) < 0.01) {
          return prisma.invoice.update({
            where: { id: invoice.id },
            data: {
              status: InvoiceStatus.AUTHORIZED,
              cae: existing.cae,
              caeExpiresAt: arcaDateToDate(existing.caeExpiresAt),
              cbteDate: existing.cbteDate || invoice.cbteDate,
              issuedAt: invoice.issuedAt ?? new Date(),
              lastError: null,
              nextAttemptAt: null,
            },
          });
        }
      }

      const number = last + 1;
      // Otro comprobante quedó a medias con un número que ARCA nunca autorizó (es mayor que el último): se le saca el
      // número para que no trabe la fila y vuelve a intentar solo.
      await prisma.invoice.updateMany({
        where: {
          id: { not: invoice.id },
          environment: invoice.environment,
          pointOfSale: invoice.pointOfSale,
          cbteType: invoice.cbteType,
          number: { gt: last },
          status: InvoiceStatus.ISSUING,
        },
        data: { status: InvoiceStatus.ERROR, number: null, nextAttemptAt: new Date(), lastError: "ARCA no había autorizado su número; se reintenta." },
      });
      const cbteDate = arcaDate(new Date());
      await prisma.invoice.update({
        where: { id: invoice.id },
        data: { status: InvoiceStatus.ISSUING, number, cbteDate, attempts: { increment: 1 } },
      });

      const credited = invoice.creditedInvoice;
      const result = await requestCae(config, {
        pointOfSale: invoice.pointOfSale,
        cbteType: invoice.cbteType,
        number,
        cbteDate,
        docType: invoice.docType,
        docNumber: invoice.docNumber,
        receiverIvaConditionId: invoice.receiverIvaConditionId,
        total: toNumber(invoice.totalArs),
        net: toNumber(invoice.netArs),
        iva: toNumber(invoice.ivaArs),
        ivaAliquotId: ALIC_IVA_21_ID,
        associated:
          credited && credited.number && credited.cbteDate
            ? { cbteType: credited.cbteType, pointOfSale: credited.pointOfSale, number: credited.number, cbteDate: credited.cbteDate, cuit: config.cuit }
            : null,
      });

      return prisma.invoice.update({
        where: { id: invoice.id },
        data: {
          status: InvoiceStatus.AUTHORIZED,
          cae: result.cae,
          caeExpiresAt: arcaDateToDate(result.caeExpiresAt),
          issuedAt: new Date(),
          lastError: result.observations.length ? `Observaciones: ${result.observations.map((o) => `${o.code} ${o.message}`).join(" | ")}` : null,
          nextAttemptAt: null,
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const current = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
      const rejected = error instanceof ArcaRejectedError;
      // Rechazo de ARCA: el número no se usó, se libera. Falla de red: se deja el número para verificarlo al reintentar.
      return prisma.invoice.update({
        where: { id: invoice.id },
        data: {
          status: rejected ? InvoiceStatus.ERROR : current.status === InvoiceStatus.ISSUING ? InvoiceStatus.ISSUING : InvoiceStatus.ERROR,
          number: rejected ? null : current.number,
          lastError: message.slice(0, 1000),
          nextAttemptAt: rejected || current.attempts >= MAX_AUTOMATIC_ATTEMPTS ? null : new Date(Date.now() + retryDelayMs(current.attempts)),
        },
      });
    }
  });
}

const orderForInvoiceSelect = {
  id: true,
  channel: true,
  orderStatus: true,
  paymentMethod: true,
  isTestOrder: true,
  createdAt: true,
  totalArs: true,
  shippingArs: true,
  customerFirstName: true,
  customerLastName: true,
  customerBusinessName: true,
  customerTaxId: true,
  customerTaxCondition: true,
  addressLine: true,
  addressNumber: true,
  locality: true,
  province: true,
  items: { select: { productNameSnapshot: true, quantity: true, unitPriceArs: true, lineTotalArs: true, freeUnits: true } },
} satisfies Prisma.OrderSelect;

type OrderForInvoice = Prisma.OrderGetPayload<{ select: typeof orderForInvoiceSelect }>;

export function shouldInvoiceOrder(
  order: Pick<OrderForInvoice, "orderStatus" | "paymentMethod" | "isTestOrder" | "totalArs" | "createdAt">,
  invoicingSince: Date | null,
) {
  if (!invoicingSince || order.createdAt < invoicingSince) return false;
  if (order.isTestOrder || order.totalArs <= 0) return false;
  if (order.paymentMethod === "DEFERRED") return ["PREPARING", "SHIPPED", "DELIVERED"].includes(order.orderStatus);
  return BILLABLE_STATUSES.has(order.orderStatus);
}

export async function buildInvoiceDataForOrder(order: OrderForInvoice, config: ArcaConfig) {
  // Minorista: consumidor final con el DNI del checkout. Mayorista: la condición y el CUIT del cliente, confirmados con el
  // padrón de ARCA. Con CUIT siempre manda el padrón.
  const personName = `${order.customerFirstName} ${order.customerLastName}`.trim();
  const address = [order.addressLine, order.addressNumber].filter(Boolean).join(" ");
  const wholesale = order.channel === "WHOLESALE";
  const resolved = await resolveInvoiceReceiver(config, {
    declaredCondition: wholesale ? order.customerTaxCondition : null,
    taxId: order.customerTaxId,
    name: (wholesale && order.customerBusinessName) || personName || "Consumidor final",
    address: [address, order.locality, order.province].filter(Boolean).join(", ") || null,
    requireConditionForCuit: false,
  });
  const receiver = resolved.receiver;
  const amounts = splitIvaIncluded(order.totalArs);
  return {
    source: InvoiceSource.WEB_ORDER,
    orderId: order.id,
    kind: InvoiceKind.INVOICE,
    status: InvoiceStatus.PENDING,
    environment: config.environment,
    letter: receiver.letter,
    cbteType: receiver.cbteType,
    pointOfSale: config.pointOfSale,
    docType: receiver.docType,
    docNumber: receiver.docNumber,
    receiverIvaConditionId: receiver.ivaConditionId,
    receiverName: resolved.name || "Consumidor final",
    receiverAddress: resolved.address,
    saleCondition: saleConditionFor(order.paymentMethod),
    totalArs: amounts.total,
    netArs: amounts.net,
    ivaArs: amounts.iva,
    lines: buildOrderLines(order),
  };
}

async function findOrderInvoice(client: Prisma.TransactionClient | typeof prisma, orderId: string, environment: string) {
  return client.invoice.findFirst({
    where: { orderId, kind: InvoiceKind.INVOICE, environment, status: { not: InvoiceStatus.SKIPPED } },
    orderBy: { createdAt: "desc" },
    include: { creditNotes: { where: { status: { not: InvoiceStatus.SKIPPED } }, select: { id: true } } },
  });
}

// Crea (si corresponde y no existe) la factura del pedido y pide el CAE. No tira error: el pedido sigue igual si ARCA falla.
// Con allowReissue (botón "Facturar ahora" del admin) se puede volver a facturar un pedido cuya factura se anuló.
export async function ensureOrderInvoice(orderId: string, createdBy = "system", allowReissue = false) {
  const config = await getActiveArcaConfig();
  if (!config.enabled) return null;
  try {
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: orderForInvoiceSelect });
    if (!order || !shouldInvoiceOrder(order, config.invoicingSince)) return null;

    const usable = (invoice: Awaited<ReturnType<typeof findOrderInvoice>>) =>
      invoice && (invoice.creditNotes.length === 0 || !allowReissue) ? invoice : null;

    // Ya facturado (y no anulado): no se vuelve a facturar.
    const existing = usable(await findOrderInvoice(prisma, orderId, config.environment));
    if (existing) return existing.status === InvoiceStatus.PENDING ? processInvoice(existing.id) : existing;

    const data = await buildInvoiceDataForOrder(order, config);
    const invoice = await withSaleLock(`order:${orderId}`, async (tx) => {
      const again = usable(await findOrderInvoice(tx, orderId, config.environment));
      if (again) return again;
      return tx.invoice.create({ data: { ...data, createdBy } });
    });
    return invoice.status === InvoiceStatus.PENDING ? processInvoice(invoice.id) : invoice;
  } catch (error) {
    if (error instanceof ReceiverDataError) {
      // Dato del cliente que no se arregla solo (CUIT que no existe para una A): queda a la vista en el pedido y fuera del
      // cron. Con "Facturar ahora" se vuelve a intentar después de corregirlo.
      await prisma.invoice
        .create({
          data: {
            source: InvoiceSource.WEB_ORDER,
            orderId,
            kind: InvoiceKind.INVOICE,
            status: InvoiceStatus.SKIPPED,
            environment: config.environment,
            letter: "A",
            cbteType: 1,
            pointOfSale: config.pointOfSale,
            docType: 99,
            docNumber: "0",
            receiverIvaConditionId: 5,
            receiverName: "-",
            totalArs: 0,
            netArs: 0,
            ivaArs: 0,
            lines: [],
            lastError: `No se facturó: ${error.message}`,
            createdBy,
          },
        })
        .catch(() => null);
      return null;
    }
    if (error instanceof PadronUnavailableError) console.warn("[facturacion] padrón de ARCA sin respuesta", { orderId, error: error.message });
    console.error("[facturacion] no se pudo facturar el pedido", { orderId, error });
    return null;
  }
}

// Para llamar sin esperar (después de responderle al cliente).
export function queueOrderInvoice(orderId: string, createdBy = "system") {
  void ensureOrderInvoice(orderId, createdBy);
}

// Anula una factura con una nota de crédito por el total.
export async function issueCreditNote(invoiceId: string, reason: string, createdBy: string) {
  const config = await getActiveArcaConfig();
  const invoice = await prisma.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    include: { creditNotes: { where: { status: { not: InvoiceStatus.SKIPPED } } } },
  });
  if (invoice.kind !== InvoiceKind.INVOICE || invoice.status !== InvoiceStatus.AUTHORIZED) {
    throw new Error("Sólo se puede anular una factura ya autorizada por ARCA.");
  }
  if (invoice.creditNotes.length > 0) {
    const pending = invoice.creditNotes.find((note) => note.status !== InvoiceStatus.AUTHORIZED);
    if (pending) return processInvoice(pending.id);
    throw new Error("Esta factura ya tiene nota de crédito.");
  }
  const note = await prisma.invoice.create({
    data: {
      source: invoice.source,
      orderId: invoice.orderId,
      externalRef: invoice.externalRef,
      kind: InvoiceKind.CREDIT_NOTE,
      status: InvoiceStatus.PENDING,
      environment: config.environment,
      letter: invoice.letter,
      cbteType: creditNoteTypeFor(invoice.cbteType),
      pointOfSale: invoice.pointOfSale,
      docType: invoice.docType,
      docNumber: invoice.docNumber,
      receiverIvaConditionId: invoice.receiverIvaConditionId,
      receiverName: invoice.receiverName,
      receiverAddress: invoice.receiverAddress,
      saleCondition: invoice.saleCondition,
      totalArs: invoice.totalArs,
      netArs: invoice.netArs,
      ivaArs: invoice.ivaArs,
      lines: invoice.lines as Prisma.InputJsonValue,
      creditedInvoiceId: invoice.id,
      reason: reason.slice(0, 300) || null,
      createdBy,
    },
  });
  return processInvoice(note.id);
}

// Marca o desmarca un pedido como prueba. Si su factura todavía no salió, se descarta.
export async function setOrderTestFlag(orderId: string, isTest: boolean) {
  await prisma.order.update({ where: { id: orderId }, data: { isTestOrder: isTest } });
  if (isTest) {
    await prisma.invoice.updateMany({
      where: { orderId, kind: InvoiceKind.INVOICE, status: { in: [InvoiceStatus.PENDING, InvoiceStatus.ERROR] } },
      data: { status: InvoiceStatus.SKIPPED, nextAttemptAt: null, lastError: "Pedido marcado como prueba." },
    });
  }
}

// Reintento manual desde el admin de una factura con error.
export async function retryInvoice(invoiceId: string) {
  const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
  if (invoice.status === InvoiceStatus.AUTHORIZED || invoice.status === InvoiceStatus.SKIPPED) return invoice;
  if (invoice.status === InvoiceStatus.ERROR) {
    await prisma.invoice.update({ where: { id: invoice.id }, data: { status: InvoiceStatus.PENDING, attempts: 0 } });
  }
  return processInvoice(invoice.id);
}

// Corre en el cron: pedidos facturables sin factura (por ejemplo si ARCA estaba caído) y reintentos pendientes.
export async function processPendingInvoices(limit = 20) {
  const config = await getActiveArcaConfig();
  if (!config.enabled) return { enabled: false };

  // Pedidos facturables que quedaron sin factura (por ejemplo, si el servidor se reinició justo después del pago).
  const missing = await prisma.order.findMany({
    where: {
      createdAt: { gte: config.invoicingSince ?? new Date() },
      updatedAt: { gte: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) },
      isTestOrder: false,
      totalArs: { gt: 0 },
      // Cuenta corriente factura recién al pasar a preparación.
      OR: [
        { paymentMethod: { not: "DEFERRED" }, orderStatus: { in: ["PAID", "PROOF_UPLOADED", "PREPARING", "SHIPPED", "DELIVERED"] } },
        { paymentMethod: "DEFERRED", orderStatus: { in: ["PREPARING", "SHIPPED", "DELIVERED"] } },
      ],
      invoices: { none: { kind: InvoiceKind.INVOICE, environment: config.environment } },
    },
    select: { id: true },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  for (const { id } of missing) await ensureOrderInvoice(id, "cron");

  const due = await prisma.invoice.findMany({
    where: {
      environment: config.environment,
      OR: [
        { status: InvoiceStatus.PENDING },
        { status: { in: [InvoiceStatus.ERROR, InvoiceStatus.ISSUING] }, nextAttemptAt: { lte: new Date() } },
      ],
    },
    orderBy: { createdAt: "asc" },
    take: limit,
    select: { id: true },
  });
  let authorized = 0;
  let failed = 0;
  for (const { id } of due) {
    const result = await processInvoice(id).catch(() => null);
    if (result?.status === InvoiceStatus.AUTHORIZED) authorized += 1;
    else failed += 1;
  }
  return { enabled: true, created: missing.length, processed: due.length, authorized, failed };
}

// Simulación para revisar antes de prender: arma la factura de los últimos pedidos pagos (con el padrón) sin crearla.
export async function simulateRecentOrderInvoices(limit = 15, channel?: "RETAIL" | "WHOLESALE") {
  const config = await getActiveArcaConfig();
  const orders = await prisma.order.findMany({
    where: { ...(channel ? { channel } : {}), isTestOrder: false, totalArs: { gt: 0 }, orderStatus: { in: ["PAID", "PROOF_UPLOADED", "PREPARING", "SHIPPED", "DELIVERED"] } },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { ...orderForInvoiceSelect, publicOrderNumber: true },
  });
  const results = [];
  for (const order of orders) {
    try {
      const data = await buildInvoiceDataForOrder(order, config);
      results.push({
        order: order.publicOrderNumber,
        channel: order.channel,
        status: order.orderStatus,
        paymentMethod: order.paymentMethod,
        declared: order.customerTaxCondition,
        taxId: order.customerTaxId,
        letter: data.letter,
        docType: data.docType,
        docNumber: data.docNumber,
        ivaConditionId: data.receiverIvaConditionId,
        receiverName: data.receiverName,
        receiverAddress: data.receiverAddress,
        saleCondition: data.saleCondition,
        total: data.totalArs,
        net: data.netArs,
        iva: data.ivaArs,
        lines: data.lines,
      });
    } catch (error) {
      results.push({ order: order.publicOrderNumber, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return results;
}
