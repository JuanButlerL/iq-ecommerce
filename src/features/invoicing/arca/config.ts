import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";

// Servidores de ARCA. Homologación es el ambiente de prueba: sus comprobantes no tienen validez fiscal.
const ENDPOINTS = {
  homologacion: {
    wsaa: "https://wsaahomo.afip.gov.ar/ws/services/LoginCms",
    wsfe: "https://wswhomo.afip.gov.ar/wsfev1/service.asmx",
    padron: "https://awshomo.afip.gov.ar/sr-padron/webservices/personaServiceA5",
  },
  produccion: {
    wsaa: "https://wsaa.afip.gov.ar/ws/services/LoginCms",
    wsfe: "https://servicios1.afip.gov.ar/wsfev1/service.asmx",
    padron: "https://aws.afip.gov.ar/sr-padron/webservices/personaServiceA5",
  },
} as const;

// .env guarda los PEM en una línea con "\n" literales.
function normalizePem(value: string | undefined) {
  return String(value ?? "").replace(/\\n/g, "\n").trim();
}

// Datos fijos del servidor (ambiente, CUIT, punto de venta, certificado). Si la facturación está prendida lo dice
// getActiveArcaConfig, que además lee el interruptor del admin.
export function getArcaConfig() {
  const environment = env.ARCA_ENVIRONMENT;
  return {
    environment,
    isProduction: environment === "produccion",
    cuit: env.ARCA_CUIT,
    pointOfSale: env.ARCA_POINT_OF_SALE,
    certificatePem: normalizePem(env.ARCA_CERTIFICATE),
    privateKeyPem: normalizePem(env.ARCA_PRIVATE_KEY),
    endpoints: ENDPOINTS[environment],
  };
}

export type ArcaConfig = ReturnType<typeof getArcaConfig>;

export const INVOICING_SETTINGS_ID = "default";

// Interruptor de Admin > Facturación: al prenderlo se guarda la fecha y sólo se factura lo vendido desde ese momento
// (lo anterior lo facturó Nico a mano). ARCA_INVOICING_ENABLED=false en el servidor lo apaga en una emergencia.
export async function getActiveArcaConfig() {
  const fromEnv = getArcaConfig();
  const settings = await prisma.invoicingSettings.findUnique({ where: { id: INVOICING_SETTINGS_ID } }).catch(() => null);
  const useEnvCertificate = Boolean(fromEnv.certificatePem && fromEnv.privateKeyPem);
  const base = useEnvCertificate
    ? fromEnv
    : { ...fromEnv, certificatePem: normalizePem(settings?.certificatePem ?? ""), privateKeyPem: normalizePem(settings?.privateKeyPem ?? "") };
  const configured = Boolean(base.certificatePem && base.privateKeyPem);
  const switchedOn = Boolean(settings?.enabled && settings.since);
  return {
    ...base,
    configured,
    certificateSource: useEnvCertificate ? ("env" as const) : configured ? ("admin" as const) : null,
    switchedOn,
    forcedOff: env.ARCA_INVOICING_ENABLED === "false",
    enabled: configured && switchedOn && env.ARCA_INVOICING_ENABLED !== "false",
    invoicingSince: switchedOn ? (settings?.since ?? null) : null,
    updatedBy: settings?.updatedBy ?? null,
  };
}

export type ActiveArcaConfig = Awaited<ReturnType<typeof getActiveArcaConfig>>;

export function assertArcaCredentials(config: ArcaConfig) {
  if (!config.certificatePem || !config.privateKeyPem) {
    throw new Error("Faltan ARCA_CERTIFICATE y ARCA_PRIVATE_KEY en el servidor.");
  }
}
