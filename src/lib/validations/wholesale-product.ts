import { z } from "zod";

import { WHOLESALE_MAX_BOX_DISPLAYS } from "@/features/wholesale/bundles";

export const wholesaleProductSchema = z
  .object({
    name: z.string().trim().min(1, "Completá el nombre.").max(120, "Nombre: máximo 120 caracteres."),
    description: z.string().trim().max(1000, "Descripción: máximo 1000 caracteres."),
    // Textos de la tarjeta y la ficha. Vacío = el automático. Opcionales para no romper llamadas viejas.
    label: z.string().trim().max(80, "Etiqueta: máximo 80 caracteres.").default(""),
    subtitle: z.string().trim().max(300, "Subtítulo: máximo 300 caracteres.").default(""),
    priceNote: z.string().trim().max(120, "Texto debajo del precio: máximo 120 caracteres.").default(""),
    buttonLabel: z.string().trim().max(40, "Texto del botón: máximo 40 caracteres.").default(""),
    linkLabel: z.string().trim().max(40, "Texto del botón secundario: máximo 40 caracteres.").default(""),
    imageUrl: z.string().trim().max(500),
    imageAlt: z.string().trim().max(200, "Texto alternativo: máximo 200 caracteres."),
    priceArs: z
      .number({ invalid_type_error: "El precio debe ser un número." })
      .int("El precio va sin centavos.")
      .min(1, "Cargá el precio.")
      .max(10_000_000, "Revisá el precio."),
    unitsPerDisplay: z.number().int().min(1, "Barritas por display: al menos 1.").max(500),
    active: z.boolean(),
    soldOut: z.boolean(),
    highlighted: z.boolean().default(false),
    // Versión nueva (/mayoristas-v2). Opcionales: si una llamada no los manda, quedan como están en la base.
    v2Only: z.boolean().optional(),
    stepNumber: z
      .number({ invalid_type_error: "Paso: tiene que ser un número." })
      .int("Paso: sin decimales.")
      .min(1, "Paso: de 1 en adelante.")
      .max(20, "Paso: hasta 20.")
      .nullable()
      .optional(),
    stepName: z.string().trim().max(40, "Nombre del paso: máximo 40 caracteres.").optional(),
    stepHeadline: z.string().trim().max(120, "Título del paso: máximo 120 caracteres.").optional(),
    firstPurchaseOnly: z.boolean().optional(),
    shippingTiers: z
      .array(
        z.object({
          fromUnits: z.number().int().min(1, "Envío: la cantidad arranca en 1.").max(1000),
          discountPercentage: z.number().int().min(0).max(100, "Envío: el descuento va de 0 a 100%."),
        }),
      )
      .max(10)
      .optional()
      // Ordenado por cantidad y sin cantidades repetidas (gana la última cargada).
      .transform((tiers) =>
        tiers === undefined ? undefined : [...new Map(tiers.map((tier) => [tier.fromUnits, tier])).values()].sort((a, b) => a.fromUnits - b.fromUnits),
      ),
    media: z
      .array(
        z.object({
          type: z.enum(["image", "video"]),
          url: z
            .string()
            .trim()
            .min(1)
            .max(500)
            // Subidos desde el admin (ruta propia o del bucket) o un link de YouTube / Vimeo.
            .refine((url) => url.startsWith("/") || /^https:\/\//.test(url), "Fotos y videos: el link tiene que empezar con https://."),
        }),
      )
      .max(12, "Fotos y videos: hasta 12 por publicación.")
      .optional(),
    imageFit: z.enum(["contain", "cover"]).optional(),
    kind: z.enum(["FIXED", "CUSTOM"]),
    boxDisplays: z
      .number({ invalid_type_error: "Displays por caja: tiene que ser un número." })
      .int("Displays por caja: sin decimales.")
      .min(1, "La caja tiene que llevar al menos 1 display.")
      .max(WHOLESALE_MAX_BOX_DISPLAYS, `La caja puede llevar hasta ${WHOLESALE_MAX_BOX_DISPLAYS} displays.`),
    // FIXED: cuántos displays de cada producto trae. CUSTOM: los sabores que se pueden elegir (la cantidad no se usa).
    components: z
      .array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(0).max(WHOLESALE_MAX_BOX_DISPLAYS) }))
      .max(30),
  })
  .transform((data) => {
    // Sin repetidos y, en composición fija, solo los que llevan al menos 1 display.
    const seen = new Set<string>();
    const components = data.components.filter((component) => {
      if (seen.has(component.productId)) return false;
      seen.add(component.productId);
      return data.kind === "CUSTOM" || component.quantity > 0;
    });
    return { ...data, components: components.map((component) => ({ ...component, quantity: data.kind === "CUSTOM" ? 0 : component.quantity })) };
  })
  // Sin composición el pedido no sabría qué displays mandar a la planilla y a la app de operaciones.
  .refine((data) => !data.active || data.components.length > 0, {
    message: "Para mostrarlo en /mayoristas, elegí qué displays lleva (o qué sabores se pueden elegir).",
    path: ["components"],
  })
  .refine((data) => data.kind !== "FIXED" || data.components.reduce((sum, component) => sum + component.quantity, 0) <= WHOLESALE_MAX_BOX_DISPLAYS, {
    message: `Un bulto puede llevar hasta ${WHOLESALE_MAX_BOX_DISPLAYS} displays.`,
    path: ["components"],
  });

export const wholesaleProductCreateSchema = z.object({ kind: z.enum(["FIXED", "CUSTOM"]).default("FIXED") }).catch({ kind: "FIXED" });

export const wholesaleProductOrderSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(100),
});

export type WholesaleProductInput = z.infer<typeof wholesaleProductSchema>;
