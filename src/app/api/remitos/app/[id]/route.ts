import { NextResponse } from "next/server";

import { buildAppRemitoPdf, isValidAppRemitoToken } from "@/features/wholesale/remito";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// PDF de un remito emitido desde la AppSheet, con enlace firmado (sin el token correcto responde 404).
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(request.url);

  if (!UUID.test(id) || !isValidAppRemitoToken(id, url.searchParams.get("token"))) {
    return new NextResponse("Not found", { status: 404 });
  }

  const result = await buildAppRemitoPdf(id);
  if (!result) {
    return new NextResponse("Not found", { status: 404 });
  }

  return new NextResponse(Buffer.from(result.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${url.searchParams.get("descargar") === "1" ? "attachment" : "inline"}; filename="${result.fileName}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
