import type { ReactNode } from "react";

// Ilustraciones simples, con el trazo y los colores de los sabores de iQ Kids.
const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const ICONS: Record<string, ReactNode> = {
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

const PROFILES = [
  {
    key: "dietetica",
    title: "Dietéticas",
    text: "Sin TACC y sin azúcar agregada: justo lo que tu cliente viene a buscar.",
    tag: "Góndola saludable",
    bg: "#FFE3E6",
    ink: "#E06A74",
  },
  {
    key: "kiosco",
    title: "Kioscos y minimercados",
    text: "El display se apoya al lado de la caja y se vende solo.",
    tag: "Impulso en caja",
    bg: "#FFF1C7",
    ink: "#B98800",
  },
  {
    key: "bebes",
    title: "Tiendas de mamás y bebés",
    text: "4 a 6 ingredientes a la vista, para la mochila del jardín.",
    tag: "Para el jardín",
    bg: "#DDF4FD",
    ink: "#2A9FCB",
  },
  {
    key: "emprendedoras",
    title: "Emprendedoras y revendedoras",
    text: "Arrancás con el pack de prueba y reponés cuando querés.",
    tag: "Sin stock grande",
    bg: "#E6F6E3",
    ink: "#3E9A4A",
  },
  {
    key: "eventos",
    title: "Eventos y cotillón",
    text: "Barritas individuales para mesas dulces, cumples y souvenirs.",
    tag: "Mesas dulces",
    bg: "#EEE6FB",
    ink: "#7A5BC4",
  },
] as const;

export function WholesaleV2BusinessProfiles() {
  return (
    <div className="-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-4 overflow-x-auto px-5 pb-3 md:mx-0 md:grid md:grid-cols-5 md:overflow-visible md:px-0 md:pb-0">
      {PROFILES.map((profile, position) => (
        <article
          key={profile.key}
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
            {ICONS[profile.key]}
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
      ))}
    </div>
  );
}
