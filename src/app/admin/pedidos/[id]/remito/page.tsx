import Link from "next/link";
import { notFound } from "next/navigation";

import { getOrderDetail } from "@/features/orders/queries";
import { PrintButton } from "@/features/wholesale-v2/components/print-button";
import { parseWholesaleDelivery } from "@/features/wholesale-v2/delivery";
import { requireAdminSection } from "@/lib/auth/admin";
import { formatArs } from "@/lib/utils/currency";
import { formatCuit } from "@/lib/utils/cuit";
import { formatArgentinaDateTime } from "@/lib/utils/datetime";

type Component = { name: string; quantity: number };

function components(value: unknown): Component[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is Component => Boolean(entry) && typeof entry.name === "string" && typeof entry.quantity === "number")
    : [];
}

// Remito para Willy (pedido de Nico, reunión 11/12): con entrega en expreso, el paquete va al expreso con los datos del
// destino final. Sirve también para cualquier pedido mayorista. Se imprime o se guarda como PDF desde el navegador.
export default async function WholesaleOrderRemitoPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminSection("orders");
  const { id } = await params;
  const order = await getOrderDetail(id);

  if (!order || order.channel !== "WHOLESALE") {
    notFound();
  }

  const delivery = parseWholesaleDelivery(order.wholesaleDelivery);
  const expreso = delivery?.mode === "EXPRESO" ? delivery.expreso : null;
  const final = delivery?.finalDestination ?? null;
  const rows = order.items.map((item) => {
    const parts = components(item.wholesaleComponents);
    const displaysPerUnit = parts.reduce((sum, part) => sum + part.quantity, 0) || 1;
    return { id: item.id, name: item.productNameSnapshot, quantity: item.quantity, parts, displays: displaysPerUnit * item.quantity };
  });
  const totalDisplays = rows.reduce((sum, row) => sum + row.displays, 0);
  const destination = final
    ? [[final.street, final.floor].filter(Boolean).join(" "), final.city, final.province, final.postalCode ? `CP ${final.postalCode}` : null].filter(Boolean).join(", ")
    : [order.addressLine, order.locality, order.province, order.postalCode ? `CP ${order.postalCode}` : null].filter(Boolean).join(", ");

  return (
    <div className="space-y-6">
      {/* Al imprimir solo sale el remito, sin el menú del admin. */}
      <style>{`@media print { body * { visibility: hidden !important; } #remito, #remito * { visibility: visible !important; } #remito { position: absolute; inset: 0; box-shadow: none; } }`}</style>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={`/admin/pedidos/${order.id}`} className="text-sm font-bold text-brand-pink hover:underline">
          ← Volver al pedido
        </Link>
        <PrintButton />
      </div>

      <div id="remito" className="mx-auto max-w-[800px] space-y-6 bg-white p-8 text-[13px] leading-5 text-black shadow-card">
        <div className="flex items-start justify-between gap-6 border-b-2 border-black pb-4">
          <div>
            <p className="text-2xl font-extrabold">REMITO</p>
            <p className="font-bold">iQ Kids · Pedido mayorista {order.publicOrderNumber}</p>
            <p>Fecha: {formatArgentinaDateTime(order.createdAt)}</p>
          </div>
          <div className="text-right">
            <p className="text-xs uppercase tracking-[0.14em]">Entrega</p>
            <p className="text-lg font-extrabold">{expreso ? "EN EXPRESO" : "A DOMICILIO"}</p>
          </div>
        </div>

        {expreso ? (
          <section className="rounded border-2 border-black p-4">
            <p className="text-xs font-extrabold uppercase tracking-[0.14em]">Transporte / Expreso (dónde se entrega el paquete)</p>
            <p className="mt-1 text-base font-extrabold">{expreso.name}</p>
            <p>{[expreso.street, expreso.city, expreso.province, expreso.postalCode ? `CP ${expreso.postalCode}` : null].filter(Boolean).join(", ")}</p>
            {expreso.phone ? <p>Tel. {expreso.phone}</p> : null}
          </section>
        ) : null}

        <section className="rounded border border-black p-4">
          <p className="text-xs font-extrabold uppercase tracking-[0.14em]">Destino final · Quién compró</p>
          <p className="mt-1 text-base font-extrabold">{order.customerBusinessName ?? `${order.customerFirstName} ${order.customerLastName}`}</p>
          <p>CUIT: {order.customerTaxId ? formatCuit(order.customerTaxId) : "—"}</p>
          <p>Dirección: {destination}</p>
          <p>
            Recibe: {final?.contactName ?? `${order.customerFirstName} ${order.customerLastName}`}
            {delivery?.receiverDni ? ` · DNI ${delivery.receiverDni}` : ""} · Tel. {final?.phone ?? order.customerPhone}
          </p>
          {final?.reference ? <p>Observaciones: {final.reference}</p> : null}
        </section>

        <section>
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b-2 border-black text-left">
                <th className="py-1.5 pr-2">Cant.</th>
                <th className="py-1.5 pr-2">Producto</th>
                <th className="py-1.5 text-right">Displays</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-black/30 align-top">
                  <td className="py-1.5 pr-2 font-bold">{row.quantity}</td>
                  <td className="py-1.5 pr-2">
                    <p className="font-bold">{row.name}</p>
                    {row.parts.length > 1 ? <p className="text-xs">{row.parts.map((part) => `${part.quantity} ${part.name}`).join(" · ")} (por unidad)</p> : null}
                  </td>
                  <td className="py-1.5 text-right font-bold">{row.displays}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2} className="pt-2 text-right font-extrabold">
                  Total displays
                </td>
                <td className="pt-2 text-right text-base font-extrabold">{totalDisplays}</td>
              </tr>
            </tfoot>
          </table>
          <p className="mt-2">Valor declarado: {formatArs(order.subtotalArs)}</p>
        </section>

        <div className="grid grid-cols-3 gap-6 pt-10 text-center text-xs">
          <p className="border-t border-black pt-1">Cantidad de bultos</p>
          <p className="border-t border-black pt-1">Firma</p>
          <p className="border-t border-black pt-1">Aclaración y fecha</p>
        </div>
      </div>
    </div>
  );
}
