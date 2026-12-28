import { ProductColorTheme } from "@prisma/client";
import { z } from "zod";

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#(?:[0-9A-Fa-f]{6})$/, "Ingresa un color HEX valido, por ejemplo #F48991.");

export const productFormSchema = z.object({
  name: z.string().min(3).max(120),
  slug: z.string().min(3).max(140),
  homeVarietyLabel: z.string().trim().min(2).max(40).optional().or(z.literal("")),
  shortDescription: z.string().trim().min(10, "La descripcion corta debe tener al menos 10 caracteres.").max(1000, "La descripcion corta no puede superar los 1000 caracteres."),
  longDescription: z.string().min(20).max(8000),
  priceArs: z.coerce.number().int().min(1),
  colorTheme: z.nativeEnum(ProductColorTheme),
  visualAccentHex: hexColorSchema.optional().or(z.literal("")),
  visualSurfaceHex: hexColorSchema.optional().or(z.literal("")),
  visualTextHex: hexColorSchema.optional().or(z.literal("")),
  active: z.boolean().default(true),
  visible: z.boolean().default(true),
  manualSoldOut: z.boolean().default(false),
  featured: z.boolean().default(false),
  sortOrder: z.coerce.number().int().min(0).max(999),
  // Paquete de una unidad, para cotizar el envío. Vacío = valores por defecto de Admin > Logística.
  weightGrams: z.coerce.number().int().min(1).max(30000).nullable().optional(),
  lengthCm: z.coerce.number().int().min(1).max(150).nullable().optional(),
  widthCm: z.coerce.number().int().min(1).max(150).nullable().optional(),
  heightCm: z.coerce.number().int().min(1).max(150).nullable().optional(),
  // Combo con regalo: cuántos displays trae y entre qué productos se eligen los sabores. Vacío = producto común.
  comboDisplays: z.coerce.number().int().min(1).max(24).nullable().optional(),
  comboOptionProductIds: z.array(z.string().uuid()).max(20).default([]),
  comboAllowRepeat: z.boolean().default(false),
  comboGiftLabel: z.string().trim().max(80).optional().or(z.literal("")),
  comboAllowCoupons: z.boolean().default(false),
  // Cupo total a la venta y tope por pedido. Vacío = sin límite.
  stockLimit: z.coerce.number().int().min(0).max(100000).nullable().optional(),
  maxPerOrder: z.coerce.number().int().min(1).max(99).nullable().optional(),
  // Fecha y hora de Argentina, como las da un input datetime-local ("2026-12-30T09:00"). Vacío = sin fecha.
  saleStartsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Fecha inválida.").optional().or(z.literal("")),
  saleEndsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Fecha inválida.").optional().or(z.literal("")),
}).superRefine((value, ctx) => {
  if (value.comboDisplays) {
    if (value.comboOptionProductIds.length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["comboOptionProductIds"], message: "Elegí los sabores del combo." });
    } else if (!value.comboAllowRepeat && value.comboOptionProductIds.length < value.comboDisplays) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["comboOptionProductIds"],
        message: `Sin repetir sabores hacen falta al menos ${value.comboDisplays} sabores.`,
      });
    }
  }
  if (value.saleStartsAt && value.saleEndsAt && value.saleEndsAt <= value.saleStartsAt) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["saleEndsAt"], message: "La fecha de fin tiene que ser posterior al inicio." });
  }
});

// "2026-12-30T09:00" (hora de Argentina) → Date. Y al revés, para mostrarla en el formulario.
export function argentinaLocalToDate(value?: string | null) {
  return value ? new Date(`${value}:00-03:00`) : null;
}

export function dateToArgentinaLocal(value?: Date | null) {
  if (!value) return "";
  return new Date(value.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

export type ProductFormInput = z.infer<typeof productFormSchema>;
