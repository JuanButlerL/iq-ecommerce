import Link from "next/link";

import { ShippingRuleForm } from "@/features/admin/components/shipping-rule-form";
import { getTariffContext } from "@/features/logistics/andreani-tariff";
import { AndreaniTariffPanel } from "@/features/logistics/components/andreani-tariff-panel";
import { getWholesaleSettings, getWholesaleShippingRule } from "@/features/wholesale/settings";
import { requireAdminSection } from "@/lib/auth/admin";
import { formatArs } from "@/lib/utils/currency";

export const dynamic = "force-dynamic";

export default async function AdminWholesaleShippingPage() {
  await requireAdminSection("wholesale");
  const [rule, settings, context] = await Promise.all([getWholesaleShippingRule(), getWholesaleSettings(), getTariffContext("WHOLESALE")]);

  return (
    <div className="space-y-6">
      <AndreaniTariffPanel context={context} title="Tarifario Andreani · mayorista" />
      <details className="group rounded-[2rem] bg-white/60 p-4 shadow-card md:p-6">
        <summary className="cursor-pointer text-sm font-extrabold text-brand-ink">
          Tabla de respaldo y descuento parcial de envío mayorista
          <span className="block font-normal text-brand-ink/60">
            Los pedidos de /mayoristas la usan solo si Andreani no responde (o si en Logística el precio está en “tabla”), y de acá sale el % de descuento
            parcial de envío.
          </span>
        </summary>
        <div className="mt-4">
          <ShippingRuleForm
            key={rule.updatedAt.toISOString()}
            rule={rule}
            title="Tabla de respaldo mayorista"
            endpoint={`/api/admin/wholesale-shipping/${rule.id}`}
            intro={
              <>
                Independiente de la de la tienda: precio por provincia (o fijo) y descuento parcial opcional. Envío gratis mayorista:{" "}
                <strong>{settings.freeShippingThresholdArs ? `desde ${formatArs(settings.freeShippingThresholdArs)}` : "desactivado"}</strong> (
                <Link href="/admin/mayoristas/condiciones" className="font-bold text-brand-pink hover:underline">
                  cambiar en Condiciones
                </Link>
                ).
              </>
            }
          />
        </div>
      </details>
    </div>
  );
}
