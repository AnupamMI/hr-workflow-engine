"use client";
import Link from "next/link";
import { awaitingPerson, computeMetrics, formatDuration, nextTask, queueFor, type AppState, type HRRequest } from "@/lib/engine";
import { TYPE_LABELS, dateTime, requestSummary } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { nowISO } from "@/lib/store/store";
import { EmployeeDashboard } from "./employee/Dashboard";
import { RequestList } from "./RequestList";
import { SlaSettings } from "./admin/SlaSettings";
import { DecisionPanel } from "./workflow";
import { Badge, Card, EmptyState, PageHeader, StatusBadge, cx } from "./ui";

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
        {r.priority === "urgent" && <Badge tone="red">Urgent</Badge>}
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
      <div className="mt-2">
        <DecisionPanel request={r} compact />
      </div>
    </li>
  );
}

function TaskList({ state, requests, empty }: { state: AppState; requests: HRRequest[]; empty: string }) {
  if (!requests.length) return <EmptyState>{empty}</EmptyState>;
  return (
    <ul className="divide-y divide-slate-100">
      {requests.map((r) => (
        <TaskItem key={r.id} state={state} request={r} />
      ))}
    </ul>
  );
}

function ManagerHome() {
  const { state, actor } = useCurrent();
  const mine = queueFor(state, actor.id);
  const reports = new Set(state.employees.filter((e) => e.managerId === actor.id).map((e) => e.id));
  const team = state.requests.filter((r) => reports.has(r.employeeId)).slice().reverse().slice(0, 10);
  const decided = state.requests.filter((r) => r.hrDecision && r.hrDecision.by === actor.name).slice().reverse().slice(0, 10);
  return (
    <>
      <PageHeader title="My approvals" subtitle={`${actor.name} · leave from your team that the rules could not approve on their own. Rejecting needs a comment.`} />
      <Card title={`Waiting for you · ${mine.length}`} className="mb-4">
        <TaskList state={state} requests={mine} empty="Nothing waiting for you. Switch to Employee and use “Try: approval” to send one here." />
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Decided by you">
          <RequestList state={state} requests={decided} showEmployee empty="No decisions yet." />
        </Card>
        <Card title="Your team's recent requests">
          <RequestList state={state} requests={team} showEmployee empty="No requests from your team yet." />
        </Card>
      </div>
    </>
  );
}

function HRHome() {
  const { state, actor } = useCurrent();
  const mine = queueFor(state, actor.id);
  const waiting = state.requests.filter(awaitingPerson).sort((a, b) => (a.slaDueAt ?? "~").localeCompare(b.slaDueAt ?? "~"));
  const toRecord = mine.filter((r) => r.stage === "record").length;
  return (
    <>
      <PageHeader
        title="My tasks"
        subtitle={`${actor.name} · ${toRecord} approved leave to record (update balance + notify), ${mine.length - toRecord} approvals. HR can also act on anyone's behalf.`}
      />
      <Card title={`Assigned to you · ${mine.length}`} className="mb-4">
        <TaskList state={state} requests={mine} empty="Nothing assigned to you right now." />
      </Card>
      <Card title={`Everything waiting on a person · ${waiting.length}`}>
        <TaskList state={state} requests={waiting.filter((r) => r.assignee?.id !== actor.id)} empty="Nothing else is waiting." />
      </Card>
    </>
  );
}

function AdminHome() {
  const { state } = useCurrent();
  const m = computeMetrics(state);
  const req = (n: number) => `${n} request${n === 1 ? "" : "s"}`;
  const tiles = [
    { label: "No-touch rate", value: `${Math.round(m.noTouchRate * 100)}%`, detail: `${m.noTouch.count} of ${req(m.noTouch.of)} with no person` },
    { label: "Exception rate", value: `${Math.round(m.exceptionRate * 100)}%`, detail: `${m.exceptions.count} of ${req(m.exceptions.of)} needed a person` },
    { label: "Avg time · auto", value: formatDuration(m.avgCompletionMs.auto), detail: `over ${req(m.completedCount.auto)}` },
    { label: "Avg time · with a person", value: formatDuration(m.avgCompletionMs.manual), detail: `over ${req(m.completedCount.manual)}` },
    { label: "Escalations (SLA missed)", value: String(m.escalations.slaBreaches), detail: `${m.escalations.requestsEscalated} of ${req(m.total)} moved at least once` },
    { label: "Re-routed (approver away)", value: String(m.escalations.reroutes), detail: `${m.escalations.overdueNow} still overdue now` },
    { label: "Approved by precedent", value: String(m.precedent.approved), detail: `of ${req(m.exceptions.count + m.precedent.approved)} that broke a rule` },
    { label: "Provisional approvals", value: String(m.provisional.total), detail: `${m.provisional.pendingReview} of ${m.provisional.total} still to review` },
  ];
  return (
    <>
      <PageHeader title="Overview" subtitle={`${m.total} requests so far · ${m.pendingHR} Pending Approval · ${m.awaitingRecord} Approved, waiting for HR to record`} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-500">{t.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{t.value}</p>
            <p className="mt-1 text-xs tabular-nums text-slate-500">{t.detail}</p>
          </div>
        ))}
      </div>
      <SlaSettings />
    </>
  );
}
