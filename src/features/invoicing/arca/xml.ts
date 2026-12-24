// Lectura mínima de las respuestas SOAP de ARCA: son chicas y con etiquetas fijas, no hace falta un parser completo.

export function xmlEscape(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function xmlUnescape(value: string) {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    // El padrón de ARCA manda los acentos como entidad numérica (a veces escapada dos veces: "&amp;#209;").
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)));
}

// Primer valor de una etiqueta (sin importar el prefijo de namespace).
export function tagValue(xml: string, tag: string) {
  const match = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`).exec(xml);
  return match ? match[1].trim() : null;
}

export function tagBlocks(xml: string, tag: string) {
  const regex = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, "g");
  return Array.from(xml.matchAll(regex), (match) => match[1]);
}

// Errores u observaciones de ARCA ({ Code, Msg }), por ejemplo los de <Errors><Err> o <Observaciones><Obs>.
export function codeMessages(xml: string, container: string, item: string) {
  const block = tagValue(xml, container);
  if (!block) return [];
  return tagBlocks(block, item).map((entry) => ({ code: Number(tagValue(entry, "Code")), message: xmlUnescape(tagValue(entry, "Msg") ?? "") }));
}
