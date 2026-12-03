import { createWholesalePriceList } from "@/features/wholesale/price-lists";
import { assertAdminSection } from "@/lib/auth/admin";
import { routeError, routeOk } from "@/lib/http/route";

export async function POST(request: Request) {
  try {
    await assertAdminSection("wholesale");
    return routeOk(await createWholesalePriceList(await request.json()));
  } catch (error) {
    return routeError(error);
  }
}
