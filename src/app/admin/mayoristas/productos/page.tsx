import { WholesaleProductsAdminPanel } from "@/features/admin/components/wholesale-products-admin-panel";
import { parseWholesaleMedia } from "@/features/wholesale-v2/media";
import { parseShippingTiers } from "@/features/wholesale-v2/shipping-tiers";
import { getAdminWholesaleProducts } from "@/features/wholesale/products";
import { getWholesaleSettings } from "@/features/wholesale/settings";
import { requireAdminSection } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";

export default async function AdminWholesaleProductsPage() {
  await requireAdminSection("wholesale");
  const [products, retailProducts, settings] = await Promise.all([
    getAdminWholesaleProducts(),
    prisma.product.findMany({ select: { id: true, name: true, priceArs: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    getWholesaleSettings(),
  ]);

  return (
    <WholesaleProductsAdminPanel
      minDisplays={settings.minDisplays}
      retailProducts={retailProducts}
      products={products.map((product) => ({
        id: product.id,
        name: product.name,
        description: product.description,
        label: product.label,
        subtitle: product.subtitle,
        priceNote: product.priceNote,
        buttonLabel: product.buttonLabel,
        linkLabel: product.linkLabel,
        imageUrl: product.imageUrl,
        imageAlt: product.imageAlt,
        priceArs: product.priceArs,
        unitsPerDisplay: product.unitsPerDisplay,
        active: product.active,
        soldOut: product.soldOut,
        highlighted: product.highlighted,
        kind: product.kind,
        boxDisplays: product.boxDisplays,
        components: product.components.map((component) => ({ productId: component.productId, quantity: component.quantity })),
        v2Only: product.v2Only,
        stepNumber: product.stepNumber,
        stepName: product.stepName,
        stepHeadline: product.stepHeadline,
        firstPurchaseOnly: product.firstPurchaseOnly,
        shippingTiers: parseShippingTiers(product.shippingTiers),
        media: parseWholesaleMedia(product.media),
        imageFit: product.imageFit === "cover" ? ("cover" as const) : ("contain" as const),
      }))}
    />
  );
}
