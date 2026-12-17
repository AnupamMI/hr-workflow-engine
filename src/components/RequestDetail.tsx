"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { APPROVER_ROLE_LABELS, SYSTEM_LABELS, awaitingPerson, diffMs, formatDuration, type AppState, type HRRequest } from "@/lib/engine";
import { TYPE_LABELS, dateTime, requestSummary } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { nowISO } from "@/lib/store/store";
import { RuleResults } from "./RuleResults";
import { Timeline } from "./Timeline";
import { Badge, Card, EmptyState, PageHeader, SimulatedTag, StatusBadge, cx } from "./ui";

export function RequestDetail() {
  const id = useSearchParams().get("id");
  const { state, session } = useCurrent();
  const r = state.requests.find((x) => x.id === id);

  if (!r) {
    return (
      <>
        <PageHeader title="Request not found" />
        <EmptyState>
          No request {id ? <code>{id}</code> : ""} in this browser. Demo data may have been reset. <Link className="text-indigo-700 underline" href="/">Go home</Link>
        </EmptyState>
      </>
    );
  }

  const who = state.employees.find((e) => e.id === r.employeeId);
  const calls = state.integrations.filter((i) => i.requestId === r.id);
  const source = r.sourceRequestId ? state.requests.find((x) => x.id === r.sourceRequestId) : undefined;
  const routed = state.requests.find((x) => x.sourceRequestId === r.id);
  const isOwn = session.role === "employee" && r.employeeId === session.employeeId;

  return (
    <>
      <PageHeader
        title={`${TYPE_LABELS[r.type]} request ${r.id}`}
        subtitle={
          <>
            {requestSummary(state, r)} · {who?.name ?? (r.payload.kind === "joiner" ? r.payload.name : r.employeeId)} · submitted {dateTime(r.submittedAt)}
          </>
        }
        actions={
          <>
            {r.priority === "urgent" && <Badge tone="red">Urgent</Badge>}
            <Badge tone={r.riskTier === "high" ? "red" : r.riskTier === "medium" ? "amber" : "neutral"}>{r.riskTier} risk</Badge>
            <StatusBadge status={r.status} humanTouched={r.humanTouched} />
          </>
        }
      />

      {!isOwn && session.role === "employee" && (
        <p className="mb-4 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-600">You are viewing another person&apos;s request (demo mode shows everything).</p>
      )}

      {r.status === "pending_hr" && <WithHR request={r} />}
      {r.provisional && <ProvisionalBanner request={r} />}
      {r.precedent && <PrecedentCard state={state} request={r} />}

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Status timeline">
            <Timeline request={r} />
            {r.completedAt && (
              <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
                Total time: <span className="font-medium text-slate-700">{formatDuration(diffMs(r.submittedAt, r.completedAt))}</span>
                {r.humanTouched ? " · needed a human decision" : " · no human action"}
              </p>
            )}
          </Card>
          {(awaitingPerson(r) || r.escalations.length > 0) && <HandlerCard request={r} />}
          {(source || routed) && (
            <Card title="Linked request">
              {source && (
                <p className="text-sm text-slate-700">
                  Created by AI assist from <Link className="text-indigo-700 underline" href={`/requests?id=${source.id}`}>{source.id}</Link>: {requestSummary(state, source)}
                </p>
              )}
              {routed && (
                <p className="text-sm text-slate-700">
                  AI assist routed this to <Link className="text-indigo-700 underline" href={`/requests?id=${routed.id}`}>{routed.id}</Link> ({TYPE_LABELS[routed.type]}).
                </p>
              )}
            </Card>
          )}
        </div>

        <div className="space-y-4 lg:col-span-3">
          {r.ruleCheck && (
            <Card title="Rules checked">
              <RuleResults check={r.ruleCheck} />
            </Card>
          )}
          {r.hrDecision && (
            <Card title="HR decision">
              <p className="text-sm text-slate-700">
                <Badge tone={r.hrDecision.decision === "approve" ? "green" : "red"}>{r.hrDecision.decision === "approve" ? "Approved" : "Declined"}</Badge>{" "}
                by {r.hrDecision.by} · {dateTime(r.hrDecision.at)}
              </p>
              {r.hrDecision.comment && <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-sm italic text-slate-700">&ldquo;{r.hrDecision.comment}&rdquo;</p>}
            </Card>
          )}
          <Card title={<span className="flex items-center gap-2">Actions across systems <SimulatedTag /></span>}>
            {calls.length === 0 ? (
              <EmptyState>{r.status === "pending_hr" ? "Actions run once HR decides." : "No system calls for this request."}</EmptyState>
            ) : (
              <ul className="divide-y divide-slate-100">
                {calls.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5">
                    <Badge tone={c.status === "success" ? "green" : c.status === "failed" ? "red" : "neutral"}>{c.status}</Badge>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900">
                        {SYSTEM_LABELS[c.system]} <code className="text-xs font-normal text-slate-400">{c.operation}</code>
                      </p>
                      <p className="text-sm text-slate-600">{c.detail}</p>
                    </div>
                    <span className="text-xs tabular-nums text-slate-500">{c.durationMs} ms</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

function WithHR({ request }: { request: HRRequest }) {
  return (
    <div className={cx("mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4")}>
      <p className="text-sm font-semibold text-amber-900">Waiting for HR — the rules could not decide this one</p>
      <ul className="mt-1 list-disc pl-5 text-sm text-amber-900">
        {request.exceptionReasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </div>
  );
}

/** "in 3 h 20 m" / "overdue by 1 h" against the demo clock. */
function slaLabel(dueAt: string): string {
  const ms = diffMs(nowISO(), dueAt);
  return ms >= 0 ? `due in ${formatDuration(ms)}` : `overdue by ${formatDuration(-ms)}`;
}

function HandlerCard({ request: r }: { request: HRRequest }) {
  const open = awaitingPerson(r);
  return (
    <Card title="Who is handling it">
      {r.assignee && open && (
        <p className="text-sm text-slate-800">
          <span className="font-medium">{r.assignee.name}</span> ({APPROVER_ROLE_LABELS[r.assignee.role]})
          {r.slaDueAt && (
            <span className={cx("ml-2 text-xs", diffMs(nowISO(), r.slaDueAt) < 0 ? "text-rose-700" : "text-slate-500")}>· {slaLabel(r.slaDueAt)}</span>
          )}
          {r.slaBreachedAt && <Badge tone="red" className="ml-2">Overdue — top of the chain</Badge>}
        </p>
      )}
      {r.escalations.length > 0 && (
        <ul className="mt-3 space-y-2 border-t border-slate-100 pt-3">
          {r.escalations.map((e, i) => (
            <li key={i} className="text-sm">
              <Badge tone={e.reason === "sla_breach" ? "amber" : "blue"}>{e.reason === "sla_breach" ? "SLA missed" : "Approver away"}</Badge>{" "}
              <span className="text-slate-700">{e.note}</span> <span className="text-xs text-slate-500">{dateTime(e.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function ProvisionalBanner({ request: r }: { request: HRRequest }) {
  const p = r.provisional!;
  const tone =
    p.status === "pending" ? "border-sky-200 bg-sky-50 text-sky-900" : p.status === "confirmed" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-900";
  return (
    <div className={cx("mb-4 rounded-xl border p-4 text-sm", tone)}>
      <p className="font-semibold">
        {p.status === "pending" && "Approved provisionally — urgent leave, HR will review it"}
        {p.status === "confirmed" && `Provisional approval confirmed by ${p.reviewedBy}`}
        {p.status === "reversed" && `Provisional approval reversed by ${p.reviewedBy}; leave days were given back`}
      </p>
      <p className="mt-1">Why it needed a review: {r.exceptionReasons.join(" ")}</p>
      {p.comment && <p className="mt-1 italic">&ldquo;{p.comment}&rdquo;</p>}
    </div>
  );
}

function PrecedentCard({ state, request: r }: { state: AppState; request: HRRequest }) {
  const p = r.precedent!;
  return (
    <div className="mb-4 rounded-xl border border-violet-200 bg-violet-50 p-4 text-sm text-violet-950">
      <p className="font-semibold">Approved by precedent</p>
      <p className="mt-1">
        It would normally go to HR ({r.exceptionReasons.join(" ")}), but HR approved {p.approved} of {p.total} similar cases in the same team. Matched cases:
      </p>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {p.requestIds.map((id) => {
          const m = state.requests.find((x) => x.id === id);
          return (
            <li key={id}>
              <Link href={`/requests?id=${id}`} className="inline-flex rounded-md bg-white px-2 py-1 text-xs ring-1 ring-violet-200 hover:bg-violet-100">
                {id}
                {m?.hrDecision && <span className={m.hrDecision.decision === "approve" ? "ml-1 text-emerald-700" : "ml-1 text-rose-700"}>{m.hrDecision.decision === "approve" ? "✓" : "✕"}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
