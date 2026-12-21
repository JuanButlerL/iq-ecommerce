import { cache } from "react";
import { OrderStatus, PaymentMethod, PaymentStatus, Prisma, SalesChannel, SyncStatus } from "@prisma/client";

import { PAYMENT_METHOD_LABELS } from "@/features/orders/labels";
import { countComponentDisplays, parseComponentsSnapshot } from "@/features/wholesale/bundles";
import { prisma } from "@/lib/db/prisma";
import {
  addArgentinaDays,
  formatArgentinaDayLabel,
  formatArgentinaMonthLabel,
  getArgentinaDateKey,
  getArgentinaDateParts,
  getArgentinaMonthKey,
  getArgentinaMonthStart,
  getArgentinaStartOfDay,
  getArgentinaStartOfMonth,
} from "@/lib/utils/datetime";

// Cajitas (displays) reales de un renglón del pedido: el "3 Cajitas (...)" cuenta 3 y un bulto mayorista cuenta
// sus displays (10, 30, 100). Antes se sumaba la cantidad de renglones y el promedio por pedido daba de menos.
type DisplayCountItem = { quantity: number; productNameSnapshot?: string; wholesaleComponents?: unknown };

const PACK_NAME_PATTERN = /^\s*(\d+)\s*(?:x\s*)?(?:cajitas?|cajas?|displays?)\b/i;

export function itemDisplays(item: DisplayCountItem) {
  const components = parseComponentsSnapshot(item.wholesaleComponents);
  if (components) return countComponentDisplays(components) * item.quantity;
  const pack = item.productNameSnapshot?.match(PACK_NAME_PATTERN);
  const perUnit = pack ? Number(pack[1]) : 1;
  return (perUnit > 0 && perUnit <= 1000 ? perUnit : 1) * item.quantity;
}

function orderDisplays(items: DisplayCountItem[]) {
  return items.reduce((acc, item) => acc + itemDisplays(item), 0);
}

export type OrderFilters = {
  search?: string;
  orderStatus?: OrderStatus | "ALL";
  paymentStatus?: PaymentStatus | "ALL";
  paymentMethod?: PaymentMethod | "ALL";
  channel?: SalesChannel | "ALL";
  syncStatus?: SyncStatus | "ALL";
  proofStatus?: "ALL" | "WITH_PROOF" | "WITHOUT_PROOF";
  operationalStatus?: "ALL" | "TO_COLLECT" | "PROOF_REVIEW" | "TO_PREPARE" | "SYNC_ISSUES" | "CANCELLED";
  dateFrom?: Date;
  dateTo?: Date;
  page?: number;
  pageSize?: number;
};

export const getDashboardMetrics = cache(async () => {
  const [totalOrders, pendingOrders, syncPending, activeProducts] = await Promise.all([
    prisma.order.count(),
    prisma.order.count({
      where: {
        orderStatus: {
          in: [OrderStatus.PENDING_PAYMENT, OrderStatus.PROOF_UPLOADED],
        },
      },
    }),
    prisma.order.count({
      where: {
        syncStatus: {
          in: [SyncStatus.PENDING, SyncStatus.ERROR],
        },
      },
    }),
    prisma.product.count({
      where: {
        active: true,
      },
    }),
  ]);

  return {
    totalOrders,
    pendingOrders,
    syncPending,
    activeProducts,
  };
});

const paidLikePaymentStatuses: PaymentStatus[] = [PaymentStatus.PAID, PaymentStatus.PROOF_UPLOADED];
const validOrderStatuses: OrderStatus[] = [
  OrderStatus.PENDING_PAYMENT,
  OrderStatus.PROOF_UPLOADED,
  OrderStatus.PAID,
  OrderStatus.PREPARING,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
];

function startOfRollingWindow(days: number) {
  return addArgentinaDays(getArgentinaStartOfDay(), -days + 1);
}

function getNetProductsRevenue(order: {
  subtotalArs: number;
  discountArs: number;
  paymentMethodDiscountArs: number;
}) {
  return Math.max(order.subtotalArs - order.discountArs - order.paymentMethodDiscountArs, 0);
}

function buildWeekLabel(start: Date, end: Date) {
  return `${formatArgentinaDayLabel(start)}-${formatArgentinaDayLabel(end)}`;
}

type DashboardSeriesOrder = {
  createdAt: Date;
  subtotalArs: number;
  discountArs: number;
  paymentMethodDiscountArs: number;
  totalArs: number;
  items: DisplayCountItem[];
};

export type DashboardOrderStatusFilter = "ALL" | "CONFIRMED" | "PENDING";

function buildDashboardTimeSeries(inputOrders: DashboardSeriesOrder[], now: Date) {
  const dailyMap = new Map<string, { label: string; orders: number; revenue: number; units: number }>();
  const todayStart = getArgentinaStartOfDay(now);
  for (let index = 29; index >= 0; index -= 1) {
    const date = addArgentinaDays(todayStart, -index);
    const key = getArgentinaDateKey(date);
    dailyMap.set(key, { label: formatArgentinaDayLabel(date), orders: 0, revenue: 0, units: 0 });
  }

  const monthlyMap = new Map<string, { label: string; orders: number; revenue: number; units: number }>();
  const currentMonthParts = getArgentinaDateParts(now);
  for (let index = 5; index >= 0; index -= 1) {
    const date = getArgentinaMonthStart(currentMonthParts.year, currentMonthParts.month - index);
    const key = getArgentinaMonthKey(date);
    monthlyMap.set(key, { label: formatArgentinaMonthLabel(date), orders: 0, revenue: 0, units: 0 });
  }

  const weeklyRanges = Array.from({ length: 8 }, (_, index) => {
    const start = addArgentinaDays(todayStart, -(7 * (7 - index) + 6));
    const end = addArgentinaDays(start, 7);

    return {
      label: buildWeekLabel(start, addArgentinaDays(end, -1)),
      start,
      end,
      orders: 0,
      revenue: 0,
      units: 0,
    };
  });

  for (const order of inputOrders) {
    const orderRevenue = order.totalArs;
    const orderUnits = orderDisplays(order.items);
    const dayKey = getArgentinaDateKey(order.createdAt);
    const monthKey = getArgentinaMonthKey(order.createdAt);
    const day = dailyMap.get(dayKey);
    const month = monthlyMap.get(monthKey);

    if (day) {
      day.orders += 1;
      day.revenue += orderRevenue;
      day.units += orderUnits;
    }

    if (month) {
      month.orders += 1;
      month.revenue += orderRevenue;
      month.units += orderUnits;
    }

    const week = weeklyRanges.find((range) => order.createdAt >= range.start && order.createdAt < range.end);

    if (week) {
      week.orders += 1;
      week.revenue += orderRevenue;
      week.units += orderUnits;
    }
  }

  return {
    daily: Array.from(dailyMap.values()),
    weekly: weeklyRanges.map(({ label, orders, revenue, units }) => ({ label, orders, revenue, units })),
    monthly: Array.from(monthlyMap.values()),
  };
}

function isCollectedOrder(order: { paymentStatus: PaymentStatus }) {
  return paidLikePaymentStatuses.includes(order.paymentStatus);
}

function buildDashboardOrderWhere(orderStatusFilter: DashboardOrderStatusFilter) {
  if (orderStatusFilter === "CONFIRMED") {
    return {
      orderStatus: {
        notIn: [OrderStatus.CANCELLED, OrderStatus.EXPIRED],
      },
      paymentStatus: {
        in: paidLikePaymentStatuses,
      },
    };
  }

  if (orderStatusFilter === "PENDING") {
    return {
      orderStatus: OrderStatus.PENDING_PAYMENT,
      paymentStatus: PaymentStatus.PENDING,
    };
  }

  return {
    orderStatus: {
      in: validOrderStatuses,
    },
  };
}

function getCustomerKeys(order: {
  customerEmail: string;
  customerPhone: string;
  customerTaxId: string | null;
}) {
  return [
    order.customerEmail.trim().toLowerCase(),
    order.customerPhone.replace(/\D/g, ""),
    order.customerTaxId?.replace(/\D/g, "") ?? "",
  ].filter(Boolean);
}

function getProductFlavor(item: {
  productNameSnapshot: string;
  product?: { homeVarietyLabel: string | null; name: string } | null;
}) {
  const rawLabel = item.product?.homeVarietyLabel || item.product?.name || item.productNameSnapshot;
  const label = rawLabel.toLowerCase();

  if (label.includes("mix")) return "Mix";
  if (label.includes("mani") || label.includes("manÃ­")) return "Mani";
  if (label.includes("cacao") || label.includes("chocolate")) return "Cacao";
  if (label.includes("banana")) return "Banana";

  return rawLabel;
}

function formatArgentinaMonthYearLabel(date: Date) {
  const parts = getArgentinaDateParts(date);

  return `${formatArgentinaMonthLabel(date)} ${parts.year}`;
}

type DashboardMonthlyPoint = { label: string; year: number; orders: number; revenue: number; units: number };

// Full monthly history (from the first order month to the current month) for the
// "Mes" chart. Uses the same totals as before (totalArs, units, order count); only
// the time window changes. Always at least 6 months, capped at 60 bars.
function buildMonthlyHistory(
  historyOrders: Array<{ createdAt: Date; totalArs: number; items: DisplayCountItem[] }>,
  now: Date,
): DashboardMonthlyPoint[] {
  const current = getArgentinaDateParts(now);
  const first = historyOrders[0] ? getArgentinaDateParts(historyOrders[0].createdAt) : current;
  const monthsBack = Math.min(Math.max((current.year - first.year) * 12 + (current.month - first.month), 5), 59);
  const monthlyMap = new Map<string, DashboardMonthlyPoint>();

  for (let index = monthsBack; index >= 0; index -= 1) {
    const date = getArgentinaMonthStart(current.year, current.month - index);
    monthlyMap.set(getArgentinaMonthKey(date), {
      label: formatArgentinaMonthLabel(date),
      year: getArgentinaDateParts(date).year,
      orders: 0,
      revenue: 0,
      units: 0,
    });
  }

  for (const order of historyOrders) {
    const month = monthlyMap.get(getArgentinaMonthKey(order.createdAt));

    if (month) {
      month.orders += 1;
      month.revenue += order.totalArs;
      month.units += orderDisplays(order.items);
    }
  }

  return Array.from(monthlyMap.values());
}

export const getAdminDashboardAnalytics = cache(async () => {
  return getAdminDashboardAnalyticsByStatus("ALL");
});

export const getAdminDashboardAnalyticsByStatus = cache(async (
  orderStatusFilter: DashboardOrderStatusFilter = "ALL",
  recoveryMonthFilter = "ALL",
) => {
  const now = new Date();
  const todayStart = getArgentinaStartOfDay(now);
  const monthStart = getArgentinaStartOfMonth(now);
  const rolling90Start = startOfRollingWindow(90);
  const dashboardWhere = buildDashboardOrderWhere(orderStatusFilter);

  const [orders, recentOrders, activeProducts, syncPending, recoveryCandidates, collectedIdentityOrders, historyOrders] = await Promise.all([
    prisma.order.findMany({
      where: {
        createdAt: { gte: rolling90Start },
        ...dashboardWhere,
      },
      include: {
        items: {
          include: {
            product: {
              select: {
                name: true,
                homeVarietyLabel: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.order.findMany({
      take: 10,
      where: {
        ...dashboardWhere,
      },
      include: {
        items: true,
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.product.count({ where: { active: true } }),
    prisma.order.count({ where: { syncStatus: { in: [SyncStatus.PENDING, SyncStatus.ERROR] } } }),
    orderStatusFilter === "ALL" || orderStatusFilter === "PENDING"
      ? prisma.order.findMany({
          where: {
            paymentStatus: PaymentStatus.PENDING,
            orderStatus: OrderStatus.PENDING_PAYMENT,
          },
          include: {
            items: true,
          },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
    prisma.order.findMany({
      where: {
        paymentStatus: { in: paidLikePaymentStatuses },
      },
      select: {
        createdAt: true,
        customerEmail: true,
        customerPhone: true,
        customerTaxId: true,
      },
    }),
    // Read-only, minimal columns: the monthly chart needs the full history, not only 90 days.
    prisma.order.findMany({
      where: {
        ...dashboardWhere,
      },
      select: {
        createdAt: true,
        totalArs: true,
        items: { select: { quantity: true, productNameSnapshot: true, wholesaleComponents: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const todayOrders = orders.filter((order) => order.createdAt >= todayStart);
  const monthOrders = orders.filter((order) => order.createdAt >= monthStart);
  const paidMonthOrders = monthOrders.filter(isCollectedOrder);
  const collectedOrders = orders.filter(isCollectedOrder);
  const collectedSeries = buildDashboardTimeSeries(collectedOrders, now);

  const buildRevenue = (items: typeof orders) => items.reduce((acc, order) => acc + getNetProductsRevenue(order), 0);
  const buildGrossRevenue = (items: typeof orders) => items.reduce((acc, order) => acc + order.totalArs, 0);
  const buildUnits = (items: typeof orders) =>
    items.reduce((acc, order) => acc + orderDisplays(order.items), 0);
  const buildDiscounts = (items: typeof orders) =>
    items.reduce((acc, order) => acc + order.discountArs + order.paymentMethodDiscountArs, 0);

  const dailyMap = new Map<string, { label: string; orders: number; revenue: number; units: number }>();
  for (let index = 29; index >= 0; index -= 1) {
    const date = addArgentinaDays(todayStart, -index);
    const key = getArgentinaDateKey(date);
    dailyMap.set(key, { label: formatArgentinaDayLabel(date), orders: 0, revenue: 0, units: 0 });
  }

  const weeklyRanges = Array.from({ length: 8 }, (_, index) => {
    const start = addArgentinaDays(todayStart, -(7 * (7 - index) + 6));
    const end = addArgentinaDays(start, 7);

    return {
      label: buildWeekLabel(start, addArgentinaDays(end, -1)),
      start,
      end,
      orders: 0,
      revenue: 0,
      units: 0,
    };
  });

  const productMap = new Map<string, { name: string; units: number; revenue: number }>();
  const flavorMap = new Map<string, { name: string; units: number; revenue: number }>();
  const paymentMap = new Map<PaymentMethod, { name: string; orders: number; revenue: number }>();
  const sourceMap = new Map<string, { name: string; orders: number; revenue: number }>();

  for (const order of orders) {
    const orderRevenue = order.totalArs;
    const orderUnits = orderDisplays(order.items);
    const dayKey = getArgentinaDateKey(order.createdAt);
    const day = dailyMap.get(dayKey);

    if (day) {
      day.orders += 1;
      day.revenue += orderRevenue;
      day.units += orderUnits;
    }

    const week = weeklyRanges.find((range) => order.createdAt >= range.start && order.createdAt < range.end);

    if (week) {
      week.orders += 1;
      week.revenue += orderRevenue;
      week.units += orderUnits;
    }

    const payment = paymentMap.get(order.paymentMethod) ?? {
      name: PAYMENT_METHOD_LABELS[order.paymentMethod],
      orders: 0,
      revenue: 0,
    };
    payment.orders += 1;
    payment.revenue += orderRevenue;
    paymentMap.set(order.paymentMethod, payment);

    const sourceKey = order.source;
    const source = sourceMap.get(sourceKey) ?? { name: sourceKey, orders: 0, revenue: 0 };
    source.orders += 1;
    source.revenue += orderRevenue;
    sourceMap.set(sourceKey, source);

    for (const item of order.items) {
      const productKey = item.productId ?? item.productNameSnapshot;
      const product = productMap.get(productKey) ?? {
        name: item.productNameSnapshot,
        units: 0,
        revenue: 0,
      };
      product.units += item.quantity;
      product.revenue += item.lineTotalArs;
      productMap.set(productKey, product);

      const flavorName = getProductFlavor(item);
      const flavor = flavorMap.get(flavorName) ?? { name: flavorName, units: 0, revenue: 0 };
      flavor.units += item.quantity;
      flavor.revenue += item.lineTotalArs;
      flavorMap.set(flavorName, flavor);
    }
  }

  const monthRevenue = buildRevenue(monthOrders);
  const monthGrossRevenue = buildGrossRevenue(monthOrders);
  const monthOrderCount = monthOrders.length;
  const monthUnits = buildUnits(monthOrders);
  const retailMonthOrders = monthOrders.filter((order) => order.channel !== SalesChannel.WHOLESALE);
  const retailMonthUnits = buildUnits(retailMonthOrders);
  const monthShipping = monthOrders.reduce((acc, order) => acc + order.shippingArs, 0);
  const actionableRecoveryOrders = recoveryCandidates
    .filter((order) => {
      const keys = getCustomerKeys(order);

      return !collectedIdentityOrders.some(
        (collectedOrder) =>
          collectedOrder.createdAt > order.createdAt &&
          getCustomerKeys(collectedOrder).some((key) => keys.includes(key)),
      );
    })
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
    .map((order) => ({
      ...order,
      productsRevenue: getNetProductsRevenue(order),
    }));
  const recoveryMonthMap = new Map<string, { value: string; label: string }>();

  for (const order of actionableRecoveryOrders) {
    const monthKey = getArgentinaMonthKey(order.createdAt);

    if (!recoveryMonthMap.has(monthKey)) {
      recoveryMonthMap.set(monthKey, {
        value: monthKey,
        label: formatArgentinaMonthYearLabel(order.createdAt),
      });
    }
  }

  const recoveryMonths = Array.from(recoveryMonthMap.values()).sort((left, right) =>
    right.value.localeCompare(left.value),
  );
  const recoveryOrders =
    recoveryMonthFilter === "ALL"
      ? actionableRecoveryOrders
      : actionableRecoveryOrders.filter((order) => getArgentinaMonthKey(order.createdAt) === recoveryMonthFilter);

  return {
    generatedAt: now,
    totals: {
      todayOrders: todayOrders.length,
      todayRevenue: buildRevenue(todayOrders),
      monthOrders: monthOrders.length,
      monthRevenue,
      monthGrossRevenue,
      paidMonthRevenue: buildRevenue(paidMonthOrders),
      monthUnits,
      monthDiscounts: buildDiscounts(monthOrders),
      averagePaidTicket: monthOrderCount ? Math.round(monthGrossRevenue / monthOrderCount) : 0,
      averageShipping: monthOrderCount ? Math.round(monthShipping / monthOrderCount) : 0,
      averageUnits: monthOrderCount ? Number((monthUnits / monthOrderCount).toFixed(1)) : 0,
      wholesaleMonthUnits: monthUnits - retailMonthUnits,
      retailAverageUnits: retailMonthOrders.length ? Number((retailMonthUnits / retailMonthOrders.length).toFixed(1)) : 0,
      activeProducts,
      syncPending,
    },
    daily: Array.from(dailyMap.values()),
    weekly: weeklyRanges.map(({ label, orders, revenue, units }) => ({ label, orders, revenue, units })),
    monthly: buildMonthlyHistory(historyOrders, now),
    collectedDaily: collectedSeries.daily,
    collectedWeekly: collectedSeries.weekly,
    collectedMonthly: collectedSeries.monthly,
    recoveryMonths,
    selectedRecoveryMonth: recoveryMonthFilter,
    products: Array.from(productMap.values()).sort((left, right) => right.units - left.units).slice(0, 8),
    flavors: Array.from(flavorMap.values()).sort((left, right) => right.units - left.units),
    payments: Array.from(paymentMap.values()).sort((left, right) => right.revenue - left.revenue),
    sources: Array.from(sourceMap.values()).sort((left, right) => right.orders - left.orders),
    recentOrders: recentOrders.map((order) => ({
      ...order,
      productsRevenue: getNetProductsRevenue(order),
    })),
    recoveryOrders,
  };
});

function buildOrdersWhere(filters: OrderFilters = {}): Prisma.OrderWhereInput {
  return {
      ...(filters.search
        ? {
            OR: [
              { publicOrderNumber: { contains: filters.search, mode: "insensitive" } },
              { customerFirstName: { contains: filters.search, mode: "insensitive" } },
              { customerLastName: { contains: filters.search, mode: "insensitive" } },
              { customerEmail: { contains: filters.search, mode: "insensitive" } },
              { customerPhone: { contains: filters.search, mode: "insensitive" } },
              { customerTaxId: { contains: filters.search, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(filters.operationalStatus === "TO_COLLECT"
        ? {
            // El pago diferido (mayorista) se cobra recién después de despachar.
            AND: [
              {
                OR: [
                  { orderStatus: OrderStatus.PENDING_PAYMENT, paymentMethod: { not: PaymentMethod.DEFERRED } },
                  { orderStatus: { in: [OrderStatus.SHIPPED, OrderStatus.DELIVERED] }, paymentMethod: PaymentMethod.DEFERRED },
                ],
              },
            ],
            paymentStatus: PaymentStatus.PENDING,
          }
        : {}),
      ...(filters.operationalStatus === "PROOF_REVIEW"
        ? {
            paymentStatus: PaymentStatus.PROOF_UPLOADED,
            orderStatus: { notIn: [OrderStatus.CANCELLED, OrderStatus.EXPIRED] },
          }
        : {}),
      ...(filters.operationalStatus === "TO_PREPARE"
        ? {
            // Los pedidos con pago diferido se preparan sin esperar el cobro.
            AND: [
              {
                OR: [
                  {
                    paymentStatus: { in: [PaymentStatus.PAID, PaymentStatus.PROOF_UPLOADED] },
                    orderStatus: { in: [OrderStatus.PAID, OrderStatus.PROOF_UPLOADED, OrderStatus.PREPARING] },
                  },
                  { paymentMethod: PaymentMethod.DEFERRED, orderStatus: { in: [OrderStatus.PENDING_PAYMENT, OrderStatus.PREPARING] } },
                ],
              },
            ],
          }
        : {}),
      ...(filters.operationalStatus === "SYNC_ISSUES"
        ? {
            syncStatus: { in: [SyncStatus.PENDING, SyncStatus.ERROR] },
          }
        : {}),
      ...(filters.operationalStatus === "CANCELLED"
        ? {
            orderStatus: { in: [OrderStatus.CANCELLED, OrderStatus.EXPIRED] },
          }
        : {}),
      ...(filters.orderStatus && filters.orderStatus !== "ALL"
        ? { orderStatus: filters.orderStatus }
        : {}),
      ...(filters.paymentStatus && filters.paymentStatus !== "ALL"
        ? { paymentStatus: filters.paymentStatus }
        : {}),
      ...(filters.paymentMethod && filters.paymentMethod !== "ALL" ? { paymentMethod: filters.paymentMethod } : {}),
      ...(filters.channel && filters.channel !== "ALL" ? { channel: filters.channel } : {}),
      ...(filters.syncStatus && filters.syncStatus !== "ALL" ? { syncStatus: filters.syncStatus } : {}),
      ...(filters.proofStatus === "WITH_PROOF" ? { paymentProofs: { some: {} } } : {}),
      ...(filters.proofStatus === "WITHOUT_PROOF" ? { paymentProofs: { none: {} } } : {}),
      ...(filters.dateFrom || filters.dateTo
        ? {
            createdAt: {
              ...(filters.dateFrom ? { gte: filters.dateFrom } : {}),
              ...(filters.dateTo ? { lte: filters.dateTo } : {}),
            },
          }
        : {}),
    };
}

const ordersInclude = {
  items: true,
  coupon: true,
  marketingSession: {
    select: {
      email: true,
      sourceCategory: true,
      sourcePlatform: true,
      sourceChannel: true,
      sourceLabel: true,
      utmCampaign: true,
      utmSource: true,
      utmMedium: true,
      utmContent: true,
      utmTerm: true,
      referrerHost: true,
      firstSeenAt: true,
      lastSeenAt: true,
    },
  },
  paymentProofs: {
    orderBy: {
      uploadedAt: "desc",
    },
    take: 1,
  },
  mercadoPagoPayments: {
    orderBy: {
      createdAt: "desc",
    },
    take: 1,
  },
} satisfies Prisma.OrderInclude;

export async function getOrders(filters: OrderFilters = {}) {
  return prisma.order.findMany({
    where: buildOrdersWhere(filters),
    include: {
      ...ordersInclude,
    },
    orderBy: {
      createdAt: "desc",
    },
  });
}

export async function getOrdersPage(filters: OrderFilters = {}) {
  const pageSize = Math.min(Math.max(filters.pageSize ?? 20, 10), 100);
  const page = Math.max(filters.page ?? 1, 1);
  const where = buildOrdersWhere(filters);
  const [orders, total] = await Promise.all([
    prisma.order.findMany({
      where,
      include: {
        ...ordersInclude,
      },
      orderBy: {
        createdAt: "desc",
      },
      take: pageSize,
      skip: (page - 1) * pageSize,
    }),
    prisma.order.count({ where }),
  ]);

  return {
    orders,
    total,
    page,
    pageSize,
    totalPages: Math.max(Math.ceil(total / pageSize), 1),
  };
}

export async function getOrderDetail(orderId: string) {
  return prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: {
        include: {
          product: {
            include: {
              images: {
                orderBy: {
                  sortOrder: "asc",
                },
              },
            },
          },
        },
      },
      marketingSession: {
        select: {
          email: true,
          sourceCategory: true,
          sourcePlatform: true,
          sourceChannel: true,
          sourceLabel: true,
          utmCampaign: true,
          utmSource: true,
          utmMedium: true,
          utmContent: true,
          utmTerm: true,
          referrerHost: true,
          firstSeenAt: true,
          lastSeenAt: true,
        },
      },
      paymentProofs: {
        orderBy: {
          uploadedAt: "desc",
        },
      },
      mercadoPagoPreference: true,

      mercadoPagoPayments: {
        orderBy: {
          createdAt: "desc",
        },
      },
      paymentWebhookEvents: {
        orderBy: {
          createdAt: "desc",
        },
      },
      statusHistory: {
        orderBy: {
          createdAt: "desc",
        },
      },
      coupon: true,
      syncJobs: {
        include: {
          logs: {
            orderBy: {
              createdAt: "desc",
            },
          },
        },
        orderBy: {
          createdAt: "desc",
        },
      },
    },
  });
}


