"use client";
// The official lifecycle on screen: status stepper, steps with owner + due date, "Next task", the approve /
// reject / record controls, and the per-request activity log.
import Link from "@/components/AppLink";
import { useState, type FormEvent } from "react";
import {
  STATUS_NAMES,
  decideException,
  nextTask,
  recordLeave,
  requestSteps,
  type Actor,
  type AppState,
  type AuditEntry,
  type HRRequest,
  type RequestStatus,
  type StepView,
} from "@/lib/engine";
import { dateTime, requestSummary } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, nowISO } from "@/lib/store/store";
import { decisionSchema, validate } from "@/lib/validation";
import { toast } from "./Toaster";
import { Badge, Button, Card, FieldError, StatusBadge, cx, fieldA11y, inputClass, invalidClass } from "./ui";
import { usePathname } from "next/navigation";
import { actorForViewer, portalOf } from "@/lib/portals";

/** Submitted → Pending Approval → Approved / Rejected → Completed, with the current one highlighted. */
export function StatusStepper({ request: r }: { request: HRRequest }) {
  const reached = new Set<RequestStatus>(r.timeline.flatMap((t) => (t.status ? [t.status] : [])));
  reached.add(r.status);
  const rejected = r.status === "rejected";
  const columns: Array<{ key: string; items: RequestStatus[] }> = [
    { key: "s", items: ["submitted"] },
    { key: "p", items: ["pending_approval"] },
    { key: "d", items: rejected ? ["rejected"] : ["approved"] },
    { key: "c", items: ["completed"] },
  ];
  return (
    <ol aria-label="Status" className="flex flex-wrap items-center gap-x-1 gap-y-2">
      {columns.map((col, i) => {
        const status = col.items[0];
        const current = r.status === status;
        const done = reached.has(status) && !current;
        const skipped = !reached.has(status) && (status === "pending_approval" ? r.status !== "submitted" : false);
        const unreachable = rejected && status === "completed";
        return (
          <li key={col.key} className="flex items-center gap-1">
            {i > 0 && <span aria-hidden className="px-0.5 text-slate-300">→</span>}
            <span
              aria-current={current ? "step" : undefined}
              className={cx(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium",
                current && status === "rejected" && "bg-rose-600 text-white",
                current && status === "completed" && "bg-emerald-600 text-white",
                current && status !== "rejected" && status !== "completed" && "bg-indigo-600 text-white",
                done && "bg-indigo-50 text-indigo-700",
                !current && !done && "bg-slate-100 text-slate-400",
                (skipped || unreachable) && "line-through decoration-slate-300",
              )}
            >
              {done && <span aria-hidden>✓</span>}
              {status === "approved" && !reached.has("approved") ? "Approved / Rejected" : STATUS_NAMES[status]}
              {skipped && <span className="sr-only"> (skipped)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** The highlighted "Next task: <owner>, due <date>" line. */
export function NextTaskBanner({ state, request: r }: { state: AppState; request: HRRequest }) {
  const t = nextTask(state, r, nowISO());
  if (!t) {
    const done = r.status === "completed" || r.status === "rejected";
    return (
      <div className={cx("mb-4 rounded-xl border p-4 text-sm", r.status === "rejected" ? "border-rose-200 bg-rose-50 text-rose-900" : "border-emerald-200 bg-emerald-50 text-emerald-900")}>
        <p className="font-semibold">{done ? `No next task — this request is ${STATUS_NAMES[r.status]}.` : "The system is working on it."}</p>
        {r.status === "rejected" && r.hrDecision?.comment && <p className="mt-1">Reason: &ldquo;{r.hrDecision.comment}&rdquo; — {r.hrDecision.by}</p>}
        {r.status === "rejected" && !r.hrDecision && <p className="mt-1">{r.timeline.at(-1)?.note}</p>}
      </div>
    );
  }
  return (
    <div data-testid="next-task" className={cx("mb-4 rounded-xl border-2 p-4", t.overdue ? "border-rose-300 bg-rose-50" : "border-indigo-300 bg-indigo-50")}>
      <p className={cx("text-base font-semibold", t.overdue ? "text-rose-900" : "text-indigo-950")}>
        Next task: {t.owner}, due {t.dueAt ? dateTime(t.dueAt) : "—"}
        {t.overdue && <Badge tone="red" className="ml-2 align-middle">Overdue · reminders sent{r.reminders ? ` (${r.reminders})` : ""}</Badge>}
      </p>
      <p className="mt-0.5 text-sm text-slate-700">
        {t.step} · {t.ownerRole}
      </p>
    </div>
  );
}

const STEP_DOT: Record<StepView["state"], string> = {
  done: "bg-indigo-600 text-white",
  current: "bg-white text-indigo-700 ring-2 ring-indigo-600",
  upcoming: "bg-white text-slate-400 ring-1 ring-slate-300",
  skipped: "bg-slate-100 text-slate-400",
};

/** Every step with its owner and due date; the current one is highlighted. */
export function StepsCard({ state, request: r }: { state: AppState; request: HRRequest }) {
  const steps = requestSteps(state, r, nowISO());
  return (
    <Card title="Workflow steps">
      <ol className="space-y-3">
        {steps.map((s, i) => (
          <li
            key={s.key}
            data-step={s.key}
            data-state={s.state}
            className={cx("flex gap-3 rounded-lg p-2", s.state === "current" && (s.overdue ? "bg-rose-50 ring-1 ring-rose-200" : "bg-indigo-50 ring-1 ring-indigo-200"))}
          >
            <span className={cx("grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold", STEP_DOT[s.state])}>{s.state === "done" ? "✓" : i + 1}</span>
            <div className="min-w-0 flex-1">
              <p className={cx("text-sm font-medium", s.state === "skipped" || s.state === "upcoming" ? "text-slate-500" : "text-slate-900")}>
                {s.name}
                {s.state === "current" && <Badge tone={s.overdue ? "red" : "blue"} className="ml-2">{s.overdue ? "Overdue" : "Now"}</Badge>}
                {s.state === "skipped" && <Badge className="ml-2">Skipped</Badge>}
              </p>
              <dl className="mt-0.5 flex flex-wrap gap-x-4 text-xs text-slate-600">
                <div>
                  <dt className="inline text-slate-400">Owner: </dt>
                  <dd className="inline">
                    {s.owner}
                    {s.ownerRole !== "automatic" && s.owner !== s.ownerRole && <> ({s.ownerRole})</>}
                  </dd>
                </div>
                <div>
                  <dt className="inline text-slate-400">{s.state === "done" ? "Done: " : "Due: "}</dt>
                  <dd className="inline tabular-nums">
                    {s.state === "done" && s.doneAt
                      ? dateTime(s.doneAt)
                      : s.dueAt
                        ? dateTime(s.dueAt)
                        : s.slaHours
                          ? `within ${s.slaHours} h of reaching it`
                          : s.ownerRole === "automatic"
                            ? "immediately"
                            : "—"}
                  </dd>
                </div>
              </dl>
              {s.note && <p className="mt-0.5 text-xs text-slate-500">{s.note}</p>}
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

/** Can this person act on the request's current step? The owner can; HR can act on anyone's behalf. */
export function canAct(actor: Actor, r: HRRequest): boolean {
  if (r.employeeId === actor.id) return false;
  return actor.type === "hr" || r.assignee?.id === actor.id;
}

/** Approve / Reject (comment required to reject), or "Finish" (record the leave) for HR. */
export function DecisionPanel({ request: r, compact = false, onDone }: { request: HRRequest; compact?: boolean; onDone?: (status: RequestStatus) => void }) {
  const { actor, ctx } = useCurrent();
  const [rejecting, setRejecting] = useState(false);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string>();
  const fieldId = `decision-${r.id}`;
  if (!canAct(actor, r)) return null;
  const onBehalf = r.assignee && r.assignee.id !== actor.id ? ` on behalf of ${r.assignee.name}` : "";

  if (r.status === "approved" && r.stage === "record") {
    const record = () => {
      try {
        const s = dispatch((st) => recordLeave(st, { requestId: r.id }, ctx()));
        const after = s.requests.find((x) => x.id === r.id)!;
        toast(
          after.status === "completed"
            ? { tone: "success", title: `${r.id} completed`, body: "Leave balance updated; employee and manager notified." }
            : { tone: "warning", title: "A system call failed", body: "It stays Approved; try recording it again." },
        );
        onDone?.(after.status);
      } catch (e) {
        toast({ tone: "error", title: "Could not record it", body: (e as Error).message });
      }
    };
    return (
      <div className={cx(!compact && "rounded-xl border border-indigo-200 bg-white p-4")}>
        {!compact && <p className="mb-2 text-sm text-slate-700">Your task: record the approved leave — this updates the balance and notifies the employee and manager.</p>}
        <Button onClick={record}>Finish</Button>
      </div>
    );
  }
  if (r.status !== "pending_approval") return null;

  const decide = (decision: "approve" | "reject") => (e?: FormEvent) => {
    e?.preventDefault();
    const v = validate(decisionSchema, { decision, comment });
    if (!v.ok) {
      setError(v.errors.comment);
      document.getElementById(fieldId)?.focus();
      return;
    }
    try {
      dispatch((s) => decideException(s, { requestId: r.id, decision, comment: v.data.comment }, ctx()));
      toast({ tone: decision === "approve" ? "success" : "info", title: `${r.id} ${decision === "approve" ? "approved" : "rejected"}`, body: decision === "approve" && r.type === "leave" ? "HR now records it." : undefined });
      onDone?.(decision === "approve" ? "approved" : "rejected");
    } catch (err) {
      toast({ tone: "error", title: "Could not save the decision", body: (err as Error).message });
    }
  };

  return (
    <div className={cx(!compact && "rounded-xl border border-indigo-200 bg-white p-4")}>
      {!compact && (
        <p className="mb-2 text-sm text-slate-700">
          Your decision{onBehalf}. {r.exceptionReasons.length > 0 && <>Why it needs you: {r.exceptionReasons.join(" ")}</>}
        </p>
      )}
      {rejecting ? (
        <form onSubmit={decide("reject")} noValidate className="space-y-2">
          <label htmlFor={fieldId} className="block text-sm font-medium text-slate-800">
            Why are you rejecting it? <span className="text-rose-700">(required)</span>
          </label>
          <textarea
            id={fieldId}
            rows={2}
            autoFocus
            className={cx(inputClass, error && invalidClass)}
            {...fieldA11y(fieldId, error)}
            value={comment}
            onChange={(e) => {
              setComment(e.target.value);
              setError(undefined);
            }}
            placeholder="e.g. Release week — please pick other dates"
          />
          {error && <FieldError id={`${fieldId}-error`}>{error}</FieldError>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="dangerSolid">Reject with comment</Button>
            <Button variant="ghost" onClick={() => { setRejecting(false); setError(undefined); }}>Cancel</Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => decide("approve")()}>Approve</Button>
          <Button variant="danger" onClick={() => setRejecting(true)}>Reject…</Button>
        </div>
      )}
    </div>
  );
}

/** Who did what, with the status change, time and comment. */
export function ActivityLog({ state, entries, showRequest = false }: { state: AppState; entries: AuditEntry[]; showRequest?: boolean }) {
  const portal = portalOf(usePathname() ?? "");
  const who = (e: AuditEntry) => actorForViewer(e.actor, portal);
  if (!entries.length) return <p className="text-sm text-slate-500">No activity yet.</p>;
  return (
    <>
      {/* Phones: one stacked card per entry */}
      <ul className="divide-y divide-slate-100 sm:hidden">
        {entries.map((a) => (
          <li key={a.id} className="py-2.5 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="font-medium text-slate-900">{a.action}</span>
              <span className="text-xs tabular-nums text-slate-500">{dateTime(a.at)}</span>
            </div>
            <p className="text-xs text-slate-600">
              {who(a).name} ({who(a).type})
              {showRequest && a.requestId && (
                <>
                  {" · "}
                  <Link className="text-indigo-700 underline" href={`/requests?id=${a.requestId}`}>{a.requestId}</Link>
                </>
              )}
            </p>
            {a.toStatus && (
              <p className="mt-1 flex flex-wrap items-center gap-1">
                {a.fromStatus ? <StatusBadge status={a.fromStatus} /> : <span className="text-xs text-slate-400">new</span>}
                <span className="text-slate-400">→</span>
                <StatusBadge status={a.toStatus} />
              </p>
            )}
            {a.comment && <p className="mt-1 italic text-slate-800">&ldquo;{a.comment}&rdquo;</p>}
            <p className="text-xs text-slate-500">{a.detail}</p>
          </li>
        ))}
      </ul>
    <div className="hidden overflow-x-auto sm:block">
      <table className="w-full min-w-[36rem] text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-2 font-medium sm:pl-0">Time</th>
            {showRequest && <th className="px-2 py-2 font-medium">Request</th>}
            <th className="px-2 py-2 font-medium">Who</th>
            <th className="px-2 py-2 font-medium">Action</th>
            <th className="px-2 py-2 font-medium">Status</th>
            <th className="px-4 py-2 font-medium sm:pr-0">Comment / detail</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {entries.map((a) => {
            const req = showRequest && a.requestId ? state.requests.find((x) => x.id === a.requestId) : undefined;
            return (
              <tr key={a.id} className="align-top">
                <td className="whitespace-nowrap px-4 py-2 text-xs tabular-nums text-slate-500 sm:pl-0">{dateTime(a.at)}</td>
                {showRequest && (
                  <td className="whitespace-nowrap px-2 py-2">
                    {a.requestId ? (
                      <Link className="text-indigo-700 underline" href={`/requests?id=${a.requestId}`} title={req ? requestSummary(state, req) : undefined}>
                        {a.requestId}
                      </Link>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                )}
                <td className="whitespace-nowrap px-2 py-2 text-slate-800">
                  {who(a).name}
                  <span className="block text-xs text-slate-500">{who(a).type}</span>
                </td>
                <td className="px-2 py-2 text-slate-800">{a.action}</td>
                <td className="whitespace-nowrap px-2 py-2">
                  {a.toStatus ? (
                    <span className="inline-flex items-center gap-1">
                      {a.fromStatus ? <StatusBadge status={a.fromStatus} /> : <span className="text-xs text-slate-400">new</span>}
                      <span aria-label="to" className="text-slate-400">→</span>
                      <StatusBadge status={a.toStatus} />
                    </span>
                  ) : (
                    <span className="text-slate-300">—</span>
                  )}
                </td>
                <td className="px-4 py-2 text-slate-600 sm:pr-0">
                  {a.comment && <span className="block italic text-slate-800">&ldquo;{a.comment}&rdquo;</span>}
                  <span className="text-xs">{a.detail}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    </>
  );
}
