import { ShippingRuleForm } from "@/features/admin/components/shipping-rule-form";
import { getTariffContext } from "@/features/logistics/andreani-tariff";
import { AndreaniTariffPanel } from "@/features/logistics/components/andreani-tariff-panel";
import { getShippingRules } from "@/features/settings/queries";
import { requireAdminSection } from "@/lib/auth/admin";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function AdminShippingPage() {
  await requireAdminSection("shipping");
  const [rules, context] = await Promise.all([getShippingRules(), getTariffContext("RETAIL")]);
  const activeRule = rules[0];

  if (!activeRule) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <AndreaniTariffPanel context={context} title="Tarifario Andreani · minorista" />
      <details className="group rounded-[2rem] bg-white/60 p-4 shadow-card md:p-6">
        <summary className="cursor-pointer text-sm font-extrabold text-brand-ink">
          Tabla de respaldo y descuento parcial de envío
          <span className="block font-normal text-brand-ink/60">
            La web la usa solo si Andreani no responde (o si en Logística el precio está en “tabla”), y de acá sale el % de descuento parcial de envío.
          </span>
        </summary>
        <div className="mt-4">
          <ShippingRuleForm rule={activeRule} title="Tabla de respaldo" />
        </div>
      </details>
    </div>
  );
}
