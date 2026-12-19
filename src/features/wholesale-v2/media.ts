// Fotos y videos extra de una publicación mayorista (wholesale_products.media).
export type WholesaleMediaItem = { type: "image" | "video"; url: string };

export function parseWholesaleMedia(value: unknown): WholesaleMediaItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is WholesaleMediaItem => Boolean(item) && (item.type === "image" || item.type === "video") && typeof item.url === "string" && item.url.length > 0)
    .map((item) => ({ type: item.type, url: item.url }));
}

// Un link de YouTube o Vimeo se muestra con su reproductor; un archivo subido, con <video>.
export function videoEmbedUrl(url: string): string | null {
  const youtube = /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/.exec(url);
  if (youtube) return `https://www.youtube-nocookie.com/embed/${youtube[1]}?rel=0&playsinline=1`;
  const vimeo = /vimeo\.com\/(?:video\/)?(\d+)/.exec(url);
  if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}`;
  return null;
}
