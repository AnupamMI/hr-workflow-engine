"use client";
// HR / Admin: compliance calendar (filings, certificates, policy acknowledgements), today's agent check, audit pack.
import { useState } from "react";
import { COMPLIANCE_NOTE } from "@/data/compliance";
import { addDays, dateOf } from "@/lib/engine/dates";
import { auditPackHtml, buildAuditPack } from "@/lib/compliance/auditPack";
import { acknowledgePolicy, complianceCalendar, markComplianceDone, missingAcknowledgements, type ItemStatus } from "@/lib/compliance/calendar";
import { POLICY_FIELDS, activeVersion, getPath } from "@/lib/policy/versions";
import { shortDate } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, raiseAgentEvent } from "@/lib/store/store";
import { toast } from "../Toaster";
import { Badge, Button, Card, EmptyState, Field, PageHeader, SimulatedTag, inputClass } from "../ui";
import { SwitchPortal } from "@/components/portal/SwitchPortal";

const TONE: Record<ItemStatus, "red" | "amber" | "neutral" | "green"> = { overdue: "red", due_soon: "amber", upcoming: "neutral", done: "green" };
const LABEL: Record<ItemStatus, string> = { overdue: "overdue", due_soon: "due soon", upcoming: "upcoming", done: "done" };

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function CompliancePage() {
  const { state, session, ctx } = useCurrent();
  const now = ctx().now;
  const today = dateOf(now);
  const [from, setFrom] = useState(addDays(today, -30));
  const [to, setTo] = useState(today);
  const [showDone, setShowDone] = useState(false);
  if (session.role !== "hr" && session.role !== "admin")
    return (
      <EmptyState>
        Compliance is for HR and Admin.{" "}
        <SwitchPortal portal="hr" to="/compliance" />
      </EmptyState>
    );
  const items = complianceCalendar(state, now);
  const open = items.filter((i) => i.status !== "done");
  const done = items.filter((i) => i.status === "done");
  const name = (id: string) => state.employees.find((e) => e.id === id)?.name ?? id;
  const incident = `INC-COMP-${today}`;
  const ranToday = state.agentos.events.some((e) => e.incidentId === incident && e.type === "compliance.check");
  const pack = (() => {
    try {
      return buildAuditPack(state, from, to, now);
    } catch {
      return undefined;
    }
  })();
  const run = (fn: () => void, ok: string) => {
    try {
      fn();
      toast({ tone: "success", title: ok });
    } catch (e) {
      toast({ tone: "error", title: "Not saved", body: (e as Error).message });
    }
  };
  const count = (s: ItemStatus) => items.filter((i) => i.status === s).length;

  return (
    <>
      <PageHeader title="Compliance" subtitle="Filings, certificates and policy acknowledgements; an audit pack in one click" help={COMPLIANCE_NOTE} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card
          className="lg:col-span-2"
          title={
            <span className="flex flex-wrap items-center gap-2">
              Calendar <Badge tone="red">{count("overdue")} overdue</Badge> <Badge tone="amber">{count("due_soon")} due soon</Badge>
            </span>
          }
          action={
            <Button size="sm" variant="secondary" disabled={ranToday} onClick={() => run(() => raiseAgentEvent("compliance.check", {}, incident), "Agents checked the calendar")} data-testid="comp-check">
              {ranToday ? "Checked today" : "Run today's check"}
            </Button>
          }
        >
          <p className="mb-3 text-xs text-slate-500">
            The Policy agent reminds the owner 7 days before a due date and makes a task for them when it is overdue (Office feed shows each step). {COMPLIANCE_NOTE} <SimulatedTag>synthetic</SimulatedTag>
          </p>
          <ul className="divide-y divide-slate-100" data-testid="comp-calendar">
            {[...open, ...(showDone ? done : [])].map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="w-20 shrink-0 tabular-nums text-slate-600">{shortDate(i.due)}</span>
                <span className="min-w-0 flex-1">
                  <span className="text-slate-900">{i.title}</span>
                  {i.detail && <span className="text-slate-500"> · {i.detail}</span>}
                  <span className="block text-xs text-slate-500">
                    Owner: {name(i.owner)} · {i.why}
                  </span>
                </span>
                <Badge tone={TONE[i.status]}>{LABEL[i.status]}</Badge>
                {i.kind !== "acknowledgement" && i.status !== "done" && (
                  <Button size="sm" variant="secondary" onClick={() => run(() => dispatch((s) => markComplianceDone(s, i.id, ctx())), i.kind === "certificate" ? "Marked renewed" : "Marked done")} data-testid={`comp-done-${i.id}`}>
                    {i.kind === "certificate" ? "Renewed" : "Done"}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <button type="button" className="mt-2 text-xs text-indigo-700 underline" onClick={() => setShowDone(!showDone)}>
            {showDone ? "Hide" : "Show"} done ({done.length})
          </button>
          {missingAcknowledgements(state).length > 0 && (
            <p className="mt-3 text-xs text-slate-600">
              Not yet acknowledged policy {activeVersion(state).id}: {missingAcknowledgements(state).map(name).join(", ")}.
            </p>
          )}
        </Card>
        <Card title="Audit pack">
          <p className="mb-3 text-sm text-slate-700">Decisions with who, role, time and policy version; policy versions; exceptions (never their reasons); the calendar; and a check of the hash-chained event log.</p>
          <div className="grid grid-cols-2 gap-2">
            <Field label="From" htmlFor="pack-from">
              <input id="pack-from" type="date" className={inputClass} value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="To" htmlFor="pack-to">
              <input id="pack-to" type="date" className={inputClass} value={to} max={today} onChange={(e) => setTo(e.target.value)} />
            </Field>
          </div>
          {pack ? (
            <>
              <ul className="mt-3 space-y-1 text-sm" data-testid="pack-summary">
                <li className={pack.integrity.ok ? "text-green-700" : "text-red-700"}>{pack.integrity.ok ? `✓ Hash chain intact (${pack.integrity.events} events)` : `✗ Hash chain broken at event #${pack.integrity.brokenAt + 1}`}</li>
                <li>{pack.decisions.length} decisions · {pack.policyVersions.length} policy versions · {pack.exceptions.length} exceptions</li>
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" onClick={() => download(`audit-pack-${from}-to-${to}-SAMPLE.html`, auditPackHtml(pack, name), "text/html")} data-testid="pack-html">
                  Download HTML
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    const { auditPackPdf } = await import("@/lib/pdf");
                    download(`audit-pack-${from}-to-${to}-SAMPLE.pdf`, (await auditPackPdf(pack, name)) as BlobPart, "application/pdf");
                  }}
                  data-testid="pack-pdf"
                >
                  Download PDF
                </Button>
              </div>
              <p className="mt-2 text-xs text-slate-500">Made in your browser; nothing is uploaded.</p>
            </>
          ) : (
            <p className="mt-3 text-sm text-red-700">The start date must be before the end date.</p>
          )}
        </Card>
      </div>
    </>
  );
}

/** Employee dashboard card: acknowledge the active policy version. */
export function AcknowledgeCard() {
  const { state, me, ctx } = useCurrent();
  const v = activeVersion(state);
  if (state.compliance.acks.some((a) => a.employeeId === me.id && a.version === v.id)) return null;
  return (
    <Card title={`Please acknowledge HR policy ${v.id}`} className="mb-6">
      <p className="mb-2 text-sm text-slate-700">
        Confirm you have read the current policy (leave limits, notice, documents).
      </p>
      <details className="mb-3 text-sm text-slate-700">
        <summary className="cursor-pointer font-medium text-slate-800">Read the main terms</summary>
        <ul className="mt-2 list-disc space-y-0.5 pl-5" data-testid="policy-terms">
          {POLICY_FIELDS.slice(0, 5).map((f) => {
            const value = getPath(v.rules, f.path);
            return (
              <li key={f.path}>
                {f.label}: <strong>{typeof value === "boolean" ? (value ? "yes" : "no") : `${value}${f.unit ? ` ${f.unit}` : ""}`}</strong>
              </li>
            );
          })}
        </ul>
      </details>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => {
          try {
            dispatch((s) => acknowledgePolicy(s, ctx()));
            toast({ tone: "success", title: "Thanks: acknowledged" });
          } catch (e) {
            toast({ tone: "error", title: "Not saved", body: (e as Error).message });
          }
        }}
        data-testid="ack-policy"
      >
        Acknowledge
      </Button>
    </Card>
  );
}
