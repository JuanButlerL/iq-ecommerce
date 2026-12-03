import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { appLabelRequestSchema, createAppLabel } from "@/features/logistics/app-labels";
import { routeError, routeOk } from "@/lib/http/route";
import { consumeRateLimit, getRequestIp } from "@/lib/security/rate-limit";

// La app (script de etiquetas de Google) pide la etiqueta Andreani de un pedido cargado en AppSheet.
// Protegido con una clave compartida (APP_LABELS_SECRET) que solo tienen el servidor y el script.
function authorized(request: Request) {
  const secret = process.env.APP_LABELS_SECRET?.trim();
  const given = request.headers.get("x-app-labels-key")?.trim() ?? "";
  if (!secret || secret.length < 24 || given.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(secret));
}

export async function POST(request: Request) {
  try {
    const allowed = await consumeRateLimit({ scope: "app-labels-ip", identifier: getRequestIp(request), limit: 60, windowSeconds: 10 * 60 });
    if (!allowed) return NextResponse.json({ error: "Demasiados pedidos seguidos. Esperá unos minutos." }, { status: 429 });
    if (!authorized(request)) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
    const parsed = appLabelRequestSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues.map((issue) => issue.message).join(" ") }, { status: 400 });
    }
    return routeOk(await createAppLabel(parsed.data));
  } catch (error) {
    return routeError(error);
  }
}
