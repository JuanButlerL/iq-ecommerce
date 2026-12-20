"use client";

import { ExternalLink, Loader2, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  AdminSection,
  Field,
  ImageField,
  ImageSlot,
  LinesField,
  ListEditor,
  SubTitle,
  TextField,
} from "@/features/admin/components/wholesale-admin-panel";
import {
  DEFAULT_WHOLESALE_V2_CONTENT,
  PROFILE_ICONS,
  PROFILE_ICON_LABELS,
  type ProfileIcon,
  type WholesaleV2Content,
} from "@/features/wholesale-v2/content";
import { cn } from "@/lib/utils/cn";

const SECTIONS: { id: keyof WholesaleV2Content; label: string }[] = [
  { id: "hero", label: "Portada" },
  { id: "stats", label: "Números" },
  { id: "products", label: "Productos" },
  { id: "profiles", label: "Para quién es" },
  { id: "reasons", label: "Por qué funciona" },
  { id: "conditions", label: "Condiciones y envíos" },
  { id: "start", label: "Empezar es simple" },
  { id: "register", label: "Registro" },
  { id: "kit", label: "Kit para comercios" },
  { id: "faq", label: "Preguntas" },
];

function Block({ id, title, description, onRestore, children }: { id: string; title: string; description?: string; onRestore: () => void; children: ReactNode }) {
  return (
    <div id={`bloque-${id}`} className="scroll-mt-6">
      <AdminSection title={title} description={description}>
        {children}
        <button type="button" onClick={onRestore} className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-ink/50 hover:text-brand-pink">
          <RotateCcw className="h-3.5 w-3.5" />
          Volver este bloque al texto original
        </button>
      </AdminSection>
    </div>
  );
}

const TOKEN_HINT = "Podés escribir {prueba}: se reemplaza solo por los displays del paso más chico.";

export function WholesaleV2ContentAdminPanel({ content: initialContent }: { content: WholesaleV2Content }) {
  const router = useRouter();
  const [content, setContent] = useState(initialContent);
  const [saved, setSaved] = useState(() => JSON.stringify(initialContent));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // Los campos "uno por renglón" guardan su propio borrador: se remontan al restaurar.
  const [formKey, setFormKey] = useState(0);
  const dirty = JSON.stringify(content) !== saved;

  function patch<K extends keyof WholesaleV2Content>(key: K, value: WholesaleV2Content[K]) {
    setContent((current) => ({ ...current, [key]: value }));
    setMessage(null);
  }

  function restore(key: keyof WholesaleV2Content) {
    if (!window.confirm("¿Volver este bloque al texto original? No se guarda hasta que toques “Guardar cambios”.")) return;
    patch(key, DEFAULT_WHOLESALE_V2_CONTENT[key]);
    setFormKey((value) => value + 1);
  }

  async function save() {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/wholesale-v2-page", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(content),
      });
      const payload = await response.json();
      if (!response.ok) {
        setError(payload.error ?? "No pudimos guardar los cambios.");
        return;
      }
      setSaved(JSON.stringify(content));
      setMessage("Cambios guardados. Ya se ven en /mayoristas-v2.");
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  const { hero, stats, products, profiles, reasons, conditions, start, register, kit, faq } = content;

  return (
    <div key={formKey} className="space-y-6 pb-28">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-extrabold uppercase tracking-[0.18em] text-brand-pink">Mayorista · Nueva página</p>
          <h1 className="font-display text-3xl text-brand-ink md:text-5xl">Página v2</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-brand-ink/70 md:text-base">
            Todos los textos y fotos de /mayoristas-v2. Los precios, pasos y fotos de cada producto se cargan en{" "}
            <Link href="/admin/mayoristas/productos" className="font-bold text-brand-pink hover:underline">
              Productos y precios
            </Link>
            ; el mínimo, los medios de pago y el envío gratis, en{" "}
            <Link href="/admin/mayoristas/condiciones" className="font-bold text-brand-pink hover:underline">
              Condiciones
            </Link>{" "}
            y{" "}
            <Link href="/admin/mayoristas/envios" className="font-bold text-brand-pink hover:underline">
              Envíos
            </Link>
            . Si una lista queda vacía, esa parte no se muestra.
          </p>
        </div>
        <a
          href="/mayoristas-v2"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-extrabold text-brand-ink ring-1 ring-brand-ink/10 hover:ring-brand-pink/40"
        >
          Ver página
          <ExternalLink className="h-4 w-4" />
        </a>
      </div>

      <nav aria-label="Bloques de la página" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {SECTIONS.map((section) => (
          <a
            key={section.id}
            href={`#bloque-${section.id}`}
            className="shrink-0 rounded-full bg-white px-4 py-2 text-sm font-extrabold text-brand-ink ring-1 ring-brand-ink/10 hover:ring-brand-pink/40"
          >
            {section.label}
          </a>
        ))}
      </nav>

      <Block id="hero" title="Portada" description="Lo primero que se ve: título, etiquetas, botones y foto." onRestore={() => restore("hero")}>
        <TextField label="Título" value={hero.title} onChange={(title) => patch("hero", { ...hero, title })} multiline />
        <TextField label="Bajada" value={hero.subtitle} onChange={(subtitle) => patch("hero", { ...hero, subtitle })} />
        <div className="grid gap-4 md:grid-cols-2">
          <LinesField label="Etiquetas" value={hero.badges} onChange={(badges) => patch("hero", { ...hero, badges })} />
          <TextField
            label="Etiqueta destacada (en negrita)"
            value={hero.highlightBadge}
            onChange={(highlightBadge) => patch("hero", { ...hero, highlightBadge })}
          />
          <TextField label="Botón principal (lleva al registro)" value={hero.primaryLabel} onChange={(primaryLabel) => patch("hero", { ...hero, primaryLabel })} />
          <TextField
            label="Botón secundario (baja a los productos)"
            value={hero.secondaryLabel}
            onChange={(secondaryLabel) => patch("hero", { ...hero, secondaryLabel })}
            hint={TOKEN_HINT}
          />
        </div>
        <ImageSlot label="Foto">
          <ImageField value={hero.imageUrl} onChange={(imageUrl) => patch("hero", { ...hero, imageUrl })} hint="JPG, PNG o WEBP · hasta 8 MB · se recorta en formato 16:10." />
        </ImageSlot>
        <Field label="Cómo va la foto">
          <Select value={hero.imageLayout} onChange={(event) => patch("hero", { ...hero, imageLayout: event.target.value as "fondo" | "costado" })}>
            <option value="fondo">De fondo de toda la portada (como /mayoristas)</option>
            <option value="costado">Al costado del texto</option>
          </Select>
        </Field>
        <TextField label="Descripción de la foto (para Google y lectores de pantalla)" value={hero.imageAlt} onChange={(imageAlt) => patch("hero", { ...hero, imageAlt })} />
      </Block>

      <Block id="stats" title="Números destacados" description="Las cajitas debajo de la portada." onRestore={() => restore("stats")}>
        <ListEditor
          items={stats}
          onChange={(items) => patch("stats", items)}
          createItem={() => ({ value: "", label: "" })}
          addLabel="Agregar número"
          itemTitle={(item) => item.value}
          max={6}
          renderItem={(item, update) => (
            <div className="grid gap-3 md:grid-cols-[180px_1fr]">
              <TextField label="Número" value={item.value} onChange={(value) => update({ ...item, value })} />
              <TextField label="Texto" value={item.label} onChange={(label) => update({ ...item, label })} />
            </div>
          )}
        />
      </Block>

      <Block id="products" title="Productos" description="Títulos de la sección de productos y la galería “Mirá qué vas a vender”." onRestore={() => restore("products")}>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField label="Título de la sección" value={products.title} onChange={(title) => patch("products", { ...products, title })} />
          <TextField label="Bajada" value={products.lead} onChange={(lead) => patch("products", { ...products, lead })} />
        </div>
        <SubTitle>Galería</SubTitle>
        <TextField label="Título de la galería" value={products.galleryTitle} onChange={(galleryTitle) => patch("products", { ...products, galleryTitle })} />
        <ListEditor
          items={products.gallery}
          onChange={(gallery) => patch("products", { ...products, gallery })}
          createItem={() => ({ imageUrl: "", caption: "" })}
          addLabel="Agregar foto"
          itemTitle={(item) => item.caption}
          max={8}
          renderItem={(item, update) => (
            <div className="grid gap-3 md:grid-cols-2 md:items-center">
              <ImageField value={item.imageUrl} onChange={(imageUrl) => update({ ...item, imageUrl })} />
              <TextField label="Texto debajo de la foto" value={item.caption} onChange={(caption) => update({ ...item, caption })} />
            </div>
          )}
        />
        <SubTitle>Escalera de pasos</SubTitle>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField label="Encabezado (texto chico rosa)" value={products.ladderEyebrow} onChange={(ladderEyebrow) => patch("products", { ...products, ladderEyebrow })} />
          <TextField label="Título" value={products.ladderTitle} onChange={(ladderTitle) => patch("products", { ...products, ladderTitle })} />
        </div>
        <TextField label="Texto" value={products.ladderText} onChange={(ladderText) => patch("products", { ...products, ladderText })} multiline />
        <SubTitle>Etiqueta de las tarjetas</SubTitle>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Qué mostrar">
            <Select value={products.badgeMode} onChange={(event) => patch("products", { ...products, badgeMode: event.target.value as WholesaleV2Content["products"]["badgeMode"] })}>
              <option value="ahorro">% de ahorro contra el Paso 1</option>
              <option value="margen">Margen del comercio sobre el PVP</option>
              <option value="ambos">Las dos</option>
            </Select>
          </Field>
          <Field label="PVP sugerido por barrita (ARS)" hint="Con este precio se calcula “Ganás X%”: cuánto gana el comercio sobre su costo por barrita. 0 = no se muestra.">
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              step="0.5"
              value={products.pvpPerBar || ""}
              placeholder="Ej. 2500"
              onChange={(event) => patch("products", { ...products, pvpPerBar: Math.max(0, Number(event.target.value) || 0) })}
            />
          </Field>
        </div>
      </Block>

      <Block id="profiles" title="Para quién es" description="Tarjetas de colores “Pensado para negocios como el tuyo”. El color va por posición." onRestore={() => restore("profiles")}>
        <TextField label="Título" value={profiles.title} onChange={(title) => patch("profiles", { ...profiles, title })} />
        <ListEditor
          items={profiles.items}
          onChange={(items) => patch("profiles", { ...profiles, items })}
          createItem={() => ({ icon: "kiosco" as ProfileIcon, title: "", text: "", tag: "" })}
          addLabel="Agregar tipo de negocio"
          itemTitle={(item) => item.title}
          max={8}
          renderItem={(item, update) => (
            <div className="grid gap-3 md:grid-cols-2">
              <TextField label="Tipo de negocio" value={item.title} onChange={(title) => update({ ...item, title })} />
              <Field label="Dibujo">
                <Select value={item.icon} onChange={(event) => update({ ...item, icon: event.target.value as ProfileIcon })}>
                  {PROFILE_ICONS.map((icon) => (
                    <option key={icon} value={icon}>
                      {PROFILE_ICON_LABELS[icon]}
                    </option>
                  ))}
                </Select>
              </Field>
              <TextField label="Por qué le sirve" value={item.text} onChange={(text) => update({ ...item, text })} />
              <TextField label="Etiqueta (corta)" value={item.tag} onChange={(tag) => update({ ...item, tag })} />
            </div>
          )}
        />
      </Block>

      <Block id="reasons" title="Por qué funciona en el punto de venta" onRestore={() => restore("reasons")}>
        <TextField label="Título" value={reasons.title} onChange={(title) => patch("reasons", { ...reasons, title })} />
        <ListEditor
          items={reasons.items}
          onChange={(items) => patch("reasons", { ...reasons, items })}
          createItem={() => ({ title: "", text: "" })}
          addLabel="Agregar razón"
          itemTitle={(item) => item.title}
          max={6}
          renderItem={(item, update) => (
            <div className="grid gap-3 md:grid-cols-2">
              <TextField label="Título" value={item.title} onChange={(title) => update({ ...item, title })} />
              <TextField label="Texto" value={item.text} onChange={(text) => update({ ...item, text })} />
            </div>
          )}
        />
        <ImageSlot label="Foto al costado">
          <ImageField value={reasons.imageUrl} onChange={(imageUrl) => patch("reasons", { ...reasons, imageUrl })} removable />
        </ImageSlot>
        <TextField label="Descripción de la foto" value={reasons.imageAlt} onChange={(imageAlt) => patch("reasons", { ...reasons, imageAlt })} />
      </Block>

      <Block
        id="conditions"
        title="Condiciones y envíos"
        description="Todas las filas se pueden escribir acá. Precio, pedido mínimo y pago, si los dejás vacíos, se escriben solos con lo cargado en Productos y Condiciones (y también responden esas preguntas frecuentes)."
        onRestore={() => restore("conditions")}
      >
        <TextField label="Título" value={conditions.title} onChange={(title) => patch("conditions", { ...conditions, title })} />
        <TextField
          label="Fila “Precio”"
          value={conditions.priceRow}
          onChange={(priceRow) => patch("conditions", { ...conditions, priceRow })}
          multiline
          hint="Vacía = se escribe sola con los precios de los pasos."
        />
        <TextField
          label="Fila “Pedido mínimo”"
          value={conditions.minimumRow}
          onChange={(minimumRow) => patch("conditions", { ...conditions, minimumRow })}
          multiline
          hint="Vacía = se escribe sola con los pasos y el mínimo de Condiciones."
        />
        <TextField
          label="Fila “Pago”"
          value={conditions.paymentRow}
          onChange={(paymentRow) => patch("conditions", { ...conditions, paymentRow })}
          multiline
          hint="Vacía = se escribe sola con los medios de pago activos en Condiciones."
        />
        <TextField label="Fila “Envíos”" value={conditions.shippingRow} onChange={(shippingRow) => patch("conditions", { ...conditions, shippingRow })} multiline />
        <SubTitle>Otras filas</SubTitle>
        <ListEditor
          items={conditions.extraRows}
          onChange={(extraRows) => patch("conditions", { ...conditions, extraRows })}
          createItem={() => ({ label: "", value: "" })}
          addLabel="Agregar fila"
          itemTitle={(item) => item.label}
          max={8}
          renderItem={(item, update) => (
            <div className="grid gap-3 md:grid-cols-[200px_1fr]">
              <TextField label="Nombre" value={item.label} onChange={(label) => update({ ...item, label })} />
              <TextField label="Detalle" value={item.value} onChange={(value) => update({ ...item, value })} />
            </div>
          )}
        />
        <SubTitle>Cotizador de envío</SubTitle>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField label="Título" value={conditions.quoteTitle} onChange={(quoteTitle) => patch("conditions", { ...conditions, quoteTitle })} />
          <TextField label="Texto" value={conditions.quoteText} onChange={(quoteText) => patch("conditions", { ...conditions, quoteText })} />
        </div>
        <LinesField
          label="Puntos debajo del cotizador"
          value={conditions.quoteBullets}
          onChange={(quoteBullets) => patch("conditions", { ...conditions, quoteBullets })}
          hint="Uno por renglón. El envío gratis general se agrega solo si está cargado en Envíos."
        />
      </Block>

      <Block id="start" title="Empezar es simple" onRestore={() => restore("start")}>
        <TextField label="Título" value={start.title} onChange={(title) => patch("start", { ...start, title })} />
        <ListEditor
          items={start.items}
          onChange={(items) => patch("start", { ...start, items })}
          createItem={() => ({ title: "", text: "" })}
          addLabel="Agregar paso"
          itemTitle={(item) => item.title}
          max={5}
          renderItem={(item, update) => (
            <div className="grid gap-3 md:grid-cols-2">
              <TextField label="Título" value={item.title} onChange={(title) => update({ ...item, title })} />
              <TextField label="Texto" value={item.text} onChange={(text) => update({ ...item, text })} />
            </div>
          )}
        />
      </Block>

      <Block id="register" title="Registro" onRestore={() => restore("register")}>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField label="Título" value={register.title} onChange={(title) => patch("register", { ...register, title })} />
          <TextField label="Bajada" value={register.lead} onChange={(lead) => patch("register", { ...register, lead })} />
          <TextField label="Título de la tarjeta" value={register.boxTitle} onChange={(boxTitle) => patch("register", { ...register, boxTitle })} />
          <TextField label="Botón" value={register.buttonLabel} onChange={(buttonLabel) => patch("register", { ...register, buttonLabel })} />
        </div>
        <LinesField label="Pasitos" value={register.chips} onChange={(chips) => patch("register", { ...register, chips })} />
        <TextField label="Texto" value={register.text} onChange={(text) => patch("register", { ...register, text })} multiline />
      </Block>

      <Block
        id="kit"
        title="Kit para comercios"
        description="Material para compartir. Cada pieza se descarga con un toque: la misma imagen o, si cargás un link (Drive, Canva), ese archivo."
        onRestore={() => restore("kit")}
      >
        <div className="grid gap-4 md:grid-cols-2">
          <TextField label="Título" value={kit.title} onChange={(title) => patch("kit", { ...kit, title })} />
          <TextField label="Bajada" value={kit.lead} onChange={(lead) => patch("kit", { ...kit, lead })} />
        </div>
        <ListEditor
          items={kit.items}
          onChange={(items) => patch("kit", { ...kit, items })}
          createItem={() => ({ imageUrl: "", title: "", note: "JPG", downloadUrl: "" })}
          addLabel="Agregar pieza"
          itemTitle={(item) => item.title}
          max={12}
          renderItem={(item, update) => (
            <div className="grid gap-3 md:grid-cols-2">
              <ImageSlot label="Imagen">
                <ImageField value={item.imageUrl} onChange={(imageUrl) => update({ ...item, imageUrl })} hint="JPG, PNG o WEBP · hasta 8 MB · se muestra cuadrada." />
              </ImageSlot>
              <div className="grid gap-3">
                <TextField label="Nombre" value={item.title} onChange={(title) => update({ ...item, title })} />
                <TextField label="Formato (texto chico)" value={item.note} onChange={(note) => update({ ...item, note })} placeholder="JPG cuadrado, PDF A4…" />
                <TextField
                  label="Link de descarga (opcional)"
                  value={item.downloadUrl}
                  onChange={(downloadUrl) => update({ ...item, downloadUrl })}
                  placeholder="https://drive.google.com/…"
                  hint="Para un PDF, video o archivo pesado. Vacío = se descarga la imagen."
                />
              </div>
            </div>
          )}
        />
      </Block>

      <Block
        id="faq"
        title="Preguntas frecuentes"
        description="Las preguntas de pedido mínimo, precio por barrita y medios de pago se escriben solas con los datos del admin y van primero."
        onRestore={() => restore("faq")}
      >
        <TextField label="Título" value={faq.title} onChange={(title) => patch("faq", { ...faq, title })} />
        <ListEditor
          items={faq.items}
          onChange={(items) => patch("faq", { ...faq, items })}
          createItem={() => ({ question: "", answer: "" })}
          addLabel="Agregar pregunta"
          itemTitle={(item) => item.question}
          max={20}
          renderItem={(item, update) => (
            <div className="grid gap-3">
              <TextField label="Pregunta" value={item.question} onChange={(question) => update({ ...item, question })} />
              <TextField label="Respuesta" value={item.answer} onChange={(answer) => update({ ...item, answer })} multiline />
            </div>
          )}
        />
      </Block>

      <Card className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 p-4 ring-1 ring-brand-ink/5">
        <div className="min-w-0 text-sm">
          {error ? (
            <p className="font-bold text-red-600">{error}</p>
          ) : message ? (
            <p className="font-bold text-emerald-700">{message}</p>
          ) : (
            <p className={cn(dirty ? "font-bold text-brand-pink" : "text-brand-ink/50")}>{dirty ? "Tenés cambios sin guardar." : "Sin cambios pendientes."}</p>
          )}
        </div>
        <Button type="button" onClick={save} disabled={saving || !dirty}>
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Guardar cambios
        </Button>
      </Card>
    </div>
  );
}
