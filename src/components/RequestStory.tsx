"use client";
// The request page as one story: a big stepper, one "Next task" card, and a single merged timeline.
import { motion } from "motion/react";
import {
  STATUS_NAMES,
  diffMs,
  formatDuration,
  nextTask,
  requestSteps,
  type AppState,
  type HRRequest,
  type RequestStatus,
  type StepView,
} from "@/lib/engine";
import { STAGE_LABELS, dateTime } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { nowISO } from "@/lib/store/store";
import { IconCheck, IconX } from "./icons";
import { HoverPop, PopRow, spring } from "./motion";
import { useTick } from "./Sla";
import { StatusBadge, cx } from "./ui";
import { DecisionPanel, canAct } from "./workflow";

const LANES: RequestStatus[] = ["submitted", "pending_approval", "approved", "completed"];

/** Which step of the request (from requestSteps) belongs to each status, for the hover details. */
function stepFor(steps: StepView[], status: RequestStatus): StepView | undefined {
  const key = { submitted: "submitted", pending_approval: "approval", approved: "approval", rejected: "approval", completed: "record" }[status];
  return steps.find((s) => s.key === key) ?? (status === "completed" ? steps.find((s) => s.key === "actions") : undefined);
}

export function BigStepper({ state, request: r }: { state: AppState; request: HRRequest }) {
  const reached = new Set<RequestStatus>(r.timeline.flatMap((t) => (t.status ? [t.status] : [])));
  reached.add(r.status);
  const rejected = r.status === "rejected";
  const lanes = LANES.map((s) => (s === "approved" && rejected ? "rejected" : s));
  const currentIdx = lanes.indexOf(r.status);
  const progress = currentIdx <= 0 ? 0 : currentIdx / (lanes.length - 1);
  const steps = requestSteps(state, r, nowISO());
  const at = (s: RequestStatus) => r.timeline.find((t) => t.status === s)?.at;

  return (
    <div className="glass-card relative z-20 px-4 pb-4 pt-5 sm:px-8">
      <ol aria-label="Status" className="relative grid grid-cols-4">
        {/* track + animated fill, from the centre of the first dot to the centre of the last */}
        <div aria-hidden className="absolute left-[12.5%] right-[12.5%] top-4 h-1 rounded-full bg-slate-900/10">
          <motion.div
            className={cx("h-full origin-left rounded-full", rejected ? "bg-gradient-to-r from-indigo-500 to-rose-500" : "bg-gradient-to-r from-indigo-500 to-emerald-500")}
            initial={{ scaleX: 0 }}
            animate={{ scaleX: progress }}
            transition={{ type: "spring", stiffness: 60, damping: 18 }}
          />
        </div>
        {lanes.map((status, i) => {
          const current = r.status === status;
          const done = reached.has(status) && !current;
          const skipped = !reached.has(status) && i < currentIdx;
          const dead = rejected && status === "completed";
          const step = stepFor(steps, status);
          const label = status === "approved" && !reached.has("approved") && !rejected ? "Approved / Rejected" : STATUS_NAMES[status];
          return (
            <li key={status} className="relative flex flex-col items-center text-center" aria-current={current ? "step" : undefined}>
              <HoverPop
                label={label}
                content={
                  <>
                    <p className="mb-1 font-semibold text-slate-900">{label}</p>
                    {skipped ? (
                      <p>Skipped — the auto check decided.</p>
                    ) : dead ? (
                      <p>Not reached — the request was rejected.</p>
                    ) : (
                      <>
                        {step && <PopRow k="Owner">{step.owner}</PopRow>}
                        {at(status) ? <PopRow k="Done">{dateTime(at(status)!)}</PopRow> : step?.dueAt ? <PopRow k="Due">{dateTime(step.dueAt)}</PopRow> : <PopRow k="Due">{step?.slaHours ? `within ${step.slaHours} h` : "—"}</PopRow>}
                      </>
                    )}
                  </>
                }
                className="flex flex-col items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <motion.span
                  initial={false}
                  animate={current ? { scale: [1, 1.08, 1] } : { scale: 1 }}
                  transition={current ? { duration: 2.4, repeat: Infinity, ease: "easeInOut" } : spring}
                  className={cx(
                    "relative z-10 grid h-9 w-9 place-items-center rounded-full text-sm font-semibold ring-4 ring-white/70 transition-colors",
                    done && "bg-indigo-600 text-white",
                    current && status === "rejected" && "bg-rose-600 text-white shadow-[0_0_0_6px_rgba(225,29,72,0.18),0_0_24px_rgba(225,29,72,0.45)]",
                    current && status === "completed" && "bg-emerald-600 text-white shadow-[0_0_0_6px_rgba(5,150,105,0.18),0_0_24px_rgba(5,150,105,0.45)]",
                    current && status !== "rejected" && status !== "completed" && "bg-indigo-600 text-white shadow-[0_0_0_6px_rgba(79,70,229,0.18),0_0_24px_rgba(79,70,229,0.5)]",
                    !current && !done && "bg-white text-slate-400",
                  )}
                >
                  {done ? <IconCheck /> : current && status === "rejected" ? <IconX /> : current && status === "completed" ? <IconCheck /> : i + 1}
                </motion.span>
                <span
                  className={cx(
                    "mt-2 text-[11px] font-medium leading-tight sm:text-sm",
                    current ? "text-slate-900" : done ? "text-indigo-700" : "text-slate-400",
                    (skipped || dead) && "line-through decoration-slate-300",
                  )}
                >
                  {label}
                </span>
              </HoverPop>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span aria-hidden className={cx("grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-sm font-semibold text-white shadow-md shadow-indigo-500/30", className)}>
      {initials(name)}
    </span>
  );
}

/** One card: who acts next, by when (live countdown), and the button if it's you. */
export function NextTaskCard({ state, request: r }: { state: AppState; request: HRRequest }) {
  useTick(15_000);
  const { actor } = useCurrent();
  const t = nextTask(state, r, nowISO());

  if (!t) {
    const final = r.status === "completed" || r.status === "rejected";
    const rejected = r.status === "rejected";
    return (
      <motion.div layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring} className={cx("glass-card mt-4 flex items-start gap-3 p-4", rejected ? "!bg-rose-50/80" : "!bg-emerald-50/80")}>
        <span className={cx("grid h-11 w-11 shrink-0 place-items-center rounded-full text-white", rejected ? "bg-rose-600" : "bg-emerald-600")}>{rejected ? <IconX /> : <IconCheck />}</span>
        <div className="min-w-0">
          <p className={cx("font-semibold", rejected ? "text-rose-900" : "text-emerald-900")}>{final ? `No next task — ${STATUS_NAMES[r.status]}` : "The system is working on it"}</p>
          {rejected && <p className="mt-0.5 text-sm text-rose-900">{r.hrDecision?.comment ? `“${r.hrDecision.comment}” — ${r.hrDecision.by}` : r.timeline.at(-1)?.note}</p>}
        </div>
      </motion.div>
    );
  }

  const left = t.dueAt ? diffMs(nowISO(), t.dueAt) : null;
  const overdue = t.overdue || (left !== null && left < 0);
  const mine = canAct(actor, r) && (r.assignee?.id === actor.id || actor.type === "hr");

  return (
    <motion.div
      layout
      data-testid="next-task"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={spring}
      className={cx("glass-card mt-4 p-4 ring-2", overdue ? "ring-rose-400/60" : "ring-indigo-400/40")}
    >
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={t.owner} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Next task</p>
          <p className="truncate text-base font-semibold text-slate-900">
            {t.owner} <span className="font-normal text-slate-500">· {t.step}</span>
          </p>
        </div>
        {t.dueAt && (
          <div className={cx("rounded-xl px-3 py-1.5 text-right", overdue ? "bg-rose-600 text-white" : "bg-white/70 text-slate-800")}>
            <p className="text-[11px] uppercase tracking-wide opacity-80">{overdue ? "Overdue" : "Due"}</p>
            <p className="text-sm font-semibold tabular-nums">
              {left !== null && (left < 0 ? `${formatDuration(-left)} ago` : `in ${formatDuration(left)}`)}
            </p>
            <p className="sr-only">due {dateTime(t.dueAt)}</p>
          </div>
        )}
      </div>
      <p className="sr-only">
        Next task: {t.owner}, due {t.dueAt ? dateTime(t.dueAt) : "—"}
      </p>
      {r.status === "pending_approval" && r.exceptionReasons.length > 0 && <p className="mt-2 truncate text-sm text-amber-800">Why: {r.exceptionReasons[0]}</p>}
      {mine && (
        <div className="mt-3 border-t border-slate-900/5 pt-3">
          <DecisionPanel request={r} compact />
        </div>
      )}
    </motion.div>
  );
}

const DOT: Record<string, string> = {
  done: "bg-indigo-600",
  rejected: "bg-rose-600",
  completed: "bg-emerald-600",
  reminder: "bg-rose-400",
  current: "bg-white ring-2 ring-indigo-600",
  upcoming: "bg-white ring-1 ring-slate-300",
  skipped: "bg-slate-200",
};

/** Workflow steps and status timeline in one list: what happened, then what is still to come (owner + due). */
export function MergedTimeline({ state, request: r }: { state: AppState; request: HRRequest }) {
  const steps = requestSteps(state, r, nowISO());
  const ahead = steps.filter((s) => s.state === "current" || s.state === "upcoming");
  return (
    <ol className="relative space-y-4 border-l border-slate-900/10 pl-5">
      {r.timeline.map((t, i) => (
        <motion.li key={i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ ...spring, delay: Math.min(i, 10) * 0.03 }} className="relative">
          <span className={cx("absolute -left-[26px] top-1.5 h-3 w-3 rounded-full ring-4 ring-white/80", t.stage === "reminder" ? DOT.reminder : t.status === "rejected" ? DOT.rejected : t.status === "completed" ? DOT.completed : DOT.done)} />
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-slate-900">
              {STAGE_LABELS[t.stage]}
              {t.status && <StatusBadge status={t.status} />}
            </p>
            <time className="text-xs tabular-nums text-slate-500" dateTime={t.at}>
              {dateTime(t.at)}
            </time>
          </div>
          <p className="text-sm text-slate-600">{t.note}</p>
        </motion.li>
      ))}
      {ahead.map((s) => (
        <li key={s.key} className="relative">
          <span className={cx("absolute -left-[26px] top-1.5 h-3 w-3 rounded-full", DOT[s.state])} />
          <p className={cx("text-sm font-medium", s.state === "current" ? "text-indigo-800" : "text-slate-400")}>
            {s.name}
            {s.state === "current" && <span className="ml-2 rounded-full bg-indigo-600/10 px-2 py-0.5 text-xs text-indigo-700">now</span>}
          </p>
          <p className="text-xs text-slate-500">
            {s.owner}
            {s.dueAt ? ` · due ${dateTime(s.dueAt)}` : s.slaHours ? ` · within ${s.slaHours} h` : ""}
          </p>
        </li>
      ))}
    </ol>
  );
}
