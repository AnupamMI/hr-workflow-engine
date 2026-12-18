"use client";
// The landing page's live workflow: one request travels from an employee to the agents, they light up one by
// one, a slim vote bar fills against the gold threshold, and the request either settles automatically or goes
// to a person. Two example requests alternate. Loops slowly, pauses on hover/focus, and shows a still final
// frame when reduced motion is on. Example data only.
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState, useSyncExternalStore } from "react";

const CASES = [
  { label: "Annual leave · 1 day", risk: 0.22, settled: true },
  { label: "Leave during a sale week", risk: 0.81, settled: false },
] as const;
const THRESHOLD = 0.7;
const AGENTS = ["Workflow", "Policy", "Ops", "Analyst", "Chief"];
/** Phases: 0 request appears · 1 travels · 2–6 agents light · 7 vote · 8 outcome · 9 hold. */
const PHASES = 10;
const STEP_MS = 700;

const EASE = [0.22, 1, 0.36, 1] as const;

/** Phones get the vertical layout. */
function useNarrow(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia("(max-width: 640px)");
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia("(max-width: 640px)").matches,
    () => false,
  );
}

export function WorkflowLive() {
  const reduce = useReducedMotion();
  const [phase, setPhase] = useState(0);
  const [round, setRound] = useState(0);
  const [paused, setPaused] = useState(false);
  const vertical = useNarrow();

  useEffect(() => {
    if (reduce || paused) return;
    const t = setTimeout(
      () => {
        if (phase + 1 >= PHASES) {
          setRound((r) => r + 1);
          setPhase(0);
        } else setPhase(phase + 1);
      },
      phase === PHASES - 1 ? 2200 : STEP_MS,
    );
    return () => clearTimeout(t);
  }, [phase, paused, reduce]);

  const c = CASES[round % CASES.length]!;
  const p = reduce ? PHASES - 1 : phase;
  const lit = (i: number) => p >= 2 + i;
  const voted = p >= 7;
  const done = p >= 8;
  // Node positions: wide screens run left → right (800×240); phones run top → bottom (320×520).
  const emp = vertical ? { x: 160, y: 40 } : { x: 70, y: 120 };
  const agents = AGENTS.map((_, i) => (vertical ? { x: 160 + (i % 2 ? 60 : -60), y: 140 + i * 58 } : { x: 300 + i * 58, y: 120 + (i % 2 ? 34 : -34) }));
  const out = vertical ? { x: 160, y: 480 } : { x: 730, y: 120 };
  const labelAt = (i: number, a: { x: number; y: number }) => (vertical ? { x: a.x + (i % 2 ? 22 : -22), y: a.y + 4, anchor: (i % 2 ? "start" : "end") as "start" | "end" | "middle" } : { x: a.x, y: a.y + (i % 2 ? 30 : -22), anchor: "middle" as const });

  return (
    <figure
      className="relative"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      data-testid="workflow-live"
    >
      <svg viewBox={vertical ? "0 0 320 520" : "0 0 800 240"} className={vertical ? "mx-auto h-auto w-full max-w-[20rem]" : "h-auto w-full"} role="img" aria-label={`Example: ${c.label}. Agents check it and vote; risk ${c.risk.toFixed(2)} against a threshold of ${THRESHOLD}. ${c.settled ? "Settled automatically." : "Sent to a person."}`}>
        {/* Track */}
        <line x1={emp.x} y1={emp.y} x2={agents[0]!.x} y2={agents[0]!.y} stroke="var(--hairline-strong)" strokeWidth="1" />
        {agents.slice(1).map((a, i) => (
          <line key={i} x1={agents[i]!.x} y1={agents[i]!.y} x2={a.x} y2={a.y} stroke="var(--hairline-strong)" strokeWidth="1" />
        ))}
        <line x1={agents.at(-1)!.x} y1={agents.at(-1)!.y} x2={out.x} y2={out.y} stroke="var(--hairline-strong)" strokeWidth="1" />

        {/* Lit path */}
        {agents.map((a, i) => {
          const from = i === 0 ? emp : agents[i - 1]!;
          return (
            <motion.line
              key={`lit-${i}-${round}`}
              x1={from.x}
              y1={from.y}
              x2={a.x}
              y2={a.y}
              style={{ stroke: "var(--accent)" }}
              strokeWidth="1.25"
              initial={false}
              animate={{ pathLength: lit(i) ? 1 : 0, opacity: lit(i) ? 0.8 : 0 }}
              transition={{ duration: 0.5, ease: EASE }}
            />
          );
        })}
        <motion.line
          x1={agents.at(-1)!.x}
          y1={agents.at(-1)!.y}
          x2={out.x}
          y2={out.y}
          style={{ stroke: c.settled ? "var(--accent)" : "var(--bad-500)" }}
          strokeWidth="1.25"
          initial={false}
          animate={{ pathLength: done ? 1 : 0, opacity: done ? 0.8 : 0 }}
          transition={{ duration: 0.5, ease: EASE }}
        />

        {/* Employee */}
        <circle cx={emp.x} cy={emp.y} r="22" fill="var(--surface)" stroke="var(--hairline-strong)" />
        <circle cx={emp.x} cy={emp.y - 5} r="5" fill="none" stroke="var(--n-700)" strokeWidth="1.25" />
        <path d={`M${emp.x - 9} ${emp.y + 11} q9 -11 18 0`} fill="none" stroke="var(--n-700)" strokeWidth="1.25" strokeLinecap="round" />
        <text x={vertical ? emp.x + 32 : emp.x} y={vertical ? emp.y + 4 : emp.y + 46} textAnchor={vertical ? "start" : "middle"} className="fill-[var(--fg-3)] text-[11px]">
          Employee
        </text>

        {/* The request travelling */}
        <motion.circle
          r="4"
          style={{ fill: "var(--accent)" }}
          initial={false}
          animate={{
            cx: p === 0 ? emp.x + 26 : p < 7 ? agents[Math.min(4, Math.max(0, p - 2))]!.x : out.x,
            cy: p === 0 ? emp.y : p < 7 ? agents[Math.min(4, Math.max(0, p - 2))]!.y : out.y,
            opacity: p >= 8 ? 0 : 1,
          }}
          transition={{ duration: 0.55, ease: EASE }}
        />

        {/* Agents */}
        {agents.map((a, i) => (
          <g key={AGENTS[i]}>
            <motion.circle
              cx={a.x}
              cy={a.y}
              r="11"
              initial={false}
              animate={{ fill: lit(i) ? "var(--g-100)" : "var(--surface)", stroke: lit(i) ? "var(--accent)" : "var(--hairline-strong)" }}
              transition={{ duration: 0.4, ease: EASE }}
            />
            <motion.circle cx={a.x} cy={a.y} r="3" initial={false} animate={{ fill: lit(i) ? "var(--accent)" : "var(--n-300)" }} transition={{ duration: 0.4 }} />
            <text x={labelAt(i, a).x} y={labelAt(i, a).y} textAnchor={labelAt(i, a).anchor} className="fill-[var(--fg-3)] text-[10px]">
              {AGENTS[i]}
            </text>
          </g>
        ))}

        {/* Outcome node */}
        <motion.circle
          cx={out.x}
          cy={out.y}
          r="22"
          initial={false}
          animate={{ stroke: done ? (c.settled ? "var(--accent)" : "var(--bad-500)") : "var(--hairline-strong)" }}
          fill="var(--surface)"
          transition={{ duration: 0.4 }}
        />
        {c.settled ? (
          <motion.path d={`M${out.x - 8} ${out.y} l5 5 l10 -11`} fill="none" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--accent)" }} initial={false} animate={{ pathLength: done ? 1 : 0, opacity: done ? 1 : 0 }} transition={{ duration: 0.4, ease: EASE }} />
        ) : (
          <g>
            <motion.circle cx={out.x} cy={out.y - 5} r="5" fill="none" strokeWidth="1.25" style={{ stroke: "var(--bad-500)" }} initial={false} animate={{ opacity: done ? 1 : 0 }} />
            <motion.path d={`M${out.x - 9} ${out.y + 11} q9 -11 18 0`} fill="none" strokeWidth="1.25" strokeLinecap="round" style={{ stroke: "var(--bad-500)" }} initial={false} animate={{ opacity: done ? 1 : 0 }} />
          </g>
        )}
      </svg>

      {/* Vote bar + caption, in HTML for crisp text */}
      <div className="mx-auto mt-2 grid max-w-xl gap-3 px-2">
        <div className="flex items-center gap-3 text-xs">
          <span className="w-10 text-slate-500">Vote</span>
          <span className="relative h-1.5 flex-1 rounded-full bg-slate-900/[0.07]">
            <motion.span
              className="absolute inset-y-0 left-0 rounded-full"
              style={{ backgroundColor: c.settled ? "var(--n-500)" : "var(--bad-500)" }}
              initial={false}
              animate={{ width: voted ? `${c.risk * 100}%` : "0%" }}
              transition={{ duration: 0.6, ease: EASE }}
            />
            <span aria-hidden className="absolute -inset-y-1.5 w-px bg-indigo-500" style={{ left: `${THRESHOLD * 100}%` }} />
          </span>
          <span className="w-10 text-right tabular-nums text-slate-600">{voted ? c.risk.toFixed(2) : "—"}</span>
        </div>
        <figcaption className="flex min-h-6 items-center justify-between gap-3 text-sm">
          <span className="text-slate-500">{c.label}</span>
          <AnimatePresence mode="wait">
            {done && (
              <motion.span
                key={`${round}-${c.settled}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.35, ease: EASE }}
                className={c.settled ? "font-medium text-slate-900" : "font-medium text-rose-600"}
              >
                {c.settled ? "Settled automatically" : "Sent to a person"}
              </motion.span>
            )}
          </AnimatePresence>
        </figcaption>
      </div>
    </figure>
  );
}
