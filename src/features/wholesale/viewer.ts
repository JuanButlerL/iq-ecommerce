import { getTrustedWholesaleCustomerIds } from "@/features/wholesale/device";
import { WHOLESALE_CUSTOMER_PROFILE_INCLUDE } from "@/features/wholesale/identify";
import { toPriceListTerms } from "@/features/wholesale/price-lists";
import { resolveWholesaleMinDisplays, resolveWholesaleUnitPrice, type WholesalePriceListTerms } from "@/features/wholesale/pricing";
import { prisma } from "@/lib/db/prisma";

// Quién está mirando /mayoristas: el último cliente con el que este navegador se identificó (email + CUIT).
// Con él, la landing y las fichas muestran sus precios y su mínimo. Sin cookie, los precios de siempre.
export type WholesaleViewer = {
  customerId: string;
  name: string;
  priceList: WholesalePriceListTerms | null;
  extraDiscountPercentage: number;
};

export async function getWholesaleViewer(): Promise<WholesaleViewer | null> {
  const ids = await getTrustedWholesaleCustomerIds();
  if (ids.length === 0) return null;

  const customers = await prisma.wholesaleCustomer.findMany({ where: { id: { in: ids }, active: true }, include: WHOLESALE_CUSTOMER_PROFILE_INCLUDE });
  // El primero de la cookie es el último que se identificó.
  const customer = ids.map((id) => customers.find((entry) => entry.id === id)).find((entry) => entry !== undefined);
  if (!customer) return null;

  return {
    customerId: customer.id,
    name: customer.businessName || customer.legalName || customer.contactName,
    priceList: toPriceListTerms(customer.priceList),
    extraDiscountPercentage: Number(customer.extraDiscountPercentage),
  };
}

export function applyWholesalePriceList<T extends { id: string; priceArs: number }>(products: T[], priceList: WholesalePriceListTerms | null | undefined): T[] {
  if (!priceList) return products;
  return products.map((product) => ({ ...product, priceArs: resolveWholesaleUnitPrice(product, priceList) }));
}

export function getViewerMinDisplays(globalMinDisplays: number, viewer: WholesaleViewer | null) {
  return resolveWholesaleMinDisplays(globalMinDisplays, viewer?.priceList);
}
