import { InvoiceKind, InvoiceSource, InvoiceStatus, type Invoice } from "@prisma/client";
import { z } from "zod";

import { remitoToken, isValidRemitoToken } from "@/features/wholesale/remito";
import { prisma } from "@/lib/db/prisma";

import { getActiveArcaConfig, getArcaConfig, type ActiveArcaConfig } from "./arca/config";
import { PadronUnavailableError } from "./arca/padron";
import { issueCreditNote, processInvoice, withSaleLock } from "./invoice-service";
import { resolveInvoiceReceiver } from "./receiver";
import { invoicePdfUrl } from "./pdf";
import { DOC_TYPE_LABELS, formatCbteNumber, IVA_CONDITION_LABELS, saleConditionFor, SALE_CONDITION_LABELS, splitIvaIncluded, type InvoiceLine } from "./rules";

// Facturas pedidas desde afuera de la web: el script de ventas de Mercado Libre y los botones de la AppSheet (etapa 2).
// La venta se identifica con su id de movimiento de la app (externalRef): pedir dos veces la misma devuelve la misma factura.

export function invoiceApiKey() {
  return remitoToken("invoice-api");
}

export function isValidInvoiceApiKey(value: string | null) {
  return isValidRemitoToken("invoice-api", value);
}

const lineSchema = z.object({
  description: z.string().trim().min(1).max(200),
  quantity: z.coerce.number().positive().max(100000),
  // Precio unitario con IVA incluido, como se vende.
  unitPriceArs: z.coerce.number().min(0),
});

const issueSchema = z.object({
  action: z.literal("issue"),
  source: z.enum(["MERCADO_LIBRE", "APPSHEET"]),
  externalRef: z.string().trim().min(1).max(120),
  receiver: z.object({
    name: z.string().trim().max(200).optional().default(""),
    taxId: z.union([z.string(), z.number()]).optional().nullable().transform((value) => (value == null ? "" : String(value))),
    taxCondition: z.enum(["RESPONSABLE_INSCRIPTO", "MONOTRIBUTO", "MONOTRIBUTO_SOCIAL", "EXENTO", "CONSUMIDOR_FINAL"]).optional().nullable(),
    address: z.string().trim().max(300).optional().nullable(),
  }),
  paymentMethod: z.enum(Object.keys(SALE_CONDITION_LABELS) as [string, ...string[]]).optional().nullable(),
  lines: z.array(lineSchema).min(1).max(60),
  // Si viene, tiene que coincidir con la suma de los renglones (evita facturar un monto que no es).
  totalArs: z.coerce.number().optional().nullable(),
  createdBy: z.string().trim().max(80).optional(),
});

const creditNoteSchema = z.object({
  action: z.literal("credit-note"),
  source: z.enum(["MERCADO_LIBRE", "APPSHEET"]),
  externalRef: z.string().trim().min(1).max(120),
  reason: z.string().trim().min(3).max(300),
  createdBy: z.string().trim().max(80).optional(),
});

const statusSchema = z.object({
  action: z.literal("status"),
  source: z.enum(["MERCADO_LIBRE", "APPSHEET"]),
  externalRef: z.string().trim().min(1).max(120),
});

// Simulación: arma la factura igual que "issue" (padrón incluido) y la devuelve sin crearla ni pedir CAE.
const previewSchema = issueSchema.extend({ action: z.literal("preview") });

const requestSchema = z.discriminatedUnion("action", [issueSchema, previewSchema, creditNoteSchema, statusSchema]);

const round2 = (value: number) => Math.round(value * 100) / 100;

function describe(invoice: Invoice | null) {
  if (!invoice) return { ok: true as const, status: "NONE" as const };
  const authorized = invoice.status === InvoiceStatus.AUTHORIZED;
  return {
    ok: true as const,
    id: invoice.id,
    kind: invoice.kind,
    status: invoice.status,
    letter: invoice.letter,
    cbteType: invoice.cbteType,
    numero: invoice.number ? formatCbteNumber(invoice.pointOfSale, invoice.number) : null,
    cae: invoice.cae,
    totalArs: invoice.totalArs.toNumber(),
    environment: invoice.environment,
    pdfUrl: authorized ? invoicePdfUrl(invoice.id) : null,
    error: invoice.lastError,
  };
}

async function findInvoice(source: InvoiceSource, externalRef: string, kind: InvoiceKind) {
  const config = getArcaConfig();
  return prisma.invoice.findFirst({
    where: { source, externalRef, kind, environment: config.environment, status: { not: InvoiceStatus.SKIPPED } },
    orderBy: { createdAt: "desc" },
  });
}

// Lo consultan los scripts antes de facturar: si está apagada no hacen nada, y "since" es desde cuándo facturar.
export async function getExternalInvoicingStatus() {
  const config = await getActiveArcaConfig();
  return { ok: true as const, enabled: config.enabled, since: config.invoicingSince?.toISOString() ?? null, environment: config.environment };
}

export async function handleExternalInvoiceRequest(payload: unknown) {
  const config = await getActiveArcaConfig();
  const parsed = requestSchema.safeParse(payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false as const, error: issue ? `${issue.path.join(".")}: ${issue.message}` : "Datos inválidos" };
  }
  const input = parsed.data;
  const source = input.source as InvoiceSource;
  if (input.action === "preview") return previewExternalInvoice(config, input);
  if (!config.enabled) return { ok: false as const, error: "La facturación automática todavía no está prendida (Admin > Facturación)." };

  if (input.action === "status") {
    const note = await findInvoice(source, input.externalRef, InvoiceKind.CREDIT_NOTE);
    const invoice = await findInvoice(source, input.externalRef, InvoiceKind.INVOICE);
    return { ...describe(invoice), creditNote: note ? describe(note) : null };
  }

  if (input.action === "credit-note") {
    const invoice = await findInvoice(source, input.externalRef, InvoiceKind.INVOICE);
    if (!invoice) return { ok: false as const, error: "Esa venta no tiene factura." };
    try {
      return describe(await issueCreditNote(invoice.id, input.reason, input.createdBy ?? source.toLowerCase()));
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : "No se pudo emitir la nota de crédito." };
    }
  }

  // Factura: si ya existe (y no se anuló), se devuelve la misma; si quedó pendiente, se reintenta.
  const existing = await findInvoice(source, input.externalRef, InvoiceKind.INVOICE);
  if (existing) {
    const note = await findInvoice(source, input.externalRef, InvoiceKind.CREDIT_NOTE);
    if (!note) {
      if (existing.status === InvoiceStatus.PENDING || existing.status === InvoiceStatus.ERROR) {
        if (existing.status === InvoiceStatus.ERROR) {
          await prisma.invoice.update({ where: { id: existing.id }, data: { status: InvoiceStatus.PENDING, attempts: 0 } });
        }
        return describe(await processInvoice(existing.id));
      }
      return describe(existing);
    }
  }

  const prepared = await prepareExternalInvoice(config, input);
  if (!prepared.ok) return prepared;
  const { lines, resolved } = prepared;
  const receiver = resolved.receiver;
  const amounts = prepared.amounts;
  const invoice = await withSaleLock(`${source}:${input.externalRef}`, async (tx) => {
    // Dos pedidos casi juntos de la misma venta: el segundo encuentra la factura del primero.
    const again = await tx.invoice.findFirst({
      where: { source, externalRef: input.externalRef, kind: InvoiceKind.INVOICE, environment: config.environment, status: { not: InvoiceStatus.SKIPPED } },
      orderBy: { createdAt: "desc" },
    });
    if (again && !existing) return again;
    if (again && existing && again.id !== existing.id) return again;
    return tx.invoice.create({
      data: {
        source,
        externalRef: input.externalRef,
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
        receiverAddress: resolved.address || null,
        saleCondition: saleConditionFor(input.paymentMethod),
        totalArs: amounts.total,
        netArs: amounts.net,
        ivaArs: amounts.iva,
        lines,
        createdBy: input.createdBy ?? source.toLowerCase(),
      },
    });
  });
  if (invoice.status !== InvoiceStatus.PENDING) return describe(invoice);
  return describe(await processInvoice(invoice.id));
}

type IssueInput = z.infer<typeof issueSchema> | z.infer<typeof previewSchema>;

// Renglones, total y receptor de una venta de la app o de Mercado Libre. Lo usan la factura y la simulación.
async function prepareExternalInvoice(config: ActiveArcaConfig, input: IssueInput) {
  const lines: InvoiceLine[] = input.lines.map((line) => ({
    description: line.description,
    quantity: line.quantity,
    unitPriceArs: round2(line.unitPriceArs),
    totalArs: round2(line.unitPriceArs * line.quantity),
  }));
  const total = round2(lines.reduce((sum, line) => sum + line.totalArs, 0));
  if (input.totalArs != null && Math.abs(input.totalArs - total) > 0.05) {
    return { ok: false as const, error: `El total (${input.totalArs}) no coincide con la suma de los renglones (${total}).` };
  }
  // ARCA no autoriza por web service comprobantes A o B sin IVA (ventas bonificadas al 100%): esas siguen a mano.
  if (total < 1.21) return { ok: false as const, error: "ARCA no acepta facturas en $0 por web service: hacela a mano en Factura en Línea." };

  try {
    // Con CUIT manda el padrón de ARCA; si no contesta y no vino la condición, no se adivina: se reintenta después.
    const resolved = await resolveInvoiceReceiver(config, {
      declaredCondition: input.receiver.taxCondition ?? null,
      taxId: input.receiver.taxId,
      name: input.receiver.name || "Consumidor final",
      address: input.receiver.address || null,
      requireConditionForCuit: true,
    });
    return { ok: true as const, lines, resolved, amounts: splitIvaIncluded(total) };
  } catch (error) {
    if (error instanceof PadronUnavailableError) {
      return { ok: false as const, retry: true, error: "El padrón de ARCA no contestó para saber la condición del CUIT; se reintenta en un rato." };
    }
    return { ok: false as const, error: error instanceof Error ? error.message : "Datos fiscales inválidos." };
  }
}

async function previewExternalInvoice(config: ActiveArcaConfig, input: IssueInput) {
  const prepared = await prepareExternalInvoice(config, input);
  if (!prepared.ok) return { ...prepared, preview: true };
  const { receiver } = prepared.resolved;
  return {
    ok: true as const,
    preview: true,
    letter: receiver.letter,
    cbteType: receiver.cbteType,
    docType: DOC_TYPE_LABELS[receiver.docType] ?? String(receiver.docType),
    docNumber: receiver.docNumber,
    ivaCondition: IVA_CONDITION_LABELS[receiver.ivaConditionId] ?? String(receiver.ivaConditionId),
    conditionSource: prepared.resolved.conditionSource,
    receiverName: prepared.resolved.name,
    receiverAddress: prepared.resolved.address,
    saleCondition: saleConditionFor(input.paymentMethod),
    ...prepared.amounts,
    lines: prepared.lines,
  };
}
