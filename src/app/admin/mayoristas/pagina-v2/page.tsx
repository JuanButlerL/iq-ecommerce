import { WholesaleV2ContentAdminPanel } from "@/features/wholesale-v2/components/content-admin-panel";
import { getWholesaleV2Content } from "@/features/wholesale-v2/content-store";
import { requireAdminSection } from "@/lib/auth/admin";

export const dynamic = "force-dynamic";

export default async function AdminWholesaleV2PagePage() {
  await requireAdminSection("wholesale");
  const content = await getWholesaleV2Content();
  return <WholesaleV2ContentAdminPanel content={content} />;
}
