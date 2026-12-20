import { parsePageTab } from "@/features/wholesale-v2/admin-tabs";
import { WholesaleV2ContentAdminPanel } from "@/features/wholesale-v2/components/content-admin-panel";
import { getWholesaleV2Content } from "@/features/wholesale-v2/content-store";
import { getStoreSettings } from "@/features/settings/queries";
import { getWholesaleContent } from "@/features/wholesale/queries";
import { requireAdminSection } from "@/lib/auth/admin";

export const dynamic = "force-dynamic";

// Admin > Mayorista > Página: todos los textos, descargables y preguntas de /mayoristas, más la publicación.
export default async function AdminWholesalePagePage({ searchParams }: { searchParams: Promise<{ seccion?: string }> }) {
  await requireAdminSection("wholesale");
  const [content, legacy, settings, { seccion }] = await Promise.all([getWholesaleV2Content(), getWholesaleContent(), getStoreSettings(), searchParams]);

  return (
    <WholesaleV2ContentAdminPanel
      content={content}
      initialTab={parsePageTab(seccion)}
      publishing={{
        content: { ...legacy, accessPasswordHash: "" },
        hasAccessPassword: Boolean(legacy.accessPasswordHash),
        storeWhatsapp: settings?.whatsappNumber ?? null,
      }}
    />
  );
}
