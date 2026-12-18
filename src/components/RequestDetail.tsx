"use client";
import Link from "@/components/AppLink";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { APPROVER_ROLE_LABELS, SYSTEM_LABELS, awaitingPerson, diffMs, formatDuration, type AppState, type HRRequest } from "@/lib/engine";
import { TYPE_LABELS, dateTime, requestSummary } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { nowISO } from "@/lib/store/store";
import { HandlerChat } from "./bot/HandlerChat";
import { DocumentDialog } from "./documents/Letter";
import { spring } from "./motion";
import { BigStepper, MergedTimeline, NextTaskCard } from "./RequestStory";
import { RequestsIndex } from "./RequestsIndex";
import { RuleResults } from "./RuleResults";
import { slaLabel } from "./Sla";
import { Badge, Button, EmptyState, PageHeader, SimulatedTag, StatusBadge, cx } from "./ui";
import { ActivityLog } from "./workflow";
import { Icon } from "./icons";

type TabId = "timeline" | "rules" | "systems";

export function RequestDetail() {
  const id = useSearchParams().get("id");
  const { state, session } = useCurrent();
  const r = state.requests.find((x) => x.id === id);
  const [tab, setTab] = useState<TabId | null>(null);
  const [showDoc, setShowDoc] = useState(false);

  if (!id) return <RequestsIndex />;
  if (!r) {
    return (
      <>
        <PageHeader title="Request not found" />
        <EmptyState>
          No request {id ? <code>{id}</code> : ""} in this browser. <Link className="text-indigo-700 underline" href="/requests">See all requests</Link>
        </EmptyState>
      </>
    );
  }

  const who = state.employees.find((e) => e.id === r.employeeId);
  const doc = state.documents.find((d) => d.requestId === r.id);
  const calls = state.integrations.filter((i) => i.requestId === r.id);
  const isOwn = session.role === "employee" && r.employeeId === session.employeeId;
  const tabs: Array<{ id: TabId; label: string; count?: number }> = [
    { id: "timeline", label: "Timeline & activity" },
    ...(r.ruleCheck ? [{ id: "rules" as const, label: "Auto check", count: r.ruleCheck.results.filter((x) => x.outcome !== "pass").length || undefined }] : []),
    { id: "systems", label: "Systems", count: calls.length || undefined },
  ];

  return (
    <>
      <PageHeader
        title={`${TYPE_LABELS[r.type]} ${r.id}`}
        subtitle={`${who?.name ?? (r.payload.kind === "joiner" ? r.payload.name : r.employeeId)} · ${requestSummary(state, r)}`}
        actions={
          <>
            {doc && (
              <Button size="sm" onClick={() => setShowDoc(true)} data-testid="view-document">
                <Icon name="doc" className="h-4 w-4" /> View document
              </Button>
            )}
            {r.priority === "urgent" && <Badge tone="red">Urgent</Badge>}
            <StatusBadge status={r.status} humanTouched={r.humanTouched} />
          </>
        }
      />
      {!isOwn && session.role === "employee" && <p className="mb-3 text-xs text-slate-500">Viewing someone else&apos;s request (demo).</p>}

      <DocumentDialog state={state} doc={showDoc ? (doc ?? null) : null} onClose={() => setShowDoc(false)} />
      <BigStepper state={state} request={r} />
      <NextTaskCard state={state} request={r} />
      {r.provisional && <ProvisionalBanner request={r} />}
      {r.payload.kind === "query" && r.payload.conversationId && (
        <div className="mt-4">
          <HandlerChat ticket={r} />
        </div>
      )}

      <div className="mt-6">
        <div role="tablist" aria-label="Details" className="flex gap-1 overflow-x-auto rounded-full bg-slate-900/5 p-1 ring-1 ring-inset ring-white/60 sm:inline-flex">
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={`tab-${t.id}`}
                aria-selected={active}
                aria-controls={`panel-${t.id}`}
                onClick={() => setTab(active ? null : t.id)}
                className={cx("relative whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-colors", active ? "text-indigo-700" : "text-slate-600 hover:text-slate-900")}
              >
                {active && <motion.span layoutId="detail-tab" className="absolute inset-0 rounded-full bg-white shadow-sm" transition={spring} />}
                <span className="relative">
                  {t.label}
                  {t.count !== undefined && <span className="ml-1.5 rounded-full bg-slate-900/10 px-1.5 text-xs">{t.count}</span>}
                </span>
              </button>
            );
          })}
        </div>
        {tab === null && <p className="mt-2 text-xs text-slate-500">Open a tab for the details.</p>}
        <AnimatePresence mode="wait" initial={false}>
          {tab && (
            <motion.div
              key={tab}
              id={`panel-${tab}`}
              role="tabpanel"
              aria-labelledby={`tab-${tab}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
              transition={spring}
              className="glass-card mt-3 p-4 sm:p-5"
            >
              {tab === "timeline" && <TimelineTab state={state} request={r} />}
              {tab === "rules" && r.ruleCheck && (
                <div className="space-y-4">
                  {r.precedent && <PrecedentCard state={state} request={r} />}
                  <RuleResults check={r.ruleCheck} />
                  {r.ruleCheck.policyVersion && (
                    <p className="text-xs text-slate-500" data-testid="policy-version">
                      Checked under policy {r.ruleCheck.policyVersion}
                      {r.ruleCheck.policyVersion !== state.policyBook.active ? ` (the active version is now ${state.policyBook.active})` : ""}.
                    </p>
                  )}
                </div>
              )}
              {tab === "systems" && (
                <>
                  <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900">Actions across systems <SimulatedTag /></p>
                  {calls.length === 0 ? (
                    <EmptyState>{r.status === "pending_approval" ? "Run once it is approved." : r.status === "approved" && r.stage === "record" ? "Run when HR finishes it." : "No system calls."}</EmptyState>
                  ) : (
                    <ul className="divide-y divide-slate-900/5">
                      {calls.map((c) => (
                        <li key={c.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5">
                          <Badge tone={c.status === "success" ? "green" : c.status === "failed" ? "red" : "neutral"}>{c.status}</Badge>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-slate-900">{SYSTEM_LABELS[c.system]}</p>
                            <p className="text-sm text-slate-600">{c.detail}</p>
                          </div>
                          <span className="text-xs tabular-nums text-slate-500">{c.durationMs} ms</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6 border-t border-slate-900/5 pt-4 first:mt-0 first:border-0 first:pt-0">
      <h3 className="mb-3 text-sm font-semibold text-slate-900">{title}</h3>
      {children}
    </section>
  );
}

function TimelineTab({ state, request: r }: { state: AppState; request: HRRequest }) {
  const source = r.sourceRequestId ? state.requests.find((x) => x.id === r.sourceRequestId) : undefined;
  const routed = state.requests.find((x) => x.sourceRequestId === r.id);
  return (
    <>
      <Section title="Timeline">
        <MergedTimeline state={state} request={r} />
        {r.completedAt && (
          <p className="mt-4 text-xs text-slate-500">
            Total time {formatDuration(diffMs(r.submittedAt, r.completedAt))} · {r.humanTouched ? "needed a person" : "no human action"}
          </p>
        )}
      </Section>
      {(awaitingPerson(r) || r.escalations.length > 0) && (
        <Section title="Handled by">
          <HandlerCard request={r} />
        </Section>
      )}
      {(source || routed) && (
        <Section title="Linked request">
          {source && (
            <p className="text-sm text-slate-700">
              Created from <Link className="text-indigo-700 underline" href={`/requests?id=${source.id}`}>{source.id}</Link>: {requestSummary(state, source)}
            </p>
          )}
          {routed && (
            <p className="text-sm text-slate-700">
              Routed to <Link className="text-indigo-700 underline" href={`/requests?id=${routed.id}`}>{routed.id}</Link> ({TYPE_LABELS[routed.type]}).
            </p>
          )}
        </Section>
      )}
      <Section title="Activity log">
        <ActivityLog state={state} entries={state.audit.filter((a) => a.requestId === r.id && (a.toStatus || !a.system))} />
      </Section>
    </>
  );
}

function HandlerCard({ request: r }: { request: HRRequest }) {
  const open = awaitingPerson(r);
  return (
    <div>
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
    </div>
  );
}

function ProvisionalBanner({ request: r }: { request: HRRequest }) {
  const p = r.provisional!;
  const tone =
    p.status === "pending" ? "border-sky-200 bg-sky-50 text-sky-900" : p.status === "confirmed" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-900";
  return (
    <div className={cx("mt-4 rounded-2xl border p-4 text-sm", tone)}>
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
    <div className="rounded-xl border border-violet-200 bg-violet-50 p-4 text-sm text-violet-950">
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
