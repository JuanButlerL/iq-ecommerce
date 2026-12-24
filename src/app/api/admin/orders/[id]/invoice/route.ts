import { z } from "zod";

import { ensureOrderInvoice, issueCreditNote, retryInvoice, setOrderTestFlag } from "@/features/invoicing/invoice-service";
import { getActiveArcaConfig } from "@/features/invoicing/arca/config";
import { assertAdminSection } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors/app-error";
import { routeError, routeOk } from "@/lib/http/route";
import { isSameOriginRequest } from "@/lib/security/rate-limit";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("issue") }),
  z.object({ action: z.literal("retry"), invoiceId: z.string().uuid() }),
  z.object({ action: z.literal("credit-note"), invoiceId: z.string().uuid(), reason: z.string().trim().min(3).max(300) }),
  z.object({ action: z.literal("test-flag"), isTest: z.boolean() }),
]);

// Acciones de facturación del detalle del pedido: facturar, reintentar, anular con nota de crédito y marcar como prueba.
export async function POST(request: Request, { params }: Params) {
  try {
    if (!isSameOriginRequest(request, env.NEXT_PUBLIC_SITE_URL)) {
      return Response.json({ error: "Origen no permitido." }, { status: 403 });
    }
    const session = await assertAdminSection("orders");
    const { id } = await params;
    const body = bodySchema.parse(await request.json());
    const by = session.adminUser.email;

    if (body.action === "test-flag") {
      await setOrderTestFlag(id, body.isTest);
      return routeOk({ success: true });
    }
    if (!(await getActiveArcaConfig()).enabled) throw new AppError("La facturación automática está apagada (Admin > Facturación).", 409);

    if (body.action === "issue") {
      const invoice = await ensureOrderInvoice(id, by, true);
      if (!invoice) throw new AppError("Este pedido todavía no se puede facturar (sin pago, de prueba o anterior al inicio de la facturación).", 409);
      return routeOk({ status: invoice.status, error: invoice.lastError });
    }

    const invoice = await prisma.invoice.findFirst({ where: { id: body.invoiceId, orderId: id } });
    if (!invoice) throw new AppError("Comprobante no encontrado.", 404);

    if (body.action === "retry") {
      const result = await retryInvoice(invoice.id);
      return routeOk({ status: result.status, error: result.lastError });
    }

    try {
      const note = await issueCreditNote(invoice.id, body.reason, by);
      return routeOk({ status: note.status, error: note.lastError });
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : "No se pudo emitir la nota de crédito.", 409);
    }
  } catch (error) {
    return routeError(error);
  }
}
