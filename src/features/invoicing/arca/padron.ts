import type { ArcaConfig } from "./config";
import { getAccessTicket } from "./wsaa";
import { tagBlocks, tagValue, xmlEscape, xmlUnescape } from "./xml";

// Padrón de ARCA ("Consulta de constancia de inscripción", ws_sr_constancia_inscripcion): dice si un CUIT es responsable
// inscripto, monotributista o exento, con su razón social y domicilio fiscal. Así la letra de la factura no depende de que
// alguien haya cargado bien la condición del cliente (en la AppSheet casi todas están vacías).

const NAMESPACE = "http://a5.soap.ws.server.puc.sr/";
const SERVICE = "ws_sr_constancia_inscripcion";
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

export type PadronCondition = "RESPONSABLE_INSCRIPTO" | "MONOTRIBUTO" | "MONOTRIBUTO_SOCIAL" | "EXENTO" | "CONSUMIDOR_FINAL";

export type PadronPerson = {
  cuit: string;
  condition: PadronCondition;
  name: string;
  address: string;
  active: boolean;
  warnings: string[];
};

// Falla de la consulta (ARCA caído, sin permiso): quien llama decide si sigue con lo que tiene.
export class PadronUnavailableError extends Error {}

const cache = new Map<string, { at: number; person: PadronPerson | null }>();

function activeTaxIds(block: string | null) {
  if (!block) return [] as { id: number; description: string }[];
  return tagBlocks(block, "impuesto")
    .filter((entry) => !tagValue(entry, "estadoImpuesto") || tagValue(entry, "estadoImpuesto") === "AC")
    .map((entry) => ({ id: Number(tagValue(entry, "idImpuesto")), description: xmlUnescape(tagValue(entry, "descripcionImpuesto") ?? "") }));
}

// Lectura de la respuesta de getPersona_v2. Pura, para poder probarla.
export function parsePadronResponse(cuit: string, xml: string): PadronPerson | null {
  const fault = tagValue(xml, "faultstring");
  if (fault) {
    if (/no existe persona/i.test(fault)) return null;
    throw new PadronUnavailableError(`Padrón de ARCA: ${xmlUnescape(fault)}`);
  }
  const persona = tagValue(xml, "personaReturn");
  if (!persona) throw new PadronUnavailableError("Padrón de ARCA: respuesta sin datos.");
  const generales = tagValue(persona, "datosGenerales") ?? "";
  const monotributo = tagValue(persona, "datosMonotributo");
  const regimenGeneral = tagValue(persona, "datosRegimenGeneral");
  const warnings = tagBlocks(persona, "error").map((value) => xmlUnescape(value));
  if (!generales && !monotributo && !regimenGeneral) {
    if (warnings.length) return { cuit, condition: "CONSUMIDOR_FINAL", name: "", address: "", active: false, warnings };
    return null;
  }

  const rgTaxes = activeTaxIds(regimenGeneral).map((tax) => tax.id);
  const mtTaxes = activeTaxIds(monotributo);
  const mtCategory = monotributo ? xmlUnescape(tagValue(monotributo, "descripcionCategoria") ?? "") : "";
  let condition: PadronCondition = "CONSUMIDOR_FINAL";
  if (rgTaxes.includes(32)) condition = "EXENTO";
  else if (rgTaxes.includes(30)) condition = "RESPONSABLE_INSCRIPTO";
  else if (monotributo && (mtTaxes.length || mtCategory)) {
    const social = /social/i.test(mtCategory) || mtTaxes.some((tax) => /social/i.test(tax.description));
    condition = social ? "MONOTRIBUTO_SOCIAL" : "MONOTRIBUTO";
  }

  const razonSocial = xmlUnescape(tagValue(generales, "razonSocial") ?? "");
  const personName = [tagValue(generales, "apellido"), tagValue(generales, "nombre")].filter(Boolean).map((v) => xmlUnescape(v!)).join(" ");
  const domicilio = tagValue(generales, "domicilioFiscal") ?? "";
  const address = [tagValue(domicilio, "direccion"), tagValue(domicilio, "localidad"), tagValue(domicilio, "descripcionProvincia")]
    .filter(Boolean)
    .map((v) => xmlUnescape(v!))
    .join(", ");
  return {
    cuit,
    condition,
    name: razonSocial || personName,
    address,
    active: (tagValue(generales, "estadoClave") ?? "ACTIVO") === "ACTIVO",
    warnings,
  };
}

export async function lookupPadron(config: ArcaConfig, cuit: string): Promise<PadronPerson | null> {
  const cached = cache.get(cuit);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.person;

  let ticket;
  try {
    ticket = await getAccessTicket(config, SERVICE);
  } catch (error) {
    throw new PadronUnavailableError(error instanceof Error ? error.message : String(error));
  }
  const body =
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:a5="${NAMESPACE}"><soapenv:Body>` +
    `<a5:getPersona_v2><token>${xmlEscape(ticket.token)}</token><sign>${xmlEscape(ticket.sign)}</sign>` +
    `<cuitRepresentada>${config.cuit}</cuitRepresentada><idPersona>${cuit}</idPersona></a5:getPersona_v2>` +
    `</soapenv:Body></soapenv:Envelope>`;
  let text: string;
  try {
    const response = await fetch(config.endpoints.padron, {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: '""' },
      body,
      signal: AbortSignal.timeout(15_000),
    });
    text = await response.text();
  } catch (error) {
    throw new PadronUnavailableError(`Sin respuesta del padrón de ARCA: ${error instanceof Error ? error.message : String(error)}`);
  }
  const person = parsePadronResponse(cuit, text);
  cache.set(cuit, { at: Date.now(), person });
  return person;
}
