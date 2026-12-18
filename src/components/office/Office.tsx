"use client";
// The Agent Office: who is working, what they say to each other, how they vote, what needs a person, and a
// replay of any incident from the hash-chained board. For HR and Admin (agent messages can name employees).
import Link from "@/components/AppLink";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { verifyChain } from "@/lib/agents/board";
import { agentMetrics } from "@/lib/agents/consensus";
import { ROSTER } from "@/lib/agents/roster";
import { SCENARIOS, type Scenario } from "@/lib/agents/scenarios";
import type { AgentEvent, Artifact, Ballot } from "@/lib/agents/types";
import { dateTime } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, nextScenarioRunId, raiseAgentEvent, runScenarioStepNow } from "@/lib/store/store";
import { resolveManualCard } from "@/lib/controls/switches";
import { Meter, SERIES } from "../charts";
import { toast } from "../Toaster";
import { Badge, Button, Card, EmptyState, PageHeader, SimulatedTag, cx, inputClass } from "../ui";
import { CallWidget } from "./CallWidget";
import { RedTeamCard } from "./RedTeamCard";
import { WhyButton } from "../WhyTrace";
import { metricTrace } from "@/lib/why/trace";
import { VoteBars } from "./VoteBars";
import { SwitchPortal } from "@/components/portal/SwitchPortal";

const agentById = (id: string) => ROSTER.find((a) => a.id === id);

/** Artifacts waiting for a person: escalation cards, candidate reports, document checks, policy gaps, and work from a switched-off automation or agent. */
export function reviewQueueOf(state: { agentos: { artifacts: Artifact[] } }): Artifact[] {
  return state.agentos.artifacts.filter((a) => a.status === "human_review" && ["escalation", "candidate_report", "doc_check", "policy_gap", "manual"].includes(a.kind));
}
const STEP_MS = 1100;

/** Agent ids that did something in these events. */
function activeAgents(events: AgentEvent[]): Set<string> {
  const ids = new Set<string>();
  for (const e of events) {
    if (typeof e.payload.agentId === "string") ids.add(e.payload.agentId);
    if (e.type === "agent.message" && typeof e.payload.to === "string") ids.add(e.payload.to);
    if (e.actor.type === "agent") ids.add(e.actor.id);
  }
  return ids;
}

export function Office() {
  const { state, session } = useCurrent();
  const os = state.agentos;
  const [run, setRun] = useState<{ id: number; runId: string; step: number; since: number; stepSince: number } | null>(null);
  const [agentFilter, setAgentFilter] = useState("");
  const [incidentFilter, setIncidentFilter] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => (timer.current ? clearTimeout(timer.current) : undefined), []);

  const scenario = run ? SCENARIOS.find((s) => s.id === run.id) : undefined;
  const runEvents = run ? os.events.slice(run.since) : [];
  const stepEvents = run ? os.events.slice(run.stepSince) : [];
  const lit = activeAgents(runEvents);
  const hot = activeAgents(stepEvents);

  if (session.role !== "admin") {
    return (
      <EmptyState>
        The full Agent Office is in the Admin portal (HR sees review cards under Reviews).{" "}
        <SwitchPortal portal="admin" to="/office" />
      </EmptyState>
    );
  }

  /** Play the steps one at a time so the avatars, votes and feed can be watched. */
  const play = (sc: Scenario, runId: string, i: number, since?: number) => {
    const before = runScenarioStepNow(sc.id, i, runId);
    const runSince = since ?? before;
    setRun({ id: sc.id, runId, step: i, since: runSince, stepSince: before });
    if (i + 1 < sc.steps.length) timer.current = setTimeout(() => play(sc, runId, i + 1, runSince), STEP_MS);
    else toast({ tone: "info", title: `Scenario ${sc.id} finished`, body: sc.humanStep ?? "Look at the votes and the feed." });
  };
  const start = (sc: Scenario) => {
    if (timer.current) clearTimeout(timer.current);
    play(sc, nextScenarioRunId(sc.id), 0);
  };

  const ballots: Ballot[] = run ? os.ballots.filter((b) => os.events.findIndex((e) => e.type === "vote.opened" && e.payload.ballotId === b.id) >= run.since) : os.ballots.slice(-4);
  const queue = reviewQueueOf(state);
  const metrics = agentMetrics(state);

  return (
    <>
      <PageHeader
        title="Agent Office"
        subtitle={`${ROSTER.length} rule-based agents on a hash-chained event board`}
        help="Agents act only through permission-checked tools. Every decision is a visible rule or a vote; a person signs off anything risky."
      />
      <CallWidget />
      <div className="grid gap-4 xl:grid-cols-[22rem_1fr]">
        <div className="space-y-4">
          <ScenarioPanel run={run} scenario={scenario} onRun={start} />
          <Card title="Agents">
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6 xl:grid-cols-3" data-testid="roster">
              {ROSTER.map((a) => {
                const isHot = hot.has(a.id);
                const isLit = lit.has(a.id);
                return (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => setAgentFilter(agentFilter === a.id ? "" : a.id)}
                      title={a.role}
                      aria-pressed={agentFilter === a.id}
                      data-active={isHot || isLit ? "true" : "false"}
                      className={cx(
                        "flex w-full flex-col items-center gap-1 rounded-xl p-2 text-center text-[11px] ring-1 transition",
                        agentFilter === a.id ? "bg-indigo-50 ring-indigo-400" : "bg-white/60 ring-slate-900/5 hover:bg-white",
                      )}
                    >
                      <motion.span
                        className="grid h-9 w-9 place-items-center rounded-full text-lg"
                        style={{ backgroundColor: isHot || isLit ? a.color : "#e2e8f0", opacity: isHot || isLit ? 1 : 0.7 }}
                        animate={isHot ? { scale: [1, 1.15, 1], boxShadow: [`0 0 0 0 ${a.color}66`, `0 0 0 8px ${a.color}00`] } : { scale: 1 }}
                        transition={{ duration: 0.9, repeat: isHot ? Infinity : 0 }}
                        aria-hidden
                      >
                        {a.avatar}
                      </motion.span>
                      <span className="leading-tight text-slate-700">{a.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
          <Card title="Agent metrics">
            <div className="text-sm text-slate-700">
              Resolved by agents: <strong>{metrics.autonomous}</strong> of {metrics.incidents} incidents{" "}
              <WhyButton trace={() => metricTrace(state, "agents")} testId="why-agents" />
            </div>
            <Meter value={metrics.autonomous} max={Math.max(1, metrics.incidents)} color={SERIES.green} label={`${metrics.autonomous} of ${metrics.incidents}`} />
            <p className="mt-2 text-xs text-slate-600">
              Escalations: {metrics.escalationsByReason.map((r) => `${r.label} ${r.count}`).join(" · ") || "none"} · votes {metrics.ballots}
              {metrics.votesPerIncident !== undefined ? ` (${metrics.votesPerIncident} per incident)` : ""}
            </p>
          </Card>
        </div>
        <div className="min-w-0 space-y-4">
          <Card title={run ? `Votes in this run (threshold ${os.settings.escalateThreshold.toFixed(2)})` : "Latest votes"}>
            {ballots.length ? (
              <div className="space-y-5" data-testid="votes">
                {ballots.map((b) => (
                  <VoteBars key={b.id} ballot={b} />
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500">No votes yet. Run Scenario 1 or 3 to see one settle below the threshold and one cross it.</p>
            )}
          </Card>
          <ReviewQueue queue={queue} role={session.role} />
          <Feed agentFilter={agentFilter} setAgentFilter={setAgentFilter} incidentFilter={incidentFilter} setIncidentFilter={setIncidentFilter} />
          <Replay />
          <RedTeamCard />
        </div>
      </div>
    </>
  );
}

function ScenarioPanel({ run, scenario, onRun }: { run: { step: number } | null; scenario?: Scenario; onRun: (s: Scenario) => void }) {
  return (
    <Card title="Run a scenario">
      <ol className="space-y-2" data-testid="scenarios">
        {SCENARIOS.map((sc) => (
          <li key={sc.id} className="rounded-xl bg-white/60 p-2.5 ring-1 ring-slate-900/5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900">
                  {sc.id}. {sc.title}
                </p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {sc.shows.map((x) => (
                    <Badge key={x} tone={x === "escalates" ? "red" : x === "agents resolve" ? "green" : "blue"}>
                      {x}
                    </Badge>
                  ))}
                </div>
              </div>
              <Button size="sm" onClick={() => onRun(sc)} data-testid={`run-${sc.id}`} aria-label={`Run scenario ${sc.id}`}>
                ▶
              </Button>
            </div>
            {scenario?.id === sc.id && run && (
              <div className="mt-2 space-y-1 text-xs" aria-live="polite">
                <p className="text-slate-600">{sc.summary}</p>
                <ol className="space-y-0.5">
                  {sc.steps.map((st, i) => (
                    <li key={st.label} className={cx(i < run.step ? "text-slate-500" : i === run.step ? "font-semibold text-indigo-700" : "text-slate-400")}>
                      {i < run.step ? "✓" : i === run.step ? "▶" : "○"} {st.label}
                    </li>
                  ))}
                </ol>
                {sc.humanStep && <p className="text-slate-700">👤 Then: {sc.humanStep}</p>}
              </div>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}

export function ReviewQueue({ queue, role }: { queue: Artifact[]; role: string }) {
  return (
    <Card title={`Needs a person (${queue.length})`}>
      {!queue.length ? (
        <p className="text-sm text-slate-500">Nothing waiting. Agents settled everything below the threshold.</p>
      ) : (
        <ul className="space-y-3" data-testid="review-queue">
          <AnimatePresence initial={false}>
            {[...queue].reverse().map((a) => (
              <motion.li key={a.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-xl bg-white/70 p-3 ring-1 ring-rose-200" data-testid="review-card">
                {a.kind === "escalation" ? <EscalationCard a={a} role={role} /> : a.kind === "manual" ? <ManualCard a={a} /> : <PipelineCard a={a} />}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </Card>
  );
}

function EscalationCard({ a, role }: { a: Artifact; role: string }) {
  const d = a.data as {
    why: string;
    recommendedAction: string;
    evidence: Array<{ label: string; value?: string; ref?: string }>;
    votes: Array<{ agentId: string; risk?: number; weight: number; reason: string }>;
    score: number | null;
    threshold: number | null;
    provisional: boolean;
    requestId?: string;
    call: { status: string; ackBy?: string; to: string };
  };
  return (
    <div className="space-y-1.5 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-medium text-slate-900">{a.title}</p>
        <Badge tone={d.call.status === "acknowledged" ? "green" : d.call.status === "snoozed" ? "amber" : "red"}>
          📞 {d.call.status === "acknowledged" ? `taken by ${d.call.ackBy}` : d.call.status}
        </Badge>
      </div>
      <p className="text-xs text-slate-500">{dateTime(a.ts)} · {d.why}</p>
      {d.votes.length > 0 && (
        <p className="text-xs text-slate-700">
          Votes: {d.votes.map((v) => `${agentById(v.agentId)?.name ?? v.agentId} ${typeof v.risk === "number" ? v.risk.toFixed(2) : "abstain"}`).join(" · ")}
          {d.score !== null && ` → ${d.score.toFixed(2)} vs ${d.threshold?.toFixed(2)}`}
        </p>
      )}
      <ul className="text-xs text-slate-600">
        {d.evidence.map((e, i) => (
          <li key={i}>
            • {e.label}
            {e.value ? `: ${e.value}` : ""}
            {e.ref && !e.value ? `: ${e.ref}` : ""}
          </li>
        ))}
      </ul>
      <p className="text-xs">
        <strong>Recommended:</strong> {d.recommendedAction}
        {d.provisional && <span className="ml-1 text-emerald-700">(provisional approval stays: policy allows it)</span>}
      </p>
      <div className="flex flex-wrap gap-2 pt-1">
        {d.requestId && (
          <Link className="text-xs text-indigo-700 underline" href={`/requests?id=${d.requestId}`}>
            Open {d.requestId}
          </Link>
        )}
        <Button size="sm" variant="secondary" onClick={() => raiseAgentEvent("escalation.resolved", { cardId: a.id, role }, a.incidentId)} data-testid="mark-handled">
          Mark handled
        </Button>
      </div>
    </div>
  );
}

/** Work a switched-off automation or agent would have done: a person does it, then marks it handled. */
function ManualCard({ a }: { a: Artifact }) {
  const { ctx } = useCurrent();
  const d = a.data as { why: string; queue: "hr" | "admin"; link?: string };
  const handled = () => {
    try {
      dispatch((s) => resolveManualCard(s, a.id, ctx()));
      toast({ tone: "success", title: "Marked handled" });
    } catch (err) {
      toast({ tone: "error", title: "Could not do that", body: (err as Error).message });
    }
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm" data-testid="manual-card">
      <span className="min-w-0">
        <span className="font-medium text-slate-900">{a.title}</span>
        <span className="block text-xs text-slate-500">
          {d.why} · {d.queue === "admin" ? "Admin" : "HR"} queue · {dateTime(a.ts)}
        </span>
      </span>
      <span className="flex items-center gap-2">
        {d.link && (
          <Link className="text-xs text-indigo-700 underline" href={d.link}>
            Open
          </Link>
        )}
        <Button size="sm" variant="secondary" onClick={handled}>
          Mark handled
        </Button>
      </span>
    </div>
  );
}

function PipelineCard({ a }: { a: Artifact }) {
  const href = a.kind === "candidate_report" ? `/hiring/report?c=${String(a.data.candidateId)}` : a.kind === "policy_gap" ? "/policy#gaps" : undefined;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span>
        <span className="font-medium text-slate-900">{a.title}</span>
        <span className="block text-xs text-slate-500">{a.kind === "doc_check" ? "Document check · HR signs off" : a.kind === "policy_gap" ? "Policy gap · HR approves a clause" : "Candidate report · HR decides"}</span>
      </span>
      {href ? (
        <Link className="text-xs text-indigo-700 underline" href={href}>
          {a.kind === "policy_gap" ? "Review clauses" : "Open report"}
        </Link>
      ) : (
        <Button size="sm" variant="secondary" onClick={() => raiseAgentEvent("pipeline.signoff", { artifactId: a.id, decision: "approve", role: "hr" }, a.incidentId)}>
          Approve documents
        </Button>
      )}
    </div>
  );
}

type FeedItem = { key: string; ts: string; incidentId: string; agents: string[]; kind: "message" | "action" | "vote"; text: string; tags?: string[]; tone?: string };

export function Feed({ agentFilter, setAgentFilter, incidentFilter, setIncidentFilter }: { agentFilter: string; setAgentFilter: (v: string) => void; incidentFilter: string; setIncidentFilter: (v: string) => void }) {
  const { state } = useCurrent();
  const os = state.agentos;
  const items: FeedItem[] = [
    ...os.messages.map((m) => ({
      key: m.id,
      ts: m.ts,
      incidentId: m.incidentId,
      agents: [m.from, m.to],
      kind: "message" as const,
      text: `${agentById(m.from)?.name ?? m.from} → ${m.to === "human" ? "a person" : (agentById(m.to)?.name ?? m.to)} · ${m.type}: ${m.subject}`,
      tags: m.riskTags,
    })),
    ...os.actions.map((a) => ({ key: a.key, ts: a.ts, incidentId: a.incidentId, agents: [a.agentId], kind: "action" as const, text: `${agentById(a.agentId)?.name ?? a.agentId} · ${a.tool}: ${a.result}`, tone: a.ok ? undefined : "error" })),
  ];
  const incidents = [...new Set(items.map((i) => i.incidentId))].reverse();
  const shown = items.filter((i) => (!agentFilter || i.agents.includes(agentFilter)) && (!incidentFilter || i.incidentId === incidentFilter));
  // Threads: newest incident first, entries in order within each.
  const threads = [...new Set(shown.map((i) => i.incidentId))].reverse().slice(0, 8);
  return (
    <Card title="Live feed">
      <div className="mb-3 flex flex-wrap gap-2">
        <select aria-label="Filter by agent" className={cx(inputClass, "w-auto")} value={agentFilter} onChange={(e) => setAgentFilter(e.target.value)} data-testid="filter-agent">
          <option value="">All agents</option>
          {ROSTER.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select aria-label="Filter by incident" className={cx(inputClass, "w-auto max-w-full")} value={incidentFilter} onChange={(e) => setIncidentFilter(e.target.value)} data-testid="filter-incident">
          <option value="">All incidents</option>
          {incidents.map((i) => (
            <option key={i} value={i}>
              {i}
            </option>
          ))}
        </select>
      </div>
      {!threads.length ? (
        <p className="text-sm text-slate-500">No agent activity yet.</p>
      ) : (
        <div className="space-y-3" data-testid="feed">
          {threads.map((inc) => (
            <section key={inc} className="rounded-xl bg-white/60 p-2.5 ring-1 ring-slate-900/5">
              <h3 className="mb-1 font-mono text-[11px] text-slate-500">{inc}</h3>
              <ul className="space-y-1 text-xs">
                {shown
                  .filter((i) => i.incidentId === inc)
                  .sort((a, b) => a.ts.localeCompare(b.ts))
                  .slice(-12)
                  .map((i) => (
                    <li key={i.key} className={cx("flex flex-wrap items-start gap-1.5", i.tone === "error" && "text-rose-700")}>
                      <span aria-hidden>{i.kind === "message" ? "💬" : "⚙️"}</span>
                      <span className="min-w-0 flex-1 break-words text-slate-700">{i.text}</span>
                      {i.tags?.map((t) => (
                        <span key={t} className="rounded bg-amber-50 px-1 font-mono text-[10px] text-amber-800 ring-1 ring-amber-200">
                          {t}
                        </span>
                      ))}
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      <p className="mt-2 text-[11px] text-slate-500">
        Message subjects only: the text of employee messages is never shown here. Emails and calls are <SimulatedTag />
      </p>
    </Card>
  );
}

export function Replay() {
  const { state } = useCurrent();
  const os = state.agentos;
  const incidents = useMemo(() => [...new Set(os.events.filter((e) => !e.incidentId.startsWith("INC-general")).map((e) => e.incidentId))].reverse(), [os.events]);
  const [inc, setInc] = useState("");
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const chain = useMemo(() => verifyChain(os.events), [os.events]);
  const events = os.events.filter((e) => e.incidentId === (inc || incidents[0]));
  const idx = Math.min(at, Math.max(0, events.length - 1));
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => (idx >= events.length - 1 ? setPlaying(false) : setAt(idx + 1)), 500);
    return () => clearTimeout(t);
  }, [playing, idx, events.length]);
  return (
    <Card title="Incident replay" action={<Badge tone={chain.ok ? "green" : "red"}>{chain.ok ? `✓ hash chain intact (${os.events.length})` : `✗ chain broken at #${chain.brokenAt}`}</Badge>}>
      {!incidents.length ? (
        <p className="text-sm text-slate-500">Nothing to replay yet.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Incident to replay"
              className={cx(inputClass, "w-auto max-w-full")}
              value={inc || incidents[0]}
              onChange={(e) => {
                setInc(e.target.value);
                setAt(0);
                setPlaying(false);
              }}
              data-testid="replay-incident"
            >
              {incidents.map((i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>
            <Button size="sm" variant="secondary" onClick={() => (idx >= events.length - 1 ? (setAt(0), setPlaying(true)) : setPlaying(!playing))} data-testid="replay-play">
              {playing ? "Pause" : "▶ Play"}
            </Button>
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(0, events.length - 1)}
            value={idx}
            onChange={(e) => {
              setAt(Number(e.target.value));
              setPlaying(false);
            }}
            aria-label="Replay position"
            className="mt-3 w-full accent-indigo-600"
            data-testid="replay-slider"
          />
          <p className="text-xs text-slate-500">
            Event {events.length ? idx + 1 : 0} of {events.length} · {events[idx] ? dateTime(events[idx]!.ts) : ""}
          </p>
          <ol className="mt-2 max-h-64 space-y-1 overflow-auto text-xs" data-testid="replay-events">
            {events.slice(0, idx + 1).map((e, i) => (
              <li key={e.id} className={cx("grid grid-cols-1 gap-x-2 sm:grid-cols-[11rem_1fr]", i === idx && "font-semibold text-indigo-800")}>
                <span className="break-all font-mono text-slate-500">{e.type}</span>
                <span className="min-w-0 break-words text-slate-700">
                  {e.actor.name}
                  {typeof e.payload.subject === "string" ? ` · ${e.payload.subject}` : typeof e.payload.tool === "string" ? ` · ${e.payload.tool}` : typeof e.payload.action === "string" ? ` · ${e.payload.action}` : ""}
                  {e.type === "vote.closed" ? ` · ${String(e.payload.why)}` : ""}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
    </Card>
  );
}
