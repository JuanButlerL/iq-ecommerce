import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { graphRequest } from "@/lib/integrations/whatsapp/graph";

// El numero de avisos (+54 9 11 7651-2762) no lo atiende nadie: a quien le escribe se le
// contesta una vez cada 24 h derivandolo a Nico. Nunca responde por el numero de Nico.
export const AUTOREPLY_TEXT =
  "¡Hola! Este número solo envía avisos y no recibe consultas. Escribile a Nico acá: https://wa.me/5491173933235";

export const AUTOREPLY_FIELD = "autoreply_sent";

// Numero de Nico (coexistencia con la app WhatsApp Business): lo atiende una persona.
const PROTECTED_PHONE_NUMBER_IDS = new Set(["1067901893077644"]);
// Respuestas a plantillas (botones, listas, Flows) y reacciones no son consultas sueltas: no se contestan.
const SKIPPED_MESSAGE_TYPES = new Set(["reaction", "system", "unsupported", "ephemeral", "interactive", "button", "order"]);
const WINDOW_MS = 24 * 60 * 60 * 1000;

type IncomingMessage = { id?: string; from?: string; type?: string; context?: Record<string, unknown> };

export type AutoreplyChange = {
  field?: string;
  value?: {
    metadata?: { phone_number_id?: string };
    messages?: IncomingMessage[];
  };
};

export type AutoreplyResult = { sent: number; skipped: number; failed: number };

export async function sendAutoreplies(changes: AutoreplyChange[], wabaId: string | null = null): Promise<AutoreplyResult> {
  const result: AutoreplyResult = { sent: 0, skipped: 0, failed: 0 };
  const phoneNumberId = env.WHATSAPP_AUTOREPLY_PHONE_NUMBER_ID?.trim();
  const token = env.WHATSAPP_AUTOREPLY_ACCESS_TOKEN?.trim();

  if (!phoneNumberId || !token || PROTECTED_PHONE_NUMBER_IDS.has(phoneNumberId)) {
    return result;
  }

  // Un remitente por cuerpo: si manda varios mensajes juntos se contesta uno solo.
  const pending = new Map<string, IncomingMessage>();

  for (const change of changes) {
    if (change.field !== "messages" || change.value?.metadata?.phone_number_id !== phoneNumberId) {
      continue;
    }

    for (const message of change.value?.messages ?? []) {
      const from = message.from?.trim();

      // Con context es una respuesta (o reenvio) de un mensaje nuestro, por ejemplo la encuesta.
      if (!from || !message.id || SKIPPED_MESSAGE_TYPES.has(message.type ?? "") || message.context) {
        result.skipped += 1;
        continue;
      }

      if (!pending.has(from)) {
        pending.set(from, message);
      }
    }
  }

  for (const [waId, message] of pending) {
    try {
      const outcome = await replyOnce(phoneNumberId, token, waId, message.id as string, wabaId);
      result[outcome] += 1;
    } catch (error) {
      result.failed += 1;
      console.error("[whatsapp] respuesta automatica fallida", error instanceof Error ? error.message : error);
    }
  }

  return result;
}

async function replyOnce(phoneNumberId: string, token: string, waId: string, messageId: string, wabaId: string | null) {
  const recent = await prisma.whatsappWebhookEvent.findFirst({
    where: {
      field: AUTOREPLY_FIELD,
      phoneNumberId,
      processingStatus: { in: ["RECEIVED", "PROCESSED"] },
      createdAt: { gte: new Date(Date.now() - WINDOW_MS) },
      payload: { path: ["wa_id"], equals: waId },
    },
    select: { id: true },
  });

  if (recent) {
    return "skipped" as const;
  }

  // La marca va antes del envio y por id del mensaje: si Meta reintenta el mismo webhook no se duplica.
  const claim = await prisma.whatsappWebhookEvent.createMany({
    data: [
      {
        dedupeKey: `${AUTOREPLY_FIELD}:${messageId}`,
        object: "whatsapp_business_account",
        field: AUTOREPLY_FIELD,
        wabaId,
        phoneNumberId,
        payload: { wa_id: waId, in_reply_to: messageId },
      },
    ],
    skipDuplicates: true,
  });

  if (claim.count === 0) {
    return "skipped" as const;
  }

  try {
    await graphRequest(`${phoneNumberId}/messages`, {
      method: "POST",
      token,
      body: {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: waId,
        type: "text",
        text: { preview_url: true, body: AUTOREPLY_TEXT },
      },
    });
  } catch (error) {
    await prisma.whatsappWebhookEvent
      .update({
        where: { dedupeKey: `${AUTOREPLY_FIELD}:${messageId}` },
        data: {
          processingStatus: "FAILED",
          processedAt: new Date(),
          errorMessage: (error instanceof Error ? error.message : String(error)).slice(0, 500),
        },
      })
      .catch(() => undefined);
    throw error;
  }

  await prisma.whatsappWebhookEvent.update({
    where: { dedupeKey: `${AUTOREPLY_FIELD}:${messageId}` },
    data: { processingStatus: "PROCESSED", processedAt: new Date() },
  });

  return "sent" as const;
}
