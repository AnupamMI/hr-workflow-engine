"use client";
import Link from "next/link";
import { useState } from "react";
import { addDays, availableBalances, completeTask, dateOf, queueFor, requestsFor, tasksFor, teamCalendar, type LeaveType } from "@/lib/engine";
import { DOCUMENT_LABELS, LEAVE_TYPE_LABELS, dateRange, dateTime, shortDate } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, nowISO } from "@/lib/store/store";
import { AssignedList } from "../AssignedList";
import { RequestList } from "../RequestList";
import { SERIES, ThinSplit } from "../charts";
import { DocumentDialog } from "../documents/Letter";
import { WhyButton } from "../WhyTrace";
import { balanceTrace } from "@/lib/why/trace";
import { HoverPop, PopRow } from "../motion";
import { toast } from "../Toaster";
import { Badge, Button, ButtonLink, Card, EmptyState, PageHeader } from "../ui";
import { AcknowledgeCard } from "../compliance/CompliancePage";

export function EmployeeDashboard() {
  const { state, me, ctx } = useCurrent();
  const today = dateOf(nowISO());
  const balances = state.balances[me.id] ?? { annual: 0, sick: 0, casual: 0 };
  const available = availableBalances(state, me.id);
  const manager = me.managerId ? state.employees.find((e) => e.id === me.managerId) : undefined;
  const dept = state.departments.find((d) => d.id === me.departmentId);
  const company = state.companies.find((c) => c.id === me.companyId);
  const requests = requestsFor(state, me.id).filter((r) => !(r.type === "query" && r.status === "completed" && state.requests.some((c) => c.sourceRequestId === r.id)));
  const tasks = tasksFor(state, me.id);
  const openTasks = tasks.filter((t) => t.status === "open");
  const teamOff = teamCalendar(state, me.id, today, addDays(today, 30));
  const holidays = state.holidays.filter((h) => h.date >= today).slice(0, 4);
  const docs = state.documents.filter((d) => d.employeeId === me.id);
  const [openDoc, setOpenDoc] = useState<string | null>(null);
  // Managers become handlers when HR is away or the SLA runs out.
  const waitingForMe = queueFor(state, me.id);

  const markDone = (taskId: string, title: string) => {
    dispatch((s) => completeTask(s, taskId, ctx()));
    toast({ tone: "success", title: "Task done", body: title });
  };

  return (
    <>
      <PageHeader
        title={`Hi, ${me.name.split(" ")[0]}`}
        subtitle={
          <>
            {me.title} · {dept?.name}, {company?.name}
            {manager && <> · Reports to {manager.name}</>}
            {me.status === "notice" && me.lastDay && <> · <Badge tone="amber">Last day {shortDate(me.lastDay)}</Badge></>}
          </>
        }
        actions={
          <>
            <ButtonLink href="/employee/leave">Apply leave</ButtonLink>
            <ButtonLink href="/employee/document" variant="secondary">Get a document</ButtonLink>
            <ButtonLink href="/employee/ask" variant="secondary">Ask HR</ButtonLink>
          </>
        }
      />

      <AcknowledgeCard />

      {waitingForMe.length > 0 && (
        <Card title={`Waiting for you · ${waitingForMe.length}`} className="mb-6 ring-2 ring-amber-200">
          <p className="mb-2 text-sm text-slate-600">You own the current step of these. Open one to approve or reject it.</p>
          <AssignedList state={state} requests={waitingForMe} empty="" />
        </Card>
      )}

      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500" data-testid="why-balances">
        Why these numbers?
        {(Object.keys(LEAVE_TYPE_LABELS) as LeaveType[]).map((t) => (
          <WhyButton key={t} label={LEAVE_TYPE_LABELS[t]} trace={() => balanceTrace(state, me.id, t)} testId={`why-balance-${t}`} />
        ))}
      </div>
      <div className="mb-6 grid grid-cols-3 gap-3 sm:gap-4">
        {(Object.keys(LEAVE_TYPE_LABELS) as LeaveType[]).map((t) => {
          const pending = balances[t] - available[t];
          const limit = Math.max(state.policy.annualEntitlement[t], balances[t]);
          const used = Math.max(0, limit - balances[t]);
          return (
            <HoverPop
              key={t}
              label={`${LEAVE_TYPE_LABELS[t]} leave`}
              content={
                <>
                  <p className="mb-1 font-semibold text-slate-900">{LEAVE_TYPE_LABELS[t]} leave</p>
                  <PopRow k="Available">{available[t]} days</PopRow>
                  <PopRow k="Pending">{pending} days</PopRow>
                  <PopRow k="Used this year">{used} days</PopRow>
                  <PopRow k="Policy limit">{state.policy.annualEntitlement[t]} days / year</PopRow>
                </>
              }
              className="glass-card lift p-3 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:p-4"
            >
              <p className="text-xs font-medium text-slate-500 sm:text-sm">{LEAVE_TYPE_LABELS[t]} leave</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900 sm:text-3xl">
                {available[t]}
                <span className="ml-1 text-sm font-normal text-slate-400">/ {limit}</span>
              </p>
              <ThinSplit
                label={`${LEAVE_TYPE_LABELS[t]} leave`}
                parts={[
                  { label: "Available", value: available[t], color: SERIES.blue },
                  { label: "Pending", value: pending, color: SERIES.yellow },
                  { label: "Used", value: used, color: SERIES.gray },
                ]}
              />
              <p className="mt-1.5 text-xs text-slate-500">
                days left{pending > 0 && <> · {pending} pending</>}
              </p>
            </HoverPop>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="My requests" action={<span className="text-xs text-slate-500">{requests.length} total</span>}>
            <RequestList state={state} requests={requests.slice(0, 10)} empty="Nothing yet. Apply for leave or request a document to see the engine at work." />
          </Card>

          <Card title={`My tasks${openTasks.length ? ` (${openTasks.length} open)` : ""}`}>
            {tasks.length === 0 ? (
              <EmptyState>No tasks. Workflows add tasks here, like courses to complete or a laptop to return.</EmptyState>
            ) : (
              <ul className="divide-y divide-slate-100">
                {tasks.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div>
                      <p className={t.status === "done" ? "text-sm text-slate-400 line-through" : "text-sm text-slate-800"}>{t.title}</p>
                      <p className="text-xs text-slate-500">
                        {t.status === "done" ? `Done ${dateTime(t.doneAt!)}` : t.dueDate ? `Due ${shortDate(t.dueDate)}` : "Due: Not specified"} · from {t.requestId || "an agent"}
                      </p>
                    </div>
                    {t.status === "open" && (
                      <Button size="sm" variant="secondary" onClick={() => markDone(t.id, t.title)}>
                        Mark done
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Team leave · next 30 days">
            {teamOff.length === 0 ? (
              <p className="text-sm text-slate-500">Nobody in {dept?.name} is off.</p>
            ) : (
              <ul className="space-y-2">
                {teamOff.map((l) => (
                  <li key={l.requestId} className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-slate-800">{l.employee.name}</span>
                    <span className="text-xs text-slate-500">
                      {dateRange(l.startDate, l.endDate)}
                      {l.status === "pending" && " · pending"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Upcoming holidays">
            <ul className="space-y-2">
              {holidays.map((h) => (
                <li key={h.date} className="flex justify-between gap-2 text-sm">
                  <span className="text-slate-800">{h.name}</span>
                  <span className="text-xs text-slate-500">{shortDate(h.date)}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card title="My documents" action={<Link href="/employee/document" className="text-xs font-medium text-indigo-700 hover:underline">Get one</Link>}>
            {docs.length === 0 ? (
              <p className="text-sm text-slate-500">No documents issued yet.</p>
            ) : (
              <ul className="-mx-2 space-y-1" data-testid="my-documents">
                {docs
                  .slice()
                  .reverse()
                  .map((d) => (
                    <li key={d.id}>
                      <button
                        type="button"
                        onClick={() => setOpenDoc(d.id)}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-600"
                      >
                        <span aria-hidden>📄</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-slate-800">{d.title || DOCUMENT_LABELS[d.documentType]}</span>
                          <span className="block font-mono text-[11px] text-slate-500">{d.refNo}</span>
                        </span>
                        <span className="text-xs text-slate-500">{shortDate(d.issuedAt.slice(0, 10))}</span>
                      </button>
                    </li>
                  ))}
              </ul>
            )}
          </Card>
          <DocumentDialog state={state} doc={docs.find((d) => d.id === openDoc) ?? null} onClose={() => setOpenDoc(null)} />
        </div>
      </div>
    </>
  );
}
