"use client";
import { computeMetrics, exceptionQueue, formatDuration } from "@/lib/engine";
import { useCurrent } from "@/lib/store/hooks";
import { EmployeeDashboard } from "./employee/Dashboard";
import { RequestList } from "./RequestList";
import { Card, PageHeader } from "./ui";

export function RoleHome() {
  const { session } = useCurrent();
  if (session.role === "hr") return <HRHome />;
  if (session.role === "admin") return <AdminHome />;
  return <EmployeeDashboard />;
}

function HRHome() {
  const { state } = useCurrent();
  const queue = exceptionQueue(state);
  return (
    <>
      <PageHeader title="Exception queue" subtitle="Only the cases the rules could not decide. Everything else ran on its own." />
      <Card title={`${queue.length} waiting`}>
        <RequestList state={state} requests={queue} showEmployee empty="Queue is empty — every request was handled by the rules." />
      </Card>
    </>
  );
}

function AdminHome() {
  const { state } = useCurrent();
  const m = computeMetrics(state);
  const tiles = [
    { label: "No-touch rate", value: `${Math.round(m.noTouchRate * 100)}%` },
    { label: "Exception rate", value: `${Math.round(m.exceptionRate * 100)}%` },
    { label: "Avg time · auto", value: formatDuration(m.avgCompletionMs.auto) },
    { label: "Avg time · with HR", value: formatDuration(m.avgCompletionMs.manual) },
    { label: "Escalations (SLA missed)", value: String(m.escalations.slaBreaches) },
    { label: "Re-routed (approver away)", value: String(m.escalations.reroutes) },
    { label: "Approved by precedent", value: String(m.precedent.approved) },
    { label: "Provisional approvals", value: `${m.provisional.total} (${m.provisional.pendingReview} to review)` },
  ];
  return (
    <>
      <PageHeader title="Overview" subtitle={`${m.total} requests so far · ${m.pendingHR} waiting for HR`} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-500">{t.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{t.value}</p>
          </div>
        ))}
      </div>
    </>
  );
}
