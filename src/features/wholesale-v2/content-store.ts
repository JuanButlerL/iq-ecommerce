import { revalidatePath } from "next/cache";
import { cache } from "react";

import { parseWholesaleV2Content, wholesaleV2ContentSchema, type WholesaleV2Content } from "@/features/wholesale-v2/content";
import { prisma } from "@/lib/db/prisma";
import { AppError } from "@/lib/errors/app-error";

const ROW_ID = "v2";

export const getWholesaleV2Content = cache(async (): Promise<WholesaleV2Content> => {
  const row = await prisma.wholesalePage.findUnique({ where: { id: ROW_ID } });
  return parseWholesaleV2Content(row?.content);
});

export async function saveWholesaleV2Content(payload: unknown) {
  const parsed = wholesaleV2ContentSchema.safeParse(payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new AppError(issue ? `${issue.message} (${issue.path.join(" › ")})` : "Datos de la página incompletos.", 400, true);
  }
  await prisma.wholesalePage.upsert({
    where: { id: ROW_ID },
    create: { id: ROW_ID, content: parsed.data },
    update: { content: parsed.data },
  });
  revalidatePath("/mayoristas-v2");
  revalidatePath("/admin/mayoristas/pagina-v2");
}
