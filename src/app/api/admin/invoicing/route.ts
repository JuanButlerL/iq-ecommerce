import { z } from "zod";

import { createCertificateRequest, saveCertificate, setInvoicingSwitch, testArcaConnection } from "@/features/invoicing/admin-settings";
import { assertAdminSection } from "@/lib/auth/admin";
import { env } from "@/lib/env";
import { routeError, routeOk } from "@/lib/http/route";
import { isSameOriginRequest } from "@/lib/security/rate-limit";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create-request") }),
  z.object({ action: z.literal("save-certificate"), certificate: z.string().min(100).max(20000) }),
  z.object({ action: z.literal("test") }),
  z.object({ action: z.literal("switch"), on: z.boolean() }),
]);

// Acciones de Admin > Facturación: pedido de certificado, certificado de ARCA, prueba de conexión e interruptor.
export async function POST(request: Request) {
  try {
    if (!isSameOriginRequest(request, env.NEXT_PUBLIC_SITE_URL)) {
      return Response.json({ error: "Origen no permitido." }, { status: 403 });
    }
    const session = await assertAdminSection("orders");
    const by = session.adminUser.email;
    const body = bodySchema.parse(await request.json());
    if (body.action === "create-request") return routeOk({ csr: await createCertificateRequest(by) });
    if (body.action === "save-certificate") {
      await saveCertificate(body.certificate, by);
      return routeOk({ success: true });
    }
    if (body.action === "test") return routeOk(await testArcaConnection(by));
    await setInvoicingSwitch(body.on, by);
    return routeOk({ success: true });
  } catch (error) {
    return routeError(error);
  }
}
