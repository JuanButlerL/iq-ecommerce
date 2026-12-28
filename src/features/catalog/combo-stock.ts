import { OrderStatus, PaymentStatus, Prisma } from "@prisma/client";

import { defaultComboSelection, isComboProduct, isWithinSaleWindow, parseComboOptionIds, toComboOptions, type ComboOption } from "@/features/catalog/lib/combo";
import { prisma } from "@/lib/db/prisma";

// Horas que un pedido sin pago ni comprobante guarda su lugar en el cupo (Configuración > reserva de pedidos).
export const DEFAULT_STOCK_HOLD_HOURS = 24;

type DbClient = Prisma.TransactionClient | typeof prisma;

/**
 * Unidades del cupo ya tomadas: pedidos pagos o con comprobante, y los recién creados que todavía están dentro de
 * las horas de reserva. Los cancelados o vencidos devuelven su lugar, y un pedido impago que pasó la reserva también.
 */
export async function countReservedUnits(client: DbClient, productId: string, holdHours: number, now = new Date()) {
  const since = new Date(now.getTime() - holdHours * 60 * 60 * 1000);
  const result = await client.orderItem.aggregate({
    _sum: { quantity: true },
    where: {
      productId,
      order: {
        orderStatus: { notIn: [OrderStatus.CANCELLED, OrderStatus.EXPIRED] },
        OR: [{ paymentStatus: { in: [PaymentStatus.PAID, PaymentStatus.PROOF_UPLOADED] } }, { createdAt: { gte: since } }],
      },
    },
  });
  return result._sum.quantity ?? 0;
}

// Bloqueo por producto hasta el fin de la transacción: dos compras simultáneas no se llevan el último lugar las dos.
export async function lockProductStock(tx: Prisma.TransactionClient, productId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`product-stock:${productId}`}))`;
}

async function getHoldHours() {
  const settings = await prisma.storeSettings.findFirst({ select: { orderReservationHours: true } });
  return settings?.orderReservationHours ?? DEFAULT_STOCK_HOLD_HOURS;
}

type CatalogProduct = {
  id: string;
  manualSoldOut: boolean;
  stockLimit?: number | null;
  saleStartsAt?: Date | null;
  saleEndsAt?: Date | null;
  comboDisplays?: number | null;
  comboOptionProductIds?: unknown;
  comboAllowRepeat?: boolean | null;
};

export type ProductAvailability = {
  // Cuántas quedan del cupo (null = sin cupo).
  stockRemaining: number | null;
  comboOptions: ComboOption[];
};

/**
 * Para la tienda: saca los productos fuera de su ventana de venta, marca como agotado el que llenó su cupo
 * (así el carrito, el checkout y las tarjetas lo tratan como cualquier producto sin stock) y suma los sabores
 * a elegir de cada combo.
 */
export async function withProductAvailability<T extends CatalogProduct>(products: T[], now = new Date()): Promise<Array<T & ProductAvailability>> {
  const visible = products.filter((product) => isWithinSaleWindow(product, now));
  const limited = visible.filter((product) => product.stockLimit != null);
  const combos = visible.filter((product) => isComboProduct(product));
  const holdHours = limited.length ? await getHoldHours() : DEFAULT_STOCK_HOLD_HOURS;
  const reserved = new Map(
    await Promise.all(limited.map(async (product) => [product.id, await countReservedUnits(prisma, product.id, holdHours, now)] as const)),
  );
  const optionIds = [...new Set(combos.flatMap((product) => parseComboOptionIds(product.comboOptionProductIds)))];
  const optionProducts = optionIds.length
    ? await prisma.product.findMany({
        where: { id: { in: optionIds }, active: true, manualSoldOut: false },
        select: { id: true, name: true },
      })
    : [];

  return visible.map((product) => {
    const stockRemaining = product.stockLimit != null ? Math.max(product.stockLimit - (reserved.get(product.id) ?? 0), 0) : null;
    const comboOptions = isComboProduct(product) ? toComboOptions(optionProducts, parseComboOptionIds(product.comboOptionProductIds)) : [];
    // Sin sabores suficientes para armar el combo (por ejemplo, uno agotado y sin repetir) no se puede comprar.
    const comboUnavailable = isComboProduct(product) && defaultComboSelection(product, comboOptions).length === 0;
    return {
      ...product,
      manualSoldOut: product.manualSoldOut || stockRemaining === 0 || comboUnavailable,
      stockRemaining,
      comboOptions,
    };
  });
}
