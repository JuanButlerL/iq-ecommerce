import { InvoiceKind, type Invoice } from "@prisma/client";
import { readFile } from "node:fs/promises";
import path from "node:path";

import fontkit from "@pdf-lib/fontkit";
import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import QRCode from "qrcode";

import { remitoToken } from "@/features/wholesale/remito";
import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { formatCuit } from "@/lib/utils/cuit";

import { amountInWords } from "./amount-words";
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

// PDF de la factura o nota de crédito con la marca IQ Kids y todo lo que exige ARCA: emisor, letra y código,
// receptor, renglones, totales (A con IVA discriminado, B con el IVA contenido de la Ley 27.743), CAE con
// vencimiento y código QR. Si los renglones no entran en una hoja, sigue en otra con el mismo encabezado.

// Datos del emisor.
const ISSUER = {
  name: "IKIFOODS SRL",
  brand: "IQ Kids",
  website: "iqkids.com.ar",
  // Domicilio comercial y fecha de inicio como figuran en las facturas que emite IKIFOODS en ARCA.
  addressLine1: "Alejandro Korn 3160, Bº Azzurra Tortugas L1060",
  addressLine2: "Manuel Alberti, Buenos Aires",
  ivaCondition: "IVA Responsable Inscripto",
  // El contador confirmó que el número de Ingresos Brutos es el mismo CUIT.
  grossIncome: "30-71893830-5",
  activityStart: "01/07/2025",
};

const PAGE: [number, number] = [595.2756, 841.8898];
const LEFT = 36;
const RIGHT = 559;
const MID = (LEFT + RIGHT) / 2;
const hex = (value: string) => rgb(parseInt(value.slice(1, 3), 16) / 255, parseInt(value.slice(3, 5), 16) / 255, parseInt(value.slice(5, 7), 16) / 255);
const INK = hex("#2c2241");
const PINK = hex("#F48991");
const PINK_DARK = hex("#E0656F");
const PINK_SOFT = hex("#FEF1F2");
const YELLOW = hex("#FFD35C");
const YELLOW_SOFT = hex("#FFF6DB");
const CYAN = hex("#7BD8F7");
const MUTED = hex("#6E6880");
const LINE = hex("#E4E1EA");
const ZEBRA = hex("#F8F7FA");
const WHITE = rgb(1, 1, 1);

const ROW_HEIGHT = 20;
const FOOTER_TOP = 150;
const TOTALS_HEIGHT = 175;

const money = (value: number) =>
  `${value < 0 ? "-" : ""}$ ${Math.abs(value).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function clean(value: string, font: PDFFont) {
  // Saca lo que la fuente no puede dibujar (emojis y otros símbolos).
  const chars = new Set(font.getCharacterSet());
  return Array.from(value)
    .filter((char) => char === " " || chars.has(char.codePointAt(0) ?? 0))
    .join("")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function fit(value: string, font: PDFFont, size: number, maxWidth: number) {
  let text = clean(value, font);
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  while (text.length > 1 && font.widthOfTextAtSize(`${text}…`, size) > maxWidth) text = text.slice(0, -1);
  return `${text.trimEnd()}…`;
}

function wrap(value: string, font: PDFFont, size: number, maxWidth: number, maxLines = 99) {
  const words = clean(value, font).split(/\s+/).filter(Boolean);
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
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = fit(`${kept[maxLines - 1]} ${lines.slice(maxLines).join(" ")}`, font, size, maxWidth);
    return kept;
  }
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

type Fonts = { regular: PDFFont; semibold: PDFFont; bold: PDFFont };

async function loadFonts(doc: PDFDocument): Promise<Fonts> {
  // Nunito (la tipografía de la web). Si los archivos no están, Helvetica para no dejar de emitir el PDF.
  try {
    doc.registerFontkit(fontkit);
    const dir = path.join(process.cwd(), "public", "fonts", "nunito");
    const [regular, semibold, bold] = await Promise.all(
      ["Nunito_400Regular.ttf", "Nunito_600SemiBold.ttf", "Nunito_800ExtraBold.ttf"].map(async (file) =>
        doc.embedFont(await readFile(path.join(dir, file)), { subset: true }),
      ),
    );
    return { regular, semibold, bold };
  } catch {
    const regular = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    return { regular, semibold: bold, bold };
  }
}

async function loadLogo(doc: PDFDocument) {
  try {
    return await doc.embedPng(await readFile(path.join(process.cwd(), "public", "brand", "iq-kids-logo-email.png")));
  } catch {
    return null;
  }
}

export async function renderInvoicePdf(invoice: InvoiceForPdf, issuerCuit: string): Promise<Uint8Array> {
  if (!invoice.number || !invoice.cae || !invoice.cbteDate) throw new Error("El comprobante todavía no tiene CAE.");
  const label = cbteTypeLabel(invoice.cbteType);
  const isA = invoice.letter === "A";
  const isCreditNote = invoice.kind === InvoiceKind.CREDIT_NOTE;
  const total = invoice.totalArs.toNumber();
  const net = invoice.netArs.toNumber();
  const iva = invoice.ivaArs.toNumber();
  const lines = (invoice.lines as unknown as InvoiceLine[]) ?? [];
  const title = isCreditNote ? "NOTA DE CRÉDITO" : "FACTURA";
  const fullNumber = formatCbteNumber(invoice.pointOfSale, invoice.number);

  const doc = await PDFDocument.create();
  doc.setTitle(`${isCreditNote ? "Nota de crédito" : "Factura"} ${label.letter} ${fullNumber} - ${ISSUER.name}`);
  doc.setAuthor(ISSUER.name);
  doc.setCreator(`${ISSUER.brand} · ${ISSUER.website}`);
  const { regular, semibold, bold } = await loadFonts(doc);
  const logo = await loadLogo(doc);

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
  const qrImage = await doc.embedPng(await QRCode.toBuffer(qrUrl, { type: "png", margin: 0, width: 360, errorCorrectionLevel: "M", color: { dark: "#2c2241", light: "#ffffff" } }));
  const caeExpiry = invoice.caeExpiresAt ? invoice.caeExpiresAt.toISOString().slice(0, 10).split("-").reverse().join("/") : "";
  const reference = invoice.order ? `Pedido web ${invoice.order.publicOrderNumber}` : invoice.externalRef ? invoice.externalRef : "";

  const pages: PDFPage[] = [];

  const drawPage = () => {
    const page = doc.addPage(PAGE);
    pages.push(page);
    const text = (value: string, x: number, y: number, size: number, font: PDFFont = regular, color = INK, maxWidth = RIGHT - x) =>
      page.drawText(fit(value, font, size, maxWidth), { x, y, size, font, color });
    const textRight = (value: string, right: number, y: number, size: number, font: PDFFont = regular, color = INK, maxWidth = 260) => {
      const fitted = fit(value, font, size, maxWidth);
      page.drawText(fitted, { x: right - font.widthOfTextAtSize(fitted, size), y, size, font, color });
    };
    const spaced = (value: string, x: number, y: number, size: number, color = PINK_DARK, font: PDFFont = bold) => {
      // Rótulo en mayúsculas con letras separadas.
      let cursor = x;
      for (const char of value) {
        page.drawText(char, { x: cursor, y, size, font, color });
        cursor += font.widthOfTextAtSize(char, size) + size * 0.12;
      }
    };

    // Franja de colores de la marca arriba.
    page.drawRectangle({ x: 0, y: PAGE[1] - 7, width: PAGE[0], height: 7, color: PINK });
    page.drawRectangle({ x: PAGE[0] / 3, y: PAGE[1] - 7, width: PAGE[0] / 3, height: 7, color: YELLOW });
    page.drawRectangle({ x: (PAGE[0] / 3) * 2, y: PAGE[1] - 7, width: PAGE[0] / 3, height: 7, color: CYAN });

    // Sin validez fiscal en el ambiente de prueba.
    if (invoice.environment !== "produccion") {
      page.drawText("HOMOLOGACIÓN · SIN VALIDEZ FISCAL", { x: 95, y: 300, size: 30, font: bold, color: PINK_DARK, opacity: 0.12, rotate: degrees(35) });
    }

    // Emisor (izquierda).
    const top = 800;
    let issuerX = LEFT;
    if (logo) {
      const height = 58;
      const width = (logo.width / logo.height) * height;
      page.drawImage(logo, { x: LEFT, y: top - height + 14, width, height });
      issuerX = LEFT + width + 14;
    }
    text(ISSUER.name, issuerX, top - 6, 15, bold, INK, MID - 40 - issuerX);
    text(`${ISSUER.brand} · ${ISSUER.website}`, issuerX, top - 21, 8.5, semibold, PINK_DARK, MID - 40 - issuerX);
    const issuerLines = [
      ISSUER.addressLine1,
      ISSUER.addressLine2,
      ISSUER.ivaCondition,
      `CUIT ${formatCuit(issuerCuit)}`,
      ISSUER.grossIncome ? `Ingresos Brutos ${ISSUER.grossIncome}` : "",
      ISSUER.activityStart ? `Inicio de actividades ${ISSUER.activityStart}` : "",
    ].filter(Boolean);
    let issuerY = top - 62;
    for (const lineText of issuerLines) {
      text(lineText, LEFT, issuerY, 8, regular, MUTED, MID - 36 - LEFT);
      issuerY -= 11;
    }

    // Letra en el centro, con su código.
    const boxSize = 50;
    page.drawLine({ start: { x: MID, y: top - boxSize - 2 }, end: { x: MID, y: 680 }, thickness: 0.8, color: LINE });
    page.drawRectangle({ x: MID - boxSize / 2, y: top - boxSize + 12, width: boxSize, height: boxSize, color: INK });
    page.drawText(label.letter, { x: MID - bold.widthOfTextAtSize(label.letter, 32) / 2, y: top - 22, size: 32, font: bold, color: WHITE });
    const code = `COD. ${String(invoice.cbteType).padStart(2, "0")}`;
    page.drawText(code, { x: MID - bold.widthOfTextAtSize(code, 6.5) / 2, y: top - 33, size: 6.5, font: bold, color: WHITE });

    // Comprobante (derecha).
    const rightX = MID + 40;
    textRight("ORIGINAL", RIGHT, top + 2, 7, bold, MUTED);
    text(title, rightX, top - 14, isCreditNote ? 17 : 22, bold, INK);
    text(`Nº ${fullNumber}`, rightX, top - 34, 13, bold, PINK_DARK);
    const meta: Array<[string, string]> = [
      ["Fecha de emisión", formatArcaDate(invoice.cbteDate)],
      ["Punto de venta", String(invoice.pointOfSale).padStart(5, "0")],
      ["Condición de venta", invoice.saleCondition || "Otros medios de pago electrónico"],
      ...(reference ? ([["Referencia", reference]] as Array<[string, string]>) : []),
    ];
    let metaY = top - 58;
    for (const [key, value] of meta) {
      text(key, rightX, metaY, 8, regular, MUTED);
      textRight(value, RIGHT, metaY, 8.5, semibold, INK, RIGHT - rightX - 80);
      metaY -= 13;
    }

    // Cliente.
    const cardTop = 668;
    const cardHeight = 76;
    page.drawRectangle({ x: LEFT, y: cardTop - cardHeight, width: RIGHT - LEFT, height: cardHeight, color: PINK_SOFT });
    page.drawRectangle({ x: LEFT, y: cardTop - cardHeight, width: 4, height: cardHeight, color: PINK });
    spaced(isCreditNote ? "CLIENTE" : "FACTURADO A", LEFT + 16, cardTop - 16, 7);
    // El nombre se achica hasta 9,5 pt antes de cortarse.
    const receiverName = invoice.receiverName || "Consumidor final";
    const nameWidth = MID - LEFT - 30;
    let nameSize = 12.5;
    while (nameSize > 9.5 && bold.widthOfTextAtSize(clean(receiverName, bold), nameSize) > nameWidth) nameSize -= 0.5;
    text(receiverName, LEFT + 16, cardTop - 33, nameSize, bold, INK, nameWidth);
    const docLabel = DOC_TYPE_LABELS[invoice.docType] ?? "Documento";
    const docValue = invoice.docType === 80 ? formatCuit(invoice.docNumber) : invoice.docType === 99 ? "Sin identificar" : invoice.docNumber;
    text(`${docLabel}  `, LEFT + 16, cardTop - 50, 8, regular, MUTED);
    text(docValue, LEFT + 16 + regular.widthOfTextAtSize(`${docLabel}  `, 8), cardTop - 50, 8.5, semibold);
    const ivaLabel = IVA_CONDITION_LABELS[invoice.receiverIvaConditionId] ?? String(invoice.receiverIvaConditionId);
    text("Condición frente al IVA  ", LEFT + 16, cardTop - 63, 8, regular, MUTED);
    text(ivaLabel, LEFT + 16 + regular.widthOfTextAtSize("Condición frente al IVA  ", 8), cardTop - 63, 8.5, semibold);
    const addressX = MID + 10;
    spaced("DOMICILIO", addressX, cardTop - 16, 7);
    const addressLines = wrap(invoice.receiverAddress || "-", regular, 8.5, RIGHT - addressX - 14, 3);
    let addressY = cardTop - 32;
    for (const lineText of addressLines) {
      text(lineText, addressX, addressY, 8.5, regular, INK);
      addressY -= 12;
    }

    // Pie: QR, CAE y agradecimiento.
    page.drawLine({ start: { x: LEFT, y: FOOTER_TOP }, end: { x: RIGHT, y: FOOTER_TOP }, thickness: 0.8, color: LINE });
    const qrSize = 84;
    page.drawImage(qrImage, { x: LEFT, y: FOOTER_TOP - 14 - qrSize, width: qrSize, height: qrSize });
    const caeX = LEFT + qrSize + 16;
    text("Comprobante autorizado por ARCA", caeX, FOOTER_TOP - 28, 10, bold);
    text("CAE", caeX, FOOTER_TOP - 46, 8, regular, MUTED);
    text(invoice.cae!, caeX + 76, FOOTER_TOP - 46, 9, semibold);
    text("Vencimiento CAE", caeX, FOOTER_TOP - 60, 8, regular, MUTED);
    text(caeExpiry, caeX + 76, FOOTER_TOP - 60, 9, semibold);
    text("Escaneá el código QR para verificar este comprobante en ARCA.", caeX, FOOTER_TOP - 80, 7.5, regular, MUTED, 250);
    textRight("¡Gracias por elegir IQ Kids!", RIGHT, FOOTER_TOP - 28, 12, bold, PINK_DARK);
    textRight(ISSUER.website, RIGHT, FOOTER_TOP - 44, 8.5, semibold, MUTED);
    page.drawRectangle({ x: 0, y: 0, width: PAGE[0], height: 5, color: PINK });

    return { page, text, textRight, spaced };
  };

  // Columnas de la tabla. En la A los importes van sin IVA y con columna de alícuota; en la B con IVA incluido.
  const col = isA
    ? { description: LEFT + 12, quantity: 330, unit: 418, rate: 470, total: RIGHT - 12 }
    : { description: LEFT + 12, quantity: 360, unit: 448, rate: 0, total: RIGHT - 12 };

  let current = drawPage();
  let y = 578;

  if (isCreditNote && invoice.creditedInvoice?.number) {
    const credited = cbteTypeLabel(invoice.creditedInvoice.cbteType);
    const noteText = `Anula ${credited.name === "FACTURA" ? "la factura" : "el comprobante"} ${credited.letter} ${formatCbteNumber(invoice.creditedInvoice.pointOfSale, invoice.creditedInvoice.number)} del ${formatArcaDate(invoice.creditedInvoice.cbteDate)}${invoice.reason ? `. Motivo: ${invoice.reason}` : ""}`;
    current.page.drawRectangle({ x: LEFT, y: y - 8, width: RIGHT - LEFT, height: 24, color: YELLOW_SOFT });
    current.page.drawRectangle({ x: LEFT, y: y - 8, width: 4, height: 24, color: YELLOW });
    current.text(noteText, LEFT + 14, y, 8.5, semibold, INK, RIGHT - LEFT - 28);
    y -= 34;
  }

  const drawTableHeader = () => {
    current.page.drawRectangle({ x: LEFT, y: y - 7, width: RIGHT - LEFT, height: 22, color: INK });
    current.text("DESCRIPCIÓN", col.description, y, 7.5, bold, WHITE);
    current.textRight("CANT.", col.quantity, y, 7.5, bold, WHITE);
    current.textRight(isA ? "P. UNIT. S/IVA" : "P. UNITARIO", col.unit, y, 7.5, bold, WHITE);
    if (isA) current.textRight("IVA", col.rate, y, 7.5, bold, WHITE);
    current.textRight(isA ? "SUBTOTAL S/IVA" : "SUBTOTAL", col.total, y, 7.5, bold, WHITE);
    y -= 22;
  };

  drawTableHeader();
  lines.forEach((line, index) => {
    if (y - ROW_HEIGHT < FOOTER_TOP + 20) {
      current.textRight("Continúa en la hoja siguiente", RIGHT, y - 4, 7.5, regular, MUTED);
      current = drawPage();
      y = 578;
      drawTableHeader();
    }
    if (index % 2 === 1) current.page.drawRectangle({ x: LEFT, y: y - 7, width: RIGHT - LEFT, height: ROW_HEIGHT, color: ZEBRA });
    const unit = isA ? netOf(line.unitPriceArs) : line.unitPriceArs;
    const lineTotal = isA ? netOf(line.totalArs) : line.totalArs;
    current.text(line.description, col.description, y, 8.5, regular, INK, col.quantity - col.description - 50);
    current.textRight(String(line.quantity), col.quantity, y, 8.5);
    current.textRight(money(unit), col.unit, y, 8.5);
    if (isA) current.textRight("21%", col.rate, y, 8.5, regular, MUTED);
    current.textRight(money(lineTotal), col.total, y, 8.5, semibold);
    y -= ROW_HEIGHT;
  });
  current.page.drawLine({ start: { x: LEFT, y: y + ROW_HEIGHT - 7 }, end: { x: RIGHT, y: y + ROW_HEIGHT - 7 }, thickness: 0.8, color: LINE });

  // Totales y leyendas: si no entran debajo de la tabla, van en una hoja nueva.
  if (y - TOTALS_HEIGHT < FOOTER_TOP) {
    current = drawPage();
    y = 578;
  }
  y -= 14;
  const totalsX = 345;
  const totalsTop = y;
  const totalRows: Array<[string, string]> = isA
    ? [
        ["Importe neto gravado", money(net)],
        ["IVA 21%", money(iva)],
      ]
    : [["Subtotal", money(total)]];
  for (const [key, value] of totalRows) {
    current.text(key, totalsX + 12, y, 9, regular, MUTED);
    current.textRight(value, RIGHT - 12, y, 9, semibold);
    y -= 16;
  }
  y -= 10;
  current.page.drawRectangle({ x: totalsX, y: y - 12, width: RIGHT - totalsX, height: 30, color: PINK });
  current.text(isCreditNote ? "TOTAL A FAVOR" : "TOTAL", totalsX + 12, y - 1, 10, bold, WHITE);
  current.textRight(money(total), RIGHT - 12, y - 2, 14, bold, WHITE);

  // Columna izquierda: importe en letras y leyendas fiscales.
  let leftY = totalsTop;
  const leftWidth = totalsX - LEFT - 24;
  current.spaced("IMPORTE EN LETRAS", LEFT, leftY, 7);
  leftY -= 14;
  for (const lineText of wrap(amountInWords(total), semibold, 9, leftWidth, 3)) {
    current.text(lineText, LEFT, leftY, 9, semibold, INK, leftWidth);
    leftY -= 12;
  }
  leftY -= 10;
  if (!isA) {
    current.page.drawRectangle({ x: LEFT, y: leftY - 22, width: leftWidth, height: 36, color: ZEBRA });
    current.text("Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)", LEFT + 10, leftY, 7.5, semibold, INK, leftWidth - 20);
    current.text(`IVA contenido: ${money(iva)}`, LEFT + 10, leftY - 13, 8.5, bold, INK, leftWidth - 20);
    leftY -= 46;
  }
  if (invoice.receiverIvaConditionId === IVA_CONDITIONS.MONOTRIBUTO || invoice.receiverIvaConditionId === IVA_CONDITIONS.MONOTRIBUTO_SOCIAL) {
    const legend = wrap(MONOTRIBUTO_LEGEND, regular, 7.5, leftWidth - 20);
    const height = legend.length * 10 + 12;
    current.page.drawRectangle({ x: LEFT, y: leftY - height + 12, width: leftWidth, height, color: ZEBRA });
    for (const legendLine of legend) {
      current.text(legendLine, LEFT + 10, leftY, 7.5, regular, INK, leftWidth - 20);
      leftY -= 10;
    }
  }

  // Numeración de hojas.
  pages.forEach((page, index) => {
    const label = `Hoja ${index + 1} de ${pages.length}`;
    page.drawText(label, { x: RIGHT - regular.widthOfTextAtSize(label, 7), y: 16, size: 7, font: regular, color: MUTED });
  });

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
