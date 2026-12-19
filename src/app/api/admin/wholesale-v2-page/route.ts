import { saveWholesaleV2Content } from "@/features/wholesale-v2/content-store";
import { assertAdminSection } from "@/lib/auth/admin";
import { routeError, routeOk } from "@/lib/http/route";

export async function PUT(request: Request) {
  try {
    await assertAdminSection("wholesale");
    await saveWholesaleV2Content(await request.json());
    return routeOk({ success: true });
  } catch (error) {
    return routeError(error);
  }
}
