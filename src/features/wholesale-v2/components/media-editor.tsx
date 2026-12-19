"use client";

import { ChevronLeft, ChevronRight, ImagePlus, Loader2, Trash2, Video } from "lucide-react";
import { useId, useState } from "react";

import { Input } from "@/components/ui/input";
import { videoEmbedUrl, type WholesaleMediaItem } from "@/features/wholesale-v2/media";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];

async function uploadFile(file: File, kind: "image" | "video") {
  const body = new FormData();
  body.append("file", file);
  const response = await fetch(kind === "image" ? "/api/admin/upload/wholesale-image" : "/api/admin/upload/wholesale-video", { method: "POST", body });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    // Un video muy pesado puede cortarse antes de llegar a la web (límite del servidor).
    throw new Error(payload?.error ?? (response.status === 413 ? "El archivo es muy pesado para subirlo. Probá con uno más liviano o pegá el link de YouTube." : "No pudimos subir el archivo."));
  }
  return payload.data.publicUrl as string;
}

// Fotos y videos extra de la publicación (versión nueva). Se ven deslizando en la tarjeta y en la ficha, después de la foto principal.
export function WholesaleMediaEditor({ value, onChange }: { value: WholesaleMediaItem[]; onChange: (next: WholesaleMediaItem[]) => void }) {
  const photoInputId = useId();
  const videoInputId = useId();
  const [busy, setBusy] = useState<"image" | "video" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState("");

  const add = async (files: FileList | null, kind: "image" | "video") => {
    if (!files || files.length === 0) return;
    setError(null);
    setBusy(kind);
    const added: WholesaleMediaItem[] = [];
    try {
      for (const file of Array.from(files).slice(0, 12 - value.length)) {
        if (!(kind === "image" ? IMAGE_TYPES : VIDEO_TYPES).includes(file.type)) {
          throw new Error(kind === "image" ? "Usá fotos JPG, PNG o WEBP." : "Usá videos MP4 o WEBM.");
        }
        added.push({ type: kind, url: await uploadFile(file, kind) });
      }
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "No pudimos subir el archivo.");
    } finally {
      setBusy(null);
      if (added.length > 0) onChange([...value, ...added]);
    }
  };

  const move = (index: number, offset: -1 | 1) => {
    const next = [...value];
    const [item] = next.splice(index, 1);
    next.splice(index + offset, 0, item!);
    onChange(next);
  };

  const addLink = () => {
    const url = link.trim();
    if (!videoEmbedUrl(url)) {
      setError("Pegá un link de YouTube o Vimeo.");
      return;
    }
    setError(null);
    onChange([...value, { type: "video", url }]);
    setLink("");
  };

  return (
    <div className="space-y-3">
      {value.length > 0 ? (
        <ul className="flex flex-wrap gap-3">
          {value.map((item, index) => (
            <li key={`${item.url}-${index}`} className="w-32 overflow-hidden rounded-2xl bg-white ring-1 ring-brand-ink/10">
              <div className="relative h-24 bg-white">
                {item.type === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element -- vista previa en el admin.
                  <img src={item.url} alt="" className="h-full w-full object-contain" />
                ) : videoEmbedUrl(item.url) ? (
                  <span className="flex h-full flex-col items-center justify-center gap-1 text-xs font-bold text-brand-ink/60">
                    <Video className="h-5 w-5" aria-hidden="true" />
                    Link de video
                  </span>
                ) : (
                  <video src={item.url} className="h-full w-full object-cover" muted preload="metadata" />
                )}
              </div>
              <div className="flex items-center justify-between px-1.5 py-1">
                <button type="button" aria-label="Mover a la izquierda" disabled={index === 0} onClick={() => move(index, -1)} className="rounded-full p-1 text-brand-ink/60 hover:bg-[#fff6f7] disabled:opacity-30">
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button type="button" aria-label="Quitar" onClick={() => onChange(value.filter((_, i) => i !== index))} className="rounded-full p-1 text-brand-ink/60 hover:bg-[#fff6f7] hover:text-red-600">
                  <Trash2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Mover a la derecha"
                  disabled={index === value.length - 1}
                  onClick={() => move(index, 1)}
                  className="rounded-full p-1 text-brand-ink/60 hover:bg-[#fff6f7] disabled:opacity-30"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <label
          htmlFor={photoInputId}
          className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-extrabold text-brand-ink ring-1 ring-brand-ink/10 hover:ring-brand-pink/40"
        >
          {busy === "image" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
          Sumar fotos
        </label>
        <input id={photoInputId} type="file" multiple accept={IMAGE_TYPES.join(",")} className="sr-only" disabled={busy !== null || value.length >= 12} onChange={(event) => { void add(event.target.files, "image"); event.target.value = ""; }} />
        <label
          htmlFor={videoInputId}
          className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-extrabold text-brand-ink ring-1 ring-brand-ink/10 hover:ring-brand-pink/40"
        >
          {busy === "video" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Video className="h-4 w-4" />}
          Subir video
        </label>
        <input id={videoInputId} type="file" accept={VIDEO_TYPES.join(",")} className="sr-only" disabled={busy !== null || value.length >= 12} onChange={(event) => { void add(event.target.files, "video"); event.target.value = ""; }} />
      </div>
      <div className="flex max-w-xl gap-2">
        <Input value={link} onChange={(event) => setLink(event.target.value)} placeholder="O pegá un link de YouTube o Vimeo" />
        <button type="button" onClick={addLink} disabled={!link.trim()} className="shrink-0 rounded-full bg-white px-4 text-sm font-extrabold text-brand-ink ring-1 ring-brand-ink/10 hover:ring-brand-pink/40 disabled:opacity-40">
          Sumar link
        </button>
      </div>
      <p className="text-xs text-brand-ink/50">Fotos JPG, PNG o WEBP de hasta 8 MB (mejor 4:3, por ejemplo 1600×1200). Videos MP4 cortos de hasta 40 MB. Hasta 12 en total.</p>
      {error ? <p className="text-sm font-bold text-red-600">{error}</p> : null}
    </div>
  );
}
