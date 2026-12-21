import { createHmac, timingSafeEqual } from "node:crypto";

import { Prisma } from "@prisma/client";
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";

import { parseWholesaleDelivery } from "@/features/wholesale-v2/delivery";
import { parseComponentsSnapshot } from "@/features/wholesale/bundles";
import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { formatCuit } from "@/lib/utils/cuit";
import { ARGENTINA_TIME_ZONE } from "@/lib/utils/datetime";

// Remito automático (pedido de Nico, 21/12/2026): los pedidos mayoristas que se entregan en una sucursal o en un expreso
// llevan un remito numerado en forma consecutiva. El número se asigna recién cuando el pedido está pago o con comprobante
// (así los pedidos que nunca se pagan no dejan huecos) y nunca cambia. El PDF se arma al vuelo con el diseño del modelo.

const PAID_STATUSES = new Set(["PAID", "PROOF_UPLOADED", "PREPARING", "SHIPPED", "DELIVERED"]);
const CLOSED_STATUSES = new Set(["CANCELLED", "EXPIRED"]);

type RemitoEligibilityInput = {
  channel: string;
  orderStatus: string;
  paymentMethod: string;
  shippingDeliveryType: string | null;
  wholesaleDelivery: unknown;
};

export function needsRemito(order: RemitoEligibilityInput) {
  if (order.channel !== "WHOLESALE") return false;
  const isExpreso = parseWholesaleDelivery(order.wholesaleDelivery)?.mode === "EXPRESO";
  if (order.shippingDeliveryType !== "BRANCH" && !isExpreso) return false;
  if (PAID_STATUSES.has(order.orderStatus)) return true;
  // Cuenta corriente: el pedido se prepara sin pago, igual que en la app de operaciones.
  return order.paymentMethod === "DEFERRED" && !CLOSED_STATUSES.has(order.orderStatus);
}

export function formatRemitoNumber(pointOfSale: number, number: number) {
  return `${String(pointOfSale).padStart(4, "0")}-${String(number).padStart(8, "0")}`;
}

type AssignedRemito = { pointOfSale: number; number: number; issuedAt: Date };

// Devuelve el remito del pedido, y si le corresponde y todavía no tiene, le asigna el próximo número.
export async function ensureOrderRemito(orderId: string): Promise<AssignedRemito | null> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      channel: true,
      orderStatus: true,
      paymentMethod: true,
      shippingDeliveryType: true,
      wholesaleDelivery: true,
      remitoPointOfSale: true,
      remitoNumber: true,
      remitoIssuedAt: true,
    },
  });

  if (!order) return null;
  if (order.remitoPointOfSale !== null && order.remitoNumber !== null) {
    return { pointOfSale: order.remitoPointOfSale, number: order.remitoNumber, issuedAt: order.remitoIssuedAt ?? new Date() };
  }
  if (!needsRemito(order)) return null;

  return prisma.$transaction(async (tx) => {
    // Bloquea el pedido: si dos avisos (pago y sincronización) llegan juntos, el segundo ve el número del primero.
    const [locked] = await tx.$queryRaw<{ remito_point_of_sale: number | null; remito_number: number | null; remito_issued_at: Date | null }[]>(
      Prisma.sql`SELECT remito_point_of_sale, remito_number, remito_issued_at FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`,
    );
    if (locked?.remito_point_of_sale != null && locked.remito_number != null) {
      return { pointOfSale: locked.remito_point_of_sale, number: locked.remito_number, issuedAt: locked.remito_issued_at ?? new Date() };
    }

    await tx.wholesaleSettings.upsert({ where: { id: "default" }, create: { id: "default" }, update: {} });
    // Bloquea la numeración hasta el final de la transacción.
    const [settings] = await tx.$queryRaw<{ remito_point_of_sale: number; remito_next_number: number }[]>(
      Prisma.sql`SELECT remito_point_of_sale, remito_next_number FROM wholesale_settings WHERE id = 'default' FOR UPDATE`,
    );
    const pointOfSale = settings.remito_point_of_sale;
    let number = Math.max(1, settings.remito_next_number);

    // Si alguien bajó el "próximo número" en el admin, salteamos los ya usados en vez de repetirlos.
    for (let guard = 0; guard < 10_000; guard += 1) {
      const taken = await tx.order.findFirst({ where: { remitoPointOfSale: pointOfSale, remitoNumber: number }, select: { id: true } });
      if (!taken) break;
      number += 1;
    }

    const issuedAt = new Date();
    await tx.order.update({ where: { id: orderId }, data: { remitoPointOfSale: pointOfSale, remitoNumber: number, remitoIssuedAt: issuedAt } });
    await tx.wholesaleSettings.update({ where: { id: "default" }, data: { remitoNextNumber: number + 1 } });

    return { pointOfSale, number, issuedAt };
  });
}

// ---------- Enlace firmado (lo descarga el script de la app de operaciones, sin sesión de admin) ----------

function remitoSecret() {
  return `remito:${env.ADMIN_SESSION_SECRET ?? "iqkids-local-admin-secret"}`;
}

export function remitoToken(orderId: string) {
  return createHmac("sha256", remitoSecret()).update(orderId).digest("hex").slice(0, 32);
}

export function isValidRemitoToken(orderId: string, token: string | null) {
  if (!token) return false;
  const expected = Buffer.from(remitoToken(orderId));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function remitoUrl(orderId: string) {
  return `${env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "")}/api/remitos/${orderId}?token=${remitoToken(orderId)}`;
}

// ---------- Contenido ----------

// Códigos de producto de la app de operaciones (AppSheet).
const FLAVORS = [
  { key: "mani", label: "Maní", code: "PT0001", pattern: /man[ií]/i },
  { key: "cacao", label: "Cacao", code: "PT0002", pattern: /cacao/i },
  { key: "banana", label: "Banana", code: "PT0003", pattern: /banana/i },
  { key: "mix", label: "Mix", code: "PT0007", pattern: /mix/i },
] as const;

export type RemitoRow = { code: string; product: string; units: number };

export function buildRemitoRows(
  items: { productId: string | null; productNameSnapshot: string; quantity: number; wholesaleComponents: unknown }[],
): RemitoRow[] {
  const totals = new Map<string, RemitoRow>();
  const add = (name: string, units: number) => {
    const flavor = FLAVORS.find((entry) => entry.pattern.test(name));
    const key = flavor?.key ?? name.trim().toLowerCase();
    const row = totals.get(key) ?? {
      code: flavor?.code ?? "",
      product: flavor ? `Display de barritas IQ Kids ${flavor.label}` : name.trim(),
      units: 0,
    };
    row.units += units;
    totals.set(key, row);
  };

  for (const item of items) {
    const components = parseComponentsSnapshot(item.wholesaleComponents);
    if (components) {
      for (const component of components) add(component.name || item.productNameSnapshot, component.quantity * item.quantity);
    } else {
      add(item.productNameSnapshot, item.quantity);
    }
  }

  const order = FLAVORS.map((flavor) => flavor.key as string);
  return [...totals.entries()]
    .sort(([a], [b]) => (order.indexOf(a) === -1 ? 99 : order.indexOf(a)) - (order.indexOf(b) === -1 ? 99 : order.indexOf(b)))
    .map(([, row]) => row);
}

const WEEKDAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

function formatRemitoDate(value: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: ARGENTINA_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" })
    .formatToParts(value)
    .reduce<Record<string, string>>((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday ?? "");
  return `${WEEKDAYS[weekday] ?? ""} ${parts.day}/${parts.month}/${parts.year}`.trim();
}

function formatDni(value: string) {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 7 ? Number(digits).toLocaleString("es-AR") : value;
}

// ---------- PDF ----------

const TEXT = rgb(0.12549, 0.141176, 0.164706);
const LINE = rgb(0.843137, 0.862745, 0.882353);
const HEAD_BG = rgb(0.941176, 0.94902, 0.956863);
const LEFT = 45;
const RIGHT = 550;

// Helvetica estándar solo tiene Latin-1: lo que no entra (emojis, comillas raras) se reemplaza para que el PDF no falle.
function safe(text: string) {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .split("")
    .map((char) => (/[\x20-\x7E\xA0-\xFF]/.test(char) ? char : char.normalize("NFKD").replace(/[^\x20-\x7E]/g, "")))
    .join("")
    .trim();
}

function fit(text: string, font: PDFFont, size: number, maxWidth: number) {
  let value = safe(text);
  if (font.widthOfTextAtSize(value, size) <= maxWidth) return value;
  while (value.length > 1 && font.widthOfTextAtSize(`${value}…`, size) > maxWidth) value = value.slice(0, -1);
  return `${value.trimEnd()}…`;
}

export async function buildRemitoPdf(orderId: string): Promise<{ pdf: Uint8Array; fileName: string } | null> {
  const remito = await ensureOrderRemito(orderId);
  if (!remito) return null;

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: { orderBy: { createdAt: "asc" } } },
  });
  if (!order) return null;

  const delivery = parseWholesaleDelivery(order.wholesaleDelivery);
  const expreso = delivery?.mode === "EXPRESO" ? delivery.expreso : null;
  const final = delivery?.finalDestination ?? null;
  const number = formatRemitoNumber(remito.pointOfSale, remito.number);

  const doc = await PDFDocument.create();
  doc.setTitle(`Remito ${number}`);
  doc.setAuthor("IKIFOODS SRL");
  const page: PDFPage = doc.addPage([595.2756, 841.8898]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const text = (value: string, x: number, y: number, size = 10, font: PDFFont = regular, maxWidth = RIGHT - x) => {
    page.drawText(fit(value, font, size, maxWidth), { x, y, size, font, color: TEXT });
  };
  const rule = (y: number, from = LEFT, to = RIGHT) => page.drawLine({ start: { x: from, y }, end: { x: to, y }, thickness: 1, color: LINE });

  // Encabezado
  text("IKIFOODS SRL", LEFT, 785, 18, bold);
  text("IQ Kids | CUIT 30-71893830-5", LEFT, 766);
  text("Alejandro Korn 3160, Manuel Alberti", LEFT, 750);
  text("Tel. 11 2454-1111", LEFT, 734);
  text("REMITO", 365, 785, 21, bold);
  text(`Nº ${number}`, 365, 766, 10, bold);
  text(formatRemitoDate(remito.issuedAt), 365, 750);
  text("Factura Nº ______________________", 365, 734);
  rule(716);

  // Destinatario
  const name = order.customerBusinessName?.trim() || `${order.customerFirstName} ${order.customerLastName}`.trim();
  const ids = [
    order.customerTaxId ? `CUIT ${formatCuit(order.customerTaxId)}` : null,
    delivery?.receiverDni ? `DNI ${formatDni(delivery.receiverDni)}` : null,
  ].filter(Boolean);
  const address = final
    ? `${[final.street, final.floor].filter(Boolean).join(" ")}, ${final.city}${final.postalCode ? ` (CP ${final.postalCode})` : ""}, ${final.province}`
    : `${[order.addressLine, order.addressNumber, order.addressExtra].filter(Boolean).join(" ")}, ${order.locality}${order.postalCode ? ` (CP ${order.postalCode})` : ""}, ${order.province}`;

  text("DESTINATARIO", LEFT, 691, 10, bold);
  text(`Pedido web Nº ${order.publicOrderNumber}`, 365, 691);
  text(name, LEFT, 667, 12, bold);
  let y = 650;
  if (ids.length) {
    text(ids.join(" | "), LEFT, y);
    y -= 16;
  }
  text(address, LEFT, y);
  y -= 16;
  text(order.customerEmail, LEFT, y);
  y -= 16;
  text(`Celular: ${final?.phone || order.customerPhone}`, LEFT, y);
  y -= 26;

  // Lugar de entrega
  text("Lugar de entrega", LEFT, y, 10, bold);
  y -= 17;
  if (expreso) {
    text("Entrega en expreso. El destinatario retira por depósito.", LEFT, y);
    y -= 16;
    text(`Expreso: ${expreso.name}`, LEFT, y);
    const expresoAddress = [expreso.street, expreso.city, expreso.province, expreso.postalCode ? `CP ${expreso.postalCode}` : null, expreso.phone ? `Tel. ${expreso.phone}` : null]
      .filter(Boolean)
      .join(", ");
    if (expresoAddress) {
      y -= 16;
      text(expresoAddress, LEFT, y);
    }
  } else {
    text("Entrega en sucursal. El destinatario retira por sucursal.", LEFT, y);
    y -= 16;
    text(`Sucursal: ${[order.shippingBranchName, order.shippingBranchId ? `(${order.shippingBranchId})` : null].filter(Boolean).join(" ") || "-"}`, LEFT, y);
    if (order.shippingBranchAddress) {
      y -= 16;
      text(order.shippingBranchAddress, LEFT, y);
    }
  }
  y -= 34;

  // Tabla
  const rows = buildRemitoRows(order.items);
  const columns = { code: 55, product: 140, units: 415, bultos: 500 };
  const unitsRight = 455;
  page.drawRectangle({ x: LEFT, y: y - 9, width: RIGHT - LEFT, height: 25, color: HEAD_BG });
  text("Código", columns.code, y, 10, bold);
  text("Producto", columns.product, y, 10, bold);
  text("Unidades", columns.units, y, 10, bold);
  text("Bultos", columns.bultos, y, 10, bold);
  y -= 27;

  const drawUnits = (value: number, rowY: number, font: PDFFont) => {
    const label = String(value);
    page.drawText(label, { x: unitsRight - font.widthOfTextAtSize(label, 10), y: rowY, size: 10, font, color: TEXT });
  };
  for (const row of rows) {
    text(row.code, columns.code, y, 10, regular, columns.product - columns.code - 8);
    text(row.product, columns.product, y, 10, regular, columns.units - columns.product - 10);
    drawUnits(row.units, y, regular);
    y -= 16;
  }
  rule(y + 8);
  y -= 7;
  text("TOTAL", columns.code, y, 10, bold);
  drawUnits(
    rows.reduce((sum, row) => sum + row.units, 0),
    y,
    bold,
  );
  text("____", 512, y);

  // Recibí conforme
  y -= 30;
  text("Recibí conforme", LEFT, y, 11, bold);
  const middle = 304;
  y -= 60;
  rule(y, LEFT, 291);
  rule(y, middle, RIGHT);
  text("Firma", LEFT, y - 15, 9);
  text("Aclaración", middle, y - 15, 9);
  y -= 64;
  rule(y, LEFT, 291);
  rule(y, middle, RIGHT);
  text("DNI", LEFT, y - 15, 9);
  text("Fecha y hora de recepción", middle, y - 15, 9);

  // Pie
  rule(67);
  text("Documento de entrega - No válido como factura", LEFT, 49, 9);
  text("1 de 1", 524, 49, 9);

  return { pdf: await doc.save(), fileName: `remito-${number}.pdf` };
}
