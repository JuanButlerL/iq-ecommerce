import forge from "node-forge";

import { prisma } from "@/lib/db/prisma";

import { assertArcaCredentials, type ArcaConfig } from "./config";
import { tagValue, xmlUnescape } from "./xml";

// Autenticación con ARCA (WSAA): firmamos un pedido de acceso con el certificado y ARCA devuelve un token y una firma que
// valen 12 horas. Mientras haya uno vigente ARCA no entrega otro, así que se guarda en la base y se reutiliza.

const REFRESH_MARGIN_MS = 10 * 60 * 1000;

export type AccessTicket = { token: string; sign: string; expiresAt: Date };

export function buildLoginTicketRequest(service: string, now = new Date()) {
  const generation = new Date(now.getTime() - 10 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const expiration = new Date(now.getTime() + 10 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<loginTicketRequest version="1.0">' +
    `<header><uniqueId>${Math.floor(now.getTime() / 1000)}</uniqueId>` +
    `<generationTime>${generation}</generationTime><expirationTime>${expiration}</expirationTime></header>` +
    `<service>${service}</service></loginTicketRequest>`
  );
}

// CMS (PKCS#7) firmado con el contenido adentro, en base64: es lo que pide loginCms.
export function signLoginTicketRequest(tra: string, certificatePem: string, privateKeyPem: string) {
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(tra, "utf8");
  const certificate = forge.pki.certificateFromPem(certificatePem);
  p7.addCertificate(certificate);
  p7.addSigner({
    key: forge.pki.privateKeyFromPem(privateKeyPem),
    certificate,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() as unknown as string },
    ],
  });
  p7.sign();
  return forge.util.encode64(forge.asn1.toDer(p7.toAsn1()).getBytes());
}

async function requestNewTicket(config: ArcaConfig, service: string): Promise<AccessTicket> {
  assertArcaCredentials(config);
  const cms = signLoginTicketRequest(buildLoginTicketRequest(service), config.certificatePem, config.privateKeyPem);
  const body =
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov">' +
    `<soapenv:Header/><soapenv:Body><wsaa:loginCms><wsaa:in0>${cms}</wsaa:in0></wsaa:loginCms></soapenv:Body></soapenv:Envelope>`;

  const response = await fetch(config.endpoints.wsaa, {
    method: "POST",
    headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: '""' },
    body,
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  const ticketXml = tagValue(text, "loginCmsReturn");
  if (!ticketXml) {
    const fault = tagValue(text, "faultstring");
    throw new Error(`ARCA no dio acceso (WSAA): ${fault ? xmlUnescape(fault) : `HTTP ${response.status}`}`);
  }
  const ticket = xmlUnescape(ticketXml);
  const token = tagValue(ticket, "token");
  const sign = tagValue(ticket, "sign");
  const expiration = tagValue(ticket, "expirationTime");
  if (!token || !sign || !expiration) throw new Error("ARCA devolvió un ticket de acceso incompleto.");
  return { token, sign, expiresAt: new Date(expiration) };
}

export async function getAccessTicket(config: ArcaConfig, service = "wsfe"): Promise<AccessTicket> {
  // El ticket depende del certificado: si cambia (por ejemplo de prueba a producción) se pide otro.
  const id = `${config.environment}:${service}:${config.cuit}:${forge.md.sha256.create().update(config.certificatePem).digest().toHex().slice(0, 16)}`;
  const stored = await prisma.arcaAccessTicket.findUnique({ where: { id } });
  if (stored && stored.expiresAt.getTime() - REFRESH_MARGIN_MS > Date.now()) {
    return { token: stored.token, sign: stored.sign, expiresAt: stored.expiresAt };
  }

  const ticket = await requestNewTicket(config, service);
  await prisma.arcaAccessTicket.upsert({
    where: { id },
    create: { id, token: ticket.token, sign: ticket.sign, expiresAt: ticket.expiresAt },
    update: { token: ticket.token, sign: ticket.sign, expiresAt: ticket.expiresAt },
  });
  return ticket;
}
