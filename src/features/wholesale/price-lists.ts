import { revalidatePath } from "next/cache";
import { Prisma, type WholesalePriceList, type WholesalePriceListItem } from "@prisma/client";

import type { WholesalePriceListTerms } from "@/features/wholesale/pricing";
import { prisma } from "@/lib/db/prisma";
import { AppError } from "@/lib/errors/app-error";
import { wholesalePriceListSchema } from "@/lib/validations/wholesale-price-list";

// Listas de precios mayoristas. El cliente sin lista paga el precio de cada producto ("Comercio").

export type WholesalePriceListWithPrices = WholesalePriceList & { prices: Pick<WholesalePriceListItem, "wholesaleProductId" | "priceArs">[] };

export const WHOLESALE_PRICE_LIST_INCLUDE = { prices: { select: { wholesaleProductId: true, priceArs: true } } } as const;

export function toPriceListTerms(list: WholesalePriceListWithPrices | null | undefined): WholesalePriceListTerms | null {
  if (!list) return null;
  return {
    id: list.id,
    name: list.name,
    minDisplays: list.minDisplays,
    prices: Object.fromEntries(list.prices.map((price) => [price.wholesaleProductId, price.priceArs])),
  };
}

export async function getWholesalePriceListsForAdmin() {
  return prisma.wholesalePriceList.findMany({
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: { ...WHOLESALE_PRICE_LIST_INCLUDE, _count: { select: { customers: true } } },
  });
}

// Para el selector de la ficha del cliente.
export async function getWholesalePriceListOptions() {
  return prisma.wholesalePriceList.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, name: true } });
}

function parsePriceList(payload: unknown) {
  const parsed = wholesalePriceListSchema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError(parsed.error.issues[0]?.message ?? "Revisá la lista de precios.", 400, true);
  }
  return parsed.data;
}

function toFriendlyError(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return new AppError("Ya hay una lista con ese nombre.", 409, true);
    if (error.code === "P2003") return new AppError("Uno de los productos ya no existe. Recargá la página.", 400, true);
  }
  return error;
}

function revalidatePriceLists() {
  revalidatePath("/admin/mayoristas/listas");
  revalidatePath("/admin/mayoristas/clientes");
  revalidatePath("/mayoristas/carrito");
}

export async function createWholesalePriceList(payload: unknown) {
  const data = parsePriceList(payload);
  try {
    const last = await prisma.wholesalePriceList.aggregate({ _max: { sortOrder: true } });
    const created = await prisma.wholesalePriceList.create({
      data: {
        name: data.name,
        minDisplays: data.minDisplays,
        sortOrder: (last._max.sortOrder ?? 0) + 1,
        prices: { create: data.prices.map((price) => ({ wholesaleProductId: price.wholesaleProductId, priceArs: price.priceArs })) },
      },
    });
    revalidatePriceLists();
    return { id: created.id };
  } catch (error) {
    throw toFriendlyError(error);
  }
}

// Guarda la lista completa: los precios que no vienen se borran (ese producto vuelve a su precio de siempre).
export async function updateWholesalePriceList(id: string, payload: unknown) {
  const data = parsePriceList(payload);
  try {
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.wholesalePriceList.updateMany({ where: { id }, data: { name: data.name, minDisplays: data.minDisplays } });
      if (count === 0) throw new AppError("La lista no existe o fue borrada.", 404, true);
      await tx.wholesalePriceListItem.deleteMany({ where: { priceListId: id } });
      if (data.prices.length > 0) {
        await tx.wholesalePriceListItem.createMany({
          data: data.prices.map((price) => ({ priceListId: id, wholesaleProductId: price.wholesaleProductId, priceArs: price.priceArs })),
        });
      }
    });
  } catch (error) {
    throw toFriendlyError(error);
  }
  revalidatePriceLists();
}

// Solo se borra una lista sin clientes: así nadie cambia de precio sin que se lo cambies a mano.
export async function deleteWholesalePriceList(id: string) {
  const customers = await prisma.wholesaleCustomer.count({ where: { priceListId: id } });
  if (customers > 0) {
    throw new AppError(`La lista tiene ${customers} cliente${customers === 1 ? "" : "s"}. Pasalos a otra lista antes de borrarla.`, 409, true);
  }
  const { count } = await prisma.wholesalePriceList.deleteMany({ where: { id } });
  if (count === 0) throw new AppError("La lista no existe o ya fue borrada.", 404, true);
  revalidatePriceLists();
}
