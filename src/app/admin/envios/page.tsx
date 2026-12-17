import { ShippingRuleForm } from "@/features/admin/components/shipping-rule-form";
import { getTariffContext } from "@/features/logistics/andreani-tariff";
import { AndreaniTariffPanel } from "@/features/logistics/components/andreani-tariff-panel";
import { getShippingBenefits } from "@/features/shipping/benefits";
import { ShippingBenefitsCard } from "@/features/shipping/components/shipping-benefits-card";
import { getShippingRules } from "@/features/settings/queries";
import { requireAdminSection } from "@/lib/auth/admin";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function AdminShippingPage() {
  await requireAdminSection("shipping");
  const [rules, context, benefits] = await Promise.all([getShippingRules(), getTariffContext("RETAIL"), getShippingBenefits("RETAIL")]);
  const activeRule = rules[0];

  if (!activeRule) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <ShippingBenefitsCard key={JSON.stringify(benefits)} benefits={benefits} contractDiscountPct={context.discountPct} />
      <AndreaniTariffPanel context={context} title="Tarifario Andreani · minorista" />
      <details className="group rounded-[2rem] bg-white/60 p-4 shadow-card md:p-6">
        <summary className="cursor-pointer text-sm font-extrabold text-brand-ink">
          Avanzado: tabla de respaldo por provincia
          <span className="block font-normal text-brand-ink/60">
            No hace falta tocarla. Solo se usa si Andreani no responde (o si en Logística el precio está en “tabla”).
          </span>
        </summary>
        <div className="mt-4">
          <ShippingRuleForm rule={activeRule} title="Tabla de respaldo" />
        </div>
      </details>
    </div>
  );
}
