import { z } from "zod";

export const wholesalePriceListSchema = z
  .object({
    name: z
      .string({ required_error: "Poné un nombre a la lista.", invalid_type_error: "Poné un nombre a la lista." })
      .trim()
      .min(1, "Poné un nombre a la lista.")
      .max(60, "El nombre puede tener como máximo 60 caracteres."),
    // Vacío = el mínimo de Condiciones.
    minDisplays: z
      .number({ invalid_type_error: "El mínimo debe ser un número." })
      .int("El mínimo debe ser un número entero.")
      .min(1, "El mínimo tiene que ser al menos 1 display.")
      .max(10_000, "Revisá el mínimo.")
      .nullable(),
    prices: z
      .array(
        z.object({
          wholesaleProductId: z.string().uuid(),
          priceArs: z
            .number({ invalid_type_error: "Los precios deben ser números." })
            .int("Los precios van sin centavos.")
            .min(1, "Un precio no puede ser 0. Dejalo vacío para usar el precio del producto.")
            .max(100_000_000, "Revisá los precios."),
        }),
      )
      .max(500),
  })
  .refine((value) => new Set(value.prices.map((price) => price.wholesaleProductId)).size === value.prices.length, {
    message: "Hay un producto repetido en la lista.",
  });

export type WholesalePriceListInput = z.infer<typeof wholesalePriceListSchema>;
