import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { hasWholesaleAccess } from "@/features/wholesale/access";
import { WholesaleCheckout } from "@/features/wholesale/components/wholesale-checkout";
import { getTrustedWholesaleCustomerIds } from "@/features/wholesale/device";
import { toWholesaleCustomerProfile } from "@/features/wholesale/identify";
import { getPublicWholesaleProducts, toWholesaleSaleProduct } from "@/features/wholesale/products";
import { isPaymentMethodEnabled } from "@/features/wholesale/orders";
import { getWholesaleContent } from "@/features/wholesale/queries";
import { getWholesaleSettings, getWholesaleShippingRule } from "@/features/wholesale/settings";
import { hasWholesaleV2Access, isWholesaleV2Enabled } from "@/features/wholesale-v2/access";
import { prisma } from "@/lib/db/prisma";

export const metadata: Metadata = {
  title: "Tu pedido mayorista",
  robots: { index: false, follow: false },
};

// Checkout de la web mayorista anterior (/mayoristas-v1), con la misma contraseña que esa página.
export default async function WholesaleV1CartPage() {
  if (!isWholesaleV2Enabled()) {
    notFound();
  }
  if (!(await hasWholesaleV2Access())) {
    redirect("/mayoristas-v1");
  }

  const content = await getWholesaleContent();

  if (!content.enabled) {
    notFound();
  }

  if (!(await hasWholesaleAccess(content))) {
    redirect("/mayoristas-v1");
  }

  const [products, settings, shippingRule, trustedIds] = await Promise.all([
    getPublicWholesaleProducts(),
    getWholesaleSettings(),
    getWholesaleShippingRule(),
    getTrustedWholesaleCustomerIds(),
  ]);
  // Un navegador recordado arranca con sus clientes ya identificados.
  const trustedCustomers =
    trustedIds.length > 0
      ? await prisma.wholesaleCustomer.findMany({ where: { id: { in: trustedIds }, active: true }, orderBy: { createdAt: "asc" } })
      : [];

  return (
    <WholesaleCheckout
      products={products.map(toWholesaleSaleProduct)}
      settings={{
        minDisplays: settings.minDisplays,
        enableMercadoPago: isPaymentMethodEnabled("MERCADO_PAGO", settings),
        enableBankTransfer: settings.enableBankTransfer,
        enableEcheq: settings.enableEcheq,
        echeqInstructions: settings.echeqInstructions,
        enableBankTransferDiscount: settings.enableBankTransferDiscount,
        bankTransferDiscountPercentage: settings.bankTransferDiscountPercentage,
        freeShippingThresholdArs: settings.freeShippingThresholdArs,
      }}
      shippingRule={{
        mode: shippingRule.mode,
        flatPrice: shippingRule.flatPrice,
        discountThresholdArs: shippingRule.discountThresholdArs,
        discountPercentage: shippingRule.discountPercentage,
        provinces: shippingRule.provinces.map((province) => ({
          active: province.active,
          provinceName: province.provinceName,
          shippingPrice: province.shippingPrice,
        })),
      }}
      businessTypes={content.contact.businessTypes}
      trustedCustomers={trustedCustomers.map(toWholesaleCustomerProfile)}
    />
  );
}
