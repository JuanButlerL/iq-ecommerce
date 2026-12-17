import type { SalesChannel } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { AppError } from "@/lib/errors/app-error";
import { getWholesaleShippingRule } from "@/features/wholesale/settings";

// Lo que decide cuánto paga el cliente de envío, en un solo lugar (Admin > Envíos de cada canal):
// envío gratis desde un monto y descuento parcial sobre el envío. Se guarda en los mismos campos de siempre
// (StoreSettings / WholesaleSettings y la regla de envío del canal), así que el cálculo del checkout no cambia.

export type ShippingBenefits = {
  channel: SalesChannel;
  // null = sin envío gratis (solo mayorista; en la tienda siempre hay un monto).
  freeShippingThresholdArs: number | null;
  discountThresholdArs: number | null;
  discountPercentage: number | null;
};

async function retailRuleId() {
  const settings = await prisma.storeSettings.findUnique({ where: { id: "default" }, select: { activeShippingRuleId: true } });
  if (settings?.activeShippingRuleId) return settings.activeShippingRuleId;
  const first = await prisma.shippingRule.findFirst({ where: { channel: "RETAIL" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  return first?.id ?? null;
}

export async function getShippingBenefits(channel: SalesChannel): Promise<ShippingBenefits> {
  if (channel === "WHOLESALE") {
    const [settings, rule] = await Promise.all([
      prisma.wholesaleSettings.findUnique({ where: { id: "default" }, select: { freeShippingThresholdArs: true } }),
      getWholesaleShippingRule(),
    ]);
    return {
      channel,
      freeShippingThresholdArs: settings?.freeShippingThresholdArs ?? null,
      discountThresholdArs: rule.discountThresholdArs,
      discountPercentage: rule.discountPercentage,
    };
  }
  const [settings, ruleId] = await Promise.all([
    prisma.storeSettings.findUnique({ where: { id: "default" }, select: { freeShippingThreshold: true } }),
    retailRuleId(),
  ]);
  const rule = ruleId ? await prisma.shippingRule.findUnique({ where: { id: ruleId }, select: { discountThresholdArs: true, discountPercentage: true } }) : null;
  return {
    channel,
    freeShippingThresholdArs: settings?.freeShippingThreshold ?? null,
    discountThresholdArs: rule?.discountThresholdArs ?? null,
    discountPercentage: rule?.discountPercentage ?? null,
  };
}

const amount = z.number().int().min(1, "Los montos tienen que ser mayores a 0.").max(1_000_000_000);

const schema = z
  .object({
    channel: z.enum(["RETAIL", "WHOLESALE"]),
    freeShippingThresholdArs: amount.nullable(),
    discountThresholdArs: amount.nullable(),
    discountPercentage: z.number().int().min(1, "El % de descuento va de 1 a 100.").max(100, "El % de descuento va de 1 a 100.").nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.channel === "RETAIL" && data.freeShippingThresholdArs === null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "En la tienda hace falta un monto de envío gratis." });
    }
    if ((data.discountThresholdArs === null) !== (data.discountPercentage === null)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Para el descuento completá el % y el monto, o dejá los dos vacíos." });
    }
  });

export function parseShippingBenefits(payload: unknown) {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Revisá los datos.", 400, true);
  return parsed.data;
}

export async function saveShippingBenefits(data: ReturnType<typeof parseShippingBenefits>) {
  const discount = { discountThresholdArs: data.discountThresholdArs, discountPercentage: data.discountPercentage };
  if (data.channel === "WHOLESALE") {
    const rule = await getWholesaleShippingRule();
    await prisma.$transaction([
      prisma.wholesaleSettings.upsert({
        where: { id: "default" },
        create: { id: "default", freeShippingThresholdArs: data.freeShippingThresholdArs },
        update: { freeShippingThresholdArs: data.freeShippingThresholdArs },
      }),
      prisma.shippingRule.update({ where: { id: rule.id }, data: discount }),
    ]);
    revalidatePath("/mayoristas");
    revalidatePath("/admin/mayoristas/envios");
    revalidatePath("/admin/mayoristas/condiciones");
    return;
  }
  const ruleId = await retailRuleId();
  await prisma.$transaction([
    prisma.storeSettings.update({ where: { id: "default" }, data: { freeShippingThreshold: data.freeShippingThresholdArs ?? 0 } }),
    ...(ruleId ? [prisma.shippingRule.update({ where: { id: ruleId }, data: discount })] : []),
  ]);
  revalidatePath("/");
  revalidatePath("/checkout");
  revalidatePath("/admin/envios");
  revalidatePath("/admin/configuracion");
}
