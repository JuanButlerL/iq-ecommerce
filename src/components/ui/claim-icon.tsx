import type { ReactNode } from "react";

export type ClaimIconName = "nutritionist" | "real" | "no-sugar" | "gluten-free" | "no-warnings" | "check";

const INK = "#2c2241";

// Un solo set: trazo tinta, relleno de marca y, para los "sin…", la misma barra rosa.
const shapes: Record<ClaimIconName, { crossed?: boolean; art: ReactNode }> = {
  nutritionist: {
    art: (
      <>
        <path
          d="M12 20.9c1.4 0 2.5.9 3.8.9 2.9 0 5.7-7 5.7-11.2A4.7 4.7 0 0 0 16.8 6C14.7 6 13 7.2 12 7.7 11 7.2 9.3 6 7.2 6a4.7 4.7 0 0 0-4.7 4.6c0 4.2 2.8 11.2 5.7 11.2 1.3 0 2.4-.9 3.8-.9Z"
          fill="#BFE6C6"
        />
        <path d="M12 7.7c0-2 .8-4.3 3.2-5.2" fill="none" />
        <path d="m8.5 14 2.5 2.4 4.7-4.8" fill="none" />
      </>
    ),
  },
  real: {
    art: (
      <>
        <path
          d="M5.15 17.89c5.52-1.52 8.65-6.89 7-12C11.55 4 11.5 2 13 2c3.22 0 5 5.5 5 8 0 6.5-4.2 12-10.49 12C5.11 22 2 22 2 20c0-1.5 1.14-1.55 3.15-2.11Z"
          fill="#ffd35c"
        />
        <path d="M15.2 7.5c.5 4.6-2 8.9-6 10.9" fill="none" />
      </>
    ),
  },
  "no-sugar": {
    crossed: true,
    art: (
      <g transform="rotate(-45 12 12)">
        <path d="M6.6 12 1 8v8Z" fill="#F9B4BA" />
        <path d="m17.4 12 5.6-4v8Z" fill="#F9B4BA" />
        <circle cx="12" cy="12" r="5.4" fill="#F9B4BA" />
      </g>
    ),
  },
  "gluten-free": {
    crossed: true,
    art: (
      <g transform="rotate(45 12 12)">
        <path d="M12 22V9" fill="none" />
        <path d="M12 9c-2-1.8-2-5 0-7 2 2 2 5.2 0 7Z" fill="#ffd35c" />
        <path d="M12 14c-3.2.2-5-1.8-5-5 3.2-.2 5 1.8 5 5Z" fill="#ffd35c" />
        <path d="M12 14c3.2.2 5-1.8 5-5-3.2-.2-5 1.8-5 5Z" fill="#ffd35c" />
        <path d="M12 19.5c-3.2.2-5-1.8-5-5 3.2-.2 5 1.8 5 5Z" fill="#ffd35c" />
        <path d="M12 19.5c3.2.2 5-1.8 5-5-3.2-.2-5 1.8-5 5Z" fill="#ffd35c" />
      </g>
    ),
  },
  // El octógono negro del etiquetado frontal, con sus renglones de texto, tachado.
  "no-warnings": {
    crossed: true,
    art: (
      <>
        <path d="M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3Z" fill={INK} />
        <path d="M8 9.5h8M7 12.5h10M8.5 15.5h7" fill="none" stroke="#fff" strokeWidth={1.4} />
      </>
    ),
  },
  check: {
    art: (
      <>
        <circle cx="12" cy="12" r="9.5" fill="#BDEBFB" />
        <path d="m7.8 12.3 2.9 2.9 5.6-6" fill="none" />
      </>
    ),
  },
};

export function ClaimIcon({ name, className }: { name: ClaimIconName; className?: string }) {
  const { crossed, art } = shapes[name];

  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      stroke={INK}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {art}
      {crossed ? (
        <>
          <path d="M3 3l18 18" stroke="#fff" strokeWidth={4} />
          <path d="M3 3l18 18" stroke="#E8606B" strokeWidth={2} />
        </>
      ) : null}
    </svg>
  );
}

// Los textos se cargan desde el admin: se reconoce el tema y, si es otro, va un check.
export function getClaimIconName(text: string): ClaimIconName {
  const value = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (value.includes("nutricion")) return "nutritionist";
  if (/\bsin\b.*\bsellos?\b/.test(value)) return "no-warnings";
  if (/\bsin\b.*\bazucar/.test(value)) return "no-sugar";
  if (/\bsin\b.*\b(tacc|gluten)\b/.test(value)) return "gluten-free";
  if (value.includes("ingrediente")) return "real";
  return "check";
}
