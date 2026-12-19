import type { ReactNode } from "react";

import type { WholesaleV2Content } from "@/features/wholesale-v2/content";

// Ilustraciones simples, con el trazo y los colores de los sabores de iQ Kids.
const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const ICONS: Record<WholesaleV2Content["profiles"]["items"][number]["icon"], ReactNode> = {
  // Canasta de almacén.
  almacen: (
    <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
      <path d="M10 28h44l-5 24H15L10 28z" {...stroke} />
      <path d="M20 28 28 12M44 28 36 12M24 36v10M32 36v10M40 36v10" {...stroke} />
    </svg>
  ),
  // Camión de reparto.
  distribuidora: (
    <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
      <path d="M6 18h30v26H6zM36 28h12l8 8v8H36" {...stroke} />
      <circle cx="17" cy="47" r="5" {...stroke} />
      <circle cx="46" cy="47" r="5" {...stroke} />
    </svg>
  ),
  // Frasco de granel con hoja.
  dietetica: (
    <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
      <rect x="17" y="20" width="30" height="34" rx="7" {...stroke} />
      <path d="M21 14h22v6H21z" {...stroke} />
      <path d="M24 38c0-7 6-11 16-11 0 10-5 15-11 15-2 0-3-1-5-4zm0 0 9-7" {...stroke} />
    </svg>
  ),
  // Mostrador de kiosco con toldo.
  kiosco: (
    <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
      <path d="M10 24 15 12h34l5 12" {...stroke} />
      <path d="M10 24c0 4 3 6 6.5 6S23 28 23 24c0 4 3 6 6.5 6S36 28 36 24c0 4 3 6 6.5 6S49 28 49 24c0 4 2.5 6 5 6" {...stroke} />
      <path d="M14 30v22h36V30M26 52V40h12v12" {...stroke} />
    </svg>
  ),
  // Mamadera y corazón.
  bebes: (
    <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
      <path d="M22 26h16v24a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6V26z" {...stroke} />
      <path d="M24 26v-5h12v5M27 21c0-5 1-8 3-8s3 3 3 8M22 36h6M22 44h6" {...stroke} />
      <path d="M48 22c-2-4-8-3-8 2 0 4 8 9 8 9s8-5 8-9c0-5-6-6-8-2z" {...stroke} />
    </svg>
  ),
  // Bolsa de compras con chispa.
  emprendedoras: (
    <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
      <path d="M14 24h32l-3 30H17L14 24z" {...stroke} />
      <path d="M22 28v-8a8 8 0 0 1 16 0v8" {...stroke} />
      <path d="M50 10v8M46 14h8M54 28v4M52 30h4" {...stroke} />
    </svg>
  ),
  // Globos y guirnalda.
  eventos: (
    <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
      <ellipse cx="24" cy="22" rx="9" ry="11" {...stroke} />
      <ellipse cx="42" cy="18" rx="8" ry="10" {...stroke} />
      <path d="M24 33c-1 6 3 9 1 15s1 8 1 8M42 28c1 5-2 8 0 13" {...stroke} />
      <path d="M8 56l6-6 6 6 6-6 6 6M40 52l5-5 5 5 5-5" {...stroke} />
    </svg>
  ),
};

// Colores por posición, con los tonos de los sabores.
const PALETTE = [
  { bg: "#FFE3E6", ink: "#E06A74" },
  { bg: "#FFF1C7", ink: "#B98800" },
  { bg: "#DDF4FD", ink: "#2A9FCB" },
  { bg: "#E6F6E3", ink: "#3E9A4A" },
  { bg: "#EEE6FB", ink: "#7A5BC4" },
];

export function WholesaleV2BusinessProfiles({ items }: { items: WholesaleV2Content["profiles"]["items"] }) {
  return (
    <div className="-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-4 overflow-x-auto px-5 pb-3 md:mx-0 md:grid md:grid-cols-[repeat(auto-fit,minmax(190px,1fr))] md:overflow-visible md:px-0 md:pb-0">
      {items.map((item, position) => {
        const profile = { ...item, ...PALETTE[position % PALETTE.length]! };
        return (
        <article
          key={`${item.title}-${position}`}
          className="group relative flex w-[72vw] max-w-[260px] shrink-0 snap-start flex-col overflow-hidden rounded-[26px] p-5 transition duration-300 hover:-translate-y-1.5 hover:shadow-[0_18px_34px_rgba(32,32,32,0.10)] md:w-auto md:max-w-none"
          style={{ backgroundColor: profile.bg }}
        >
          <span aria-hidden="true" className="absolute -right-8 -top-8 h-28 w-28 rounded-full bg-white/45 transition duration-500 group-hover:scale-125" />
          <span aria-hidden="true" className="absolute right-4 top-4 font-display text-[13px] tracking-[0.12em]" style={{ color: profile.ink }}>
            0{position + 1}
          </span>
          <div
            className="relative mb-5 grid h-[76px] w-[76px] place-items-center rounded-[22px] bg-white p-3.5 shadow-[0_8px_18px_rgba(32,32,32,0.06)] transition duration-300 group-hover:-rotate-6"
            style={{ color: profile.ink }}
          >
            {ICONS[profile.icon]}
          </div>
          <h3 className="relative font-display text-[21px] leading-[1.1] text-brand-ink">{profile.title}</h3>
          <p className="relative mt-2 flex-1 text-[14px] leading-snug text-brand-ink/70">{profile.text}</p>
          <span
            className="relative mt-4 inline-flex w-fit items-center whitespace-nowrap rounded-full bg-white px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-[0.12em]"
            style={{ color: profile.ink }}
          >
            {profile.tag}
          </span>
        </article>
        );
      })}
    </div>
  );
}
