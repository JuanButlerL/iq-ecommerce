"use client";

import { ShippingMode, type ShippingRule, type StoreSettings } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatArs } from "@/lib/utils/currency";
import Link from "next/link";

type SettingsFormProps = {
  settings: Omit<StoreSettings, "bankTransferDiscountPercentage"> & {
    bankTransferDiscountPercentage: number;
  };
  shippingRules: ShippingRule[];
};

export function SettingsForm({ settings, shippingRules }: SettingsFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    ...settings,
    instagramUrl: settings.instagramUrl ?? "",
    checkoutMessage: settings.checkoutMessage ?? "",
    transferInstructions: settings.transferInstructions ?? "",
    institutionalBanner: settings.institutionalBanner ?? "",
    announcementBarText: settings.announcementBarText ?? "",
    heroCtaLabel: settings.heroCtaLabel ?? "",
    heroCtaUrl: settings.heroCtaUrl ?? "",
    subscriptionCtaUrl: settings.subscriptionCtaUrl ?? "",
    subscriptionHeroNote: settings.subscriptionHeroNote ?? "",
    subscriptionItemOne: settings.subscriptionItemOne ?? "",
    subscriptionItemTwo: settings.subscriptionItemTwo ?? "",
    subscriptionItemThree: settings.subscriptionItemThree ?? "",
    purchaseSuccessMessage: settings.purchaseSuccessMessage ?? "",
    announcementBarEnabled: settings.announcementBarEnabled,
    subscriptionSectionEnabled: settings.subscriptionSectionEnabled,
    bankTransferDiscountPercentage: Number(settings.bankTransferDiscountPercentage ?? 0),
    activeShippingRuleId: settings.activeShippingRuleId ?? "",
  });

  return (
    <Card className="space-y-5 p-4 md:p-6">
      <div>
        <h1 className="font-display text-3xl text-brand-ink md:text-4xl">Configuración de tienda</h1>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Nombre de la tienda">
          <Input value={form.storeName} onChange={(event) => setForm((current) => ({ ...current, storeName: event.target.value }))} placeholder="IQ Kids" />
        </Field>
        <Field label="WhatsApp de contacto">
          <Input value={form.whatsappNumber} onChange={(event) => setForm((current) => ({ ...current, whatsappNumber: event.target.value }))} placeholder="54911..." />
        </Field>
        <Field label="URL de Instagram">
          <Input value={form.instagramUrl} onChange={(event) => setForm((current) => ({ ...current, instagramUrl: event.target.value }))} placeholder="https://instagram.com/..." />
        </Field>
        <Field label="Email de contacto">
          <Input value={form.contactEmail} onChange={(event) => setForm((current) => ({ ...current, contactEmail: event.target.value }))} placeholder="hola@iqkids.com.ar" />
        </Field>
        <Field label="Alias bancario">
          <Input value={form.bankAlias} onChange={(event) => setForm((current) => ({ ...current, bankAlias: event.target.value }))} placeholder="Alias para transferencias" />
        </Field>
        <Field label="CBU">
          <Input value={form.bankCbu} onChange={(event) => setForm((current) => ({ ...current, bankCbu: event.target.value }))} placeholder="22 digitos del CBU" />
        </Field>
        <Field label="Banco">
          <Input value={form.bankName} onChange={(event) => setForm((current) => ({ ...current, bankName: event.target.value }))} placeholder="Nombre del banco" />
        </Field>
        <Field label="Titular de la cuenta">
          <Input value={form.bankHolder} onChange={(event) => setForm((current) => ({ ...current, bankHolder: event.target.value }))} placeholder="Nombre del titular" />
        </Field>
        <Field label="CUIT del titular">
          <Input value={form.bankTaxId} onChange={(event) => setForm((current) => ({ ...current, bankTaxId: event.target.value }))} placeholder="CUIT del titular" />
        </Field>
        <Field label="Monto minimo de compra">
          <Input type="number" value={form.minimumOrderAmount} onChange={(event) => setForm((current) => ({ ...current, minimumOrderAmount: Number(event.target.value) }))} placeholder="20000" />
        </Field>
        <Field label="Envío gratis desde">
          <p className="text-sm text-brand-ink/70">
            {formatArs(settings.freeShippingThreshold)}. Se cambia en{" "}
            <Link href="/admin/envios" className="font-bold text-brand-pink hover:underline">
              Envíos
            </Link>
            , junto con el descuento de envío.
          </p>
        </Field>
        <Field label="Costo fijo de envío nacional">
          <Input type="number" value={form.flatShippingPrice} onChange={(event) => setForm((current) => ({ ...current, flatShippingPrice: Number(event.target.value) }))} placeholder="Costo en ARS" />
        </Field>
        <Field label="Modo de envío">
          <Select value={form.shippingMode} onChange={(event) => setForm((current) => ({ ...current, shippingMode: event.target.value as ShippingMode }))}>
            {Object.values(ShippingMode).map((mode) => (
              <option key={mode} value={mode}>
                {mode}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Regla activa de envío">
          <Select value={form.activeShippingRuleId} onChange={(event) => setForm((current) => ({ ...current, activeShippingRuleId: event.target.value }))}>
            <option value="">Sin regla</option>
            {shippingRules.map((rule) => (
              <option key={rule.id} value={rule.id}>
                {rule.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Horas de reserva del pedido">
          <Input type="number" value={form.orderReservationHours ?? 24} onChange={(event) => setForm((current) => ({ ...current, orderReservationHours: Number(event.target.value) }))} placeholder="24" />
        </Field>
        <div className="flex flex-col gap-3 md:col-span-2 sm:flex-row sm:flex-wrap sm:gap-4">
          <Checkbox label="Solicitar DNI / CUIT" checked={form.requireTaxId} onChange={(event) => setForm((current) => ({ ...current, requireTaxId: event.target.checked }))} />
          <Checkbox label="WhatsApp flotante" checked={form.showFloatingWhatsapp} onChange={(event) => setForm((current) => ({ ...current, showFloatingWhatsapp: event.target.checked }))} />
          <Checkbox label="Tienda abierta" checked={form.isStoreOpen} onChange={(event) => setForm((current) => ({ ...current, isStoreOpen: event.target.checked }))} />
        </div>
        <Field label="Mensaje del checkout" className="md:col-span-2">
          <Textarea value={form.checkoutMessage} onChange={(event) => setForm((current) => ({ ...current, checkoutMessage: event.target.value }))} placeholder="Texto que ve el usuario al iniciar la compra" />
        </Field>
        <Field label="Instrucciones de transferencia" className="md:col-span-2">
          <Textarea value={form.transferInstructions} onChange={(event) => setForm((current) => ({ ...current, transferInstructions: event.target.value }))} placeholder="Pasos para transferir y subir comprobante" />
        </Field>
        <div className="grid gap-4 md:col-span-2 xl:grid-cols-[1.2fr_0.8fr]">
          <div className="rounded-[1.75rem] border border-brand-ink/10 bg-background p-4 md:p-5">
            <span className="block text-sm font-bold text-brand-ink/75">Medios de pago habilitados</span>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="flex items-center gap-3 rounded-[1.25rem] border border-brand-ink/10 bg-white px-4 py-4">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-brand-ink/20 accent-brand-pink"
                  checked={form.enableBankTransfer}
                  onChange={(event) => setForm((current) => ({ ...current, enableBankTransfer: event.target.checked }))}
                />
                <span className="font-medium text-brand-ink">Transferencia bancaria</span>
              </label>
              <label className="flex items-center gap-3 rounded-[1.25rem] border border-brand-ink/10 bg-white px-4 py-4">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-brand-ink/20 accent-brand-pink"
                  checked={form.enableMercadoPago}
                  onChange={(event) => setForm((current) => ({ ...current, enableMercadoPago: event.target.checked }))}
                />
                <span className="font-medium text-brand-ink">Mercado Pago</span>
              </label>
            </div>
          </div>
          <div className="rounded-[1.75rem] border border-brand-ink/10 bg-background p-4 md:p-5">
            <span className="block text-sm font-bold text-brand-ink/75">Descuento por transferencia</span>
            <div className="mt-4 flex flex-col gap-4">
              <label className="flex items-center gap-3 rounded-[1.25rem] border border-brand-ink/10 bg-white px-4 py-4">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-brand-ink/20 accent-brand-pink"
                  checked={form.enableBankTransferDiscount}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      enableBankTransferDiscount: event.target.checked,
                    }))
                  }
                />
                <span className="font-medium text-brand-ink">Activar descuento</span>
              </label>
              <div className="max-w-[220px]">
                <Field label="Porcentaje">
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    disabled={!form.enableBankTransferDiscount}
                    value={form.bankTransferDiscountPercentage}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        bankTransferDiscountPercentage: Number(event.target.value),
                      }))
                    }
                    placeholder="10"
                  />
                </Field>
              </div>
            </div>
          </div>
        </div>
        <Field label="Texto institucional destacado" className="md:col-span-2">
          <Input value={form.institutionalBanner} onChange={(event) => setForm((current) => ({ ...current, institutionalBanner: event.target.value }))} placeholder="Texto corto de marca o banner institucional" />
        </Field>
        <div className="rounded-[1.75rem] border border-brand-ink/10 bg-background p-4 md:col-span-2 md:p-5">
          <div>
            <span className="block text-sm font-bold text-brand-ink/75">CTA principal del home</span>
            <p className="mt-1 text-sm text-brand-ink/60">
              El boton de cada portada se edita en Home carrusel. Estos campos solo se usan si no hay ningun slide activo. Si los dejas vacios, se usa el texto actual y el producto del primer slot.
            </p>
          </div>
          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            <Field label="Texto del boton">
              <Input
                value={form.heroCtaLabel}
                maxLength={120}
                placeholder="Empeza con la caja mix - 3 sabores, 12 barritas"
                onChange={(event) => setForm((current) => ({ ...current, heroCtaLabel: event.target.value }))}
              />
            </Field>
            <Field label="Destino del boton">
              <Input
                value={form.heroCtaUrl}
                maxLength={500}
                placeholder="/productos/caja-mix-x-12-unidades"
                onChange={(event) => setForm((current) => ({ ...current, heroCtaUrl: event.target.value }))}
              />
            </Field>
          </div>
        </div>
        <div className="rounded-[1.75rem] border border-brand-ink/10 bg-background p-4 md:col-span-2 md:p-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <span className="block text-sm font-bold text-brand-ink/75">Ticker superior del home</span>
              <p className="mt-1 text-sm text-brand-ink/60">
                Cartel desplazable sobre la landing para promos o mensajes de envio.
              </p>
            </div>
            <Checkbox
              label="Activar ticker"
              checked={form.announcementBarEnabled}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  announcementBarEnabled: event.target.checked,
                }))
              }
            />
          </div>
          <div className="mt-4">
            <Field label="Texto del ticker">
              <Input
                value={form.announcementBarText}
                disabled={!form.announcementBarEnabled}
                placeholder="🚚 Envio gratis en compras mayores a $60.000 - 48/72hs a todo el pais"
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    announcementBarText: event.target.value,
                  }))
                }
              />
            </Field>
          </div>
        </div>
        <div className="rounded-[1.75rem] border border-brand-ink/10 bg-background p-4 md:col-span-2 md:p-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <span className="block text-sm font-bold text-brand-ink/75">Sección suscripción del home</span>
              <p className="mt-1 text-sm text-brand-ink/60">
                Controla si aparece en la landing y también en el menú principal del home.
              </p>
            </div>
            <Checkbox
              label="Mostrar sección"
              checked={form.subscriptionSectionEnabled}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  subscriptionSectionEnabled: event.target.checked,
                }))
              }
            />
          </div>
          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            <Field label="Link del botón 'Anotarme en la lista'">
              <Input
                value={form.subscriptionCtaUrl}
                disabled={!form.subscriptionSectionEnabled}
                placeholder="https://wa.me/... o landing externa"
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    subscriptionCtaUrl: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label="Frase debajo del boton principal del home">
              <Input
                value={form.subscriptionHeroNote}
                disabled={!form.subscriptionSectionEnabled}
                placeholder="10% off en tu primera compra - 15% para siempre suscribiendote"
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    subscriptionHeroNote: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label="Caja 1">
              <Input
                value={form.subscriptionItemOne}
                disabled={!form.subscriptionSectionEnabled}
                placeholder="6 cajas a eleccion"
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    subscriptionItemOne: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label="Caja 2">
              <Input
                value={form.subscriptionItemTwo}
                disabled={!form.subscriptionSectionEnabled}
                placeholder="Menu quincenal"
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    subscriptionItemTwo: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label="Caja 3" className="xl:max-w-[50%]">
              <Input
                value={form.subscriptionItemThree}
                disabled={!form.subscriptionSectionEnabled}
                placeholder="Sesion nutricional"
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    subscriptionItemThree: event.target.value,
                  }))
                }
              />
            </Field>
          </div>
        </div>
        <Field label="Mensaje luego de compra confirmada" className="md:col-span-2">
          <Textarea value={form.purchaseSuccessMessage} onChange={(event) => setForm((current) => ({ ...current, purchaseSuccessMessage: event.target.value }))} placeholder="Mensaje final para la pantalla de confirmacion" />
        </Field>
      </div>
      {error ? <p className="text-sm font-bold text-red-600">{error}</p> : null}
      <Button
        type="button"
        disabled={isPending}
        className="w-full sm:w-auto"
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const response = await fetch("/api/admin/settings", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              // El envío gratis se guarda desde Admin > Envíos: no se manda para no pisarlo.
              body: JSON.stringify({ ...form, freeShippingThreshold: undefined }),
            });
            const payload = await response.json();

            if (!response.ok) {
              setError(payload.error ?? "No pudimos guardar la configuración.");
              return;
            }

            router.refresh();
          });
        }}
      >
        {isPending ? "Guardando..." : "Guardar configuración"}
      </Button>
    </Card>
  );
}

function Field({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={className}>
      <span className="mb-2 block text-sm font-bold text-brand-ink/75">{label}</span>
      {children}
    </label>
  );
}
