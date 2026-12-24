import type { ArcaConfig } from "./arca/config";
import { lookupPadron, PadronUnavailableError } from "./arca/padron";
import { DOC_TYPES, resolveDocument, resolveReceiver, type ResolvedReceiver, type TaxConditionInput } from "./rules";

// Quién recibe la factura. Con CUIT manda el padrón de ARCA (condición frente al IVA, razón social y domicilio fiscal);
// lo que cargó el cliente o la app queda de respaldo si el padrón no contesta.

export type ReceiverInput = {
  declaredCondition: TaxConditionInput;
  taxId: string | null | undefined;
  name: string;
  address: string | null;
  // Sin padrón ni condición cargada: true = no se factura (se reintenta), false = consumidor final.
  requireConditionForCuit: boolean;
};

export type ReceiverResult = { receiver: ResolvedReceiver; name: string; address: string | null; conditionSource: "padron" | "declarada" | "ninguna" };

// Error de datos que no se arregla reintentando (CUIT inexistente para una factura A, etc.).
export class ReceiverDataError extends Error {}

export async function resolveInvoiceReceiver(config: ArcaConfig, input: ReceiverInput): Promise<ReceiverResult> {
  const document = resolveDocument(input.taxId);
  if (document.docType !== DOC_TYPES.CUIT) {
    try {
      return { receiver: resolveReceiver(input.declaredCondition, input.taxId), name: input.name, address: input.address, conditionSource: "declarada" };
    } catch (error) {
      throw new ReceiverDataError(error instanceof Error ? error.message : String(error));
    }
  }

  let person;
  try {
    person = await lookupPadron(config, document.docNumber);
  } catch (error) {
    if (!(error instanceof PadronUnavailableError)) throw error;
    if (input.declaredCondition) {
      return { receiver: resolveReceiver(input.declaredCondition, input.taxId), name: input.name, address: input.address, conditionSource: "declarada" };
    }
    if (input.requireConditionForCuit) throw error;
    return { receiver: resolveReceiver("CONSUMIDOR_FINAL", input.taxId), name: input.name, address: input.address, conditionSource: "ninguna" };
  }

  if (!person) {
    // El CUIT no existe en ARCA: no puede recibir una A, y para una B va como consumidor final sin identificar.
    if (input.declaredCondition && input.declaredCondition !== "CONSUMIDOR_FINAL" && input.declaredCondition !== "EXENTO") {
      throw new ReceiverDataError(`El CUIT ${document.docNumber} no existe en el padrón de ARCA: revisalo antes de facturar.`);
    }
    return { receiver: resolveReceiver(input.declaredCondition, null), name: input.name, address: input.address, conditionSource: "ninguna" };
  }

  return {
    receiver: resolveReceiver(person.condition, document.docNumber),
    name: person.name || input.name,
    address: person.address || input.address,
    conditionSource: "padron",
  };
}
