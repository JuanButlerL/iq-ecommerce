import { z } from "zod";

import { computePackage, DISPLAY_WEIGHT_GRAMS } from "@/features/logistics/package";
import { getDefaultWarehouse, getShippingSettings } from "@/features/logistics/settings";
import { prisma } from "@/lib/db/prisma";
import { AppError } from "@/lib/errors/app-error";
import { getCarrierAdapter } from "@/lib/integrations/logistics";
import { CarrierError } from "@/lib/integrations/logistics/types";
import { uploadShippingLabel } from "@/lib/storage/shipping-labels";
import { readFile } from "node:fs/promises";
import path from "node:path";

// Etiquetas Andreani para pedidos cargados en la app (AppSheet), a pedido (botón de la app).
// La app manda los datos de entrega del pedido; acá se arma el envío con la misma cuenta y las mismas cajas
// que los pedidos de la web. Un pedido de la app genera una sola etiqueta (si se vuelve a pedir, se devuelve la misma).

const text = (max: number) => z.string().trim().max(max);

export const appLabelRequestSchema = z.object({
  movementId: z.string().trim().min(3).max(80),
  recipient: z.object({
    fullName: text(120).min(2, "Falta el nombre de quien recibe."),
    phone: text(40).refine((value) => value.replace(/\D/g, "").length >= 8, "El teléfono tiene que tener al menos 8 números."),
    email: text(160).optional().default(""),
    taxId: text(20).optional().default(""),
  }),
  address: z.object({
    street: text(160).min(2, "Falta la calle."),
    number: text(20).optional().default(""),
    floor: text(60).optional().default(""),
    locality: text(120).min(2, "Falta la localidad."),
    province: text(60).min(2, "Falta la provincia."),
    postalCode: z.string().trim().regex(/^\d{4}$/, "El código postal tiene que tener 4 números."),
  }),
  displays: z.coerce.number().int().min(1, "El pedido no tiene displays.").max(2000),
  declaredValueArs: z.coerce.number().int().min(0).max(100_000_000).optional().default(0),
  notes: text(200).optional().default(""),
});

export type AppLabelRequest = z.infer<typeof appLabelRequestSchema>;
export type AppLabelResult = { trackingNumber: string; labelBase64: string | null; contentType: string; alreadyExisted: boolean };

const LOCK_MS = 2 * 60 * 1000;

async function readStoredLabel(storagePath: string | null) {
  if (!storagePath) return null;
  try {
    const data = await readFile(path.join(process.cwd(), "public", storagePath));
    return data.toString("base64");
  } catch {
    return null;
  }
}

export async function createAppLabel(input: AppLabelRequest): Promise<AppLabelResult> {
  const existing = await prisma.appShipment.findUnique({ where: { movementId: input.movementId } });
  if (existing?.status === "CREATED" && existing.trackingNumber) {
    let labelBase64 = await readStoredLabel(existing.labelStoragePath);
    if (!labelBase64 && existing.carrierShipmentId) {
      const label = await getCarrierAdapter("ANDREANI").fetchLabel({ trackingNumber: existing.trackingNumber, carrierShipmentId: existing.carrierShipmentId }).catch(() => null);
      if (label) {
        const stored = await uploadShippingLabel(label.data, `app-${input.movementId}`, label.contentType);
        await prisma.appShipment.update({ where: { id: existing.id }, data: { labelStoragePath: stored.storagePath } });
        labelBase64 = label.data.toString("base64");
      }
    }
    return { trackingNumber: existing.trackingNumber, labelBase64, contentType: "application/pdf", alreadyExisted: true };
  }
  if (existing?.status === "NEEDS_REVIEW") {
    throw new AppError(
      "Andreani no respondió bien la vez anterior y puede que el envío se haya creado. Revisalo en el portal de Andreani antes de volver a generarlo.",
      409,
      true,
    );
  }

  const adapter = getCarrierAdapter("ANDREANI");
  if (!adapter.isConfigured()) throw new AppError("Andreani no está configurado en la web.", 503, true);
  const [settings, warehouse] = await Promise.all([getShippingSettings(), getDefaultWarehouse()]);
  if (!warehouse) throw new AppError("Falta cargar el depósito de origen en Admin > Logística.", 503, true);

  // Reserva: si dos pedidos llegan juntos (doble clic), solo uno llama a Andreani.
  const now = new Date();
  const lock = { status: "PROCESSING" as const, lockedUntil: new Date(now.getTime() + LOCK_MS), displays: input.displays, requestPayload: input };
  let rowId: string;
  if (!existing) {
    try {
      rowId = (await prisma.appShipment.create({ data: { movementId: input.movementId, ...lock, attempts: 1 } })).id;
    } catch {
      throw new AppError("Esta etiqueta ya se está generando. Esperá unos segundos y volvé a tocar el botón.", 409, true);
    }
  } else {
    const claimed = await prisma.appShipment.updateMany({
      where: { id: existing.id, OR: [{ status: "ERROR" }, { status: "PROCESSING", lockedUntil: { lt: now } }] },
      data: { ...lock, attempts: { increment: 1 } },
    });
    if (claimed.count === 0) throw new AppError("Esta etiqueta ya se está generando. Esperá unos segundos y volvé a tocar el botón.", 409, true);
    rowId = existing.id;
  }
  const row = { id: rowId };

  const unit = { weightGrams: DISPLAY_WEIGHT_GRAMS, lengthCm: null, widthCm: null, heightCm: null };
  const pkg = computePackage([{ quantity: input.displays, unit }], settings);
  const split = splitStreet(input.address.street, input.address.number);

  try {
    const created = await adapter.createShipment({
      reference: input.movementId,
      deliveryType: "HOME",
      sender: { fullName: warehouse.contactName || "IQ Kids", email: warehouse.email, phone: warehouse.phone, taxId: warehouse.taxId },
      origin: {
        street: warehouse.street,
        number: warehouse.number,
        floor: warehouse.floor,
        locality: warehouse.locality,
        province: warehouse.province,
        postalCode: warehouse.postalCode,
      },
      recipient: { fullName: input.recipient.fullName, email: input.recipient.email || warehouse.email, phone: input.recipient.phone, taxId: input.recipient.taxId },
      destination: {
        street: split.street,
        number: split.number,
        floor: input.address.floor || null,
        locality: input.address.locality,
        province: input.address.province,
        postalCode: input.address.postalCode,
      },
      pkg: { ...pkg, declaredValueArs: Math.max(1, input.declaredValueArs || input.displays * 10000) },
      notes: input.notes || null,
    });
    let labelStoragePath: string | null = null;
    if (created.label?.data?.length) {
      labelStoragePath = (await uploadShippingLabel(created.label.data, `app-${input.movementId}`, created.label.contentType)).storagePath;
    }
    await prisma.appShipment.update({
      where: { id: row.id },
      data: {
        status: "CREATED",
        trackingNumber: created.trackingNumber,
        carrierShipmentId: created.carrierShipmentId,
        labelStoragePath,
        lockedUntil: null,
        lastError: null,
      },
    });
    return {
      trackingNumber: created.trackingNumber,
      labelBase64: created.label?.data?.length ? created.label.data.toString("base64") : null,
      contentType: created.label?.contentType ?? "application/pdf",
      alreadyExisted: false,
    };
  } catch (error) {
    const ambiguous = error instanceof CarrierError && error.kind === "AMBIGUOUS";
    const message = error instanceof Error ? error.message : "Error de Andreani";
    await prisma.appShipment.update({
      where: { id: row.id },
      data: { status: ambiguous ? "NEEDS_REVIEW" : "ERROR", lastError: message.slice(0, 500), lockedUntil: null },
    });
    if (error instanceof CarrierError && error.kind === "INVALID_DATA") {
      throw new AppError(`Andreani rechazó los datos: ${message}`, 422, true);
    }
    if (ambiguous) {
      throw new AppError("Andreani no confirmó si se creó el envío. Revisalo en el portal de Andreani antes de volver a generarlo.", 502, true);
    }
    throw new AppError(`No se pudo generar la etiqueta en Andreani: ${message}. Probá de nuevo en unos minutos.`, 502, true);
  }
}

// "Av. Siempre Viva 742" con altura aparte o dentro de la calle.
function splitStreet(street: string, number: string) {
  if (number.trim()) return { street: street.trim(), number: number.trim() };
  const match = street.trim().match(/^(.*\S)\s+(\d{1,6}(?:\s*bis)?)$/i);
  return match ? { street: match[1], number: match[2] } : { street: street.trim(), number: "S/N" };
}
