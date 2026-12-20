import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Product pages build their metadata from the database and Next 15 streams
  // it inside <body>; Google ignores a canonical outside <head>, so render
  // metadata in <head> for every client.
  htmlLimitedBots: /.*/,
  // One host for Google: www redirects to the apex. /api stays on both hosts
  // because Meta's WhatsApp webhook is registered at
  // www.iqkids.com.ar/api/whatsapp/webhook and webhooks don't follow redirects.
  async redirects() {
    return [
      // La versión nueva pasó a ser /mayoristas el 20/12/2026. Solo las rutas exactas: las fotos de
      // public/mayoristas-v2/*.jpg se siguen sirviendo.
      { source: "/mayoristas-v2", destination: "/mayoristas", permanent: false },
      { source: "/mayoristas-v2/carrito", destination: "/mayoristas/carrito", permanent: false },
      {
        source: "/",
        has: [{ type: "host", value: "www.iqkids.com.ar" }],
        destination: "https://iqkids.com.ar/",
        permanent: true,
      },
      {
        source: "/:path((?!api(?:/|$)).*)",
        has: [{ type: "host", value: "www.iqkids.com.ar" }],
        destination: "https://iqkids.com.ar/:path",
        permanent: true,
      },
    ];
  },
  // Brand fonts are requested from emails and from the sandboxed admin email
  // preview, which are cross-origin: browsers require CORS for web fonts.
  async headers() {
    return [
      {
        source: "/fonts/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
    ];
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.supabase.co",
      },
    ],
  },
};

export default nextConfig;
