"use client";
// HR → Onboarding: one tracker per joiner (readiness, checklist with owners and due dates, documents, blockers),
// and "Start onboarding", which raises the same `employee.hired` event the Onboarding agent already handles.
import { useState } from "react";
import { JOINER_DOCUMENTS } from "@/data/agentos/hiring";
import { SAMPLE_JOINERS } from "@/data/agentos/joiners";
import { addDays, completeTask, dateOf } from "@/lib/engine";
import { shortDate } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, raiseAgentEvent } from "@/lib/store/store";
import { onboardingTrackers, type OnboardingTracker } from "@/lib/talent/views";
import { Icon } from "../icons";
import { SwitchPortal } from "../portal/SwitchPortal";
import { toast } from "../Toaster";
import { Badge, Button, Card, EmptyState, Field, PageHeader, cx, inputClass } from "../ui";

export function OnboardingPage() {
  const { state, session, ctx } = useCurrent();
  if (session.role !== "hr")
    return (
      <EmptyState>
        Onboarding is run by HR. <SwitchPortal portal="hr" to="/onboarding" />
      </EmptyState>
    );
  const today = dateOf(ctx().now);
  const trackers = onboardingTrackers(state, today);
  return (
    <>
      <PageHeader title="Onboarding" subtitle="Every joiner: how ready they are, what's left, who owns it, and what's blocking." help="Starting onboarding opens the joiner workflow (accounts, payroll, courses), a checklist with owners and due dates, a first-week learning module and a document check (SIMULATED reader) for HR to sign off." />
      <StartOnboarding started={new Set(trackers.map((t) => t.name))} today={today} />
      {trackers.length === 0 ? (
        <EmptyState>No joiners yet. Start onboarding for one above.</EmptyState>
      ) : (
        <div className="space-y-4" data-testid="onboarding-trackers">
          {trackers.map((t) => (
            <Tracker key={t.id} t={t} name={(id) => state.employees.find((e) => e.id === id)?.name ?? id} onDone={(taskId, title) => {
              dispatch((s) => completeTask(s, taskId, ctx()));
              toast({ tone: "success", title: "Marked done", body: title });
            }} />
          ))}
        </div>
      )}
    </>
  );
}

function StartOnboarding({ started, today }: { started: Set<string>; today: string }) {
  const available = SAMPLE_JOINERS.filter((j) => !started.has(j.name));
  const [name, setName] = useState(available[0]?.name ?? "");
  const [start, setStart] = useState(addDays(today, 14));
  const joiner = available.find((j) => j.name === name) ?? available[0];
  if (!joiner) return null;
  const go = () => {
    raiseAgentEvent("employee.hired", { ...joiner, startDate: start }, `INC-HIRE-${joiner.name.split(" ")[0]!.toUpperCase()}`);
    toast({ tone: "success", title: `Onboarding started for ${joiner.name}`, body: "Checklist, accounts and a first-week module are on their way." });
  };
  return (
    <Card title="Start onboarding" className="mb-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
        <Field label="Joiner (synthetic)" htmlFor="ob-joiner">
          <select id="ob-joiner" className={inputClass} value={joiner.name} onChange={(e) => setName(e.target.value)}>
            {available.map((j) => (
              <option key={j.name} value={j.name}>
                {j.name} — {j.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Start date" htmlFor="ob-start">
          <input id="ob-start" type="date" className={inputClass} value={start} min={today} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Button onClick={go} data-testid="start-onboarding">
          <Icon name="flow" /> Start onboarding
        </Button>
      </div>
    </Card>
  );
}

function Tracker({ t, name, onDone }: { t: OnboardingTracker; name: (id: string) => string; onDone: (taskId: string, title: string) => void }) {
  const docsKnown = Boolean(JOINER_DOCUMENTS[t.name]);
  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          {t.name}
          {t.title && <span className="text-sm font-normal text-slate-500">{t.title}</span>}
          <Badge tone="blue">Starts {shortDate(t.startDate)}</Badge>
        </span>
      }
      action={<span className="text-sm font-semibold tabular-nums text-slate-900">{t.readiness}% ready</span>}
    >
      <div className="mb-4 h-2 rounded-full bg-slate-100" role="progressbar" aria-valuenow={t.readiness} aria-valuemin={0} aria-valuemax={100} aria-label={`${t.name}: ${t.readiness}% ready`}>
        <div className={cx("h-2 rounded-full transition-all", t.readiness === 100 ? "bg-emerald-500" : "bg-violet-500")} style={{ width: `${t.readiness}%` }} />
      </div>
      {t.blockers.length > 0 && (
        <ul className="mb-3 space-y-1 rounded-xl bg-rose-50 p-3 text-sm text-rose-800 ring-1 ring-rose-200" data-testid="blockers">
          {t.blockers.map((b) => (
            <li key={b} className="flex gap-2">
              <Icon name="alert" className="mt-0.5 h-4 w-4" /> {b}
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_16rem]">
        <ul className="divide-y divide-slate-900/5 text-sm" data-testid="checklist">
          {t.items.map((it) => (
            <li key={it.title} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className={cx("grid h-5 w-5 place-items-center rounded-full ring-1 ring-inset", it.done ? "bg-emerald-500 text-white ring-emerald-600" : "ring-slate-300")} aria-label={it.done ? "Done" : "Open"}>
                {it.done && <Icon name="check" className="h-3 w-3" />}
              </span>
              <span className={cx("min-w-0 flex-1", it.done ? "text-slate-500 line-through" : "text-slate-800")}>{it.title}</span>
              <span className="text-xs text-slate-500">{it.ownerLabel}</span>
              <span className={cx("text-xs", it.overdue ? "font-medium text-rose-700" : "text-slate-500")}>due {shortDate(it.due)}</span>
              {!it.done && it.task && (
                <Button size="sm" variant="secondary" onClick={() => onDone(it.task!.id, it.title)}>
                  Mark done
                </Button>
              )}
            </li>
          ))}
        </ul>
        <div className="space-y-2 rounded-xl bg-white/60 p-3 text-sm ring-1 ring-slate-900/5" data-testid="documents">
          <p className="font-medium text-slate-900">Documents</p>
          <p>
            <Badge tone={t.documents.status === "approved" ? "green" : t.documents.status === "not_received" ? "neutral" : "amber"}>{t.documents.label}</Badge>
            {t.documents.mismatches > 0 && <span className="ml-1 text-xs text-rose-700">{t.documents.mismatches} mismatch(es)</span>}
          </p>
          <p className="text-xs text-slate-500">Manager: {name(t.managerId)}</p>
          {t.documents.status === "not_received" && docsKnown && (
            <Button size="sm" variant="secondary" onClick={() => raiseAgentEvent("onboarding.documents", { joinerName: t.name }, t.incidentId)}>
              Receive documents (SIMULATED)
            </Button>
          )}
          {t.documents.status === "to_check" && t.documents.artifactId && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => raiseAgentEvent("pipeline.signoff", { artifactId: t.documents.artifactId, decision: "approve", role: "hr" }, t.incidentId)} data-testid="approve-docs">
                Approve documents
              </Button>
              <Button size="sm" variant="secondary" onClick={() => raiseAgentEvent("pipeline.signoff", { artifactId: t.documents.artifactId, decision: "request_changes", role: "hr" }, t.incidentId)}>
                Ask for more
              </Button>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
