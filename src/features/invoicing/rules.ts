// Reglas fiscales de la facturación electrónica (pedido de Nico, reunión del 22/12/2026). Funciones puras: sin base de
// datos ni red, para poder probarlas.
//
// - IKIFOODS SRL es responsable inscripto: emite A o B, siempre al 21%.
// - Factura A a responsables inscriptos y monotributistas (estos con la leyenda de la Ley 27.618); B a exentos y a
//   consumidores finales (ARCA, "Clases de comprobantes a emitir").
// - Los precios de la web (minorista y mayorista) son con IVA incluido: el neto y el IVA salen del total.
// - Desde el 1/12/2026 ARCA exige la condición frente al IVA del receptor y que coincida con la letra (RG 5616).

export const IVA_RATE = 0.21;
// Código de alícuota 21% en las tablas de ARCA (FEParamGetTiposIva).
export const ALIC_IVA_21_ID = 5;
// Ojo: por web service ARCA no autoriza A ni B en $0 (10018/10020: pide IVA mayor a cero). Probado el 23/12/2026;
// el mínimo que acepta es neto $1 + IVA $0,21.

export const CBTE_TYPES = {
  FACTURA_A: 1,
  NOTA_CREDITO_A: 3,
  FACTURA_B: 6,
  NOTA_CREDITO_B: 8,
} as const;

export const DOC_TYPES = { CUIT: 80, DNI: 96, SIN_IDENTIFICAR: 99 } as const;

// Condición frente al IVA del receptor (FEParamGetCondicionIvaReceptor).
export const IVA_CONDITIONS = {
  RESPONSABLE_INSCRIPTO: 1,
  EXENTO: 4,
  CONSUMIDOR_FINAL: 5,
  MONOTRIBUTO: 6,
  MONOTRIBUTO_SOCIAL: 13,
} as const;

export const IVA_CONDITION_LABELS: Record<number, string> = {
  1: "IVA Responsable Inscripto",
  4: "IVA Sujeto Exento",
  5: "Consumidor Final",
  6: "Responsable Monotributo",
  13: "Monotributista Social",
  16: "Monotributo Trabajador Independiente Promovido",
};

export const DOC_TYPE_LABELS: Record<number, string> = { 80: "CUIT", 96: "DNI", 99: "Sin identificar" };

export const MONOTRIBUTO_LEGEND =
  "El crédito fiscal discriminado en el presente comprobante, sólo podrá ser computado a efectos del Régimen de Sostenimiento e Inclusión Fiscal para Pequeños Contribuyentes de la Ley Nº 27.618";

export type InvoiceLetter = "A" | "B";
export type TaxConditionInput =
  | "RESPONSABLE_INSCRIPTO"
  | "MONOTRIBUTO"
  | "MONOTRIBUTO_SOCIAL"
  | "EXENTO"
  | "CONSUMIDOR_FINAL"
  | null
  | undefined;

export type ResolvedReceiver = {
  letter: InvoiceLetter;
  cbteType: number;
  docType: number;
  docNumber: string;
  ivaConditionId: number;
};

export function onlyDigits(value: string | null | undefined) {
  return String(value ?? "").replace(/\D/g, "");
}

export function isValidCuitNumber(value: string) {
  if (!/^\d{11}$/.test(value)) return false;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((acc, weight, index) => acc + weight * Number(value[index]), 0);
  const mod = 11 - (sum % 11);
  const check = mod === 11 ? 0 : mod === 10 ? 9 : mod;
  return check === Number(value[10]);
}

// Documento del comprador: CUIT válido, DNI (7 u 8 números) o "sin identificar".
export function resolveDocument(taxId: string | null | undefined) {
  const digits = onlyDigits(taxId);
  if (isValidCuitNumber(digits)) return { docType: DOC_TYPES.CUIT, docNumber: digits };
  if (/^\d{7,8}$/.test(digits)) return { docType: DOC_TYPES.DNI, docNumber: String(Number(digits)) };
  return { docType: DOC_TYPES.SIN_IDENTIFICAR, docNumber: "0" };
}

// Qué factura le corresponde a un comprador según su condición frente al IVA. Sin condición = consumidor final.
export function resolveReceiver(taxCondition: TaxConditionInput, taxId: string | null | undefined): ResolvedReceiver {
  const document = resolveDocument(taxId);
  const needsA = taxCondition === "RESPONSABLE_INSCRIPTO" || taxCondition === "MONOTRIBUTO" || taxCondition === "MONOTRIBUTO_SOCIAL";

  if (needsA) {
    if (document.docType !== DOC_TYPES.CUIT) {
      throw new Error("La factura A necesita un CUIT válido del comprador.");
    }
    return {
      letter: "A",
      cbteType: CBTE_TYPES.FACTURA_A,
      ...document,
      ivaConditionId:
        taxCondition === "RESPONSABLE_INSCRIPTO"
          ? IVA_CONDITIONS.RESPONSABLE_INSCRIPTO
          : taxCondition === "MONOTRIBUTO_SOCIAL"
            ? IVA_CONDITIONS.MONOTRIBUTO_SOCIAL
            : IVA_CONDITIONS.MONOTRIBUTO,
    };
  }

  return {
    letter: "B",
    cbteType: CBTE_TYPES.FACTURA_B,
    ...document,
    ivaConditionId: taxCondition === "EXENTO" ? IVA_CONDITIONS.EXENTO : IVA_CONDITIONS.CONSUMIDOR_FINAL,
  };
}

export function creditNoteTypeFor(cbteType: number) {
  if (cbteType === CBTE_TYPES.FACTURA_A) return CBTE_TYPES.NOTA_CREDITO_A;
  if (cbteType === CBTE_TYPES.FACTURA_B) return CBTE_TYPES.NOTA_CREDITO_B;
  throw new Error(`No hay nota de crédito para el comprobante tipo ${cbteType}.`);
}

export function cbteTypeLabel(cbteType: number) {
  switch (cbteType) {
    case CBTE_TYPES.FACTURA_A:
      return { name: "FACTURA", letter: "A" as const };
    case CBTE_TYPES.FACTURA_B:
      return { name: "FACTURA", letter: "B" as const };
    case CBTE_TYPES.NOTA_CREDITO_A:
      return { name: "NOTA DE CRÉDITO", letter: "A" as const };
    case CBTE_TYPES.NOTA_CREDITO_B:
      return { name: "NOTA DE CRÉDITO", letter: "B" as const };
    default:
      return { name: "COMPROBANTE", letter: "?" as const };
  }
}

function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

// Neto e IVA de un total con IVA incluido. El IVA es la diferencia, así neto + IVA da siempre el total exacto.
export function splitIvaIncluded(total: number) {
  const totalRounded = round2(total);
  const net = round2(totalRounded / (1 + IVA_RATE));
  const iva = round2(totalRounded - net);
  return { total: totalRounded, net, iva };
}

export function netOf(amountWithIva: number) {
  return round2(amountWithIva / (1 + IVA_RATE));
}

export type InvoiceLine = { description: string; quantity: number; unitPriceArs: number; totalArs: number };

type OrderForLines = {
  totalArs: number;
  shippingArs: number;
  items: { productNameSnapshot: string; quantity: number; unitPriceArs: number; lineTotalArs: number; freeUnits?: number | null }[];
};

// Renglones de la factura de un pedido, con IVA incluido. Lo que no cierra entre los productos, el envío y el total del
// pedido (cupones, descuento por transferencia, % del mayorista, créditos de referidos) va como un renglón de descuento.
export function buildOrderLines(order: OrderForLines): InvoiceLine[] {
  const lines: InvoiceLine[] = order.items.map((item) => ({
    description: item.freeUnits ? `${item.productNameSnapshot} (${item.freeUnits} sin cargo)` : item.productNameSnapshot,
    quantity: item.quantity,
    unitPriceArs: item.unitPriceArs,
    totalArs: item.lineTotalArs,
  }));

  if (order.shippingArs > 0) {
    lines.push({ description: "Envío", quantity: 1, unitPriceArs: order.shippingArs, totalArs: order.shippingArs });
  }

  const sum = lines.reduce((acc, line) => acc + line.totalArs, 0);
  const difference = round2(order.totalArs - sum);
  if (difference < 0) {
    lines.push({ description: "Descuentos y bonificaciones", quantity: 1, unitPriceArs: difference, totalArs: difference });
  } else if (difference > 0) {
    lines.push({ description: "Otros cargos", quantity: 1, unitPriceArs: difference, totalArs: difference });
  }

  return lines;
}

const AR_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" });

// Fecha del comprobante en el formato de ARCA (yyyymmdd), en hora argentina.
export function arcaDate(date: Date) {
  return AR_DATE.format(date).replace(/-/g, "");
}

export function arcaDateToIso(value: string) {
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}

export function formatCbteNumber(pointOfSale: number, number: number) {
  return `${String(pointOfSale).padStart(5, "0")}-${String(number).padStart(8, "0")}`;
}

// Código QR obligatorio en los comprobantes electrónicos (especificación de ARCA, versión 1).
export function buildQrUrl(input: {
  cbteDate: string;
  cuit: string;
  pointOfSale: number;
  cbteType: number;
  number: number;
  total: number;
  docType: number;
  docNumber: string;
  cae: string;
}) {
  const payload = {
    ver: 1,
    fecha: arcaDateToIso(input.cbteDate),
    cuit: Number(input.cuit),
    ptoVta: input.pointOfSale,
    tipoCmp: input.cbteType,
    nroCmp: input.number,
    importe: input.total,
    moneda: "PES",
    ctz: 1,
    tipoDocRec: input.docType,
    nroDocRec: Number(input.docNumber),
    tipoCodAut: "E",
    codAut: Number(input.cae),
  };
  return `https://www.afip.gob.ar/fe/qr/?p=${Buffer.from(JSON.stringify(payload)).toString("base64")}`;
}

// Condición de venta que se imprime en el comprobante, según cómo pagó el cliente (como la usa hoy Nico en ARCA).
export const SALE_CONDITION_LABELS: Record<string, string> = {
  MERCADO_PAGO: "Otros medios de pago electrónico",
  BANK_TRANSFER: "Transferencia bancaria",
  ECHEQ: "Cheque",
  DEFERRED: "Cuenta corriente",
};

export function saleConditionFor(paymentMethod: string | null | undefined) {
  return (paymentMethod && SALE_CONDITION_LABELS[paymentMethod]) || "Otros medios de pago electrónico";
}
