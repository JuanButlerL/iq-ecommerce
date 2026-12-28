import { countReservedUnits, DEFAULT_STOCK_HOLD_HOURS } from "@/features/catalog/combo-stock";
import { prisma } from "@/lib/db/prisma";

export async function getAdminProducts() {
  return prisma.product.findMany({
    include: {
      images: {
        orderBy: {
          sortOrder: "asc",
        },
      },
    },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

export async function getAdminProductById(id: string) {
  return prisma.product.findUnique({
    where: { id },
    include: {
      images: {
        orderBy: {
          sortOrder: "asc",
        },
      },
    },
  });
}

// Sabores que puede ofrecer un combo: los productos activos que no son combos.
export async function getComboProductOptions() {
  return prisma.product.findMany({
    where: { active: true, comboDisplays: null },
    select: { id: true, name: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

export async function getProductStockUsed(productId: string) {
  const settings = await prisma.storeSettings.findFirst({ select: { orderReservationHours: true } });
  return countReservedUnits(prisma, productId, settings?.orderReservationHours ?? DEFAULT_STOCK_HOLD_HOURS);
}
