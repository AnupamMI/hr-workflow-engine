"use client";
import { useState } from "react";
import type { RuleCheck, RuleOutcome } from "@/lib/engine";
import { cx } from "./ui";

const ICON: Record<RuleOutcome, { symbol: string; className: string; label: string }> = {
  pass: { symbol: "✓", className: "bg-emerald-100 text-emerald-700", label: "Passed" },
  exception: { symbol: "!", className: "bg-amber-100 text-amber-800", label: "Needs a person" },
  reject: { symbol: "✕", className: "bg-rose-100 text-rose-700", label: "Rejects the request" },
};

export function RuleResults({ check }: { check: RuleCheck }) {
  const [tech, setTech] = useState(false);
  return (
    <div>
    <ul className="space-y-2.5">
      {check.results.map((r) => {
        const icon = ICON[r.outcome];
        return (
          <li key={r.ruleId} className="flex gap-3">
            <span
              className={cx("mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-bold", icon.className)}
              title={icon.label}
              aria-label={icon.label}
            >
              {icon.symbol}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900">
                {r.label}
                {tech && <code className="ml-2 text-[11px] font-normal text-slate-400">{r.ruleId}</code>}
              </p>
              <p className="text-sm text-slate-600">{r.message}</p>
            </div>
          </li>
        );
      })}
    </ul>
      <button type="button" className="mt-3 text-xs font-medium text-slate-500 hover:text-slate-800 hover:underline" aria-pressed={tech} onClick={() => setTech((t) => !t)}>
        {tech ? "Hide technical details" : "Show technical details"}
      </button>
    </div>
  );
}

const VERDICT = {
  approve: { text: "Will be auto-approved", className: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  exception: { text: "Needs the manager", className: "border-amber-200 bg-amber-50 text-amber-900" },
  reject: { text: "Will be rejected", className: "border-rose-200 bg-rose-50 text-rose-800" },
};

/** "What will happen if you submit" banner. */
export function Verdict({ check }: { check: RuleCheck }) {
  const v = VERDICT[check.decision];
  return <p className={cx("rounded-lg border px-3 py-2 text-sm font-medium", v.className)}>{v.text}</p>;
}
