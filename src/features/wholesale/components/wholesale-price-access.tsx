"use client";

import Link from "next/link";
import { BadgeCheck, KeyRound, Loader2, X } from "lucide-react";
import { useState } from "react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils/cn";

// Franja de /mayoristas para ver los precios propios. Sin identificarse se ven los precios de siempre;
// con email + CUIT (los mismos del carrito) la página se recarga con la lista y el mínimo del cliente.

type Viewer = {
  name: string;
  priceListName: string | null;
  minDisplays: number;
  extraDiscountPercentage: number;
};

async function post(url: string, body?: unknown) {
  try {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const result = await response.json().catch(() => null);
    if (!response.ok) return { ok: false as const, error: (result?.error as string | undefined) ?? "Algo salió mal. Probá de nuevo." };
    return { ok: true as const, data: result?.data as { status?: string } | undefined };
  } catch {
    return { ok: false as const, error: "No pudimos conectarnos. Revisá tu conexión y probá de nuevo." };
  }
}

export function WholesalePriceAccess({ viewer, className }: { viewer: Viewer | null; className?: string }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [cuit, setCuit] = useState("");
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  if (viewer) {
    return (
      <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[1.5rem] bg-brand-mint/40 px-5 py-4 text-brand-ink", className)} role="status">
        <BadgeCheck className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-sm leading-6">
          <p className="font-extrabold">
            Hola, {viewer.name}. {viewer.priceListName ? `Estás viendo tus precios ${viewer.priceListName}.` : "Estás viendo tus precios mayoristas."}
          </p>
          <p className="text-brand-ink/70">
            Tu pedido mínimo es de {viewer.minDisplays} display{viewer.minDisplays === 1 ? "" : "s"}
            {viewer.extraDiscountPercentage > 0 ? ` y tenés un ${viewer.extraDiscountPercentage}% de descuento extra que se aplica en el carrito` : ""}.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await post("/api/mayoristas/salir");
            // Recarga completa: así ningún componente queda con los precios del cliente anterior.
            window.location.reload();
          }}
          className="text-xs font-bold text-brand-ink/60 underline-offset-2 hover:text-brand-pink hover:underline"
        >
          {busy ? "Saliendo…" : "No soy yo"}
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[1.5rem] border border-brand-ink/10 bg-white px-5 py-4 text-brand-ink", className)}>
        <KeyRound className="h-5 w-5 shrink-0 text-brand-pink" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-sm leading-6">
          <strong className="font-extrabold">¿Ya sos cliente?</strong> Ingresá con tu email y CUIT y ves tus precios y tu pedido mínimo.
        </p>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex h-10 items-center justify-center rounded-full bg-brand-pink px-5 text-sm font-extrabold text-white transition hover:bg-[#ea737d]"
        >
          Ver mis precios
        </button>
      </div>
    );
  }

  const submit = async () => {
    setError(null);
    setNotFound(false);
    if (!email.includes("@")) return setError("Ingresá tu email.");
    if (cuit.replace(/\D/g, "").length !== 11) return setError("Ingresá el CUIT del negocio (11 números).");
    setBusy(true);
    const result = await post("/api/mayoristas/identificar", { email: email.trim(), cuit, remember });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    if (result.data?.status === "recognized") {
      window.location.reload();
      return;
    }
    setNotFound(true);
  };

  return (
    <form
      className={cn("rounded-[1.5rem] border border-brand-ink/10 bg-white px-5 py-5 text-brand-ink", className)}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-base font-extrabold">Ingresá para ver tus precios</p>
          <p className="mt-1 text-sm text-brand-ink/65">Con el email y el CUIT con los que comprás. No hace falta contraseña.</p>
        </div>
        <button type="button" aria-label="Cerrar" onClick={() => setOpen(false)} className="rounded-full p-1 text-brand-ink/50 hover:text-brand-ink">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <Input type="email" autoComplete="email" placeholder="Email" value={email} onChange={(event) => setEmail(event.target.value)} aria-label="Email" />
        <Input inputMode="numeric" placeholder="CUIT (11 números)" value={cuit} onChange={(event) => setCuit(event.target.value)} aria-label="CUIT" />
        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-12 items-center justify-center rounded-full bg-brand-pink px-6 text-sm font-extrabold text-white transition hover:bg-[#ea737d] disabled:opacity-60"
        >
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Ver mis precios
        </button>
      </div>
      <label className="mt-3 flex items-center gap-2 text-xs text-brand-ink/70">
        <input type="checkbox" className="h-4 w-4 accent-brand-pink" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
        Recordarme en este dispositivo
      </label>
      {error ? <p className="mt-3 text-sm font-bold text-red-600">{error}</p> : null}
      {notFound ? (
        <p className="mt-3 text-sm text-brand-ink/75">
          No encontramos una cuenta con ese email. Si es tu primera compra, podés{" "}
          <Link href="/mayoristas/registro" className="font-bold text-brand-pink hover:underline">
            registrarte acá
          </Link>{" "}
          o armar el pedido directo: te damos de alta en el carrito.
        </p>
      ) : null}
    </form>
  );
}
