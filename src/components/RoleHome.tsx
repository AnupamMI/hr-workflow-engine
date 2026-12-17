"use client";
import { computeMetrics, exceptionQueue, formatDuration, queueFor } from "@/lib/engine";
import { useCurrent } from "@/lib/store/hooks";
import { EmployeeDashboard } from "./employee/Dashboard";
import { RequestList } from "./RequestList";
import { AssignedList } from "./AssignedList";
import { Card, PageHeader } from "./ui";

export function RoleHome() {
  const { session } = useCurrent();
  if (session.role === "hr") return <HRHome />;
  if (session.role === "admin") return <AdminHome />;
  return <EmployeeDashboard />;
}

function HRHome() {
  const { state, actor } = useCurrent();
  const queue = exceptionQueue(state);
  const mine = queueFor(state, actor.id);
  return (
    <>
      <PageHeader title="Exception queue" subtitle="Only the cases the rules could not decide. Everything else ran on its own." />
      <Card title={`Assigned to you (${actor.name}) · ${mine.length}`} className="mb-4">
        <AssignedList state={state} requests={mine} empty="Nothing assigned to you right now." />
      </Card>
      <Card title={`Everything waiting · ${queue.length}`}>
        <RequestList state={state} requests={queue} showEmployee empty="Queue is empty — every request was handled by the rules." />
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
    { label: "Avg time · with HR", value: formatDuration(m.avgCompletionMs.manual), detail: `over ${req(m.completedCount.manual)}` },
    { label: "Escalations (SLA missed)", value: String(m.escalations.slaBreaches), detail: `${m.escalations.requestsEscalated} of ${req(m.total)} moved at least once` },
    { label: "Re-routed (approver away)", value: String(m.escalations.reroutes), detail: `${m.escalations.overdueNow} still overdue now` },
    { label: "Approved by precedent", value: String(m.precedent.approved), detail: `of ${req(m.exceptions.count + m.precedent.approved)} that broke a rule` },
    { label: "Provisional approvals", value: String(m.provisional.total), detail: `${m.provisional.pendingReview} of ${m.provisional.total} still to review` },
  ];
  return (
    <>
      <PageHeader title="Overview" subtitle={`${m.total} requests so far · ${m.pendingHR} waiting for HR`} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-500">{t.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{t.value}</p>
            <p className="mt-1 text-xs tabular-nums text-slate-500">{t.detail}</p>
          </div>
        ))}
      </div>
    </>
  );
}
