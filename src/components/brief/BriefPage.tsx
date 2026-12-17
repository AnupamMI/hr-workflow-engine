"use client";
// Manager Monday brief: computed live from fixed rules for the signed-in manager only, with one-click actions.
import Link from "next/link";
import { BRIEF_RULES, addOneOnOneTopic, mondayBrief, type BriefTopic } from "@/lib/brief/monday";
import { dateRange, dateTime, shortDate } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, setSession } from "@/lib/store/store";
import { decideExpense, decideRegularisation, inr } from "@/lib/workforce";
import { SERIES } from "../charts";
import { toast } from "../Toaster";
import { Badge, Button, Card, EmptyState, PageHeader, Tip } from "../ui";
import { DecisionPanel } from "../workflow";

const RULE_TEXT: Record<BriefTopic["rule"], string> = {
  late: `Late ${BRIEF_RULES.lateTimes}+ times in the last ${BRIEF_RULES.lookbackWorkingDays} working days`,
  missing: "A working day with no check-in and no leave",
  no_leave: `No leave for ${BRIEF_RULES.noLeaveDays}+ days with ${BRIEF_RULES.noLeaveMinBalance}+ days available`,
  overtime: "Accepted overtime shifts last week or this week",
  rejected: "A request turned down in the last 14 days",
  anniversary: "Work anniversary this week",
};

export function BriefPage() {
  const { state, session, ctx } = useCurrent();
  if (session.role !== "manager")
    return (
      <EmptyState>
        The Monday brief is for managers.{" "}
        <button type="button" className="text-indigo-700 underline" onClick={() => setSession({ role: "manager" })}>
          Switch to Manager
        </button>
      </EmptyState>
    );
  const now = ctx().now;
  const b = mondayBrief(state, session.managerId, now);
  const name = (id: string) => state.employees.find((e) => e.id === id)?.name ?? id;
  const delivered = state.agentos.artifacts.find((a) => a.kind === "brief" && (a.data as { weekOf?: string }).weekOf === b.weekOf);
  const overdue = b.approvals.filter((a) => a.overdue).length;
  const run = (fn: () => void, ok: string) => {
    try {
      fn();
      toast({ tone: "success", title: ok });
    } catch (e) {
      toast({ tone: "error", title: "Not saved", body: (e as Error).message });
    }
  };
  const onList = (t: BriefTopic) => state.tasks.some((x) => x.assignee === session.managerId && x.status === "open" && x.title === `1:1 with ${name(t.employeeId)}: ${t.topic}`);

  return (
    <>
      <PageHeader
        title="Monday brief"
        subtitle={`Week of ${shortDate(b.weekOf)} · your team of ${b.team.length}`}
        help="Built from fixed rules over data you can already see. Nothing here scores or predicts people; every suggestion shows why it appeared. Only you see your brief; the agent board gets counts only."
      />
      <p className="mb-4 text-xs text-slate-500" data-testid="brief-delivered">
        {delivered ? `Delivered by the Analyst agent on ${dateTime(delivered.ts)}. Always up to date: it recalculates when anything changes.` : "Not delivered yet this week (Office → Scenario 7 delivers it). It is always up to date here."}
      </p>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={`Off in the next 7 days (${b.off.length})`}>
          {b.off.length ? (
            <ul className="space-y-1.5 text-sm" data-testid="brief-off">
              {b.off.map((o) => (
                <li key={o.requestId} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-slate-900">{name(o.employeeId)}</span>
                  <span className="text-slate-600">
                    {dateRange(o.from, o.to)}
                  </span>
                  <Badge tone={o.status === "approved" ? "green" : "amber"}>{o.status}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500" data-testid="brief-off">Everyone is in.</p>
          )}
        </Card>
        <Card title="Team pulse">
          {b.pulse.themes.length ? (
            <>
              <ul className="space-y-1.5 text-sm" data-testid="brief-pulse">
                {b.pulse.themes.map((t) => (
                  <li key={t.label}>
                    <span className="font-medium text-slate-900">{t.label}</span> <span className="text-slate-500">· {t.count} mention{t.count === 1 ? "" : "s"}</span>
                    {!t.positive && <span className="block text-xs text-slate-600">Try: {t.action}</span>}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-slate-500">Whole department, anonymous survey text, {b.pulse.responses} responses. Never per person.</p>
            </>
          ) : (
            <p className="text-sm text-slate-600" data-testid="brief-pulse">
              Not shown: {b.pulse.responses} response{b.pulse.responses === 1 ? "" : "s"} from your department, fewer than {b.pulse.minSample}. Themes from so few people could point at someone.
            </p>
          )}
        </Card>
        <Card title="Headcount budget">
          <p className="text-sm text-slate-700">
            <strong className="text-2xl tabular-nums text-slate-900">{Math.round(b.budget.share * 100)}%</strong> used ·{" "}
            {b.budget.remaining >= 0 ? `${inr(b.budget.remaining)} left` : `${inr(-b.budget.remaining)} over`}
          </p>
          <div className="mt-2 h-2 rounded-full bg-slate-100" aria-hidden>
            <div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.round(b.budget.share * 100))}%`, background: b.budget.share > 1 ? SERIES.red : b.budget.share > 0.95 ? SERIES.yellow : SERIES.green }} />
          </div>
          <p className="mt-2 text-xs text-slate-500">Department total (payroll, hires in progress, accepted overtime). New hires or overtime over budget go to Finance.</p>
        </Card>
      </div>

      <Card className="mt-4" title={<span className="flex items-center gap-2">Waiting for you {overdue > 0 && <Badge tone="red">{overdue} overdue</Badge>}</span>}>
        {b.approvals.length + b.expenses.length + b.corrections.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing waiting.</p>
        ) : (
          <ul className="space-y-3" data-testid="brief-waiting">
            {b.approvals.map((a) => {
              const r = state.requests.find((x) => x.id === a.requestId)!;
              return (
                <li key={a.requestId} className="rounded-xl bg-white/60 p-3 ring-1 ring-slate-900/5">
                  <p className="mb-2 text-sm">
                    <Link href={`/requests?id=${a.requestId}`} className="font-medium text-indigo-700 underline">
                      {a.requestId}
                    </Link>{" "}
                    · {name(a.employeeId)} · {a.what}
                    {a.dueAt && <span className={a.overdue ? "text-red-700" : "text-slate-500"}> · due {shortDate(a.dueAt.slice(0, 10))}</span>}
                    <span className="block text-xs text-slate-500">Why it needs you: {r.exceptionReasons.join(" ") || "Needs a manager decision."}</span>
                  </p>
                  <DecisionPanel request={r} compact />
                </li>
              );
            })}
            {b.expenses.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-white/60 p-3 text-sm ring-1 ring-slate-900/5">
                <span className="flex-1">
                  Expense {x.id} · {name(x.employeeId)} · {inr(x.amount)}
                </span>
                <Button size="sm" onClick={() => run(() => dispatch((s) => decideExpense(s, x.id, true, ctx())), "Approved: now with Finance")}>
                  Approve
                </Button>
                <Link href="/pay" className="text-xs text-indigo-700 underline">
                  Details
                </Link>
              </li>
            ))}
            {b.corrections.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-white/60 p-3 text-sm ring-1 ring-slate-900/5">
                <span className="flex-1">
                  Attendance correction · {name(c.employeeId)} · {shortDate(c.date)}
                </span>
                <Button size="sm" onClick={() => run(() => dispatch((s) => decideRegularisation(s, c.id, true, ctx())), "Correction approved")}>
                  Approve
                </Button>
                <Link href="/attendance" className="text-xs text-indigo-700 underline">
                  Details
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card
        className="mt-4"
        title={
          <span className="flex items-center gap-1.5">
            Suggested 1:1 topics <Tip>Each topic comes from one fixed rule (listed under it) and shows the evidence. They are prompts for a conversation, not judgements. Add one to your task list in one click.</Tip>
          </span>
        }
      >
        {b.topics.length ? (
          <ul className="space-y-2" data-testid="brief-topics">
            {b.topics.map((t, i) => (
              <li key={`${t.employeeId}-${t.rule}-${i}`} className="rounded-xl bg-white/60 p-3 text-sm ring-1 ring-slate-900/5">
                <p>
                  <strong className="text-slate-900">{name(t.employeeId)}</strong>: {t.topic}
                </p>
                <ul className="mt-1 text-xs text-slate-600">
                  {t.evidence.map((ev) => (
                    <li key={ev.label}>
                      {ev.label}: {ev.value}
                    </li>
                  ))}
                </ul>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="text-xs text-slate-500">Rule: {RULE_TEXT[t.rule]}</span>
                  <Button size="sm" variant="secondary" className="ml-auto" disabled={onList(t)} onClick={() => run(() => dispatch((s) => addOneOnOneTopic(s, t, ctx())), "Added to your 1:1 list")} data-testid={`add-topic-${i}`}>
                    {onList(t) ? "On your list" : "Add to 1:1 list"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">No rule fired this week.</p>
        )}
      </Card>
    </>
  );
}
