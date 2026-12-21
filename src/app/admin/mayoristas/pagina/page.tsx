import { parsePageTab } from "@/features/wholesale-v2/admin-tabs";
import { WholesaleV2ContentAdminPanel } from "@/features/wholesale-v2/components/content-admin-panel";
import { getWholesaleV2Content } from "@/features/wholesale-v2/content-store";
import { getStoreSettings } from "@/features/settings/queries";
import { wholesaleStepNumber } from "@/features/wholesale/bundles";
import { getPublicWholesaleProducts, toWholesaleSaleProduct } from "@/features/wholesale/products";
import { getWholesaleContent } from "@/features/wholesale/queries";
import { requireAdminSection } from "@/lib/auth/admin";

export const dynamic = "force-dynamic";

// Admin > Mayorista > Página: todos los textos, descargables y preguntas de /mayoristas, más la publicación.
export default async function AdminWholesalePagePage({ searchParams }: { searchParams: Promise<{ seccion?: string }> }) {
  await requireAdminSection("wholesale");
  const [content, legacy, settings, products, { seccion }] = await Promise.all([
    getWholesaleV2Content(),
    getWholesaleContent(),
    getStoreSettings(),
    getPublicWholesaleProducts(),
    searchParams,
  ]);
  // Pasos de la escalera, para cargar el % de margen de cada uno.
  const steps = products
    .map(toWholesaleSaleProduct)
    .map((product) => ({ product, step: wholesaleStepNumber(product) }))
    .filter((entry): entry is typeof entry & { step: number } => entry.step != null)
    .sort((a, b) => a.step - b.step)
    .map(({ product }) => ({
      id: product.id,
      name: product.name,
      perUnit: product.priceArs / Math.max(1, product.displays * Math.max(1, product.unitsPerDisplay)),
    }));

  return (
    <WholesaleV2ContentAdminPanel
      content={content}
      initialTab={parsePageTab(seccion)}
      steps={steps}
      publishing={{
        content: { ...legacy, accessPasswordHash: "" },
        hasAccessPassword: Boolean(legacy.accessPasswordHash),
        storeWhatsapp: settings?.whatsappNumber ?? null,
      }}
    />
  );
}
