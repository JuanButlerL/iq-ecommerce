import type { SalesChannel, ShippingDeliveryType } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { AppError } from "@/lib/errors/app-error";
import { boxesForDisplays, DISPLAY_WEIGHT_GRAMS } from "@/features/logistics/package";
import { getDefaultWarehouse, getShippingSettings } from "@/features/logistics/settings";
import { displaysPerUnit } from "@/features/wholesale/bundles";
import { parseAndreaniTariff, requestAndreaniTariff, type AndreaniTariff } from "@/lib/integrations/logistics/andreani";
import { getAndreaniConfig } from "@/lib/integrations/logistics/config";
import { CarrierError } from "@/lib/integrations/logistics/types";

// Tarifario de Andreani para el admin: los precios crudos que devuelve la API (GET /v1/tarifas) por provincia y
// tamaño de paquete. Solo consulta: no escribe la cotización guardada del checkout ni cambia ningún precio de la web.

// Un CP de referencia por provincia (la capital; GBA con Morón).
export const TARIFF_DESTINATIONS: { province: string; city: string; postalCode: string }[] = [
  { province: "CABA", city: "CABA", postalCode: "1425" },
  { province: "GBA", city: "Morón", postalCode: "1708" },
  { province: "Buenos Aires", city: "La Plata", postalCode: "1900" },
  { province: "Catamarca", city: "San Fernando del Valle", postalCode: "4700" },
  { province: "Chaco", city: "Resistencia", postalCode: "3500" },
  { province: "Chubut", city: "Rawson", postalCode: "9103" },
  { province: "Cordoba", city: "Córdoba", postalCode: "5000" },
  { province: "Corrientes", city: "Corrientes", postalCode: "3400" },
  { province: "Entre Rios", city: "Paraná", postalCode: "3100" },
  { province: "Formosa", city: "Formosa", postalCode: "3600" },
  { province: "Jujuy", city: "San Salvador de Jujuy", postalCode: "4600" },
  { province: "La Pampa", city: "Santa Rosa", postalCode: "6300" },
  { province: "La Rioja", city: "La Rioja", postalCode: "5300" },
  { province: "Mendoza", city: "Mendoza", postalCode: "5500" },
  { province: "Misiones", city: "Posadas", postalCode: "3300" },
  { province: "Neuquen", city: "Neuquén", postalCode: "8300" },
  { province: "Rio Negro", city: "Viedma", postalCode: "8500" },
  { province: "Salta", city: "Salta", postalCode: "4400" },
  { province: "San Juan", city: "San Juan", postalCode: "5400" },
  { province: "San Luis", city: "San Luis", postalCode: "5700" },
  { province: "Santa Cruz", city: "Río Gallegos", postalCode: "9400" },
  { province: "Santa Fe", city: "Santa Fe", postalCode: "3000" },
  { province: "Santiago del Estero", city: "Santiago del Estero", postalCode: "4200" },
  { province: "Tierra del Fuego", city: "Ushuaia", postalCode: "9410" },
  { province: "Tucuman", city: "San Miguel de Tucumán", postalCode: "4000" },
];

// Tamaños típicos de pedido, en displays (cada uno arma los mismos bultos que el checkout).
export const TARIFF_SIZES: Record<SalesChannel, number[]> = {
  RETAIL: [1, 3, 6, 10],
  WHOLESALE: [10, 20, 50, 100],
};

const CACHE_MS = 60 * 60 * 1000;
const CONCURRENCY = 6;

export type TariffCell = { displays: number; tariff: AndreaniTariff | null; error: string | null };
export type TariffRow = { province: string; city: string; postalCode: string; cells: TariffCell[] };
export type TariffTable = {
  channel: SalesChannel;
  deliveryType: ShippingDeliveryType;
  declaredPerDisplayArs: number;
  sizes: { displays: number; weightKg: number; boxes: number }[];
  rows: TariffRow[];
  fetchedAt: string;
};

const tableCache = new Map<string, { at: number; table: TariffTable }>();

function packageFor(displays: number, declaredPerDisplayArs: number) {
  const boxes = boxesForDisplays(displays);
  return {
    weightGrams: boxes.reduce((sum, box) => sum + box.weightGrams, 0),
    lengthCm: Math.max(...boxes.map((box) => box.lengthCm)),
    widthCm: Math.max(...boxes.map((box) => box.widthCm)),
    heightCm: boxes.reduce((sum, box) => sum + box.heightCm, 0),
    declaredValueArs: Math.round(displays * declaredPerDisplayArs),
    boxes,
  };
}

function errorText(error: unknown) {
  if (error instanceof CarrierError) return error.message;
  return error instanceof Error ? error.message : "No respondió.";
}

async function quoteRaw(postalCode: string, province: string, deliveryType: ShippingDeliveryType, displays: number, declaredPerDisplayArs: number, originPostalCode: string) {
  const json = await requestAndreaniTariff({
    originPostalCode,
    destinationPostalCode: postalCode,
    destinationProvince: province,
    deliveryType,
    pkg: packageFor(displays, declaredPerDisplayArs),
  });
  return { json, tariff: parseAndreaniTariff(json) };
}

async function runLimited<T>(tasks: (() => Promise<T>)[], limit: number) {
  const results: T[] = new Array(tasks.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, tasks.length) }, async () => {
      while (next < tasks.length) {
        const index = next++;
        results[index] = await tasks[index]();
      }
    }),
  );
  return results;
}

function median(values: number[]) {
  const sorted = values.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

// Valor declarado por display sugerido: el precio típico de un display en ese canal (el checkout declara el subtotal).
export async function defaultDeclaredPerDisplay(channel: SalesChannel) {
  if (channel === "WHOLESALE") {
    // Precio de una unidad de venta dividido los displays que trae (composición fija o caja a elección), igual que el checkout.
    const products = await prisma.wholesaleProduct.findMany({
      // Los productos "solo versión nueva" (pedido de prueba, pallet) no mueven el valor sugerido de la web actual.
      where: { active: true, v2Only: false },
      select: { priceArs: true, kind: true, boxDisplays: true, components: { select: { quantity: true } } },
    });
    return median(products.map((product) => product.priceArs / Math.max(1, displaysPerUnit(product))));
  }
  const products = await prisma.product.findMany({ where: { active: true }, select: { priceArs: true, weightGrams: true } });
  return median(
    products
      .filter((product) => !product.weightGrams || Math.round(product.weightGrams / DISPLAY_WEIGHT_GRAMS) <= 1)
      .map((product) => product.priceArs),
  );
}

export async function getTariffContext(channel: SalesChannel) {
  const [settings, declaredPerDisplayArs] = await Promise.all([getShippingSettings(), defaultDeclaredPerDisplay(channel)]);
  const cfg = getAndreaniConfig();
  return {
    channel,
    sizes: TARIFF_SIZES[channel],
    destinations: TARIFF_DESTINATIONS.length,
    declaredPerDisplayArs,
    environment: cfg.environment,
    configured: Boolean(cfg.user && cfg.password && cfg.contractHome),
    branchContract: Boolean(cfg.contractBranch),
    andreaniEnabled: settings.andreaniEnabled,
    carrierPricing: settings.carrierPricing,
    discountPct: Math.min(90, Math.max(0, settings.andreaniDiscountPct)),
    surchargeArs: Math.max(0, settings.andreaniSurchargeArs),
  };
}

export type TariffContext = Awaited<ReturnType<typeof getTariffContext>>;

function assertConfigured() {
  const cfg = getAndreaniConfig();
  if (!cfg.user || !cfg.password || !cfg.contractHome) {
    throw new AppError("Faltan las credenciales o el contrato de Andreani en el servidor.", 400, true);
  }
}

export async function getAndreaniTariffTable(input: {
  channel: SalesChannel;
  deliveryType: ShippingDeliveryType;
  declaredPerDisplayArs: number;
  refresh?: boolean;
}): Promise<TariffTable> {
  assertConfigured();
  const declared = Math.max(0, Math.round(input.declaredPerDisplayArs));
  const key = [input.channel, input.deliveryType, declared].join("|");
  const cached = tableCache.get(key);
  if (!input.refresh && cached && Date.now() - cached.at < CACHE_MS) return cached.table;

  const sizes = TARIFF_SIZES[input.channel];
  const origin = (await getDefaultWarehouse())?.postalCode ?? "";
  const tasks = TARIFF_DESTINATIONS.flatMap((destination) =>
    sizes.map((displays) => async (): Promise<TariffCell> => {
      try {
        const { tariff } = await quoteRaw(destination.postalCode, destination.province, input.deliveryType, displays, declared, origin);
        return { displays, tariff, error: null };
      } catch (error) {
        return { displays, tariff: null, error: errorText(error) };
      }
    }),
  );
  const cells = await runLimited(tasks, CONCURRENCY);
  const table: TariffTable = {
    channel: input.channel,
    deliveryType: input.deliveryType,
    declaredPerDisplayArs: declared,
    sizes: sizes.map((displays) => {
      const boxes = boxesForDisplays(displays);
      return { displays, weightKg: boxes.reduce((sum, box) => sum + box.weightGrams, 0) / 1000, boxes: boxes.length };
    }),
    rows: TARIFF_DESTINATIONS.map((destination, index) => ({ ...destination, cells: cells.slice(index * sizes.length, (index + 1) * sizes.length) })),
    fetchedAt: new Date().toISOString(),
  };
  // Si Andreani no respondió nada (credenciales, caída), no se guarda: el próximo intento vuelve a consultar.
  if (cells.some((cell) => cell.tariff)) tableCache.set(key, { at: Date.now(), table });
  return table;
}

// Un CP puntual, con la respuesta completa de Andreani para cada tamaño.
export async function getAndreaniTariffForPostalCode(input: {
  channel: SalesChannel;
  deliveryType: ShippingDeliveryType;
  declaredPerDisplayArs: number;
  postalCode: string;
}) {
  assertConfigured();
  const postalCode = input.postalCode.replace(/\D/g, "").slice(0, 4);
  if (postalCode.length !== 4) throw new AppError("El CP son 4 números.", 400, true);
  const known = await prisma.postalCode.findFirst({ where: { postalCode }, select: { locality: true, province: true } });
  const province = known?.province ?? "";
  const origin = (await getDefaultWarehouse())?.postalCode ?? "";
  const declared = Math.max(0, Math.round(input.declaredPerDisplayArs));
  const cells = await runLimited(
    TARIFF_SIZES[input.channel].map((displays) => async () => {
      try {
        const { json, tariff } = await quoteRaw(postalCode, province, input.deliveryType, displays, declared, origin);
        return { displays, tariff, raw: json, error: null as string | null };
      } catch (error) {
        return { displays, tariff: null, raw: error instanceof CarrierError ? (error.details ?? null) : null, error: errorText(error) };
      }
    }),
    CONCURRENCY,
  );
  return { postalCode, locality: known?.locality ?? null, province: province || null, cells };
}
