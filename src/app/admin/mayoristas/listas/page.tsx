import { WholesalePriceListsPanel } from "@/features/admin/components/wholesale-price-lists-panel";
import { getWholesalePriceListsForAdmin } from "@/features/wholesale/price-lists";
import { getWholesaleSettings } from "@/features/wholesale/settings";
import { requireAdminSection } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";

export default async function AdminWholesalePriceListsPage() {
  await requireAdminSection("wholesale");
  const [lists, products, settings, customersWithoutList] = await Promise.all([
    getWholesalePriceListsForAdmin(),
    prisma.wholesaleProduct.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, name: true, priceArs: true, active: true, kind: true, boxDisplays: true, components: { select: { quantity: true } } },
    }),
    getWholesaleSettings(),
    prisma.wholesaleCustomer.count({ where: { priceListId: null } }),
  ]);

  return (
    <WholesalePriceListsPanel
      globalMinDisplays={settings.minDisplays}
      customersWithoutList={customersWithoutList}
      products={products.map((product) => ({
        id: product.id,
        name: product.name,
        priceArs: product.priceArs,
        active: product.active,
        displays: product.kind === "CUSTOM" ? product.boxDisplays : Math.max(1, product.components.reduce((sum, component) => sum + component.quantity, 0)),
      }))}
      lists={lists.map((list) => ({
        id: list.id,
        name: list.name,
        minDisplays: list.minDisplays,
        customers: list._count.customers,
        prices: Object.fromEntries(list.prices.map((price) => [price.wholesaleProductId, price.priceArs])),
      }))}
    />
  );
}
