"use client";

import { useState } from "react";

import { tierForBultos, type WholesaleTiers } from "@/features/wholesale-v2/tiers";
import { formatArs } from "@/lib/utils/currency";

const MAX_BULTOS = 50;

export function WholesaleV2BultoCalculator({ tiers }: { tiers: WholesaleTiers }) {
  const [raw, setRaw] = useState("1");
  const bultos = Math.max(1, Math.min(MAX_BULTOS, Number.parseInt(raw, 10) || 1));
  const current = tierForBultos(tiers.tiers, bultos);
  const next = tiers.tiers.find((tier) => tier.minBultos > bultos);
  const displays = bultos * tiers.bultoDisplays;
  const units = displays * tiers.unitsPerDisplay;

  return (
    <div>
      <div className="my-3 flex flex-wrap items-center gap-3">
        <label htmlFor="v2-bultos" className="font-bold">
          Bultos
        </label>
        <input
          id="v2-bultos"
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_BULTOS}
          value={raw}
          onChange={(event) => setRaw(event.target.value)}
          className="w-24 rounded-xl border-2 border-brand-pinkSoft px-3 py-2.5 text-center text-lg font-bold text-brand-ink outline-none focus:border-brand-pink"
        />
        <span className="text-sm text-brand-ink/60" aria-live="polite">
          {next
            ? `Precio ${current.label.toLowerCase()} (con ${next.minBultos} bultos baja a ${formatArs(next.perBultoArs)} por bulto)`
            : `Precio ${current.label.toLowerCase()}`}
        </span>
      </div>
      <p className="font-display text-[34px] leading-tight text-brand-ink tabular-nums">{formatArs(current.perBultoArs * bultos)}</p>
      <p className="mt-1 text-sm text-brand-ink/60">
        {bultos} bulto{bultos === 1 ? "" : "s"} · {displays} displays · {units.toLocaleString("es-AR")} barritas · {formatArs(current.perBultoArs)} por bulto
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full border-collapse text-left text-[14.5px]">
          <thead>
            <tr className="text-xs uppercase tracking-[0.08em] text-brand-ink/55">
              <th className="border-b border-brand-pinkSoft px-2.5 py-2 font-semibold">Escalón</th>
              <th className="border-b border-brand-pinkSoft px-2.5 py-2 font-semibold">Por bulto</th>
              <th className="border-b border-brand-pinkSoft px-2.5 py-2 font-semibold">Por display</th>
              <th className="border-b border-brand-pinkSoft px-2.5 py-2 font-semibold">Por barrita</th>
            </tr>
          </thead>
          <tbody>
            {tiers.tiers.map((tier) => (
              <tr key={tier.key} className={tier.key === current.key ? "bg-[#fff6f7] font-bold" : undefined}>
                <td className="border-b border-brand-pinkSoft px-2.5 py-2">
                  {tier.label} · desde {tier.minBultos} bulto{tier.minBultos === 1 ? "" : "s"}
                </td>
                <td className="border-b border-brand-pinkSoft px-2.5 py-2 tabular-nums">{formatArs(tier.perBultoArs)}</td>
                <td className="border-b border-brand-pinkSoft px-2.5 py-2 tabular-nums">{formatArs(tier.perDisplayArs)}</td>
                <td className="border-b border-brand-pinkSoft px-2.5 py-2 tabular-nums">{formatArs(tier.perUnitArs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {tiers.tiers.length > 1 ? (
        <p className="mt-3 text-xs text-brand-ink/55">El precio de distribuidor se compra con el {tiers.tiers[tiers.tiers.length - 1]!.productName}.</p>
      ) : null}
    </div>
  );
}
