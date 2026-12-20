"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { AdminSection, Field, TextField } from "@/features/admin/components/wholesale-admin-panel";
import type { WholesaleContent } from "@/features/wholesale/content";
import { cn } from "@/lib/utils/cn";

// Publicación, contraseña opcional, SEO, WhatsApp y barra superior de /mayoristas. Se guardan en la misma fila
// (wholesale_page "default") que usaba la web anterior: cambian las dos a la vez y no hace falta migrar nada.
export function WholesalePublishingPanel({
  content: initialContent,
  hasAccessPassword: initialHasPassword,
  storeWhatsapp,
}: {
  content: WholesaleContent;
  hasAccessPassword: boolean;
  storeWhatsapp: string | null;
}) {
  const router = useRouter();
  const [content, setContent] = useState(initialContent);
  const [saved, setSaved] = useState(() => JSON.stringify(initialContent));
  const [hasAccessPassword, setHasAccessPassword] = useState(initialHasPassword);
  const [newAccessPassword, setNewAccessPassword] = useState("");
  const [removeAccessPassword, setRemoveAccessPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const dirty = JSON.stringify(content) !== saved || newAccessPassword.trim() !== "" || removeAccessPassword;

  function patch<K extends keyof WholesaleContent>(key: K, value: WholesaleContent[K]) {
    setContent((current) => ({ ...current, [key]: value }));
    setMessage(null);
  }

  async function save() {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/wholesale-page", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...content, newAccessPassword: newAccessPassword.trim(), removeAccessPassword }),
      });
      const payload = await response.json();
      if (!response.ok) {
        setError(payload.error ?? "No pudimos guardar los cambios.");
        return;
      }
      setSaved(JSON.stringify(content));
      if (newAccessPassword.trim()) setHasAccessPassword(true);
      else if (removeAccessPassword) setHasAccessPassword(false);
      setNewAccessPassword("");
      setRemoveAccessPassword(false);
      setMessage("Cambios guardados.");
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminSection title="Publicación" description="Si la página está visible, con o sin contraseña, y cómo aparece en Google.">
      <Checkbox
        label="Página publicada (si la desactivás, /mayoristas devuelve “página no encontrada”)."
        checked={content.enabled}
        onChange={(event) => patch("enabled", event.target.checked)}
      />
      <div className="space-y-3 rounded-3xl bg-[#fff6f7] p-4">
        <p className="text-sm font-bold text-brand-ink">
          Contraseña para ver la página:{" "}
          <span className={cn(hasAccessPassword && !removeAccessPassword ? "text-emerald-700" : "text-brand-pink")}>
            {removeAccessPassword ? "se quita al guardar" : hasAccessPassword ? "activa" : "sin contraseña (abierta a todos)"}
          </span>
        </p>
        <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
          <Field label={hasAccessPassword ? "Cambiar contraseña" : "Poner contraseña (opcional)"} hint="Mínimo 6 caracteres. Al cambiarla, todos tienen que volver a ingresarla.">
            <Input
              value={newAccessPassword}
              autoComplete="off"
              placeholder={hasAccessPassword ? "Nueva contraseña" : "Contraseña"}
              onChange={(event) => {
                setNewAccessPassword(event.target.value);
                setRemoveAccessPassword(false);
                setMessage(null);
              }}
            />
          </Field>
          {hasAccessPassword ? (
            <Checkbox
              label="Quitar contraseña"
              checked={removeAccessPassword}
              onChange={(event) => {
                setRemoveAccessPassword(event.target.checked);
                if (event.target.checked) setNewAccessPassword("");
                setMessage(null);
              }}
              className="pb-8"
            />
          ) : null}
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <TextField label="Título para Google (SEO)" value={content.seoTitle} onChange={(value) => patch("seoTitle", value)} hint="Se completa con “| IQ Kids”." />
        <TextField
          label="WhatsApp para consultas y pedidos"
          value={content.whatsappNumber}
          onChange={(value) => patch("whatsappNumber", value)}
          placeholder={storeWhatsapp ?? "5491112345678"}
          hint={`Vacío = usa el de Configuración${storeWhatsapp ? ` (${storeWhatsapp})` : ""}.`}
        />
        <div className="md:col-span-2">
          <TextField label="Descripción para Google (SEO)" value={content.seoDescription} onChange={(value) => patch("seoDescription", value)} multiline />
        </div>
        <div className="md:col-span-2">
          <TextField label="Barra superior" value={content.topbar} onChange={(value) => patch("topbar", value)} hint="Franja rosa en movimiento arriba de todo. Vacía = no se muestra." />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-brand-ink/10 pt-4">
        <p className={cn("text-sm", error ? "font-bold text-red-600" : message ? "font-bold text-emerald-700" : dirty ? "font-bold text-brand-pink" : "text-brand-ink/50")}>
          {error ?? message ?? (dirty ? "Tenés cambios sin guardar." : "Sin cambios pendientes.")}
        </p>
        <Button type="button" onClick={save} disabled={saving || !dirty}>
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Guardar publicación
        </Button>
      </div>
    </AdminSection>
  );
}
