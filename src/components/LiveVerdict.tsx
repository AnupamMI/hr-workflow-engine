"use client";
// Apply-leave verdict: ONE coloured line ("Will be auto-approved" / "Needs manager: …" / "Will be rejected: …"),
// checks that tick ✓ / ✗ one by one (~1 s) whenever the dates change, and "See all checks" to expand the list.
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import type { AppState, RuleCheck, RuleResult } from "@/lib/engine";
import { IconCheck, IconX } from "./icons";
import { spring } from "./motion";
import { cx } from "./ui";

/** A few words for why a rule held the request up. */
function short(r: RuleResult, state: AppState): string {
  const c = state.config.leave;
  switch (r.ruleId) {
    case "leave.notice":
      return `${c.minNoticeDays} days' notice required`;
    case "leave.balance":
      return "not enough balance";
    case "leave.maxDays":
      return `more than ${c.autoApproveMaxDays} days`;
    case "leave.teamClash":
      return "too many teammates off";
    case "leave.overlap":
      return "overlaps another leave";
    case "leave.validDates":
      return "check the dates";
    default:
      return r.label.toLowerCase();
  }
}

export function verdictLine(check: RuleCheck, state: AppState, urgent: boolean): { tone: "green" | "amber" | "red"; text: string } {
  const failed = check.results.filter((r) => r.outcome !== "pass");
  if (check.decision === "approve") return { tone: "green", text: "Will be auto-approved" };
  if (check.decision === "reject") return { tone: "red", text: `Will be rejected: ${failed.filter((r) => r.outcome === "reject").map((r) => short(r, state)).join(", ")}` };
  if (urgent && state.config.provisional.enabled) return { tone: "green", text: "Urgent: approved provisionally, HR checks later" };
  return { tone: "amber", text: `Needs manager: ${failed.map((r) => short(r, state)).join(", ")}` };
}

const TONE = {
  green: "border-emerald-200 bg-emerald-50/90 text-emerald-900",
  amber: "border-amber-200 bg-amber-50/90 text-amber-900",
  red: "border-rose-200 bg-rose-50/90 text-rose-900",
};

function Mark({ r, size = "sm" }: { r: RuleResult; size?: "sm" | "md" }) {
  const pass = r.outcome === "pass";
  return (
    <motion.span
      initial={{ scale: 0.3, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 600, damping: 18 }}
      className={cx(
        "grid shrink-0 place-items-center rounded-full text-white",
        size === "sm" ? "h-6 w-6" : "h-5 w-5",
        pass ? "bg-emerald-500" : r.outcome === "exception" ? "bg-amber-500" : "bg-rose-500",
      )}
    >
      {pass ? <IconCheck className="h-3.5 w-3.5" /> : <IconX className="h-3.5 w-3.5" />}
    </motion.span>
  );
}

export function LiveVerdict({ check, state, urgent }: { check: RuleCheck; state: AppState; urgent: boolean }) {
  const reduce = useReducedMotion();
  const n = check.results.length;
  const key = check.results.map((r) => `${r.ruleId}:${r.outcome}:${r.message}`).join("|");
  const [tick, setTick] = useState({ key: "", count: 0 });
  const [open, setOpen] = useState(false);
  const shown = reduce ? n : tick.key === key ? tick.count : 0;

  // Re-run the ticking whenever the outcome of any check changes.
  useEffect(() => {
    if (reduce) return;
    const step = Math.max(80, Math.round(1000 / Math.max(n, 1)));
    let i = 0;
    const t = window.setInterval(() => {
      i += 1;
      setTick({ key, count: i });
      if (i >= n) window.clearInterval(t);
    }, step);
    return () => window.clearInterval(t);
  }, [key, n, reduce]);

  const done = shown >= n;
  const v = verdictLine(check, state, urgent);
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5" aria-hidden>
        {check.results.map((r, i) =>
          i < shown ? <Mark key={`${key}-${i}`} r={r} /> : <span key={`${key}-${i}`} className="h-6 w-6 shrink-0 animate-pulse rounded-full bg-slate-900/10" />,
        )}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.p
          key={done ? v.text : "checking"}
          data-testid="verdict"
          role="status"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4, transition: { duration: 0.08 } }}
          transition={spring}
          className={cx("truncate rounded-xl border px-3 py-2.5 text-sm font-semibold", done ? TONE[v.tone] : "border-slate-200 bg-white/70 text-slate-500")}
          title={done ? v.text : undefined}
        >
          {done ? v.text : "Checking…"}
        </motion.p>
      </AnimatePresence>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="text-sm font-medium text-indigo-700 hover:underline">
        {open ? "Hide checks" : `See all checks (${n})`}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.ul
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={spring}
            className="space-y-2 overflow-hidden"
          >
            {check.results.map((r, i) => (
              <li key={r.ruleId} className="flex gap-2.5">
                {i < shown ? <Mark r={r} size="md" /> : <span className="h-5 w-5 shrink-0 animate-pulse rounded-full bg-slate-900/10" />}
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">{r.label}</p>
                  <p className="text-xs text-slate-600">{r.message}</p>
                </div>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
