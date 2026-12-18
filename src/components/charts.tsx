"use client";
// Small, dependency-free charts (SVG + HTML) for the demo's numbers.
//
// Colours: monochrome greys + the gold accent for the highlighted series; green/red only for good/bad.
// The values are CSS variables, so charts follow the dark/light theme. Every chart carries visible labels
// and a "View as table". Text always uses text colours, never the series colour.
import { motion } from "motion/react";
import { useId, useState, type ReactNode } from "react";
import { HoverPop, PopRow } from "./motion";
import { cx } from "./ui";

export const SERIES = {
  /** The highlighted series (e.g. "no person needed", days left). */
  blue: "var(--accent)",
  /** Its counterpart ("needed a person"): a mid grey. */
  orange: "var(--n-500)",
  green: "var(--ok-500)",
  /** Approved, not yet recorded: light grey. */
  violet: "var(--n-700)",
  /** Pending: mid grey. */
  yellow: "var(--n-400)",
  red: "var(--bad-500)",
  /** Context only (e.g. "still being checked", the empty track), never a series. */
  gray: "var(--n-200)",
} as const;

export interface Part {
  label: string;
  value: number;
  color: string;
  hint?: string;
}

const pct = (v: number, total: number) => (total ? Math.round((v / total) * 100) : 0);

/** A plain table of the same numbers, for screen readers and anyone who prefers figures. */
export function TableView({ caption, rows, columns }: { caption: string; rows: Array<Array<ReactNode>>; columns: string[] }) {
  return (
    <details className="mt-3 text-xs text-slate-600">
      <summary className="cursor-pointer select-none font-medium text-slate-500 hover:text-slate-800">View as table</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="text-slate-500">
              {columns.map((c, i) => (
                <th key={c} className={cx("py-1 font-medium", i > 0 && "text-right")}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-900/5">
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((cell, j) => (
                  <td key={j} className={cx("py-1 tabular-nums text-slate-800", j > 0 && "text-right")}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Donut for one whole split into a few parts (≤ 5). Legend carries names, counts and shares. */
export function Donut({ parts, title, centerLabel, size = 148 }: { parts: Part[]; title: string; centerLabel: string; size?: number }) {
  const shown = parts.filter((p) => p.value > 0);
  const total = shown.reduce((a, p) => a + p.value, 0);
  const [hover, setHover] = useState<number | null>(null);
  const r = 46;
  const C = 2 * Math.PI * r;
  const gap = shown.length > 1 ? 2.2 : 0; // the 2px surface gap between segments
  const lens = shown.map((p) => (p.value / (total || 1)) * C);
  const segs = shown.map((p, i) => ({
    ...p,
    start: lens.slice(0, i).reduce((a, b) => a + b, 0),
    len: Math.max(lens[i]! - gap, 0.6),
  }));
  const active = hover !== null ? segs[hover] : undefined;

  return (
    <figure aria-label={title}>
      <div className="flex flex-wrap items-center gap-5">
        <div className="relative shrink-0" style={{ width: size, height: size }}>
          <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" role="img" aria-label={`${title}: ${shown.map((p) => `${p.label} ${p.value}`).join(", ")}`}>
            <circle cx="60" cy="60" r={r} fill="none" stroke="currentColor" strokeWidth="16" className="text-slate-900/5" />
            {segs.map((s, i) => (
              <motion.circle
                key={s.label}
                cx="60"
                cy="60"
                r={r}
                fill="none"
                style={{ stroke: s.color }}
                strokeWidth={hover === i ? 19 : 16}
                strokeDashoffset={-s.start}
                initial={{ strokeDasharray: `0 ${C}` }}
                animate={{ strokeDasharray: `${s.len} ${C - s.len}`, opacity: hover === null || hover === i ? 1 : 0.35 }}
                transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: i * 0.06 }}
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover(null)}
                className="cursor-pointer"
              />
            ))}
          </svg>
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
            <div>
              <p className="text-2xl font-semibold tabular-nums text-slate-900">{active ? active.value : total}</p>
              <p className="max-w-[6.5rem] text-[11px] leading-tight text-slate-500">{active ? `${active.label} · ${pct(active.value, total)}%` : centerLabel}</p>
            </div>
          </div>
        </div>
        <ul className="min-w-[10rem] flex-1 space-y-1.5 text-sm">
          {parts.map((p) => {
            const i = segs.findIndex((s) => s.label === p.label);
            return (
              <li
                key={p.label}
                tabIndex={0}
                onFocus={() => i >= 0 && setHover(i)}
                onBlur={() => setHover(null)}
                onPointerEnter={() => i >= 0 && setHover(i)}
                onPointerLeave={() => setHover(null)}
                className={cx("flex items-center gap-2 rounded-lg px-1.5 py-0.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500", hover === i && "bg-slate-900/5")}
                title={p.hint}
              >
                <span aria-hidden className="h-3 w-3 shrink-0 rounded-[4px]" style={{ background: p.color }} />
                <span className="min-w-0 flex-1 truncate text-slate-700">{p.label}</span>
                <span className="tabular-nums font-medium text-slate-900">{p.value}</span>
                <span className="w-10 text-right tabular-nums text-xs text-slate-500">{pct(p.value, total)}%</span>
              </li>
            );
          })}
        </ul>
      </div>
      <TableView caption={title} columns={["", "Count", "Share"]} rows={parts.map((p) => [p.label, p.value, `${pct(p.value, total)}%`])} />
    </figure>
  );
}

/** Ranked horizontal bars, one hue. For comparing counts between categories. */
export function BarList({ rows, title, color = SERIES.blue, unit = "", empty = "Nothing to show yet." }: { rows: Array<{ label: string; value: number; hint?: ReactNode }>; title: string; color?: string; unit?: string; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="py-6 text-center text-sm text-slate-500">{empty}</p>;
  return (
    <figure aria-label={title}>
      <ul className="space-y-2.5">
        {rows.map((r, i) => (
          <li key={r.label}>
            <HoverPop
              align="start"
              label={`${r.label}: ${r.value}${unit}`}
              content={
                <>
                  <p className="mb-1 font-semibold text-slate-900">{r.label}</p>
                  <PopRow k="Count">
                    {r.value}
                    {unit}
                  </PopRow>
                  {r.hint && <p className="mt-1 text-xs text-slate-600">{r.hint}</p>}
                </>
              }
              className="group rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate text-slate-700">{r.label}</span>
                <span className="tabular-nums font-medium text-slate-900">
                  {r.value}
                  {unit}
                </span>
              </div>
              <div className="mt-1 h-2.5 rounded-full bg-slate-900/[0.06]">
                <motion.div
                  className="h-full rounded-full group-hover:brightness-110"
                  style={{ background: color }}
                  initial={{ width: 0 }}
                  animate={{ width: `${(r.value / max) * 100}%` }}
                  transition={{ duration: 0.4, ease: "easeOut" as const, delay: i * 0.05 }}
                />
              </div>
            </HoverPop>
          </li>
        ))}
      </ul>
      <TableView caption={title} columns={["", "Count"]} rows={rows.map((r) => [r.label, `${r.value}${unit}`])} />
    </figure>
  );
}

/** One horizontal bar per category, split into two parts (e.g. no person / needed a person). */
export function SplitBars({
  rows,
  title,
  series,
}: {
  rows: Array<{ label: string; values: [number, number] }>;
  title: string;
  series: [{ label: string; color: string }, { label: string; color: string }];
}) {
  const max = Math.max(1, ...rows.map((r) => r.values[0] + r.values[1]));
  if (!rows.length) return <p className="py-6 text-center text-sm text-slate-500">Nothing to show yet.</p>;
  return (
    <figure aria-label={title}>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600" aria-label="Legend">
        {series.map((s) => (
          <li key={s.label} className="flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: s.color }} />
            {s.label}
          </li>
        ))}
      </ul>
      <ul className="space-y-2.5">
        {rows.map((r, i) => {
          const total = r.values[0] + r.values[1];
          return (
            <li key={r.label}>
              <HoverPop
                align="start"
                label={`${r.label}: ${total}`}
                content={
                  <>
                    <p className="mb-1 font-semibold text-slate-900">{r.label}</p>
                    <PopRow k={series[0].label}>
                      {r.values[0]} ({pct(r.values[0], total)}%)
                    </PopRow>
                    <PopRow k={series[1].label}>
                      {r.values[1]} ({pct(r.values[1], total)}%)
                    </PopRow>
                  </>
                }
                className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate text-slate-700">{r.label}</span>
                  <span className="tabular-nums text-xs text-slate-500">
                    <span className="font-medium text-slate-900">{total}</span> · {pct(r.values[0], total)}% no person
                  </span>
                </div>
                <motion.div
                  className="mt-1 flex h-2.5 gap-[2px]"
                  initial={{ width: 0 }}
                  animate={{ width: `${(total / max) * 100}%` }}
                  transition={{ duration: 0.4, ease: "easeOut" as const, delay: i * 0.05 }}
                >
                  {r.values.map((v, j) =>
                    v > 0 ? <span key={j} className="h-full rounded-full" style={{ flexGrow: v, flexBasis: 0, background: series[j]!.color }} /> : null,
                  )}
                </motion.div>
              </HoverPop>
            </li>
          );
        })}
      </ul>
      <TableView
        caption={title}
        columns={["", series[0].label, series[1].label]}
        rows={rows.map((r) => [r.label, r.values[0], r.values[1]])}
      />
    </figure>
  );
}

/** A single ratio against a whole (e.g. no-touch rate), track in a lighter step of the same hue. */
export function Meter({ value, max, color = SERIES.blue, label }: { value: number; max: number; color?: string; label: string }) {
  const share = max ? Math.min(1, value / max) : 0;
  const id = useId();
  return (
    <div role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-labelledby={id} className="mt-2">
      <span id={id} className="sr-only">
        {label}
      </span>
      <div className="h-2 rounded-full" style={{ background: `${color}26` }}>
        <motion.div
          className="h-full rounded-full"
          style={{ background: color }}
          initial={{ width: 0 }}
          animate={{ width: `${share * 100}%` }}
          transition={{ duration: 0.4, ease: "easeOut" as const }}
        />
      </div>
    </div>
  );
}

/** Thin bar showing how one whole splits (e.g. leave: used / pending / available). Figures sit beside it. */
export function ThinSplit({ parts, label }: { parts: Part[]; label: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <div role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.value}`).join(", ")}`} className="mt-2 flex h-2 gap-[2px]">
      {parts.map((p, i) =>
        p.value > 0 ? (
          <motion.span
            key={p.label}
            className="h-full rounded-full"
            style={{ background: p.color, flexBasis: 0 }}
            initial={{ flexGrow: 0 }}
            animate={{ flexGrow: p.value / total }}
            transition={{ duration: 0.4, ease: "easeOut" as const, delay: i * 0.05 }}
          />
        ) : null,
      )}
    </div>
  );
}
