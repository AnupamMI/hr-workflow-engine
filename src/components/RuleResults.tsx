import type { RuleCheck, RuleOutcome } from "@/lib/engine";
import { cx } from "./ui";

const ICON: Record<RuleOutcome, { symbol: string; className: string; label: string }> = {
  pass: { symbol: "✓", className: "bg-emerald-100 text-emerald-700", label: "Passed" },
  exception: { symbol: "!", className: "bg-amber-100 text-amber-800", label: "Needs HR" },
  reject: { symbol: "✕", className: "bg-rose-100 text-rose-700", label: "Declines the request" },
};

export function RuleResults({ check }: { check: RuleCheck }) {
  return (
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
                <code className="ml-2 text-[11px] font-normal text-slate-400">{r.ruleId}</code>
              </p>
              <p className="text-sm text-slate-600">{r.message}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const VERDICT = {
  approve: { text: "Will be approved automatically", className: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  exception: { text: "Will go to HR for a decision", className: "border-amber-200 bg-amber-50 text-amber-900" },
  reject: { text: "Will be declined automatically", className: "border-rose-200 bg-rose-50 text-rose-800" },
};

/** "What will happen if you submit" banner. */
export function Verdict({ check }: { check: RuleCheck }) {
  const v = VERDICT[check.decision];
  return <p className={cx("rounded-lg border px-3 py-2 text-sm font-medium", v.className)}>{v.text}</p>;
}
