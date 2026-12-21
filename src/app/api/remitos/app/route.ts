import { NextResponse } from "next/server";

import { isValidAppRemitoApiKey, issueAppRemito } from "@/features/wholesale/remito";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Lo llama el script "Remitos" de la AppSheet (botón Generar Remito R): pide el número de la serie única y el enlace al PDF.
// Apps Script no manda headers propios con facilidad en todos los casos, así que la clave puede ir en el header o en el cuerpo.
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const key = request.headers.get("x-remito-key") ?? (typeof body.key === "string" ? body.key : null);
  if (!isValidAppRemitoApiKey(key)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const result = await issueAppRemito(body);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
