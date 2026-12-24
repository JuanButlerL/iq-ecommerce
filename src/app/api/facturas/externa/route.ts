import { NextResponse } from "next/server";

import { getExternalInvoicingStatus, handleExternalInvoiceRequest, isValidInvoiceApiKey } from "@/features/invoicing/external";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Lo llaman el script de ventas de Mercado Libre y la AppSheet para facturar una venta, anularla con nota de crédito o
// consultar su estado. La clave va en el header x-invoice-key o en el cuerpo (Apps Script).
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }
  const key = request.headers.get("x-invoice-key") ?? (typeof body.key === "string" ? body.key : null);
  if (!isValidInvoiceApiKey(key)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }
  const result = await handleExternalInvoiceRequest(body);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}

// Los scripts preguntan si la facturación está prendida y desde cuándo, así se prende todo junto desde Admin > Facturación.
export async function GET(request: Request) {
  const key = request.headers.get("x-invoice-key") ?? new URL(request.url).searchParams.get("key");
  if (!isValidInvoiceApiKey(key)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }
  return NextResponse.json(await getExternalInvoicingStatus());
}
