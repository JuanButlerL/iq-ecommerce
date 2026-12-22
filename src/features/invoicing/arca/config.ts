import { env } from "@/lib/env";

// Servidores de ARCA. Homologación es el ambiente de prueba: sus comprobantes no tienen validez fiscal.
const ENDPOINTS = {
  homologacion: {
    wsaa: "https://wsaahomo.afip.gov.ar/ws/services/LoginCms",
    wsfe: "https://wswhomo.afip.gov.ar/wsfev1/service.asmx",
  },
  produccion: {
    wsaa: "https://wsaa.afip.gov.ar/ws/services/LoginCms",
    wsfe: "https://servicios1.afip.gov.ar/wsfev1/service.asmx",
  },
} as const;

// .env guarda los PEM en una línea con "\n" literales.
function normalizePem(value: string | undefined) {
  return String(value ?? "").replace(/\\n/g, "\n").trim();
}

export function getArcaConfig() {
  const environment = env.ARCA_ENVIRONMENT;
  const since = env.ARCA_INVOICING_SINCE ? new Date(env.ARCA_INVOICING_SINCE) : null;
  const invoicingSince = since && !Number.isNaN(since.getTime()) ? since : null;
  return {
    // Sin fecha de inicio válida no se factura nada, para no facturar de nuevo pedidos viejos.
    enabled: env.ARCA_INVOICING_ENABLED === "true" && invoicingSince !== null,
    invoicingSince,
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

export function assertArcaCredentials(config: ArcaConfig) {
  if (!config.certificatePem || !config.privateKeyPem) {
    throw new Error("Faltan ARCA_CERTIFICATE y ARCA_PRIVATE_KEY en el servidor.");
  }
}
