"use client";

import Link from "next/link";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatArs } from "@/lib/utils/currency";

type PanelProduct = { id: string; name: string; priceArs: number; active: boolean; displays: number };
type PanelList = { id: string; name: string; minDisplays: number | null; customers: number; prices: Record<string, number> };

type Draft = {
  key: string;
  id: string | null;
  name: string;
  minDisplays: string;
  customers: number;
  prices: Record<string, string>;
};

function toDraft(list: PanelList): Draft {
  return {
    key: list.id,
    id: list.id,
    name: list.name,
    minDisplays: list.minDisplays ? String(list.minDisplays) : "",
    customers: list.customers,
    prices: Object.fromEntries(Object.entries(list.prices).map(([id, price]) => [id, String(price)])),
  };
}

const digits = (value: string) => value.replace(/\D/g, "");

export function WholesalePriceListsPanel({
  lists,
  products,
  globalMinDisplays,
  customersWithoutList,
}: {
  lists: PanelList[];
  products: PanelProduct[];
  globalMinDisplays: number;
  customersWithoutList: number;
}) {
  const [drafts, setDrafts] = useState<Draft[]>(() => lists.map(toDraft));

  const addList = () =>
    setDrafts((current) => [{ key: `new-${Date.now()}`, id: null, name: "", minDisplays: "", customers: 0, prices: {} }, ...current]);

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-extrabold uppercase tracking-[0.18em] text-brand-pink">Mayorista</p>
          <h1 className="font-display text-3xl text-brand-ink md:text-5xl">Listas de precios</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-brand-ink/70 md:text-base">
            Precios y pedido mínimo por tipo de mayorista (Distribuidor, Cadena…). Cada CUIT usa la lista que le asignes en{" "}
            <Link href="/admin/mayoristas/clientes" className="font-bold text-brand-pink hover:underline">
              Clientes
            </Link>
            . Quien no tiene lista paga el precio de{" "}
            <Link href="/admin/mayoristas/productos" className="font-bold text-brand-pink hover:underline">
              Productos y precios
            </Link>{" "}
            con el mínimo de{" "}
            <Link href="/admin/mayoristas/condiciones" className="font-bold text-brand-pink hover:underline">
              Condiciones
            </Link>{" "}
            ({globalMinDisplays} displays). Hoy {customersWithoutList === 1 ? "hay 1 cliente" : `hay ${customersWithoutList} clientes`} así.
          </p>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-brand-ink/70">
            El cliente ve sus precios cuando se identifica con su email y CUIT, en la página mayorista o en el carrito. El descuento extra del CUIT se aplica
            arriba de la lista.
          </p>
        </div>
        <Button type="button" onClick={addList}>
          <Plus className="mr-2 h-4 w-4" />
          Nueva lista
        </Button>
      </div>

      {drafts.length === 0 ? (
        <Card className="p-8 text-center text-sm text-brand-ink/60">Todavía no hay listas. Todos los clientes pagan el precio de cada producto.</Card>
      ) : null}

      {drafts.map((draft) => (
        <PriceListCard
          key={draft.key}
          draft={draft}
          products={products}
          globalMinDisplays={globalMinDisplays}
          onChange={(next) => setDrafts((current) => current.map((item) => (item.key === draft.key ? next : item)))}
          onRemoved={() => setDrafts((current) => current.filter((item) => item.key !== draft.key))}
        />
      ))}
    </div>
  );
}

function PriceListCard({
  draft,
  products,
  globalMinDisplays,
  onChange,
  onRemoved,
}: {
  draft: Draft;
  products: PanelProduct[];
  globalMinDisplays: number;
  onChange: (draft: Draft) => void;
  onRemoved: () => void;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [percentage, setPercentage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const set = (patch: Partial<Draft>) => {
    onChange({ ...draft, ...patch });
    setMessage(null);
  };
  const setPrice = (productId: string, value: string) => set({ prices: { ...draft.prices, [productId]: digits(value) } });

  // Atajo para arrancar: todos los precios con un % menos que Comercio, redondeados a $10. Después se ajustan a mano.
  const applyPercentage = () => {
    const value = Number(percentage.replace(",", "."));
    if (!Number.isFinite(value) || value <= 0 || value >= 100) {
      setError("Poné un porcentaje entre 1 y 99.");
      return;
    }
    setError(null);
    set({ prices: Object.fromEntries(products.map((product) => [product.id, String(Math.round((product.priceArs * (1 - value / 100)) / 10) * 10)])) });
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const body = {
        name: draft.name,
        minDisplays: draft.minDisplays.trim() ? Number.parseInt(draft.minDisplays, 10) || 0 : null,
        prices: Object.entries(draft.prices)
          .filter(([productId, price]) => price.trim() !== "" && products.some((product) => product.id === productId))
          .map(([wholesaleProductId, price]) => ({ wholesaleProductId, priceArs: Number.parseInt(price, 10) || 0 })),
      };
      const response = await fetch(draft.id ? `/api/admin/wholesale-price-lists/${draft.id}` : "/api/admin/wholesale-price-lists", {
        method: draft.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        setError(payload?.error ?? "No pudimos guardar la lista.");
        return;
      }
      if (!draft.id) onChange({ ...draft, id: payload.data.id });
      setMessage("Lista guardada.");
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!draft.id) {
      onRemoved();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/wholesale-price-lists/${draft.id}`, { method: "DELETE" });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        setError(payload?.error ?? "No pudimos borrar la lista.");
        setConfirmDelete(false);
        return;
      }
      onRemoved();
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  const minPreview = draft.minDisplays.trim() ? Number.parseInt(draft.minDisplays, 10) || globalMinDisplays : globalMinDisplays;

  return (
    <Card>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="grid gap-4 border-b border-brand-ink/10 p-5 md:grid-cols-[1fr_220px_auto] md:items-end md:p-6">
          <label className="grid gap-1.5 text-sm font-bold text-brand-ink">
            Nombre de la lista
            <Input value={draft.name} onChange={(event) => set({ name: event.target.value })} placeholder="Ej: Distribuidor" maxLength={60} />
          </label>
          <label className="grid gap-1.5 text-sm font-bold text-brand-ink">
            Pedido mínimo (displays)
            <Input
              inputMode="numeric"
              value={draft.minDisplays}
              onChange={(event) => set({ minDisplays: digits(event.target.value) })}
              placeholder={`${globalMinDisplays} (el de Condiciones)`}
            />
          </label>
          <p className="text-sm text-brand-ink/60 md:pb-3">
            {draft.id ? (draft.customers === 1 ? "1 cliente" : `${draft.customers} clientes`) : "Nueva"} · mínimo {minPreview}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-xs uppercase tracking-[0.08em] text-brand-ink/50">
              <tr>
                <th className="px-5 py-3 font-extrabold md:px-6">Producto</th>
                <th className="px-5 py-3 font-extrabold">Precio Comercio</th>
                <th className="px-5 py-3 font-extrabold">Precio en esta lista</th>
                <th className="px-5 py-3 font-extrabold">Por display</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-ink/5">
              {products.map((product) => {
                const value = draft.prices[product.id] ?? "";
                const effective = value ? Number.parseInt(value, 10) || product.priceArs : product.priceArs;
                const off = value && effective < product.priceArs ? Math.round((1 - effective / product.priceArs) * 1000) / 10 : null;
                return (
                  <tr key={product.id} className={product.active ? "" : "opacity-55"}>
                    <td className="px-5 py-2.5 md:px-6">
                      <p className="font-bold text-brand-ink">{product.name}</p>
                      <p className="text-xs text-brand-ink/55">
                        {product.displays === 1 ? "1 display" : `${product.displays} displays`}
                        {product.active ? "" : " · oculto en la web"}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-5 py-2.5 text-brand-ink/70">{formatArs(product.priceArs)}</td>
                    <td className="px-5 py-2.5">
                      <Input
                        inputMode="numeric"
                        value={value}
                        onChange={(event) => setPrice(product.id, event.target.value)}
                        placeholder="Igual que Comercio"
                        className="h-10 max-w-[180px]"
                        aria-label={`Precio de ${product.name} en esta lista`}
                      />
                    </td>
                    <td className="whitespace-nowrap px-5 py-2.5 text-brand-ink/70">
                      {formatArs(Math.round(effective / product.displays))}
                      {off ? <span className="ml-2 text-xs font-bold text-emerald-700">-{off}%</span> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-brand-ink/10 p-5 md:p-6">
          <div className="flex flex-wrap items-center gap-2 text-sm text-brand-ink/70">
            <span>Completar todo con</span>
            <Input inputMode="decimal" value={percentage} onChange={(event) => setPercentage(event.target.value)} placeholder="%" className="h-10 w-20" aria-label="Porcentaje de descuento" />
            <span>% menos que Comercio</span>
            <button type="button" onClick={applyPercentage} className="font-bold text-brand-pink hover:underline">
              Aplicar
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {error ? <p className="text-sm font-bold text-red-600">{error}</p> : message ? <p className="text-sm font-bold text-emerald-700">{message}</p> : null}
            {confirmDelete ? (
              <>
                <span className="text-sm text-brand-ink/70">¿Borrar la lista?</span>
                <Button type="button" variant="ghost" onClick={() => setConfirmDelete(false)} disabled={saving}>
                  No
                </Button>
                <Button type="button" onClick={() => void remove()} disabled={saving} className="bg-red-600 hover:bg-red-700">
                  Sí, borrar
                </Button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => (draft.id ? setConfirmDelete(true) : onRemoved())}
                className="inline-flex items-center text-sm font-bold text-brand-ink/50 hover:text-red-600"
              >
                <Trash2 className="mr-1 h-4 w-4" />
                Borrar
              </button>
            )}
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Guardar lista
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}
