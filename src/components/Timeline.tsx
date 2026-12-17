import type { HRRequest, TimelineStage } from "@/lib/engine";
import { STAGE_LABELS, dateTime } from "@/lib/format";
import { StatusBadge, cx } from "./ui";

const DOT: Partial<Record<TimelineStage, string>> = {
  auto_completed: "bg-emerald-500",
  completed: "bg-emerald-500",
  sent_to_hr: "bg-amber-500",
  hr_decided: "bg-indigo-500",
  rejected: "bg-rose-500",
  approved: "bg-violet-500",
  recorded: "bg-indigo-500",
  reminder: "bg-rose-400",
};

/** Stages still to come, shown greyed out, so people can see where their request is heading. */
function upcoming(r: HRRequest): TimelineStage[] {
  if (r.status === "pending_approval") return r.type === "leave" ? ["hr_decided", "recorded", "completed"] : ["hr_decided", "actions_executed", "completed"];
  if (r.status === "approved") return ["recorded", "completed"];
  if (r.status === "submitted") return ["rules_checked"];
  return [];
}

export function Timeline({ request }: { request: HRRequest }) {
  const next = upcoming(request);
  return (
    <ol className="relative space-y-4 border-l border-slate-200 pl-5">
      {request.timeline.map((t, i) => (
        <li key={i} className="relative">
          <span className={cx("absolute -left-[26px] top-1 h-3 w-3 rounded-full ring-4 ring-white", DOT[t.stage] ?? "bg-slate-400")} />
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-slate-900">
              {STAGE_LABELS[t.stage]}
              {t.status && <StatusBadge status={t.status} />}
            </p>
            <time className="text-xs text-slate-500" dateTime={t.at}>
              {dateTime(t.at)}
            </time>
          </div>
          <p className="text-sm text-slate-600">{t.note}</p>
        </li>
      ))}
      {next.map((stage) => (
        <li key={stage} className="relative">
          <span className="absolute -left-[26px] top-1 h-3 w-3 rounded-full border-2 border-dashed border-slate-300 bg-white ring-4 ring-white" />
          <p className="text-sm text-slate-400">{stage === "hr_decided" ? "Waiting for a decision" : stage === "recorded" ? "HR records it" : STAGE_LABELS[stage]}</p>
        </li>
      ))}
    </ol>
  );
}
