"use client";
import Link from "@/components/AppLink";
import { WhyButton } from "./WhyTrace";
import { metricTrace } from "@/lib/why/trace";
import { addDays, awaitingPerson, computeMetrics, dateOf, countedRequests, formatDuration, groupQueue, nextTask, queueFor, type AppState, type HRRequest, type QueueGroupKey } from "@/lib/engine";
import { TYPE_LABELS, dateRange, dateTime, requestSummary, shortDate } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { nowISO } from "@/lib/store/store";
import { EmployeeDashboard } from "./employee/Dashboard";
import { RequestList } from "./RequestList";
import { BarList, Donut, Meter, SERIES, SplitBars } from "./charts";
import { HoverPop } from "./motion";
import { CallLink } from "./CallNow";
import { DecisionPanel } from "./workflow";
import { Badge, ButtonLink, Card, EmptyState, More, PageHeader, StatusBadge, cx } from "./ui";
import { Icon } from "./icons";
import { FadeIn } from "./motion";
import { ReviewQueue, reviewQueueOf } from "./office/Office";
import { mondayBrief } from "@/lib/brief/monday";
import { complianceCalendar } from "@/lib/compliance/calendar";
import { detectGaps } from "@/lib/policy/gaps";

export function RoleHome() {
  const { session } = useCurrent();
  if (session.role === "manager") return <ManagerHome />;
  if (session.role === "hr") return <HRHome />;
  if (session.role === "admin") return <AdminHome />;
  return <EmployeeDashboard />;
}

/** One task in a queue: what it is, whose, the step, owner + due date, and the buttons to act on it. */
function TaskItem({ state, request: r }: { state: AppState; request: HRRequest }) {
  const who = state.employees.find((e) => e.id === r.employeeId)?.name ?? r.employeeId;
  const t = nextTask(state, r, nowISO());
  return (
    <li data-testid="task" className="py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge>{TYPE_LABELS[r.type]}</Badge>
        {r.priority === "urgent" && <Badge tone="red" className="!bg-rose-600 !text-white !ring-rose-600">URGENT</Badge>}
        <Link href={`/requests?id=${r.id}`} className="min-w-0 flex-1 text-sm text-slate-800 hover:underline">
          <span className="font-medium">{who}</span> · {requestSummary(state, r)} <span className="text-xs text-slate-400">{r.id}</span>
        </Link>
        <StatusBadge status={r.status} />
      </div>
      {t && (
        <p className={cx("mt-1 text-xs", t.overdue ? "font-medium text-rose-700" : "text-slate-600")}>
          {t.step} · due {t.dueAt ? dateTime(t.dueAt) : "—"}
          {t.overdue && ` · OVERDUE${r.reminders ? ` (${r.reminders} reminder${r.reminders === 1 ? "" : "s"})` : ""}`}
        </p>
      )}
      {r.exceptionReasons.length > 0 && r.status === "pending_approval" && <p className="mt-1 text-xs text-amber-800">Why: {r.exceptionReasons.join(" ")}</p>}
      <div className="mt-2 flex flex-wrap items-start gap-2">
        <DecisionPanel request={r} compact />
        {r.priority === "urgent" && (
          <CallLink
            person={{ toId: r.employeeId, toName: who, toRole: "Employee" }}
            requestId={r.id}
            employeeId={r.employeeId}
            className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-sm font-medium text-white shadow-md hover:bg-rose-500"
          >
            <Icon name="phone" className="h-4 w-4" /> Call employee ·
          </CallLink>
        )}
      </div>
    </li>
  );
}

const GROUP_STYLE: Record<QueueGroupKey, { icon: string; className: string }> = {
  overdue: { icon: "clock", className: "bg-rose-50 text-rose-800 ring-rose-200" },
  today: { icon: "calendar", className: "bg-amber-50 text-amber-900 ring-amber-200" },
  later: { icon: "list", className: "bg-slate-50 text-slate-700 ring-slate-200" },
};

/** A queue grouped Overdue / Due today / Later; urgent first inside each group. */
function TaskList({ state, requests, empty, emptyAction }: { state: AppState; requests: HRRequest[]; empty: string; emptyAction?: { href: string; label: string } }) {
  if (!requests.length) return <EmptyState action={emptyAction}>{empty}</EmptyState>;
  const groups = groupQueue(state, requests, nowISO());
  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <section key={g.key} aria-label={`${g.label}: ${g.requests.length}`} data-testid={`group-${g.key}`}>
          <h3 className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset", GROUP_STYLE[g.key].className)}>
            <Icon name={GROUP_STYLE[g.key].icon} className="h-3.5 w-3.5" />
            {g.label}
            <span className="tabular-nums opacity-70">· {g.requests.length}</span>
          </h3>
          <ul className="divide-y divide-slate-100">
            {g.requests.map((r) => (
              <TaskItem key={r.id} state={state} request={r} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ManagerHome() {
  const { state, actor } = useCurrent();
  const now = nowISO();
  const today = dateOf(now);
  const mine = queueFor(state, actor.id);
  const reports = new Set(state.employees.filter((e) => e.managerId === actor.id).map((e) => e.id));
  const team = state.requests.filter((r) => reports.has(r.employeeId)).slice().reverse().slice(0, 10);
  const decided = state.requests.filter((r) => r.hrDecision && r.hrDecision.by === actor.name).slice().reverse().slice(0, 10);
  const brief = mondayBrief(state, actor.id, now);
  const horizon = addDays(today, 30);
  const off = state.requests
    .filter((r) => r.type === "leave" && reports.has(r.employeeId) && ["pending_approval", "approved", "completed"].includes(r.status))
    .map((r) => ({ r, p: r.payload as { startDate: string; endDate: string } }))
    .filter(({ p }) => p.endDate >= today && p.startDate <= horizon)
    .sort((x, y) => x.p.startDate.localeCompare(y.p.startDate));
  const briefCounts = [
    { label: "off this week", n: brief.off.length },
    { label: "approvals", n: brief.approvals.length },
    { label: "expenses", n: brief.expenses.length },
    { label: "corrections", n: brief.corrections.length },
    { label: "1:1 topics", n: brief.topics.length },
  ];
  return (
    <>
      <PageHeader title="Approvals" subtitle={actor.name} help="Only the requests the rules could not decide alone. Each one shows why it needs you. Rejecting needs a comment." />
      <Card title="Waiting for you" action={<span className={cx("text-sm tabular-nums", mine.length ? "text-accent" : "text-slate-500")}>{mine.length}</span>} className="mb-4">
        <TaskList state={state} requests={mine} empty="Nothing waiting for you. Everything your team asked for was decided by the rules." emptyAction={{ href: "/brief", label: "Read the Monday brief" }} />
      </Card>
      <div className="grid gap-4">
        <Card title={`Monday brief · week of ${shortDate(brief.weekOf)}`} action={<ButtonLink href="/brief" size="sm" variant="secondary">Open the brief</ButtonLink>}>
          <ul className="grid grid-cols-3 gap-4 sm:grid-cols-5" data-testid="brief-summary">
            {briefCounts.map((c) => (
              <li key={c.label} className="py-1">
                <p className={cx("text-4xl font-semibold tracking-[-0.03em] tabular-nums", c.n ? "text-slate-900" : "text-slate-400")}>{c.n}</p>
                <p className="mt-1 text-xs text-slate-500">{c.label}</p>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-slate-500">Built from rules over your team&apos;s records; every suggestion shows why it appeared.</p>
        </Card>
      </div>
      <More label="More: team calendar and recent requests">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Team calendar · next 30 days">
          {off.length === 0 ? (
            <EmptyState action={{ href: "/attendance", label: "See attendance" }}>Nobody in your team is off in the next 30 days.</EmptyState>
          ) : (
            <ul className="space-y-2" data-testid="team-calendar">
              {off.map(({ r, p }) => (
                <li key={r.id} className="flex items-center justify-between gap-2 text-sm">
                  <Link href={`/requests?id=${r.id}`} className="text-slate-800 hover:underline">
                    {state.employees.find((e) => e.id === r.employeeId)?.name ?? r.employeeId}
                  </Link>
                  <span className="text-xs text-slate-500">
                    {dateRange(p.startDate, p.endDate)}
                    {r.status === "pending_approval" && " · waiting"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Decided by you">
          <RequestList state={state} requests={decided} showEmployee empty="No decisions yet." />
        </Card>
        <Card title="Your team's recent requests">
          <RequestList state={state} requests={team} showEmployee empty="No requests from your team yet." emptyAction={{ href: "/requests", label: "See team requests" }} />
        </Card>
      </div>
      </More>
    </>
  );
}

function HRHome() {
  const { state, actor } = useCurrent();
  const now = nowISO();
  const mine = queueFor(state, actor.id);
  const waiting = state.requests.filter(awaitingPerson);
  const reviews = reviewQueueOf(state);
  const overdueFilings = complianceCalendar(state, now).filter((i) => i.status === "overdue").length;
  const gaps = detectGaps(state).length;
  const reports = state.agentos.artifacts.filter((a) => a.kind === "candidate_report" && a.status === "human_review").length;
  const tiles = [
    { href: "/office", icon: "alert", label: "Review cards", value: reviews.length, hint: "escalated by agents, with votes" },
    { href: "/hiring", icon: "user-plus", label: "Hiring", value: reports, hint: "reports to sign off" },
    { href: "/compliance", icon: "shield", label: "Compliance", value: overdueFilings, hint: "overdue items" },
    { href: "/policy#gaps", icon: "book", label: "Policy gaps", value: gaps, hint: "questions the bot couldn't answer" },
    { href: "/workforce", icon: "team", label: "Workforce", value: waiting.length, hint: "requests waiting on a person" },
  ];
  return (
    <>
      <PageHeader title="Today" subtitle={actor.name} help="Your tasks first, then the cases agents escalated with their votes and reasons. HR can act on anyone's behalf." />
      <section aria-label="Shortcuts" className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" data-testid="hr-tiles">
        {tiles.map((t, i) => (
          <FadeIn key={t.label} i={i} className={i === tiles.length - 1 ? "col-span-2 sm:col-span-1" : undefined}>
            <Link href={t.href} className="glass-card lift group flex h-full flex-col gap-1 p-3.5 outline-none focus-visible:ring-2 focus-visible:ring-violet-500">
              <span className="flex items-center justify-between">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-slate-900/[0.05] text-slate-700">
                  <Icon name={t.icon} className="h-4 w-4" />
                </span>
                <span className={cx("text-3xl font-semibold tracking-[-0.03em] tabular-nums", t.value ? "text-slate-900" : "text-slate-400")}>{t.value}</span>
              </span>
              <span className="text-sm font-semibold text-slate-900">{t.label}</span>
              <span className="text-xs text-slate-500">{t.hint}</span>
            </Link>
          </FadeIn>
        ))}
      </section>
      <Card title="Assigned to you" action={<span className={cx("text-sm tabular-nums", mine.length ? "text-accent" : "text-slate-500")}>{mine.length}</span>} className="mb-4">
        <TaskList state={state} requests={mine} empty="Nothing assigned to you right now." emptyAction={{ href: "/office", label: "Check review cards" }} />
      </Card>
      <div className="mb-4">
        <ReviewQueue queue={reviews} role="hr" />
      </div>
      <More label={`More: everything else waiting on a person (${waiting.filter((r) => r.assignee?.id !== actor.id).length})`}>
        <Card title="Everything waiting on a person">
          <TaskList state={state} requests={waiting.filter((r) => r.assignee?.id !== actor.id)} empty="Nothing else is waiting." />
        </Card>
      </More>
    </>
  );
}

function AdminHome() {
  const { state } = useCurrent();
  const m = computeMetrics(state);
  const reqs = countedRequests(state);
  const req = (n: number) => `${n} request${n === 1 ? "" : "s"}`;
  const count = (st: string) => reqs.filter((r) => r.status === st).length;
  const statusParts = [
    { label: "Completed", value: count("completed"), color: SERIES.green },
    { label: "Approved (to record)", value: count("approved"), color: SERIES.violet },
    { label: "Pending Approval", value: count("pending_approval"), color: SERIES.yellow },
    { label: "Rejected", value: count("rejected"), color: SERIES.red },
    ...(count("submitted") ? [{ label: "Being checked", value: count("submitted"), color: SERIES.gray }] : []),
  ];
  const hours = (ms: number | null) => (ms === null ? 0 : Math.round(ms / 360_000) / 10);
  const tiles = [
    { label: "No-touch rate", value: `${Math.round(m.noTouchRate * 100)}%`, detail: `${m.noTouch.count} of ${req(m.noTouch.of)} with no person`, meter: { v: m.noTouch.count, max: m.noTouch.of, color: SERIES.blue }, help: "Requests the rules decided on their own, out of all decided or waiting for approval." },
    { label: "Exception rate", value: `${Math.round(m.exceptionRate * 100)}%`, detail: `${m.exceptions.count} of ${req(m.exceptions.of)} needed a person`, meter: { v: m.exceptions.count, max: m.exceptions.of, color: SERIES.orange }, help: "Share of all requests that needed a person to decide." },
    { label: "Avg time · auto", value: formatDuration(m.avgCompletionMs.auto), detail: `over ${req(m.completedCount.auto)}`, help: "Submitted → Completed, with no person involved (includes HR recording)." },
    { label: "Avg time · with a person", value: formatDuration(m.avgCompletionMs.manual), detail: `over ${req(m.completedCount.manual)}`, help: "Submitted → Completed, when a manager or HR had to decide." },
  ];
  return (
    <>
      <PageHeader title="Overview" subtitle={`${m.total} requests · ${m.pendingHR} pending approval · ${m.awaitingRecord} to record`} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <HoverPop
            key={t.label}
            label={t.label}
            content={
              <>
                <p className="mb-1 font-semibold text-slate-900">{t.label}</p>
                <p className="text-xs text-slate-600">{t.help}</p>
                <p className="mt-1.5 text-xs font-medium text-slate-900">{t.detail}</p>
              </>
            }
            className="glass-card lift p-4 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <p className="text-sm text-slate-500">{t.label}</p>
            <p className={cx("mt-2 text-4xl font-semibold tracking-[-0.03em] tabular-nums", t.label === "No-touch rate" ? "text-accent" : "text-slate-900")}>{t.value}</p>
            {t.meter ? <Meter value={t.meter.v} max={t.meter.max} color={t.meter.color} label={t.detail} /> : null}
            <p className="mt-1.5 text-xs tabular-nums text-slate-500">{t.detail}</p>
          </HoverPop>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500" data-testid="why-tiles">
        Why these numbers?
        <WhyButton label="No-touch rate" trace={() => metricTrace(state, "no_touch")} testId="why-no-touch" />
        <WhyButton label="Exception rate" trace={() => metricTrace(state, "exception")} testId="why-exception" />
      </div>
      <More label="More: status, exceptions and automation">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Where requests stand">
          <Donut parts={statusParts} title="Requests by status" centerLabel="requests" />
        </Card>
        <Card title="Handled without a person, by type">
          <SplitBars
            title="Requests by type"
            series={[
              { label: "No person", color: SERIES.blue },
              { label: "Needed a person", color: SERIES.orange },
            ]}
            rows={m.byType
              .filter((t) => t.total > 0)
              .sort((a, b) => b.total - a.total)
              .map((t) => ({ label: TYPE_LABELS[t.type], values: [Math.max(0, t.total - t.toHR), t.toHR] as [number, number] }))}
          />
        </Card>
        <Card title="Why requests needed a person">
          <BarList
            title="Exception reasons"
            color={SERIES.orange}
            empty="No exceptions yet."
            rows={byLabel(m.topExceptionReasons.map((r) => ({ label: r.label, value: r.count })))}
          />
        </Card>
        <Card title="Automation at work">
          <BarList
            title="Automation events"
            color={SERIES.violet}
            rows={[
              { label: "Approved by precedent", value: m.precedent.approved, hint: "Low-risk cases approved because HR approved ≥ 80% of similar ones." },
              { label: "Approved provisionally (urgent)", value: m.provisional.total, hint: `${m.provisional.pendingReview} still to review · ${m.provisional.reversed} reversed.` },
              { label: "Escalated (SLA missed)", value: m.escalations.slaBreaches, hint: `${m.escalations.requestsEscalated} requests moved at least once.` },
              { label: "Re-routed (approver away)", value: m.escalations.reroutes, hint: "Sent to a backup because the owner was on leave." },
            ].sort((a, b) => b.value - a.value)}
          />
          <div className="mt-4 border-t border-slate-900/5 pt-3">
            <p className="mb-2 text-sm font-semibold text-slate-900">Average time to finish</p>
            <BarList
              title="Average time to finish (hours)"
              color={SERIES.blue}
              unit=" h"
              rows={[
                { label: "No person", value: hours(m.avgCompletionMs.auto), hint: `over ${req(m.completedCount.auto)}` },
                { label: "With a person", value: hours(m.avgCompletionMs.manual), hint: `over ${req(m.completedCount.manual)}` },
              ]}
            />
          </div>
        </Card>
      </div>
      </More>
    </>
  );
}

/** Rules that read the same to people (e.g. joiner and mover "Salary within band") share one bar. */
function byLabel(rows: Array<{ label: string; value: number }>): Array<{ label: string; value: number }> {
  const sum = new Map<string, number>();
  for (const r of rows) sum.set(r.label, (sum.get(r.label) ?? 0) + r.value);
  return [...sum].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}
