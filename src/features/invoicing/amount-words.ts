// Importe en letras para el comprobante ("Son pesos treinta mil con 00/100").

const UNITS = ["", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve", "veinte", "veintiuno", "veintidós", "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve"];
const TENS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
const HUNDREDS = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"];

function belowThousand(n: number): string {
  if (n === 0) return "";
  if (n === 100) return "cien";
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  let restText = "";
  if (rest < 30) restText = UNITS[rest];
  else restText = TENS[Math.floor(rest / 10)] + (rest % 10 ? ` y ${UNITS[rest % 10]}` : "");
  return [HUNDREDS[hundreds], restText].filter(Boolean).join(" ");
}

// "uno" pasa a "un" delante de "mil" o "millones" (veintiún mil, un millón).
const apocope = (text: string) => text.replace(/veintiuno$/, "veintiún").replace(/uno$/, "un");

export function integerToSpanishWords(value: number): string {
  const n = Math.floor(Math.abs(value));
  if (n === 0) return "cero";
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (millions) parts.push(millions === 1 ? "un millón" : `${apocope(integerToSpanishWords(millions))} millones`);
  if (thousands) parts.push(thousands === 1 ? "mil" : `${apocope(belowThousand(thousands))} mil`);
  if (rest) parts.push(belowThousand(rest));
  return parts.join(" ");
}

export function amountInWords(value: number) {
  const cents = Math.round(Math.abs(value) * 100);
  const integer = Math.floor(cents / 100);
  const decimals = String(cents % 100).padStart(2, "0");
  return `Son pesos ${integerToSpanishWords(integer)} con ${decimals}/100`;
}
