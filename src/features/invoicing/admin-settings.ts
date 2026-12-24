import { generateKeyPairSync } from "node:crypto";

import forge from "node-forge";

import { prisma } from "@/lib/db/prisma";
import { AppError } from "@/lib/errors/app-error";

import { getActiveArcaConfig, INVOICING_SETTINGS_ID } from "./arca/config";
import { feDummy, lastAuthorizedNumber } from "./arca/wsfe";
import { getAccessTicket } from "./arca/wsaa";
import { lookupPadron } from "./arca/padron";
import { isValidCuitNumber, onlyDigits } from "./rules";

// Alias con el que ARCA conoce al computador fiscal de la web (el mismo que usamos en homologación).
const CERTIFICATE_ALIAS = "iqkidsweb";

function readCertificate(pem: string) {
  try {
    const certificate = forge.pki.certificateFromPem(pem);
    const field = (name: string) => certificate.subject.getField(name)?.value as string | undefined;
    return {
      alias: field("CN") ?? null,
      serialNumber: field("serialNumber") ?? null,
      validFrom: certificate.validity.notBefore,
      validTo: certificate.validity.notAfter,
      publicKeyPem: forge.pki.publicKeyToPem(certificate.publicKey),
    };
  } catch {
    return null;
  }
}

function getSettings() {
  return prisma.invoicingSettings.findUnique({ where: { id: INVOICING_SETTINGS_ID } });
}

// Todo lo que muestra Admin > Facturación.
export async function getInvoicingAdminState() {
  const [config, settings] = await Promise.all([getActiveArcaConfig(), getSettings()]);
  const certificate = config.certificatePem ? readCertificate(config.certificatePem) : null;
  const [recent, counts] = await Promise.all([
    prisma.invoice.findMany({
      where: { environment: config.environment },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { order: { select: { id: true, publicOrderNumber: true } } },
    }),
    prisma.invoice.groupBy({ by: ["status"], where: { environment: config.environment }, _count: true }),
  ]);
  return {
    config,
    certificate,
    hasPendingRequest: Boolean(settings?.csrPem && !settings.certificatePem),
    csrPem: settings?.csrPem ?? null,
    lastTest: settings?.lastTestAt ? { at: settings.lastTestAt, ok: Boolean(settings.lastTestOk), message: settings.lastTestMessage ?? "" } : null,
    recent,
    counts: Object.fromEntries(counts.map((row) => [row.status, row._count])) as Record<string, number>,
  };
}

// Paso 1: crea la clave privada en el servidor y el pedido de certificado (CSR) que se sube a ARCA.
export async function createCertificateRequest(by: string) {
  const config = await getActiveArcaConfig();
  if (config.certificateSource === "env") {
    throw new AppError("El servidor ya tiene un certificado cargado en las variables de entorno.", 409, true);
  }
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  const csr = forge.pki.createCertificationRequest();
  csr.publicKey = forge.pki.publicKeyFromPem(publicKey);
  csr.setSubject([
    { name: "countryName", value: "AR" },
    { name: "organizationName", value: "IKIFOODS SRL" },
    { name: "commonName", value: CERTIFICATE_ALIAS },
    { name: "serialNumber", value: `CUIT ${config.cuit}` },
  ]);
  csr.sign(forge.pki.privateKeyFromPem(privateKey), forge.md.sha256.create());
  const csrPem = forge.pki.certificationRequestToPem(csr);
  await prisma.invoicingSettings.upsert({
    where: { id: INVOICING_SETTINGS_ID },
    create: { id: INVOICING_SETTINGS_ID, privateKeyPem: privateKey, csrPem, updatedBy: by },
    // Un pedido nuevo reemplaza al anterior y saca el certificado viejo, porque ya no corresponde a la clave.
    update: { privateKeyPem: privateKey, csrPem, certificatePem: null, enabled: false, lastTestAt: null, lastTestOk: null, lastTestMessage: null, updatedBy: by },
  });
  return csrPem;
}

// Paso 2: guarda el certificado que devuelve ARCA, si corresponde a la clave del servidor.
export async function saveCertificate(pemInput: string, by: string) {
  const settings = await getSettings();
  if (!settings?.privateKeyPem) throw new AppError("Primero generá el pedido de certificado.", 409, true);
  const pem = pemInput.trim();
  const certificate = readCertificate(pem);
  if (!certificate) throw new AppError("Eso no parece un certificado (.crt) de ARCA.", 400, true);
  const privateKey = forge.pki.privateKeyFromPem(settings.privateKeyPem);
  const expectedPublicKey = forge.pki.publicKeyToPem(forge.pki.setRsaPublicKey(privateKey.n, privateKey.e));
  if (certificate.publicKeyPem !== expectedPublicKey) {
    throw new AppError("Ese certificado no corresponde al último pedido generado acá.", 400, true);
  }
  if (certificate.validTo.getTime() < Date.now()) throw new AppError("Ese certificado está vencido.", 400, true);
  await prisma.invoicingSettings.update({
    where: { id: INVOICING_SETTINGS_ID },
    data: { certificatePem: pem, lastTestAt: null, lastTestOk: null, lastTestMessage: null, updatedBy: by },
  });
}

// Paso 3: prueba de punta a punta sin emitir nada: login en ARCA y consulta del último número del punto de venta.
export async function testArcaConnection(by: string) {
  const config = await getActiveArcaConfig();
  let ok = false;
  let message: string;
  try {
    if (!config.configured) throw new Error("Falta el certificado.");
    const servers = await feDummy(config);
    await getAccessTicket(config);
    const [lastB, lastA] = await Promise.all([
      lastAuthorizedNumber(config, config.pointOfSale, 6),
      lastAuthorizedNumber(config, config.pointOfSale, 1),
    ]);
    ok = true;
    message = `ARCA respondió (servidores ${servers.app}/${servers.db}/${servers.auth}). Punto de venta ${config.pointOfSale}: última factura A nº ${lastA}, última B nº ${lastB}.`;
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  await prisma.invoicingSettings.upsert({
    where: { id: INVOICING_SETTINGS_ID },
    create: { id: INVOICING_SETTINGS_ID, lastTestAt: new Date(), lastTestOk: ok, lastTestMessage: message, updatedBy: by },
    update: { lastTestAt: new Date(), lastTestOk: ok, lastTestMessage: message, updatedBy: by },
  });
  return { ok, message };
}

// Paso 4: el interruptor. Al prender se factura todo lo vendido desde este momento; lo anterior quedó a mano.
export async function setInvoicingSwitch(on: boolean, by: string) {
  if (on) {
    const config = await getActiveArcaConfig();
    if (!config.configured) throw new AppError("Falta el certificado de ARCA.", 409, true);
    const settings = await getSettings();
    if (!settings?.lastTestOk) throw new AppError("Probá la conexión con ARCA antes de prender.", 409, true);
  }
  await prisma.invoicingSettings.upsert({
    where: { id: INVOICING_SETTINGS_ID },
    create: { id: INVOICING_SETTINGS_ID, enabled: on, since: on ? new Date() : null, updatedBy: by },
    update: on ? { enabled: true, since: new Date(), updatedBy: by } : { enabled: false, updatedBy: by },
  });
}

// Consulta de un CUIT en el padrón de ARCA desde Admin > Facturación (qué factura le sale y a nombre de quién).
export async function lookupCuitInPadron(value: string) {
  const cuit = onlyDigits(value);
  if (!isValidCuitNumber(cuit)) throw new AppError("Ese CUIT no es válido.", 400, true);
  const config = await getActiveArcaConfig();
  if (!config.configured) throw new AppError("Falta el certificado de ARCA.", 400, true);
  const person = await lookupPadron(config, cuit);
  if (!person) return { found: false, cuit };
  const letter = person.condition === "RESPONSABLE_INSCRIPTO" || person.condition.startsWith("MONOTRIBUTO") ? "A" : "B";
  return { found: true, letter, ...person };
}
