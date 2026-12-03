import { forgetWholesaleDevice } from "@/features/wholesale/device";
import { routeError, routeOk } from "@/lib/http/route";

// "No soy yo" en /mayoristas: se olvida el cliente de este navegador y vuelven los precios de siempre.
export async function POST() {
  try {
    await forgetWholesaleDevice();
    return routeOk({ success: true });
  } catch (error) {
    return routeError(error);
  }
}
