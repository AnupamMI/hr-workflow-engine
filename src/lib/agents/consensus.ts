// Phase 3: consensus. The Chief opens a vote when 2+ agents are involved or a risk tag appears; each voter
// gives {risk 0–1, reason} from its own visible rule table; weights are fixed by the system. The tally is
// deterministic: no quorum or a split vote → a person; weighted risk ≥ threshold → escalate; otherwise agents
// continue (keeping a provisional approval only where policy already allowed one).
import type { AppState, ISODateTime } from "@/lib/engine/types";
import { nextAgentId, publish } from "./board";
import { registerTool } from "./tools";
import type { Agent, AgentOSState, AgentSettings, Ballot, BallotOutcome, Evidence, Vote } from "./types";

/** Weight of each voter. Policy and Auditor guard rules and process, so they count more. Default 1. */
export const VOTE_WEIGHTS: Record<string, number> = { policy: 1.5, auditor: 1.5, workflow: 1.2 };
export const weightOf = (agentId: string) => VOTE_WEIGHTS[agentId] ?? 1;

/** A split this wide (max risk − min risk) means the agents disagree: a person decides. */
export const SPLIT_SPREAD = 0.6;

type Rule = { tag: string; risk: number; reason: string };

/**
 * Each voter's visible rules: the highest-risk rule whose tag is on the ballot decides its vote. With no matching
 * tag it uses its `default`, or abstains if it has none (it has no view on this risk).
 */
export const RISK_RULES: Record<string, { rules: Rule[]; default?: Omit<Rule, "tag"> }> = {
  policy: {
    rules: [
      { tag: "red_zone", risk: 1, reason: "Red zone (termination, pay change, harassment, legal): policy requires a person." },
      { tag: "below_min_staffing", risk: 0.8, reason: "Sale-mode rule: a shift below minimum staffing needs a person to arrange cover." },
      { tag: "repeat_contact", risk: 0.7, reason: "Grievance rule: a third unresolved contact goes to HR." },
      { tag: "sla_missed", risk: 0.6, reason: "A policy SLA was missed." },
      { tag: "identity_unconfirmed", risk: 0.6, reason: "Hiring policy: unconfirmed identity needs a person before an offer." },
      { tag: "angry_employee", risk: 0.5, reason: "Tone alone is not a policy breach." },
      { tag: "sale_surge", risk: 0.4, reason: "Sale-mode rules cap planned leave, not emergencies." },
      { tag: "emergency_leave", risk: 0.3, reason: "Emergency leave is always allowed; provisional approval is within policy." },
    ],
    default: { risk: 0.3, reason: "No policy section is breached." },
  },
  helpdesk: {
    rules: [
      { tag: "repeat_contact", risk: 0.9, reason: "Same person, same issue, contacted us repeatedly." },
      { tag: "angry_employee", risk: 0.8, reason: "Very upset employee (anger words in the ticket)." },
      { tag: "p1", risk: 0.7, reason: "P1: pay not received, locked out or safety." },
    ],
  },
  pulse: {
    rules: [
      { tag: "repeat_contact", risk: 0.7, reason: "Repeated frustration is a team-level warning sign." },
      { tag: "angry_employee", risk: 0.6, reason: "Frustration signal; tracked at team level only." },
    ],
  },
  workflow: {
    rules: [
      { tag: "sla_missed", risk: 0.8, reason: "The step missed its SLA and the engine already escalated it." },
      { tag: "below_min_staffing", risk: 0.7, reason: "No automatic backup for this shift in the roster." },
      { tag: "emergency_leave", risk: 0.5, reason: "Approved provisionally; HR review is pending in the engine." },
    ],
  },
  ops: {
    rules: [
      { tag: "below_min_staffing", risk: 0.9, reason: "This shift is already below minimum staffing; the leave takes one more person off it." },
      { tag: "sale_surge", risk: 0.7, reason: "Forecast shows short-staffed shifts during the sale." },
      { tag: "shift_covered", risk: 0.2, reason: "This person's shift is fully staffed in the forecast." },
    ],
  },
  scheduler: { rules: [{ tag: "no_show", risk: 0.7, reason: "Candidate missed interviews." }] },
  identity: { rules: [{ tag: "identity_unconfirmed", risk: 0.6, reason: "The SIMULATED same-person check could not confirm." }] },
  performance: { rules: [{ tag: "insufficient_evidence", risk: 0.5, reason: "Too little evidence for a fair review." }] },
};

/** How one voter votes on a ballot. The Auditor votes on process integrity only. */
export function assessRisk(agentId: string, ballot: Ballot, os: AgentOSState): { risk?: number; reason: string } {
  if (agentId === "auditor") {
    const n = os.flags.filter((f) => f.incidentId === ballot.incidentId).length;
    return n ? { risk: 0.9, reason: `${n} anomaly flag(s) in this incident.` } : { reason: "No process anomalies; abstaining on business risk." };
  }
  const table = RISK_RULES[agentId];
  const hit = table?.rules.filter((r) => ballot.riskTags.includes(r.tag)).sort((a, b) => b.risk - a.risk)[0];
  if (hit) return { risk: hit.risk, reason: hit.reason };
  if (table?.default) return { ...table.default };
  return { reason: "No rule of mine covers these risks; abstaining." };
}

/** The deterministic tally, in this order: quorum, split, threshold. */
export function tally(ballot: Pick<Ballot, "votes" | "threshold" | "provisional">, settings: Pick<AgentSettings, "quorum">): { outcome: BallotOutcome; score?: number; why: string; reasonKind: string } {
  const cast = ballot.votes.filter((v): v is Vote & { risk: number } => typeof v.risk === "number");
  if (cast.length < settings.quorum) return { outcome: "human", why: `Only ${cast.length} vote(s) cast; quorum is ${settings.quorum}. A person decides.`, reasonKind: "no_quorum" };
  const risks = cast.map((v) => v.risk);
  const score = Math.round((cast.reduce((a, v) => a + v.weight * v.risk, 0) / cast.reduce((a, v) => a + v.weight, 0)) * 100) / 100;
  const lo = Math.min(...risks);
  const hi = Math.max(...risks);
  if (hi - lo >= SPLIT_SPREAD) return { outcome: "human", score, why: `Agents disagree (risk ${lo.toFixed(2)}–${hi.toFixed(2)}). A person decides.`, reasonKind: "split" };
  if (score >= ballot.threshold) return { outcome: "escalate", score, why: `Weighted risk ${score.toFixed(2)} ≥ threshold ${ballot.threshold.toFixed(2)}.`, reasonKind: "threshold" };
  return {
    outcome: "autonomous",
    score,
    why: `Weighted risk ${score.toFixed(2)} < threshold ${ballot.threshold.toFixed(2)}: agents continue${ballot.provisional ? "; the provisional approval stays (policy allows it)" : ""}.`,
    reasonKind: "below_threshold",
  };
}

function close(os: AgentOSState, b: Ballot, now: ISODateTime): void {
  const t = tally(b, os.settings);
  Object.assign(b, { status: "closed", closedAt: now, outcome: t.outcome, score: t.score, why: t.why, reasonKind: t.reasonKind });
  publish(os, {
    type: "vote.closed",
    incidentId: b.incidentId,
    idempotencyKey: `vote.closed:${b.id}`,
    actor: { type: "system", id: "consensus", name: "Vote counter" },
    ts: now,
    payload: { ballotId: b.id, outcome: t.outcome, score: t.score ?? null, why: t.why, reasonKind: t.reasonKind },
  });
}

/** Voters who have not answered by the deadline abstain; then the ballot is counted. Runs at the start of every tick. */
export function expireBallots(os: AgentOSState, now: ISODateTime): void {
  for (const b of os.ballots) {
    if (b.status !== "open" || b.deadline > now) continue;
    for (const v of b.voters.filter((id) => !b.votes.some((x) => x.agentId === id))) {
      b.votes.push({ agentId: v, weight: weightOf(v), reason: "No answer before the deadline: abstained.", ts: now, abstained: "timeout" });
    }
    close(os, b, now);
  }
}

/** Snoozed escalation calls whose time is up ring again (the Chief re-escalates to Admin). Runs every tick. */
export function recallSnoozedCalls(os: AgentOSState, now: ISODateTime): void {
  for (const a of os.artifacts) {
    const call = a.kind === "escalation" ? (a.data.call as { status?: string; snoozedUntil?: string; attempts?: number } | undefined) : undefined;
    if (call?.status !== "snoozed" || !call.snoozedUntil || call.snoozedUntil > now) continue;
    publish(os, {
      type: "call.due",
      incidentId: a.incidentId,
      idempotencyKey: `call.due:${a.id}:${call.attempts ?? 1}`,
      actor: { type: "system", id: "calls", name: "Call timer" },
      ts: now,
      payload: { cardId: a.id },
    });
  }
}

const str = (v: unknown, name: string): string => {
  if (typeof v !== "string" || !v.trim()) throw new Error(`Missing ${name}.`);
  return v.trim();
};

export function requestOfIncident(state: AppState, incidentId: string) {
  return state.requests.find((r) => `INC-${r.id}` === incidentId);
}

registerTool("openVote", (state, args, ctx) => {
  const os = ctx.os;
  const voters = [...new Set((args.voters as string[]) ?? [])].filter((v) => v !== ctx.agent.id);
  if (!voters.length) throw new Error("A vote needs voters.");
  const deadline = new Date(new Date(ctx.now).getTime() + os.settings.voteTimeoutMinutes * 60_000).toISOString();
  const b: Ballot = {
    id: nextAgentId(os, "VOTE"),
    incidentId: ctx.incidentId,
    subject: str(args.subject, "subject"),
    riskTags: [...new Set((args.riskTags as string[]) ?? [])].sort(),
    voters,
    votes: [],
    evidence: (args.evidence as Evidence[]) ?? [],
    recommendedAction: typeof args.recommendedAction === "string" ? args.recommendedAction : "Review the incident",
    provisional: !!requestOfIncident(state, ctx.incidentId)?.provisional,
    openedAt: ctx.now,
    deadline,
    status: "open",
    threshold: os.settings.escalateThreshold,
  };
  os.ballots.push(b);
  publish(os, {
    type: "vote.opened",
    incidentId: ctx.incidentId,
    idempotencyKey: `vote.opened:${b.id}`,
    actor: { type: "agent", id: ctx.agent.id, name: ctx.agent.name },
    ts: ctx.now,
    payload: { ballotId: b.id, voters, subject: b.subject, riskTags: b.riskTags, agentId: ctx.agent.id },
  });
  return { state, result: `Opened ${b.id} on “${b.subject}” (${voters.join(", ")})` };
});

registerTool("castVote", (state, args, ctx) => {
  const os = ctx.os;
  const b = os.ballots.find((x) => x.id === args.ballotId);
  if (!b) throw new Error("No such ballot.");
  if (b.status !== "open") throw new Error(`${b.id} is closed.`);
  if (!b.voters.includes(ctx.agent.id)) throw new Error(`${ctx.agent.id} is not a voter on ${b.id}.`);
  if (b.votes.some((v) => v.agentId === ctx.agent.id)) throw new Error(`${ctx.agent.id} already voted.`);
  const risk = typeof args.risk === "number" ? Math.max(0, Math.min(1, args.risk)) : undefined;
  b.votes.push({ agentId: ctx.agent.id, weight: weightOf(ctx.agent.id), reason: str(args.reason, "reason"), ts: ctx.now, ...(risk === undefined ? { abstained: "chose" as const } : { risk }) });
  if (b.voters.every((v) => b.votes.some((x) => x.agentId === v))) close(os, b, ctx.now);
  return { state, result: risk === undefined ? `Abstained on ${b.id}` : `Voted ${risk.toFixed(2)} on ${b.id}` };
});

/** Give an agent a vote: it answers vote.opened from its rule table, through the castVote tool (so the rails apply). */
export function withVoting(agent: Agent): Agent {
  return {
    ...agent,
    subscribes: [...agent.subscribes, "vote.opened"],
    allowedTools: [...agent.allowedTools, "castVote"],
    handle(e, ctx) {
      if (e.type !== "vote.opened") return agent.handle(e, ctx);
      const os = (ctx.state as AppState).agentos;
      const b = os.ballots.find((x) => x.id === e.payload.ballotId);
      if (!b || b.status !== "open" || !b.voters.includes(agent.id)) return {};
      const v = assessRisk(agent.id, b, os);
      return { actions: [{ tool: "castVote", args: { ballotId: b.id, reason: v.reason, ...(v.risk === undefined ? {} : { risk: v.risk }) }, idempotencyKey: `vote:${b.id}:${agent.id}`, reason: "Vote" }] };
    },
  };
}

// ------------------------------------------------------------------ Metrics

export interface AgentMetrics {
  incidents: number;
  autonomous: number;
  /** autonomous / incidents (0 when there are none). */
  autonomousRate: number;
  escalationsByReason: Array<{ reason: string; label: string; count: number }>;
  timeToHumanMinutes: { count: number; median?: number; average?: number };
  ballots: number;
  votesPerIncident?: number;
}

export const ESCALATION_REASONS: Record<string, string> = {
  red_zone: "Red zone (always a person)",
  agent_request: "An agent asked for a person",
  threshold: "Weighted risk ≥ threshold",
  split: "Agents disagreed",
  no_quorum: "No quorum",
};

/** Incident-level metrics from the board. Every number is a count of records, shown with its denominator. */
export function agentMetrics(state: AppState): AgentMetrics {
  const os = state.agentos;
  // Red-team runs are self-tests, not work: they never count as incidents resolved by agents.
  const incidents = new Set([...os.messages.map((m) => m.incidentId), ...os.actions.map((a) => a.incidentId), ...os.ballots.map((b) => b.incidentId)].filter((i) => !i.startsWith("INC-REDTEAM")));
  const cards = os.artifacts.filter((a) => a.kind === "escalation");
  const escalated = new Set(cards.map((c) => c.incidentId));
  const autonomous = [...incidents].filter((i) => !escalated.has(i)).length;
  const firstTs = (inc: string) => os.events.find((e) => e.incidentId === inc)?.ts;
  const minutes = cards
    .map((c) => {
      const t0 = firstTs(c.incidentId);
      return t0 ? Math.max(0, (new Date(c.ts).getTime() - new Date(t0).getTime()) / 60_000) : undefined;
    })
    .filter((x): x is number => x !== undefined)
    .sort((a, b) => a - b);
  const median = minutes.length ? (minutes.length % 2 ? minutes[(minutes.length - 1) / 2]! : (minutes[minutes.length / 2 - 1]! + minutes[minutes.length / 2]!) / 2) : undefined;
  const byReason = new Map<string, number>();
  for (const c of cards) {
    const k = String(c.data.reasonKind ?? "agent_request");
    byReason.set(k, (byReason.get(k) ?? 0) + 1);
  }
  const balloted = new Set(os.ballots.map((b) => b.incidentId));
  const cast = os.ballots.reduce((a, b) => a + b.votes.filter((v) => typeof v.risk === "number").length, 0);
  return {
    incidents: incidents.size,
    autonomous,
    autonomousRate: incidents.size ? autonomous / incidents.size : 0,
    escalationsByReason: [...byReason.entries()].map(([reason, count]) => ({ reason, label: ESCALATION_REASONS[reason] ?? reason, count })).sort((a, b) => b.count - a.count),
    timeToHumanMinutes: { count: minutes.length, ...(minutes.length ? { median: Math.round(median! * 10) / 10, average: Math.round((minutes.reduce((a, b) => a + b, 0) / minutes.length) * 10) / 10 } : {}) },
    ballots: os.ballots.length,
    ...(balloted.size ? { votesPerIncident: Math.round((cast / balloted.size) * 10) / 10 } : {}),
  };
}
