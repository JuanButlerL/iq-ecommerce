import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Clock3, FileText, RefreshCcw } from "lucide-react";

import { Card } from "@/components/ui/card";
import { RetrySyncButton } from "@/features/admin/components/retry-sync-button";
import { OrderStatusForm } from "@/features/admin/components/order-status-form";
import { OrderShipmentCard } from "@/features/logistics/components/order-shipment-card";
import { getCouponDiscountLabel } from "@/features/coupons/lib/coupon-pricing";
import { PAYMENT_METHOD_LABELS } from "@/features/orders/labels";
import { getOrderDetail } from "@/features/orders/queries";
import { OrderInvoicePanel } from "@/features/invoicing/components/order-invoice-panel";
import { getOrderInvoicePanelData } from "@/features/invoicing/queries";
import { formatRemitoNumber, remitoUrl } from "@/features/wholesale/remito";
import { TAX_CONDITION_LABELS, getInvoiceType } from "@/features/wholesale/tax-condition";
import { requireAdminSection } from "@/lib/auth/admin";
import { canAccessAdminSection } from "@/lib/auth/admin-permissions";
import { env } from "@/lib/env";
import { createPaymentProofSignedUrl } from "@/lib/storage/payment-proofs";
import { formatArs } from "@/lib/utils/currency";
import { formatCuit } from "@/lib/utils/cuit";
import { formatArgentinaDateTime } from "@/lib/utils/datetime";

export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireAdminSection("orders");
  const canRetrySync = canAccessAdminSection(session.adminUser, "sync", env.ADMIN_LOCAL_EMAIL);
  const { id } = await params;
  const order = await getOrderDetail(id);

  if (!order) {
    notFound();
  }

  const isWholesale = order.channel === "WHOLESALE";
  const taxIdLabel = isWholesale ? "CUIT" : "DNI";
  const latestProof = order.paymentProofs[0];
  const proofUrl = latestProof ? await createPaymentProofSignedUrl(latestProof.storagePath) : null;
  const invoicePanel = await getOrderInvoicePanelData(order.id);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-extrabold uppercase tracking-[0.18em] text-brand-pink">{isWholesale ? "Pedido mayorista" : "Pedido"}</p>
        <h1 className="font-display text-5xl text-brand-ink">{order.publicOrderNumber}</h1>
        {isWholesale && order.remitoPointOfSale !== null && order.remitoNumber !== null ? (
          <a href={remitoUrl(order.id)} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-brand-pink hover:underline">
            <FileText className="h-4 w-4" aria-hidden="true" />
            Remito Nº {formatRemitoNumber(order.remitoPointOfSale, order.remitoNumber)} (PDF)
          </a>
        ) : isWholesale ? (
          <Link href={`/admin/pedidos/${order.id}/remito`} className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-brand-pink hover:underline">
            <FileText className="h-4 w-4" aria-hidden="true" />
            {order.addressExtra?.startsWith("ENTREGA EN EXPRESO") ? "Remito para el expreso" : "Remito"}
          </Link>
        ) : null}
      </div>
      <div className="grid gap-4 md:grid-cols-4">
        <Card className="space-y-2 p-5">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-ink/50">Total</p>
          <p className="text-2xl font-extrabold text-brand-ink">{formatArs(order.totalArs)}</p>
        </Card>
        <Card className="space-y-2 p-5">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-ink/50">Pago</p>
          <p className="text-sm font-bold text-brand-ink">{order.paymentStatus}</p>
        </Card>
        <Card className="space-y-2 p-5">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-ink/50">Pedido</p>
          <p className="text-sm font-bold text-brand-ink">{order.orderStatus}</p>
        </Card>
        <Card className="space-y-2 p-5">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-ink/50">Sync</p>
          <p className="text-sm font-bold text-brand-ink">{order.syncStatus}</p>
        </Card>
      </div>
      <div className="grid gap-4 md:grid-cols-4">
        <Card className="space-y-2 p-5">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-ink/50">Metodo</p>
          <p className="text-sm font-bold text-brand-ink">{PAYMENT_METHOD_LABELS[order.paymentMethod]}</p>
        </Card>
        <Card className="space-y-2 p-5">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-ink/50">Provider</p>
          <p className="text-sm font-bold text-brand-ink">{order.paymentProvider}</p>
        </Card>
        <Card className="space-y-2 p-5">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-ink/50">Estado provider</p>
          <p className="text-sm font-bold text-brand-ink">{order.paymentProviderStatus ?? "Sin datos"}</p>
        </Card>
        <Card className="space-y-2 p-5">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-ink/50">Referencia</p>
          <p className="text-sm font-bold text-brand-ink">{order.paymentProviderReference ?? "Pendiente"}</p>
        </Card>
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_0.8fr]">
        <Card className="space-y-4 p-6">
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-brand-ink/50">Datos del cliente</p>
          {isWholesale ? (
            <div className="space-y-2 rounded-[1.5rem] bg-background p-4 text-sm">
              {order.deliveryAddressChanged ? (
                <p className="rounded-xl bg-brand-yellow/50 px-3 py-2 font-bold text-brand-ink">La dirección de entrega es distinta a la del maestro de clientes.</p>
              ) : null}
              <p className="font-bold text-brand-ink">{order.customerBusinessName ?? "Sin razón social"}</p>
              <p className="text-brand-ink/70">CUIT: {order.customerTaxId ? formatCuit(order.customerTaxId) : "No informado"}</p>
              <p className="text-brand-ink/70">
                Condición IVA: {order.customerTaxCondition ? TAX_CONDITION_LABELS[order.customerTaxCondition] : "No informada"}
                {getInvoiceType(order.customerTaxCondition) ? ` · Factura ${getInvoiceType(order.customerTaxCondition)}` : ""}
              </p>
              {order.wholesaleCustomerId ? (
                <Link href={`/admin/mayoristas/clientes/${order.wholesaleCustomerId}`} className="inline-block font-bold text-brand-pink hover:underline">
                  Ver ficha del cliente
                </Link>
              ) : null}
            </div>
          ) : null}
          <p className="text-brand-ink">
            {order.customerFirstName} {order.customerLastName}
          </p>
          <p className="text-brand-ink/70">{order.customerEmail}</p>
          <p className="text-brand-ink/70">{order.customerPhone}</p>
          {isWholesale ? null : <p className="text-brand-ink/70">Documento / DNI: {order.customerTaxId ?? "No informado"}</p>}
          <p className="text-brand-ink/70">
            {[order.addressLine, order.addressNumber, order.addressWithoutNumber ? "sin altura" : null, order.addressExtra]
              .filter(Boolean)
              .join(" ")}
          </p>
          <p className="text-brand-ink/70">
            {order.locality}, {order.province}, {order.postalCode}
          </p>
          {isWholesale && order.notes ? <p className="whitespace-pre-line text-brand-ink/70">Comentarios: {order.notes}</p> : null}
          <div className="space-y-2 border-t border-brand-ink/10 pt-4">
            {order.items.map((item) => (
              <div key={item.id} className="flex items-center justify-between text-sm text-brand-ink/70">
                <span>
                  {item.productNameSnapshot} x {item.quantity}
                  {item.giftLabel ? <span className="ml-2 text-xs font-bold text-emerald-700">🎁 {item.giftLabel}</span> : null}
                  {item.freeUnits > 0 ? (
                    <span className="ml-2 text-xs font-bold text-emerald-700">
                      Promo {item.promoLabel ?? "NxM"}: {item.freeUnits} sin cargo
                    </span>
                  ) : null}
                </span>
                <span>{formatArs(item.lineTotalArs)}</span>
              </div>
            ))}
          </div>
          <div className="space-y-2 rounded-[1.5rem] bg-background p-4 text-sm text-brand-ink/70">
            <div className="flex items-center justify-between">
              <span>Subtotal</span>
              <span className="font-bold text-brand-ink">{formatArs(order.subtotalArs)}</span>
            </div>
            {order.discountArs > 0 ? (
              <div className="flex items-center justify-between">
                <span>
                  Cupon {order.couponCode}{" "}
                  {order.coupon
                    ? `(${getCouponDiscountLabel({
                        discountType: order.coupon.discountType,
                        discountPercentage: order.discountPercentage == null ? null : Number(order.discountPercentage),
                        fixedDiscountArs: order.coupon.fixedDiscountArs,
                        buyQuantity: order.coupon.buyQuantity,
                        payQuantity: order.coupon.payQuantity,
                      })})`
                    : ""}
                </span>
                <span className="font-bold text-green-700">- {formatArs(order.discountArs)}</span>
              </div>
            ) : null}
            {order.extraDiscountArs > 0 ? (
              <div className="flex items-center justify-between">
                <span>Descuento especial CUIT ({Number(order.extraDiscountPercentage ?? 0)}%)</span>
                <span className="font-bold text-green-700">- {formatArs(order.extraDiscountArs)}</span>
              </div>
            ) : null}
            {order.paymentMethodDiscountArs > 0 ? (
              <div className="flex items-center justify-between">
                <span>Descuento transferencia ({Number(order.paymentMethodDiscountPercentage ?? 0)}%)</span>
                <span className="font-bold text-green-700">- {formatArs(order.paymentMethodDiscountArs)}</span>
              </div>
            ) : null}
            <div className="flex items-center justify-between">
              <span>Envio</span>
              <span className="font-bold text-brand-ink">{formatArs(order.shippingArs)}</span>
            </div>
            <div className="flex items-center justify-between border-t border-brand-ink/10 pt-2">
              <span>Total</span>
              <span className="font-bold text-brand-ink">{formatArs(order.totalArs)}</span>
            </div>
          </div>
        </Card>

        <div className="space-y-6">
          <OrderShipmentCard orderId={order.id} />
          <Card className="space-y-4 p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-bold uppercase tracking-[0.16em] text-brand-ink/50">Comprobante</p>
                <p className="mt-2 text-sm text-brand-ink/70">
                  Datos clave para conciliar rapido el pago con el pedido.
                </p>
              </div>
              {proofUrl ? (
                <Link
                  href={proofUrl}
                  target="_blank"
                  className="inline-flex items-center gap-2 rounded-full bg-brand-pink px-4 py-2 text-sm font-bold text-white"
                >
                  <FileText className="h-4 w-4" />
                  Ver comprobante
                </Link>
              ) : null}
            </div>
            {latestProof ? (
              <div className="space-y-4">
                <div className="overflow-hidden rounded-[1.5rem] border border-brand-ink/10 bg-background">
                  {proofUrl && latestProof.mimeType === "application/pdf" ? (
                    <iframe
                      src={proofUrl}
                      title={`Comprobante ${latestProof.fileName}`}
                      className="h-[520px] w-full bg-white"
                    />
                  ) : proofUrl && latestProof.mimeType.startsWith("image/") ? (
                    <img
                      src={proofUrl}
                      alt={`Comprobante ${latestProof.fileName}`}
                      className="max-h-[520px] w-full object-contain bg-white"
                    />
                  ) : (
                    <div className="flex min-h-[220px] items-center justify-center p-6 text-center text-sm text-brand-ink/60">
                      No se puede previsualizar este archivo en pantalla. Abrilo desde &quot;Ver comprobante&quot;.
                    </div>
                  )}
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-[1.5rem] bg-background p-4">
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-ink/50">{taxIdLabel} informado</p>
                    <p className="mt-2 font-bold text-brand-ink">{order.customerTaxId ?? latestProof.transferSenderName ?? "No informado"}</p>
                  </div>
                  <div className="rounded-[1.5rem] bg-background p-4">
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-ink/50">Fecha informada</p>
                    <p className="mt-2 font-bold text-brand-ink">
                      {latestProof.transferDate ? formatArgentinaDateTime(latestProof.transferDate) : "No informada"}
                    </p>
                  </div>
                  <div className="rounded-[1.5rem] bg-background p-4">
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-ink/50">Referencia</p>
                    <p className="mt-2 font-bold text-brand-ink">{latestProof.transferReference ?? "No informada"}</p>
                  </div>
                  <div className="rounded-[1.5rem] bg-background p-4">
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-ink/50">Archivo</p>
                    <p className="mt-2 font-bold text-brand-ink">{latestProof.fileName}</p>
                  </div>
                  <div className="rounded-[1.5rem] bg-background p-4 md:col-span-2">
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-ink/50">Nota del cliente</p>
                    <p className="mt-2 text-brand-ink">{latestProof.customerNote ?? "Sin nota adicional."}</p>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-sm text-brand-ink/50">
                {order.paymentMethod === "MERCADO_PAGO"
                  ? "Este pedido se paga online. No requiere comprobante manual."
                  : order.paymentMethod === "DEFERRED"
                    ? "Pago diferido: se cobra después de la entrega."
                    : "Todavia no hay comprobante cargado."}
              </p>
            )}
          </Card>
          {order.paymentMethod === "MERCADO_PAGO" ? (
            <Card className="space-y-4 p-6">
              <p className="text-sm font-bold uppercase tracking-[0.16em] text-brand-ink/50">Mercado Pago</p>
              <div className="grid gap-3">
                <div className="rounded-[1.25rem] bg-background p-4">
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-ink/50">Preferencia</p>
                  <p className="mt-2 break-all text-sm font-bold text-brand-ink">
                    {order.mercadoPagoPreference?.preferenceId ?? "Pendiente"}
                  </p>
                </div>
                <div className="rounded-[1.25rem] bg-background p-4">
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-ink/50">Ultimo pago</p>
                  <p className="mt-2 text-sm font-bold text-brand-ink">
                    {order.mercadoPagoPayments[0]
                      ? `${order.mercadoPagoPayments[0].mercadoPagoPaymentId} · ${order.mercadoPagoPayments[0].status}`
                      : "Sin pagos registrados"}
                  </p>
                </div>
                <div className="rounded-[1.25rem] bg-background p-4">
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-ink/50">Ultimo webhook</p>
                  <p className="mt-2 text-sm font-bold text-brand-ink">
                    {order.paymentWebhookEvents[0]
                      ? `${order.paymentWebhookEvents[0].processingStatus} · ${formatArgentinaDateTime(order.paymentWebhookEvents[0].createdAt)}`
                      : "Sin eventos"}
                  </p>
                </div>
              </div>
            </Card>
          ) : null}
          <Card className="p-6">
            <OrderInvoicePanel orderId={order.id} isTestOrder={order.isTestOrder} {...invoicePanel} />
          </Card>
          <Card className="space-y-4 p-6">
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-brand-ink/50">Estados</p>
            <div className="space-y-3">
              <div className="flex items-center gap-3 rounded-[1.25rem] bg-background p-4 text-sm text-brand-ink">
                <Clock3 className="h-4 w-4 text-brand-pink" />
                Estado del pedido: {order.orderStatus}
              </div>
              <div className="flex items-center gap-3 rounded-[1.25rem] bg-background p-4 text-sm text-brand-ink">
                <CheckCircle2 className="h-4 w-4 text-brand-pink" />
                Estado del pago: {order.paymentStatus}
              </div>
              <div className="flex items-center gap-3 rounded-[1.25rem] bg-background p-4 text-sm text-brand-ink">
                <RefreshCcw className="h-4 w-4 text-brand-pink" />
                Sync: {order.syncStatus}
              </div>
            </div>
            <OrderStatusForm orderId={order.id} currentStatus={order.orderStatus} />
            {canRetrySync ? <RetrySyncButton orderNumber={order.publicOrderNumber} /> : null}
          </Card>
          <Card className="space-y-3 p-6">
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-brand-ink/50">Historial</p>
            {order.statusHistory.map((event) => (
              <div key={event.id} className="rounded-[1.5rem] bg-background p-4 text-sm text-brand-ink/70">
                <p className="font-bold text-brand-ink">{event.status}</p>
                <p>{event.note ?? "Sin nota"}</p>
                <p>{formatArgentinaDateTime(event.createdAt)}</p>
              </div>
            ))}
          </Card>
        </div>
      </div>
    </div>
  );
}
