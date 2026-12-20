"use client";

import { Lock } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Input } from "@/components/ui/input";

export function WholesaleV2PasswordGate() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password) return;
    setSending(true);
    setError(null);
    try {
      const response = await fetch("/api/mayoristas-v2/acceso", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        setError(payload?.error ?? "No pudimos validar la contraseña.");
        return;
      }
      router.refresh();
    } catch {
      setError("No pudimos validar la contraseña. Revisá tu conexión.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex min-h-[70vh] items-center justify-center bg-[#fff6f7] px-4 py-16">
      <div className="w-full max-w-sm rounded-[2rem] bg-white p-7 text-center shadow-card sm:p-9">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-pinkSoft text-brand-pink">
          <Lock className="h-5 w-5" aria-hidden="true" />
        </span>
        <h1 className="mt-4 font-display text-3xl leading-none text-brand-ink">Mayoristas</h1>
        <p className="mt-2 text-sm text-brand-ink/60">Versión anterior</p>
        <form onSubmit={handleSubmit} className="mt-6 space-y-3 text-left">
          <label htmlFor="wholesale-v2-password" className="sr-only">
            Contraseña
          </label>
          <Input
            id="wholesale-v2-password"
            type="password"
            autoComplete="current-password"
            placeholder="Contraseña"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoFocus
            required
          />
          {error ? (
            <p role="alert" className="text-center text-sm font-bold text-red-600">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={sending || !password}
            className="inline-flex h-12 w-full items-center justify-center rounded-full bg-brand-pink px-6 text-sm font-extrabold text-white shadow-soft transition hover:bg-[#ea737d] disabled:opacity-50"
          >
            {sending ? "Verificando…" : "Entrar"}
          </button>
        </form>
      </div>
    </div>
  );
}
