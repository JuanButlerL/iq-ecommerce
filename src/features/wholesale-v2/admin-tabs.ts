// Pestañas de Admin > Mayorista > Página (?seccion=...). Archivo aparte del panel (que es "use client") para poder
// leerlas también desde la página del servidor.
export const PAGE_TAB_IDS = ["textos", "condiciones", "descargables", "preguntas", "publicacion"] as const;
export type PageTabId = (typeof PAGE_TAB_IDS)[number];

export function parsePageTab(value: string | undefined): PageTabId {
  return PAGE_TAB_IDS.find((id) => id === value) ?? "textos";
}
