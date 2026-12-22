import { NextResponse } from "next/server";

import { getArcaConfig } from "@/features/invoicing/arca/config";
import { buildInvoicePdf, invoiceToken } from "@/features/invoicing/pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// PDF de una factura o nota de crédito, con enlace firmado (sin el token correcto responde 404). Lo usan el admin, el mail
// al cliente y la app de operaciones.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  if (!UUID.test(id) || !token || token !== invoiceToken(id)) {
    return new NextResponse("Not found", { status: 404 });
  }

  const result = await buildInvoicePdf(id, getArcaConfig().cuit);
  if (!result) return new NextResponse("Not found", { status: 404 });

  return new NextResponse(Buffer.from(result.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${url.searchParams.get("descargar") === "1" ? "attachment" : "inline"}; filename="${result.fileName}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
