import { z } from "zod";

import { getAndreaniTariffForPostalCode, getAndreaniTariffTable } from "@/features/logistics/andreani-tariff";
import { assertAdminSection } from "@/lib/auth/admin";
import { env } from "@/lib/env";
import { routeError, routeOk } from "@/lib/http/route";
import { isSameOriginRequest } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";
// Hasta 100 consultas a Andreani (25 provincias x 4 tamaños, de a 6 a la vez).
export const maxDuration = 60;

const schema = z.object({
  channel: z.enum(["RETAIL", "WHOLESALE"]),
  deliveryType: z.enum(["HOME", "BRANCH"]),
  declaredPerDisplayArs: z.coerce.number().int().min(0).max(10_000_000),
  postalCode: z.string().trim().max(10).optional(),
  refresh: z.boolean().optional(),
});

// Admin > Envíos (minorista y mayorista): tarifario crudo de Andreani. Solo lectura.
export async function POST(request: Request) {
  try {
    if (!isSameOriginRequest(request, env.NEXT_PUBLIC_SITE_URL)) {
      return Response.json({ error: "Origen no permitido." }, { status: 403 });
    }
    const input = schema.parse(await request.json());
    await assertAdminSection(input.channel === "WHOLESALE" ? "wholesale" : "shipping");
    if (input.postalCode) {
      return routeOk(await getAndreaniTariffForPostalCode({ ...input, postalCode: input.postalCode }));
    }
    return routeOk(await getAndreaniTariffTable(input));
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json({ error: error.issues[0]?.message ?? "Revisá los datos." }, { status: 400 });
    }
    return routeError(error);
  }
}
