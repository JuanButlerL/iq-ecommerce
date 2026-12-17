import { ShippingRuleForm } from "@/features/admin/components/shipping-rule-form";
import { getTariffContext } from "@/features/logistics/andreani-tariff";
import { AndreaniTariffPanel } from "@/features/logistics/components/andreani-tariff-panel";
import { getShippingBenefits } from "@/features/shipping/benefits";
import { ShippingBenefitsCard } from "@/features/shipping/components/shipping-benefits-card";
import { getWholesaleShippingRule } from "@/features/wholesale/settings";
import { requireAdminSection } from "@/lib/auth/admin";

export const dynamic = "force-dynamic";

export default async function AdminWholesaleShippingPage() {
  await requireAdminSection("wholesale");
  const [rule, context, benefits] = await Promise.all([getWholesaleShippingRule(), getTariffContext("WHOLESALE"), getShippingBenefits("WHOLESALE")]);

  return (
    <div className="space-y-6">
      <ShippingBenefitsCard key={JSON.stringify(benefits)} benefits={benefits} contractDiscountPct={context.discountPct} />
      <AndreaniTariffPanel context={context} title="Tarifario Andreani · mayorista" />
      <details className="group rounded-[2rem] bg-white/60 p-4 shadow-card md:p-6">
        <summary className="cursor-pointer text-sm font-extrabold text-brand-ink">
          Avanzado: tabla de respaldo por provincia
          <span className="block font-normal text-brand-ink/60">
            No hace falta tocarla. Solo se usa si Andreani no responde (o si en Logística el precio está en “tabla”).
          </span>
        </summary>
        <div className="mt-4">
          <ShippingRuleForm
            key={rule.updatedAt.toISOString()}
            rule={rule}
            title="Tabla de respaldo mayorista"
            endpoint={`/api/admin/wholesale-shipping/${rule.id}`}
            intro="Precio por provincia (o fijo) que se cobra solo si Andreani no responde. Independiente de la de la tienda."
          />
        </div>
      </details>
    </div>
  );
}
