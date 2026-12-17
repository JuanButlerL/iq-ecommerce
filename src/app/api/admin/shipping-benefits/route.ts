import { parseShippingBenefits, saveShippingBenefits } from "@/features/shipping/benefits";
import { assertAdminSection } from "@/lib/auth/admin";
import { env } from "@/lib/env";
import { routeError, routeOk } from "@/lib/http/route";
import { isSameOriginRequest } from "@/lib/security/rate-limit";

// Admin > Envíos (tienda y mayoristas): envío gratis desde y descuento parcial, en un solo lugar.
export async function POST(request: Request) {
  try {
    if (!isSameOriginRequest(request, env.NEXT_PUBLIC_SITE_URL)) {
      return Response.json({ error: "Origen no permitido." }, { status: 403 });
    }
    const data = parseShippingBenefits(await request.json());
    await assertAdminSection(data.channel === "WHOLESALE" ? "wholesale" : "shipping");
    await saveShippingBenefits(data);
    return routeOk({ success: true });
  } catch (error) {
    return routeError(error);
  }
}
