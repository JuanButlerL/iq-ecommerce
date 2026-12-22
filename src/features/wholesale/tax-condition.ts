import type { TaxCondition } from "@prisma/client";

export const TAX_CONDITION_LABELS: Record<TaxCondition, string> = {
  RESPONSABLE_INSCRIPTO: "Responsable Inscripto",
  MONOTRIBUTO: "Monotributo",
  EXENTO: "Exento",
  CONSUMIDOR_FINAL: "Consumidor final",
};

// Factura A para Responsable Inscripto y Monotributo (este con la leyenda de la Ley 27.618); exento y consumidor final
// reciben B (ARCA, "Clases de comprobantes a emitir"; antes la web le daba B al monotributo).
export function getInvoiceType(taxCondition: TaxCondition | null) {
  if (!taxCondition) return null;
  return taxCondition === "RESPONSABLE_INSCRIPTO" || taxCondition === "MONOTRIBUTO" ? "A" : "B";
}
