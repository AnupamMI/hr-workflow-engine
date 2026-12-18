"use client";
// Control room: agents as small circular nodes on a ring (Chief in the middle), recent messages as thin lines
// that draw themselves. Gold marks what is happening now; everything else stays grey. Nodes are real buttons
// (they filter the feed), laid over the SVG lines.
import { motion } from "motion/react";
import { ROSTER } from "@/lib/agents/roster";
import type { AgentMessage } from "@/lib/agents/types";
import { cx } from "../ui";

export function initialsOf(name: string): string {
  const w = name.split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w[0]![0]! + w[1]![0]! : name.slice(0, 2)).toUpperCase();
}

/** A small agent monogram in a thin ring (no emoji). */
export function AgentMark({ name, active, className }: { name: string; active?: boolean; className?: string }) {
  return (
    <span aria-hidden className={cx("inline-grid shrink-0 place-items-center rounded-full font-medium tracking-wide ring-1 ring-inset", active ? "text-accent ring-indigo-500/70" : "text-slate-600 ring-slate-900/15", className ?? "h-6 w-6 text-[9px]")}>
      {initialsOf(name)}
    </span>
  );
}

/** Node positions in % of the canvas: Chief at the centre, everyone else evenly on an ellipse. */
function layout(): Record<string, { x: number; y: number }> {
  const others = ROSTER.filter((a) => a.id !== "chief");
  const pos: Record<string, { x: number; y: number }> = { chief: { x: 50, y: 50 } };
  others.forEach((a, i) => {
    const t = (i / others.length) * Math.PI * 2 - Math.PI / 2;
    pos[a.id] = { x: 50 + Math.cos(t) * 41, y: 50 + Math.sin(t) * 40 };
  });
  return pos;
}
const POS = layout();

export function AgentCanvas({
  messages,
  hot,
  lit,
  filter,
  onFilter,
}: {
  messages: AgentMessage[];
  hot: Set<string>;
  lit: Set<string>;
  filter: string;
  onFilter: (id: string) => void;
}) {
  // Last dozen messages between two known agents; broadcasts and replies to a person go to the Chief.
  const lines = messages
    .slice(-12)
    .map((m) => ({ id: m.id, from: m.from, to: POS[m.to] ? m.to : "chief" }))
    .filter((l) => POS[l.from] && l.from !== l.to);
  const newest = new Set(lines.slice(-3).map((l) => l.id));
  return (
    <div className="relative mx-auto aspect-[4/3] w-full max-w-[44rem] sm:aspect-[16/10]" data-testid="agent-canvas">
      <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
        <ellipse cx="50" cy="50" rx="41" ry="40" fill="none" stroke="var(--hairline)" strokeWidth="0.25" vectorEffect="non-scaling-stroke" />
        {lines.map((l) => {
          const a = POS[l.from]!;
          const b = POS[l.to]!;
          const fresh = newest.has(l.id);
          return (
            <motion.line
              key={l.id}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              style={{ stroke: fresh ? "var(--accent)" : "var(--n-300)" }}
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: fresh ? 0.9 : 0.45 }}
              transition={{ duration: 0.5, ease: "easeOut" }}
            />
          );
        })}
      </svg>
      <ul data-testid="roster" className="absolute inset-0">
        {ROSTER.map((a) => {
          const p = POS[a.id]!;
          const isHot = hot.has(a.id);
          const isLit = lit.has(a.id);
          const picked = filter === a.id;
          return (
            <li key={a.id} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${p.x}%`, top: `${p.y}%` }}>
              <button
                type="button"
                onClick={() => onFilter(picked ? "" : a.id)}
                title={`${a.name}: ${a.role}`}
                aria-pressed={picked}
                aria-label={`${a.name} agent${isHot ? ", acting now" : ""}`}
                data-active={isHot || isLit ? "true" : "false"}
                className="group flex flex-col items-center gap-1 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <motion.span
                  className={cx(
                    "grid place-items-center rounded-full bg-[var(--surface)] font-medium tracking-wide ring-1 ring-inset transition-colors duration-300",
                    a.id === "chief" ? "h-12 w-12 text-[11px]" : "h-9 w-9 text-[10px]",
                    isHot ? "text-accent ring-indigo-500" : isLit ? "text-slate-800 ring-indigo-500/45" : picked ? "text-slate-900 ring-slate-900/40" : "text-slate-500 ring-slate-900/15 group-hover:ring-slate-900/35",
                  )}
                  animate={{ opacity: isHot || isLit || picked || hot.size === 0 ? 1 : 0.55 }}
                  transition={{ duration: 0.4, ease: "easeOut" }}
                >
                  {initialsOf(a.name)}
                </motion.span>
                <span className={cx("hidden whitespace-nowrap text-[10px] sm:block", isHot ? "text-accent" : "text-slate-500")}>{a.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
