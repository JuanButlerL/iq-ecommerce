import { Prisma } from "@prisma/client";

import { sendEmail } from "@/features/email/provider";
import { getShippingSettings } from "@/features/logistics/settings";
import { shippingCopyRecipients } from "@/features/logistics/shipping-email";
import { buildWholesaleOrderAdminEmail, buildWholesaleOrderCustomerEmail, type WholesaleOrderEmailData } from "@/features/wholesale/order-email";
import { getWholesaleSettings } from "@/features/wholesale/settings";
import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";

// Mails de un pedido mayorista, una sola vez, cuando el pago está confirmado o el comprobante subido (pago
// diferido: al crear el pedido). Como en la tienda, cada persona recibe UN mail por pedido y el equipo recibe el
// mismo mail que el cliente:
// - Con envío por la web: el cliente recibe "Tu pedido está confirmado" de logística, con copia oculta a la lista
//   de Admin > Logística. El aviso interno solo va a quien no esté en esa copia.
// - Sin envío por la web: el cliente recibe "Recibimos tu pedido mayorista" con copia oculta a la lista de aviso de
//   Admin > Mayoristas, y no sale aviso interno aparte.
// Nunca hace fallar el pago ni la subida del comprobante.
export async function sendWholesaleOrderConfirmationEmails(orderId: string) {
  try {
    if (!env.canSendEmail) return false;
    // Se reserva antes de mandar: si dos avisos llegan juntos, salen una sola vez.
    const claimed = await prisma.order.updateMany({
      where: { id: orderId, channel: "WHOLESALE", customerConfirmationSentAt: null, wholesaleEmailPayload: { not: Prisma.DbNull } },
      data: { customerConfirmationSentAt: new Date() },
    });
    if (claimed.count === 0) return false;
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: { publicOrderNumber: true, wholesaleEmailPayload: true, shipment: { select: { id: true } } },
    });
    const raw = order?.wholesaleEmailPayload as (Omit<WholesaleOrderEmailData, "createdAt"> & { createdAt: string }) | null;
    if (!order || !raw) return false;
    const data: WholesaleOrderEmailData = { ...raw, createdAt: new Date(raw.createdAt) };
    const settings = await getWholesaleSettings();
    const siteUrl = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");

    if (order.shipment) {
      const shippingCopy = (await getShippingSettings().catch(() => null))?.shippingEmailBcc ?? null;
      const internal = shippingCopyRecipients(settings.orderNotificationEmails, shippingCopyRecipients([shippingCopy])?.split(", ") ?? []);
      if (internal) {
        const adminEmail = buildWholesaleOrderAdminEmail(data, { adminUrl: `${siteUrl}/admin/pedidos/${orderId}` });
        for (const to of internal.split(", ")) {
          try {
            await sendEmail({
              fromEmail: env.EMAIL_FROM_DEFAULT,
              senderName: "IQ Kids Mayoristas",
              replyToEmail: data.email,
              to,
              subject: adminEmail.subject,
              html: adminEmail.html,
              text: adminEmail.text,
            });
          } catch (error) {
            console.error("wholesale order email failed", { orderId, to, error });
          }
        }
      }
      return true;
    }

    const email = buildWholesaleOrderCustomerEmail(data, { orderUrl: `${siteUrl}/mayoristas/pedido/${order.publicOrderNumber}` });
    await sendEmail({
      fromEmail: env.EMAIL_FROM_DEFAULT,
      senderName: "IQ Kids Mayoristas",
      replyToEmail: settings.orderNotificationEmails[0] ?? undefined,
      to: data.email,
      bccEmail: shippingCopyRecipients(settings.orderNotificationEmails, [data.email]),
      subject: email.subject,
      html: email.html,
      text: email.text,
    });
    return true;
  } catch (error) {
    console.error("wholesale confirmation emails failed", { orderId, error });
    return false;
  }
}
