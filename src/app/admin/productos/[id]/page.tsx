import { notFound } from "next/navigation";

import { ProductForm } from "@/features/admin/components/product-form";
import { getAdminProductById, getComboProductOptions, getProductStockUsed } from "@/features/products/queries";
import { parseComboOptionIds } from "@/features/catalog/lib/combo";
import { dateToArgentinaLocal } from "@/lib/validations/product";
import { requireAdminSection } from "@/lib/auth/admin";

export default async function AdminEditProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdminSection("products");
  const { id } = await params;
  const product = await getAdminProductById(id);

  if (!product) {
    notFound();
  }

  const [comboProductOptions, stockUsed] = await Promise.all([
    getComboProductOptions(),
    product.stockLimit != null ? getProductStockUsed(product.id) : Promise.resolve(null),
  ]);

  return (
    <ProductForm
      mode="edit"
      productId={product.id}
      comboProductOptions={comboProductOptions}
      stockUsed={stockUsed}
      initialValue={{
        name: product.name,
        slug: product.slug,
        homeVarietyLabel: product.homeVarietyLabel,
        shortDescription: product.shortDescription,
        longDescription: product.longDescription,
        priceArs: product.priceArs,
        colorTheme: product.colorTheme,
        visualAccentHex: product.visualAccentHex,
        visualSurfaceHex: product.visualSurfaceHex,
        visualTextHex: product.visualTextHex,
        active: product.active,
        visible: product.visible,
        manualSoldOut: product.manualSoldOut,
        featured: product.featured,
        sortOrder: product.sortOrder,
        weightGrams: product.weightGrams,
        lengthCm: product.lengthCm,
        widthCm: product.widthCm,
        heightCm: product.heightCm,
        comboDisplays: product.comboDisplays,
        comboOptionProductIds: parseComboOptionIds(product.comboOptionProductIds),
        comboAllowRepeat: product.comboAllowRepeat,
        comboGiftLabel: product.comboGiftLabel,
        comboAllowCoupons: product.comboAllowCoupons,
        stockLimit: product.stockLimit,
        maxPerOrder: product.maxPerOrder,
        saleStartsAt: dateToArgentinaLocal(product.saleStartsAt),
        saleEndsAt: dateToArgentinaLocal(product.saleEndsAt),
        images: product.images.map((image) => ({
          filePath: image.filePath,
          publicUrl: image.publicUrl,
          altText: image.altText,
          sortOrder: image.sortOrder,
          isPrimary: image.isPrimary,
        })),
      }}
    />
  );
}
