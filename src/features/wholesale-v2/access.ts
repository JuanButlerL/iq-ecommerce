import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

import { env } from "@/lib/env";

// Acceso a /mayoristas-v2, la versión nueva de la web mayorista que el cliente revisa antes de reemplazar a /mayoristas.
// La contraseña sale de WHOLESALE_V2_PASSWORD en el .env del servidor. Sin esa variable la página no existe (404),
// así que deployar este código no publica nada hasta que se carga la contraseña.

export const WHOLESALE_V2_ACCESS_COOKIE = "iq_wholesale_v2_access";
export const WHOLESALE_V2_ACCESS_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export function getWholesaleV2Password() {
  return (process.env.WHOLESALE_V2_PASSWORD ?? "").trim();
}

export function isWholesaleV2Enabled() {
  return getWholesaleV2Password().length > 0;
}

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

export function verifyWholesaleV2Password(password: string) {
  const expected = getWholesaleV2Password();
  return expected.length > 0 && timingSafeEqual(digest(password), digest(expected));
}

// La cookie guarda un HMAC de la contraseña: cambiarla en el .env invalida los accesos ya dados.
export function buildWholesaleV2AccessToken() {
  return createHmac("sha256", `${env.ADMIN_SESSION_SECRET ?? ""}:wholesale-v2-access`).update(getWholesaleV2Password()).digest("hex");
}

export async function hasWholesaleV2Access() {
  if (!isWholesaleV2Enabled()) {
    return false;
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(WHOLESALE_V2_ACCESS_COOKIE)?.value;
  return Boolean(token && timingSafeEqual(digest(token), digest(buildWholesaleV2AccessToken())));
}

// Freno simple a la fuerza bruta: intentos fallidos por IP en memoria del proceso.
const failedAttempts = new Map<string, { count: number; resetAt: number }>();
const MAX_FAILED_ATTEMPTS = 8;
const FAILED_WINDOW_MS = 10 * 60 * 1000;

export function isWholesaleV2AccessBlocked(ip: string) {
  const entry = failedAttempts.get(ip);
  if (!entry || entry.resetAt < Date.now()) {
    failedAttempts.delete(ip);
    return false;
  }
  return entry.count >= MAX_FAILED_ATTEMPTS;
}

export function registerWholesaleV2AccessFailure(ip: string) {
  const now = Date.now();
  const entry = failedAttempts.get(ip);
  if (!entry || entry.resetAt < now) {
    failedAttempts.set(ip, { count: 1, resetAt: now + FAILED_WINDOW_MS });
    return;
  }
  entry.count += 1;
}
