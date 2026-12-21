import { NextResponse } from "next/server";

import { buildRemitoPdf, isValidRemitoToken } from "@/features/wholesale/remito";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// PDF del remito automático. Lo descarga el script de la app de operaciones (movements_docs) y el admin del pedido,
// con un enlace firmado por pedido: sin el token correcto responde 404.
export async function GET(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const token = new URL(request.url).searchParams.get("token");

  if (!UUID.test(orderId) || !isValidRemitoToken(orderId, token)) {
    return new NextResponse("Not found", { status: 404 });
  }

  const result = await buildRemitoPdf(orderId);
  if (!result) {
    return new NextResponse("Not found", { status: 404 });
  }

  const download = new URL(request.url).searchParams.get("descargar") === "1";
  return new NextResponse(Buffer.from(result.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${result.fileName}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
