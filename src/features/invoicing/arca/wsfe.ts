import type { ArcaConfig } from "./config";
import { codeMessages, tagValue, xmlEscape } from "./xml";
import { getAccessTicket } from "./wsaa";

// Cliente de Factura Electrónica de ARCA (WSFEv1): último número autorizado, pedido de CAE y consulta de un comprobante.

const NAMESPACE = "http://ar.gov.afip.dif.FEV1/";

// Falla de comunicación (red, timeout, servidor caído): se puede reintentar sin riesgo.
export class ArcaTransientError extends Error {}
// ARCA rechazó el pedido: reintentar igual no sirve hasta corregir el dato.
export class ArcaRejectedError extends Error {
  constructor(
    message: string,
    readonly errors: { code: number; message: string }[],
  ) {
    super(message);
  }
}

async function callWsfe(config: ArcaConfig, operation: string, innerXml: string, withAuth = true) {
  let auth = "";
  if (withAuth) {
    const ticket = await getAccessTicket(config, "wsfe");
    auth = `<ar:Auth><ar:Token>${ticket.token}</ar:Token><ar:Sign>${ticket.sign}</ar:Sign><ar:Cuit>${config.cuit}</ar:Cuit></ar:Auth>`;
  }
  const body =
    `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="${NAMESPACE}"><soap:Body>` +
    `<ar:${operation}>${auth}${innerXml}</ar:${operation}></soap:Body></soap:Envelope>`;

  let response: Response;
  try {
    response = await fetch(config.endpoints.wsfe, {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: `"${NAMESPACE}${operation}"` },
      body,
      signal: AbortSignal.timeout(45_000),
    });
  } catch (error) {
    throw new ArcaTransientError(`Sin respuesta de ARCA (${operation}): ${error instanceof Error ? error.message : String(error)}`);
  }
  const text = await response.text();
  if (!response.ok && !text.includes(`${operation}Result`)) {
    throw new ArcaTransientError(`ARCA respondió HTTP ${response.status} en ${operation}.`);
  }
  return text;
}

function assertNoErrors(xml: string, operation: string) {
  const errors = codeMessages(xml, "Errors", "Err");
  if (errors.length) {
    throw new ArcaRejectedError(`${operation}: ${errors.map((e) => `${e.code} ${e.message}`).join(" | ")}`, errors);
  }
}

export async function feDummy(config: ArcaConfig) {
  const xml = await callWsfe(config, "FEDummy", "", false);
  return { app: tagValue(xml, "AppServer"), db: tagValue(xml, "DbServer"), auth: tagValue(xml, "AuthServer") };
}

export async function lastAuthorizedNumber(config: ArcaConfig, pointOfSale: number, cbteType: number) {
  const xml = await callWsfe(config, "FECompUltimoAutorizado", `<ar:PtoVta>${pointOfSale}</ar:PtoVta><ar:CbteTipo>${cbteType}</ar:CbteTipo>`);
  assertNoErrors(xml, "FECompUltimoAutorizado");
  const value = tagValue(xml, "CbteNro");
  if (value === null) throw new ArcaTransientError("ARCA no informó el último número autorizado.");
  return Number(value);
}

export type CaeRequest = {
  pointOfSale: number;
  cbteType: number;
  number: number;
  cbteDate: string;
  docType: number;
  docNumber: string;
  receiverIvaConditionId: number;
  total: number;
  net: number;
  iva: number;
  ivaAliquotId: number;
  associated?: { cbteType: number; pointOfSale: number; number: number; cbteDate: string; cuit: string } | null;
};

const money = (value: number) => value.toFixed(2);

export function buildCaeRequestXml(request: CaeRequest) {
  const associated = request.associated
    ? `<ar:CbtesAsoc><ar:CbteAsoc><ar:Tipo>${request.associated.cbteType}</ar:Tipo><ar:PtoVta>${request.associated.pointOfSale}</ar:PtoVta>` +
      `<ar:Nro>${request.associated.number}</ar:Nro><ar:Cuit>${request.associated.cuit}</ar:Cuit><ar:CbteFch>${request.associated.cbteDate}</ar:CbteFch></ar:CbteAsoc></ar:CbtesAsoc>`
    : "";
  return (
    `<ar:FeCAEReq><ar:FeCabReq><ar:CantReg>1</ar:CantReg><ar:PtoVta>${request.pointOfSale}</ar:PtoVta><ar:CbteTipo>${request.cbteType}</ar:CbteTipo></ar:FeCabReq>` +
    `<ar:FeDetReq><ar:FECAEDetRequest>` +
    `<ar:Concepto>1</ar:Concepto><ar:DocTipo>${request.docType}</ar:DocTipo><ar:DocNro>${xmlEscape(request.docNumber)}</ar:DocNro>` +
    `<ar:CbteDesde>${request.number}</ar:CbteDesde><ar:CbteHasta>${request.number}</ar:CbteHasta><ar:CbteFch>${request.cbteDate}</ar:CbteFch>` +
    `<ar:ImpTotal>${money(request.total)}</ar:ImpTotal><ar:ImpTotConc>0</ar:ImpTotConc><ar:ImpNeto>${money(request.net)}</ar:ImpNeto>` +
    `<ar:ImpOpEx>0</ar:ImpOpEx><ar:ImpTrib>0</ar:ImpTrib><ar:ImpIVA>${money(request.iva)}</ar:ImpIVA>` +
    `<ar:MonId>PES</ar:MonId><ar:MonCotiz>1</ar:MonCotiz><ar:CondicionIVAReceptorId>${request.receiverIvaConditionId}</ar:CondicionIVAReceptorId>` +
    associated +
    `<ar:Iva><ar:AlicIva><ar:Id>${request.ivaAliquotId}</ar:Id><ar:BaseImp>${money(request.net)}</ar:BaseImp><ar:Importe>${money(request.iva)}</ar:Importe></ar:AlicIva></ar:Iva>` +
    `</ar:FECAEDetRequest></ar:FeDetReq></ar:FeCAEReq>`
  );
}

export type CaeResult = { cae: string; caeExpiresAt: string; observations: { code: number; message: string }[] };

export function parseCaeResponse(xml: string): CaeResult {
  const detail = tagValue(xml, "FECAEDetResponse") ?? "";
  const result = tagValue(detail, "Resultado") ?? tagValue(xml, "Resultado");
  const observations = codeMessages(detail, "Observaciones", "Obs");
  const errors = codeMessages(xml, "Errors", "Err");
  const cae = tagValue(detail, "CAE");
  if (result === "A" && cae) {
    return { cae, caeExpiresAt: tagValue(detail, "CAEFchVto") ?? "", observations };
  }
  const problems = [...errors, ...observations];
  throw new ArcaRejectedError(
    `ARCA rechazó el comprobante: ${problems.map((p) => `${p.code} ${p.message}`).join(" | ") || "sin detalle"}`,
    problems,
  );
}

export async function requestCae(config: ArcaConfig, request: CaeRequest) {
  const xml = await callWsfe(config, "FECAESolicitar", buildCaeRequestXml(request));
  return parseCaeResponse(xml);
}

// Datos de un comprobante ya autorizado (para recuperar uno cuya respuesta se perdió).
export async function getAuthorizedCbte(config: ArcaConfig, pointOfSale: number, cbteType: number, number: number) {
  const xml = await callWsfe(
    config,
    "FECompConsultar",
    `<ar:FeCompConsReq><ar:CbteTipo>${cbteType}</ar:CbteTipo><ar:CbteNro>${number}</ar:CbteNro><ar:PtoVta>${pointOfSale}</ar:PtoVta></ar:FeCompConsReq>`,
  );
  const errors = codeMessages(xml, "Errors", "Err");
  if (errors.length) return null;
  const result = tagValue(xml, "ResultGet") ?? "";
  return {
    docType: Number(tagValue(result, "DocTipo")),
    docNumber: String(Number(tagValue(result, "DocNro") ?? "0")),
    total: Number(tagValue(result, "ImpTotal")),
    cbteDate: tagValue(result, "CbteFch") ?? "",
    cae: tagValue(result, "CodAutorizacion") ?? "",
    caeExpiresAt: tagValue(result, "FchVto") ?? "",
  };
}
