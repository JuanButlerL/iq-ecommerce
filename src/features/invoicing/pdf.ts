import { InvoiceKind, type Invoice } from "@prisma/client";
import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import QRCode from "qrcode";

import { remitoToken } from "@/features/wholesale/remito";
import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { formatCuit } from "@/lib/utils/cuit";

import {
  buildQrUrl,
  cbteTypeLabel,
  DOC_TYPE_LABELS,
  formatCbteNumber,
  IVA_CONDITION_LABELS,
  IVA_CONDITIONS,
  MONOTRIBUTO_LEGEND,
  netOf,
  type InvoiceLine,
} from "./rules";

// PDF de la factura o nota de crédito, con los datos que exige ARCA: emisor, letra y código, receptor, renglones,
// totales (A con IVA discriminado, B con el IVA contenido de la Ley 27.743), CAE con vencimiento y código QR.

// Datos del emisor. Inicio de actividades e ingresos brutos: completar con la constancia de inscripción de IKIFOODS.
const ISSUER = {
  name: "IKIFOODS SRL",
  brand: "IQ Kids",
  addressLine1: "Alejandro Korn 3160, Manuel Alberti (1664)",
  addressLine2: "Pilar, Provincia de Buenos Aires",
  ivaCondition: "IVA Responsable Inscripto",
  grossIncome: "" as string,
  activityStart: "" as string,
};

const LEFT = 36;
const RIGHT = 559;
const TEXT = rgb(0.1, 0.1, 0.12);
const MUTED = rgb(0.4, 0.4, 0.45);
const LINE = rgb(0.75, 0.75, 0.78);
const HEAD_BG = rgb(0.93, 0.93, 0.95);

const money = (value: number) => `$ ${value.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function fit(value: string, font: PDFFont, size: number, maxWidth: number) {
  let text = value.replace(/[^\x20-\xFF]/g, "");
  while (text.length > 1 && font.widthOfTextAtSize(text, size) > maxWidth) text = text.slice(0, -1);
  return text;
}

function wrap(value: string, font: PDFFont, size: number, maxWidth: number) {
  const words = value.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function formatArcaDate(value: string | null) {
  if (!value) return "";
  return `${value.slice(6, 8)}/${value.slice(4, 6)}/${value.slice(0, 4)}`;
}

export function invoiceToken(invoiceId: string) {
  return remitoToken(`factura:${invoiceId}`);
}

export function invoicePdfUrl(invoiceId: string) {
  return `${env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "")}/api/facturas/${invoiceId}?token=${invoiceToken(invoiceId)}`;
}

type InvoiceForPdf = Invoice & { creditedInvoice: Invoice | null; order: { publicOrderNumber: string } | null };

export async function renderInvoicePdf(invoice: InvoiceForPdf, issuerCuit: string): Promise<Uint8Array> {
  if (!invoice.number || !invoice.cae || !invoice.cbteDate) throw new Error("El comprobante todavía no tiene CAE.");
  const label = cbteTypeLabel(invoice.cbteType);
  const isA = invoice.letter === "A";
  const total = invoice.totalArs.toNumber();
  const net = invoice.netArs.toNumber();
  const iva = invoice.ivaArs.toNumber();
  const lines = (invoice.lines as unknown as InvoiceLine[]) ?? [];

  const doc = await PDFDocument.create();
  doc.setTitle(`${label.name} ${label.letter} ${formatCbteNumber(invoice.pointOfSale, invoice.number)}`);
  doc.setAuthor(ISSUER.name);
  const page: PDFPage = doc.addPage([595.2756, 841.8898]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const text = (value: string, x: number, y: number, size = 9, font: PDFFont = regular, maxWidth = RIGHT - x, color = TEXT) => {
    page.drawText(fit(value, font, size, maxWidth), { x, y, size, font, color });
  };
  const textRight = (value: string, right: number, y: number, size = 9, font: PDFFont = regular) => {
    const fitted = fit(value, font, size, 200);
    page.drawText(fitted, { x: right - font.widthOfTextAtSize(fitted, size), y, size, font, color: TEXT });
  };
  const rule = (y: number, from = LEFT, to = RIGHT) => page.drawLine({ start: { x: from, y }, end: { x: to, y }, thickness: 0.8, color: LINE });

  // Sin validez fiscal en el ambiente de prueba.
  if (invoice.environment !== "produccion") {
    page.drawText("HOMOLOGACIÓN - SIN VALIDEZ FISCAL", { x: 80, y: 380, size: 34, font: bold, color: rgb(0.85, 0.2, 0.2), opacity: 0.18, rotate: degrees(35) });
  }

  // Encabezado: emisor a la izquierda, letra al centro, comprobante a la derecha.
  page.drawRectangle({ x: LEFT, y: 690, width: RIGHT - LEFT, height: 120, borderColor: LINE, borderWidth: 0.8 });
  page.drawLine({ start: { x: 297.6, y: 690 }, end: { x: 297.6, y: 760 }, thickness: 0.8, color: LINE });
  page.drawRectangle({ x: 275, y: 760, width: 45, height: 50, borderColor: LINE, borderWidth: 0.8, color: rgb(1, 1, 1) });
  textRight(label.letter, 307 + bold.widthOfTextAtSize(label.letter, 30) / 2, 775, 30, bold);
  textRight(`COD. ${String(invoice.cbteType).padStart(2, "0")}`, 315, 764, 7, bold);

  text(ISSUER.name, LEFT + 12, 785, 16, bold, 230);
  text(ISSUER.brand, LEFT + 12, 770, 9, regular, 230, MUTED);
  text(`Domicilio: ${ISSUER.addressLine1}`, LEFT + 12, 748, 8, regular, 240);
  text(ISSUER.addressLine2, LEFT + 12, 737, 8, regular, 240);
  text(`Condición frente al IVA: ${ISSUER.ivaCondition}`, LEFT + 12, 722, 8, regular, 240);

  text(label.name, 335, 790, 15, bold);
  text(`Punto de venta: ${String(invoice.pointOfSale).padStart(5, "0")}   Comp. Nro: ${String(invoice.number).padStart(8, "0")}`, 335, 770, 9, bold);
  text(`Fecha de emisión: ${formatArcaDate(invoice.cbteDate)}`, 335, 750, 9);
  text(`CUIT: ${formatCuit(issuerCuit)}`, 335, 736, 9);
  if (ISSUER.grossIncome) text(`Ingresos Brutos: ${ISSUER.grossIncome}`, 335, 722, 9);
  if (ISSUER.activityStart) text(`Inicio de actividades: ${ISSUER.activityStart}`, 335, 708, 9);

  // Receptor
  page.drawRectangle({ x: LEFT, y: 615, width: RIGHT - LEFT, height: 68, borderColor: LINE, borderWidth: 0.8 });
  const docLabel = DOC_TYPE_LABELS[invoice.docType] ?? "Documento";
  const docValue = invoice.docType === 80 ? formatCuit(invoice.docNumber) : invoice.docType === 99 ? "-" : invoice.docNumber;
  text(`${docLabel}: ${docValue}`, LEFT + 12, 665, 9, bold, 220);
  text(`Apellido y nombre / Razón social: ${invoice.receiverName}`, 270, 665, 9, regular, RIGHT - 282);
  text(`Condición frente al IVA: ${IVA_CONDITION_LABELS[invoice.receiverIvaConditionId] ?? invoice.receiverIvaConditionId}`, LEFT + 12, 647, 9, regular, 220);
  text(`Domicilio: ${invoice.receiverAddress ?? "-"}`, 270, 647, 9, regular, RIGHT - 282);
  text("Condición de venta: Contado", LEFT + 12, 629, 9, regular, 220);
  const reference = invoice.order ? `Pedido web ${invoice.order.publicOrderNumber}` : invoice.externalRef ? `Referencia ${invoice.externalRef}` : "";
  if (reference) text(reference, 270, 629, 9, regular, RIGHT - 282);

  let y = 600;
  if (invoice.kind === InvoiceKind.CREDIT_NOTE && invoice.creditedInvoice?.number) {
    const credited = cbteTypeLabel(invoice.creditedInvoice.cbteType);
    text(
      `Anula ${credited.name.toLowerCase()} ${credited.letter} ${formatCbteNumber(invoice.creditedInvoice.pointOfSale, invoice.creditedInvoice.number)} del ${formatArcaDate(invoice.creditedInvoice.cbteDate)}${invoice.reason ? `. Motivo: ${invoice.reason}` : ""}`,
      LEFT,
      y,
      9,
      bold,
    );
    y -= 18;
  }

  // Renglones. En la A los precios van sin IVA; en la B con IVA incluido.
  const cols = { description: LEFT + 6, quantity: 360, unit: 465, total: RIGHT - 6 };
  page.drawRectangle({ x: LEFT, y: y - 6, width: RIGHT - LEFT, height: 20, color: HEAD_BG });
  text("Producto / Servicio", cols.description, y, 9, bold);
  textRight("Cant.", cols.quantity, y, 9, bold);
  textRight(isA ? "Precio unit. s/IVA" : "Precio unit.", cols.unit, y, 9, bold);
  textRight(isA ? "Subtotal s/IVA" : "Subtotal", cols.total, y, 9, bold);
  y -= 22;
  for (const line of lines.slice(0, 26)) {
    const unit = isA ? netOf(line.unitPriceArs) : line.unitPriceArs;
    const lineTotal = isA ? netOf(line.totalArs) : line.totalArs;
    text(line.description, cols.description, y, 9, regular, cols.quantity - cols.description - 40);
    textRight(String(line.quantity), cols.quantity, y, 9);
    textRight(money(unit), cols.unit, y, 9);
    textRight(money(lineTotal), cols.total, y, 9);
    y -= 15;
  }
  rule(y + 6);

  // Totales
  y -= 14;
  const totalsLabelX = 380;
  if (isA) {
    text("Importe neto gravado:", totalsLabelX, y, 9);
    textRight(money(net), cols.total, y, 9);
    y -= 15;
    text("IVA 21%:", totalsLabelX, y, 9);
    textRight(money(iva), cols.total, y, 9);
    y -= 15;
  }
  text("Importe total:", totalsLabelX, y, 11, bold);
  textRight(money(total), cols.total, y, 11, bold);
  y -= 24;

  if (!isA) {
    text("Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)", LEFT, y, 8, bold);
    y -= 12;
    text(`IVA contenido: ${money(iva)}`, LEFT, y, 8);
    y -= 16;
  }
  if (invoice.receiverIvaConditionId === IVA_CONDITIONS.MONOTRIBUTO) {
    for (const legendLine of wrap(MONOTRIBUTO_LEGEND, regular, 8, RIGHT - LEFT)) {
      text(legendLine, LEFT, y, 8);
      y -= 11;
    }
  }

  // Pie: QR, CAE y vencimiento.
  const qrUrl = buildQrUrl({
    cbteDate: invoice.cbteDate,
    cuit: issuerCuit,
    pointOfSale: invoice.pointOfSale,
    cbteType: invoice.cbteType,
    number: invoice.number,
    total,
    docType: invoice.docType,
    docNumber: invoice.docNumber,
    cae: invoice.cae,
  });
  const qrPng = await QRCode.toBuffer(qrUrl, { type: "png", margin: 1, width: 300, errorCorrectionLevel: "M" });
  const qrImage = await doc.embedPng(qrPng);
  page.drawImage(qrImage, { x: LEFT, y: 40, width: 95, height: 95 });
  rule(145);
  text("Comprobante autorizado por ARCA", 145, 115, 10, bold);
  text(`CAE Nº: ${invoice.cae}`, 145, 98, 10);
  const caeExpiry = invoice.caeExpiresAt ? invoice.caeExpiresAt.toISOString().slice(0, 10).split("-").reverse().join("/") : "";
  text(`Fecha de vto. de CAE: ${caeExpiry}`, 145, 82, 10);
  text("Esta factura se puede verificar escaneando el código QR.", 145, 60, 8, regular, RIGHT - 145, MUTED);

  return doc.save();
}

export async function buildInvoicePdf(invoiceId: string, issuerCuit: string) {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: { creditedInvoice: true, order: { select: { publicOrderNumber: true } } },
  });
  if (!invoice || !invoice.cae || !invoice.number) return null;
  const label = cbteTypeLabel(invoice.cbteType);
  const kind = label.name === "FACTURA" ? "factura" : "nota-credito";
  return {
    pdf: await renderInvoicePdf(invoice, issuerCuit),
    fileName: `${kind}-${label.letter}-${formatCbteNumber(invoice.pointOfSale, invoice.number)}.pdf`,
  };
}
