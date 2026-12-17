import { NextResponse } from "next/server";

import {
  WHOLESALE_V2_ACCESS_COOKIE,
  WHOLESALE_V2_ACCESS_MAX_AGE_SECONDS,
  buildWholesaleV2AccessToken,
  isWholesaleV2AccessBlocked,
  isWholesaleV2Enabled,
  registerWholesaleV2AccessFailure,
  verifyWholesaleV2Password,
} from "@/features/wholesale-v2/access";
import { env } from "@/lib/env";

export async function POST(request: Request) {
  if (!isWholesaleV2Enabled()) {
    return NextResponse.json({ error: "No encontrado." }, { status: 404 });
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";

  if (isWholesaleV2AccessBlocked(ip)) {
    return NextResponse.json({ error: "Demasiados intentos. Probá de nuevo en unos minutos." }, { status: 429 });
  }

  const body = (await request.json().catch(() => null)) as { password?: unknown } | null;
  const password = typeof body?.password === "string" ? body.password.slice(0, 200) : "";

  if (!password || !verifyWholesaleV2Password(password)) {
    registerWholesaleV2AccessFailure(ip);
    return NextResponse.json({ error: "Contraseña incorrecta." }, { status: 401 });
  }

  const response = NextResponse.json({ data: { ok: true } });
  response.cookies.set(WHOLESALE_V2_ACCESS_COOKIE, buildWholesaleV2AccessToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NEXT_PUBLIC_SITE_URL.startsWith("https://"),
    path: "/",
    maxAge: WHOLESALE_V2_ACCESS_MAX_AGE_SECONDS,
  });

  return response;
}
