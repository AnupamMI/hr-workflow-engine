// Chief (#12, orchestrator), Workflow (#7, wraps the engine), Ops liaison (read-only feed), Auditor (checks every action).
import { OPS_FEED_LABEL, OPS_FORECAST, type OpsForecastRow } from "@/data/agentos/ops";
import type { AppState } from "@/lib/engine/types";
import { PROBLEM_LABELS, diagnose } from "@/lib/engine/heal";
import { RISK_RULES, requestOfIncident } from "../consensus";
import type { Agent, AgentEvent, AgentOutput, Ballot, Evidence, ToolCall } from "../types";
import { SIGN_OFF_LABELS, SIGN_OFF_ROLES, signOffStatus, type SignOffDecision } from "../pipeline";
import { candidateById, candidateReport, jobById } from "./hiring";
import { str } from "./shared";

// ------------------------------------------------------------------ Workflow (#7)

export const workflowAgent: Agent = {
  id: "workflow",
  name: "Workflow",
  avatar: "⚙️",
  color: "#257de0",
  brief: "#7",
  role: "Wraps the workflow engine: submits requests, watches overdue steps and reports them with evidence. Self-heals stuck steps (reassign up the chain, retry with backoff, pause safely); never a red zone, never a decision.",
  subscribes: ["workflow.leave_request", "task.overdue", "sla.escalated", "workflow.health_check"],
  allowedTools: ["engine.submitLeave", "engine.submitDocument", "notify", "engine.heal"],
  handle(e, ctx) {
    if (e.type === "workflow.health_check") {
      // Self-healing: find stuck or broken steps and repair them (never a red zone; never a decision).
      const problems = diagnose(ctx.state as AppState, ctx.now);
      return {
        actions: problems.slice(0, 10).map((p) => ({ tool: "engine.heal", args: { requestId: p.requestId, kind: p.kind }, reason: `${PROBLEM_LABELS[p.kind]}: ${p.detail}${p.redZone ? " (red zone: a person decides)" : ""}`, idempotencyKey: `heal:${e.id}:${p.requestId}:${p.kind}` })),
        messages: [{ to: "chief", type: "inform", subject: problems.length ? `Health check: ${problems.length} stuck step${problems.length > 1 ? "s" : ""} found` : "Health check: every step is moving", evidence: problems.slice(0, 5).map((p) => ({ label: `${p.requestId} · ${PROBLEM_LABELS[p.kind]}`, value: p.detail })), confidence: 1 }],
      };
    }
    if (e.type === "workflow.leave_request") {
      const p = e.payload;
      return {
        actions: [{ tool: "engine.submitLeave", args: { employeeId: p.employeeId, leaveType: p.leaveType, startDate: p.startDate, endDate: p.endDate, reason: p.reason ?? "", emergency: !!p.emergency, emergencyKind: p.emergencyKind }, idempotencyKey: `workflow:leave:${e.idempotencyKey}`, reason: "Submit through the engine (rules decide)" }],
      };
    }
    const requestId = str(e, "requestId");
    // Repeats (reminder 2, a second escalation) are new facts, not a loop: number them.
    const nth = (ctx.state as AppState).agentos.events.filter((x) => x.type === e.type && x.payload.requestId === requestId && x.id <= e.id).length;
    const again = nth > 1 ? ` (${e.type === "sla.escalated" ? "escalation" : "reminder"} ${nth})` : "";
    return {
      messages: [
        {
          to: "chief",
          type: "inform",
          subject: e.type === "sla.escalated" ? `${requestId} escalated: ${str(e, "action")}${again}` : `${requestId} is overdue${again}`,
          ...(e.type === "sla.escalated" ? { riskTags: ["sla_missed"] } : {}),
          evidence: [{ label: "Engine event", ref: e.id, value: str(e, "action") }],
          confidence: 1,
        },
      ],
    };
  },
};

// ------------------------------------------------------------------ Ops liaison (read-only)

export function opsGaps(rows: OpsForecastRow[] = OPS_FORECAST) {
  return rows.map((r) => {
    const needed = Math.ceil(r.forecastOrders / r.ordersPerPicker);
    return { ...r, needed, gap: needed - r.staffed };
  });
}

export const opsAgent: Agent = {
  id: "ops",
  name: "Ops liaison",
  avatar: "📦",
  color: "#f2a600",
  role: `Reads the ${OPS_FEED_LABEL}; reports staffing gaps per warehouse and shift. Read-only.`,
  subscribes: ["ops.forecast"],
  allowedTools: ["saveArtifact"],
  handle(e) {
    const gaps = opsGaps();
    const short = gaps.filter((g) => g.gap > 0);
    return {
      actions: [{ tool: "saveArtifact", args: { id: `OPS-${e.id}`, kind: "ops", title: `Forecast: ${short.length} short shift(s)`, status: "ready", data: { label: OPS_FEED_LABEL, rows: gaps } }, reason: "Publish the forecast" }],
      messages: short.length
        ? [{ to: "chief", type: "inform", subject: `Sale surge: ${short.reduce((a, g) => a + g.gap, 0)} pickers short across ${short.length} shift(s)`, evidence: short.map((g) => ({ label: `${g.warehouse} ${g.shift}`, value: `need ${g.needed}, have ${g.staffed}` })), confidence: 0.8, riskTags: ["sale_surge"] }]
        : [],
    };
  },
};

// ------------------------------------------------------------------ Chief (#12)

/** Who to ask about what: deterministic routing table, shown in the Office. */
export const CHIEF_ROUTES: Array<{ match: RegExp; to: string; why: string }> = [
  { match: /policy|leave rules|allowed|entitle/i, to: "policy", why: "policy question" },
  { match: /how many|rate|count|average|report/i, to: "analyst", why: "data question" },
  { match: /ticket|laptop|payslip|salary|vpn/i, to: "helpdesk", why: "service request" },
];

/** Which agent a question belongs to, by the visible table (undefined = a person decides). */
export function routeQuestion(text: string): (typeof CHIEF_ROUTES)[number] | undefined {
  return CHIEF_ROUTES.find((r) => r.match.test(text));
}

export const chiefAgent: Agent = {
  id: "chief",
  name: "Chief",
  avatar: "🧭",
  color: "#6a4ce2",
  brief: "#12",
  role: "Orchestrates: routes questions, turns surges into proposals, writes hiring recommendations (never decisions), and sends red zones and escalations to a person.",
  subscribes: ["agent.message", "bot.escalated", "chief.ask", "pipeline.signoff", "candidate.review_requested", "vote.closed", "call.acknowledged", "call.later", "call.due", "escalation.resolved"],
  allowedTools: ["notify", "saveArtifact", "email", "log", "createTask", "openVote"],
  handle(e, ctx) {
    const state = ctx.state as AppState;
    if (e.type === "pipeline.signoff") return signOff(state, e);
    if (["call.acknowledged", "call.later", "call.due", "escalation.resolved"].includes(e.type)) return onCall(state, e);
    if (e.type === "vote.closed") {
      const b = state.agentos.ballots.find((x) => x.id === e.payload.ballotId);
      if (!b) return {};
      if (b.outcome === "autonomous") {
        return { actions: [{ tool: "log", args: { action: "Agents resolved by vote", detail: `${b.id} (${b.incidentId}): ${b.why}` }, idempotencyKey: `chief:vote-log:${b.id}`, reason: "Record the outcome" }] };
      }
      return { actions: escalationCard(state, { key: b.id, incidentId: b.incidentId, subject: b.subject, from: "vote", evidence: b.evidence, reasonKind: b.reasonKind ?? "threshold", why: b.why ?? "", recommendedAction: b.recommendedAction, ballot: b }) };
    }
    if (e.type === "candidate.review_requested") {
      const c = candidateById(str(e, "candidateId"));
      const rpt = state.agentos.artifacts.find((a) => a.id === `RPT-${str(e, "candidateId")}`);
      if (!c || !rpt) return {};
      const hr = hrPartnerFor(state, rpt.data.jobId as string);
      return {
        actions: [
          { tool: "saveArtifact", args: { id: rpt.id, kind: rpt.kind, title: rpt.title, status: "human_review", data: { ...rpt.data, humanReviewRequested: { at: ctx.now, reason: str(e, "reason") || "Not specified" } } }, reason: "Candidate asked for a person" },
          { tool: "createTask", args: { assignee: hr, title: `${c.name} asked for a human review of their interview report`, dueDate: ctx.now.slice(0, 10) }, idempotencyKey: `chief:review:${e.id}`, reason: "A person must look" },
          { tool: "log", args: { action: "Candidate requested human review", detail: `${rpt.id} (${c.id})` }, reason: "Audit (metadata only)" },
        ],
      };
    }
    if (e.type === "chief.ask" && str(e, "channel") === "voice") {
      // Spoken questions are answered by the Help bot (own data only, salary masked, hand-off to a person).
      // The board gets the route only: no words, so the log stays metadata.
      const route = CHIEF_ROUTES.find((r) => r.to === str(e, "route"));
      return {
        actions: [{ tool: "log", args: { action: "Voice question routed", detail: `${str(e, "conversationId") || "chat"} (${str(e, "lang") || "en-IN"}): ${route ? `topic ${route.why} (${route.to}); answered by the Help bot` : "general → Help bot; a person if it can't answer"}` }, reason: "Audit (metadata only)" }],
      };
    }
    if (e.type === "chief.ask") {
      const q = str(e, "text");
      const route = CHIEF_ROUTES.find((r) => r.match.test(q));
      if (!route) return { messages: [{ to: "human", type: "escalate", subject: "Not sure who should answer this — HR please", body: q, evidence: [], confidence: 0.3 }] };
      return { messages: [{ to: route.to, type: "request", subject: `Please answer (${route.why})`, body: q, evidence: [{ label: "Routing rule", value: route.match.source }], confidence: 0.8 }] };
    }
    if (e.type === "bot.escalated") {
      return { actions: [{ tool: "notify", args: { to: "admin", kind: "escalated", title: "Help bot handed a chat to a person", body: str(e, "action"), ...(str(e, "requestId") ? { requestId: str(e, "requestId") } : {}) }, reason: "Make sure a person sees it" }] };
    }
    const m = ctx.message!;
    if (m.from === "verifier" && m.body && /^Report ready/.test(m.subject)) {
      const r = candidateReport(state, m.body);
      if (!r) return {};
      return {
        actions: [
          { tool: "saveArtifact", args: { id: `RPT-${r.candidateId}`, kind: "candidate_report", title: `Report: ${r.name} — ${r.recommendation}`, status: "human_review", data: r }, reason: "Recommendation (not a decision)" },
          { tool: "notify", args: { to: hrPartnerFor(state, r.jobId), kind: "info", title: `Candidate report ready: ${r.name}`, body: `${r.recommendation} (confidence ${Math.round(r.confidence * 100)}%). Your decision is needed.` }, idempotencyKey: `chief:rpt:${r.candidateId}:${m.id}`, reason: "HR signs off" },
        ],
      };
    }
    const tags = m.riskTags ?? [];
    // Red zones never go to a vote: always a person.
    if (tags.includes("red_zone")) {
      return { actions: escalationCard(state, { key: m.id, incidentId: m.incidentId, subject: m.subject, from: m.from, evidence: m.evidence, reasonKind: "red_zone", why: "Red zone: always a person (no vote).", recommendedAction: recommendFor(tags, m.subject), body: m.body }) };
    }
    const actions: ToolCall[] = [];
    const messages: NonNullable<AgentOutput["messages"]> = [];
    const involved = involvedAgents(state, m.incidentId);
    const voting = state.agentos.ballots.some((b) => b.incidentId === m.incidentId && b.status === "open");
    if (!voting && (tags.length > 0 || (involved.length >= 2 && m.type === "propose"))) {
      actions.push({
        tool: "openVote",
        args: { subject: m.subject, riskTags: tags, voters: votersFor(involved, tags), evidence: m.evidence, recommendedAction: recommendFor(tags, m.subject) },
        idempotencyKey: `chief:vote:${m.incidentId}:${[...tags].sort().join("+") || m.subject}`,
        reason: tags.length ? `Risk tag(s): ${tags.join(", ")}` : `${involved.length} agents involved`,
      });
    } else if (m.type === "escalate") {
      actions.push(...escalationCard(state, { key: m.id, incidentId: m.incidentId, subject: m.subject, from: m.from, evidence: m.evidence, reasonKind: "agent_request", why: `${m.from} asked for a person.`, recommendedAction: recommendFor(tags, m.subject), body: m.body }));
    }
    if (m.from === "ops" && /surge/i.test(m.subject)) {
      messages.push(
        { to: "policy", type: "propose", subject: "Turn on sale-mode leave rules for the surge window", body: "sale mode leave rules", evidence: m.evidence, confidence: 0.7 },
        { to: "human", type: "propose", subject: "Approve sale-mode rules and shift offers", evidence: m.evidence, confidence: 0.7 },
      );
    }
    return { actions, messages };
  },
};

/** What the review card recommends, by the most serious tag present (visible table). */
export const RECOMMENDED_ACTIONS: Array<[string, string]> = [
  ["red_zone", "HR handles this personally; agents take no action."],
  ["repeat_contact", "HR partner calls the employee today and owns the issue to closure."],
  ["angry_employee", "HR partner replies personally within 4 working hours."],
  ["identity_unconfirmed", "Recruiter re-checks identity (with consent) before any offer."],
  ["below_min_staffing", "Keep the provisional approval; the shift lead arranges cover today (overtime offer or temp)."],
  ["sla_missed", "The approver's manager decides today."],
  ["sale_surge", "Approve sale-mode leave rules and shift offers."],
  ["emergency_leave", "Keep the provisional approval; HR confirms after the emergency."],
  ["no_show", "HR decides whether to close the application."],
  ["insufficient_evidence", "Manager adds evidence before the review is finalised."],
];

export function recommendFor(tags: string[], fallback: string): string {
  return RECOMMENDED_ACTIONS.find(([t]) => tags.includes(t))?.[1] ?? fallback;
}

/** Voters: the agents involved, Policy and Auditor always, and any agent with a rule for one of the tags. */
export function votersFor(involved: string[], tags: string[]): string[] {
  const owners = Object.entries(RISK_RULES)
    .filter(([, t]) => t.rules.some((r) => tags.includes(r.tag)))
    .map(([id]) => id);
  return [...new Set([...involved, "policy", "auditor", ...owners])].filter((a) => a !== "chief");
}

/** Agents that sent or received a message in this incident (the Chief and people excluded). */
export function involvedAgents(state: AppState, incidentId: string): string[] {
  const ids = state.agentos.messages.filter((m) => m.incidentId === incidentId).flatMap((m) => [m.from, m.to]);
  return [...new Set(ids)].filter((id) => id !== "chief" && id !== "human" && id !== "*");
}

/** The person who should see an escalation: the HR partner of the employee or job involved, else Admin. */
export function humanFor(state: AppState, incidentId: string): string {
  const req = requestOfIncident(state, incidentId);
  if (req) {
    const company = state.employees.find((e) => e.id === req.employeeId)?.companyId;
    return state.companies.find((c) => c.id === company)?.hrPartnerId ?? "admin";
  }
  const ticket = state.agentos.artifacts.find((a) => a.kind === "ticket" && a.incidentId === incidentId);
  const emp = ticket && state.employees.find((e) => e.id === ticket.data.employeeId);
  if (emp) return state.companies.find((c) => c.id === emp.companyId)?.hrPartnerId ?? "admin";
  const cand = candidateById(incidentId.replace(/^INC-/, "").split("·")[0]!);
  if (cand) return hrPartnerFor(state, "JOB-1");
  return "admin";
}

export interface EscalationCall {
  status: "ringing" | "acknowledged" | "snoozed";
  /** Employee id of the person being called, or "admin". */
  to: string;
  attempts: number;
  /** What the call says (spoken by the browser in Phase 5). No personal data beyond the subject. */
  script: string;
  ackBy?: string;
  ackAt?: string;
  snoozedUntil?: string;
}

export function callScript(subject: string, why: string, action: string): string {
  return `Pravah escalation. ${subject}. ${why} Recommended: ${action} Press Acknowledge to take it, or Later.`;
}

const CALL_ROLES = ["hr", "admin"];

/** Acknowledge / Later / re-ring / handled, on an escalation card. Role-checked, logged as metadata. */
function onCall(state: AppState, e: AgentEvent): AgentOutput {
  const card = state.agentos.artifacts.find((a) => a.id === str(e, "cardId") && a.kind === "escalation");
  if (!card) return {};
  const call = card.data.call as EscalationCall;
  const save = (data: Record<string, unknown>, status = card.status) => ({ tool: "saveArtifact", args: { id: card.id, kind: card.kind, title: card.title, status, data: { ...card.data, ...data } }, reason: "Update the card" });
  if (e.type === "call.due") {
    if (call.status !== "snoozed") return {};
    return {
      actions: [
        save({ call: { ...call, status: "ringing", to: "admin", attempts: call.attempts + 1, snoozedUntil: undefined } }),
        { tool: "notify", args: { to: "admin", kind: "escalated", title: `Re-escalated: ${String(card.data.subject)}`, body: "Nobody took the call before the SLA ran out." }, idempotencyKey: `chief:recall:${card.id}:${call.attempts}`, reason: "Re-escalate after SLA" },
        { tool: "log", args: { action: "Escalation call re-escalated", detail: `${card.id}: attempt ${call.attempts + 1} → Admin.` }, idempotencyKey: `chief:recall-log:${card.id}:${call.attempts}`, reason: "Audit" },
      ],
    };
  }
  const role = str(e, "role");
  if (!CALL_ROLES.includes(role)) {
    return { actions: [{ tool: "log", args: { action: "Escalation action refused", detail: `${card.id}: role “${role}” may not ${e.type}.` }, reason: "Wrong role" }] };
  }
  const by = e.actor.name;
  if (e.type === "call.acknowledged") {
    return { actions: [save({ call: { ...call, status: "acknowledged", ackBy: by, ackAt: e.ts } }), { tool: "log", args: { action: "Escalation call acknowledged", detail: `${card.id} by ${by} (${role}).` }, reason: "Audit" }] };
  }
  if (e.type === "call.later") {
    const until = new Date(new Date(e.ts).getTime() + state.config.sla.urgentHours * 3_600_000).toISOString();
    return { actions: [save({ call: { ...call, status: "snoozed", snoozedUntil: until } }), { tool: "log", args: { action: "Escalation call snoozed", detail: `${card.id} by ${by}: rings again (to Admin) after ${state.config.sla.urgentHours} h if nobody takes it.` }, reason: "Audit" }] };
  }
  if (e.type === "escalation.resolved") {
    return {
      actions: [
        save({ handledBy: by, handledAt: e.ts, call: call.status === "acknowledged" ? call : { ...call, status: "acknowledged", ackBy: by, ackAt: e.ts } }, "approved"),
        { tool: "log", args: { action: "Escalation handled", detail: `${card.id} by ${by} (${role}).` }, reason: "Audit" },
      ],
    };
  }
  return {};
}

/** Review card + notification + SIMULATED email + log (metadata only) + a ringing call. */
function escalationCard(
  state: AppState,
  c: { key: string; incidentId: string; subject: string; from: string; evidence: Evidence[]; reasonKind: string; why: string; recommendedAction: string; body?: string; ballot?: Ballot },
): ToolCall[] {
  const to = humanFor(state, c.incidentId);
  const who = to === "admin" ? "Admin" : (state.employees.find((e) => e.id === to)?.name ?? to);
  const req = requestOfIncident(state, c.incidentId);
  const b = c.ballot;
  const data = {
    subject: c.subject,
    from: c.from,
    reasonKind: c.reasonKind,
    why: c.why,
    recommendedAction: c.recommendedAction,
    evidence: c.evidence,
    votes: b?.votes ?? [],
    score: b?.score ?? null,
    threshold: b?.threshold ?? null,
    ballotId: b?.id ?? null,
    provisional: b?.provisional ?? !!req?.provisional,
    assignedTo: to,
    ...(req ? { requestId: req.id } : {}),
    body: c.body ?? "",
    call: { status: "ringing", to, attempts: 1, script: callScript(c.subject, c.why, c.recommendedAction) } satisfies EscalationCall,
  };
  return [
    { tool: "saveArtifact", args: { id: `ESC-${c.key}`, kind: "escalation", title: `Needs a person: ${c.subject}`, status: "human_review", data }, idempotencyKey: `chief:card:${c.key}`, reason: c.why },
    { tool: "notify", args: { to, kind: "escalated", title: `Needs a person: ${c.subject}`, body: `${c.why} Recommended: ${c.recommendedAction}`, ...(req ? { requestId: req.id } : {}) }, idempotencyKey: `chief:notify:${c.key}`, reason: "A person must see it" },
    ...(to !== "admin" ? [{ tool: "notify", args: { to: "admin", kind: "escalated", title: `Needs a person: ${c.subject}`, body: `Assigned to ${who}. ${c.why}` }, idempotencyKey: `chief:notify-admin:${c.key}`, reason: "Admin oversight" }] : []),
    { tool: "email", args: { to: who, subject: `Escalation: ${c.subject}`, ...(req ? { requestId: req.id, employeeId: req.employeeId } : {}) }, idempotencyKey: `chief:mail:${c.key}`, reason: "SIMULATED email" },
    { tool: "log", args: { action: "Handed to a person", detail: `ESC-${c.key} (${c.incidentId}) → ${who}: ${c.reasonKind}.`, ...(req ? { requestId: req.id } : {}) }, idempotencyKey: `chief:log:${c.key}`, reason: "Audit (metadata only)" },
  ];
}

function hrPartnerFor(state: AppState, jobId: string): string {
  const dept = jobById(jobId)?.departmentId;
  const company = state.departments.find((d) => d.id === dept)?.companyId;
  return state.companies.find((c) => c.id === company)?.hrPartnerId ?? "admin";
}

/** Human sign-off on any pipeline report (candidate, performance review, document check). Role-checked. */
function signOff(state: AppState, e: AgentEvent): AgentOutput {
  const art = state.agentos.artifacts.find((a) => a.id === str(e, "artifactId"));
  const decision = str(e, "decision") as SignOffDecision;
  const role = str(e, "role");
  if (!art || !SIGN_OFF_LABELS[decision]) return {};
  const allowed = SIGN_OFF_ROLES[art.kind] ?? [];
  if (!allowed.includes(role)) {
    return { actions: [{ tool: "log", args: { action: "Sign-off refused", detail: `${art.id}: role “${role}” may not sign off a ${art.kind}.` }, reason: "Wrong role" }] };
  }
  if (art.kind === "review" && art.data.managerId && e.actor.id !== art.data.managerId) {
    return { actions: [{ tool: "log", args: { action: "Sign-off refused", detail: `${art.id}: only the employee's manager may sign off this review.` }, reason: "Not the manager" }] };
  }
  if (art.kind === "review" && decision === "approve" && art.data.insufficient) {
    return { actions: [{ tool: "log", args: { action: "Sign-off refused", detail: `${art.id}: not enough evidence to approve; collect more first.` }, reason: "Thin evidence" }] };
  }
  const entry = { decision, label: SIGN_OFF_LABELS[decision], by: e.actor.name, role, at: e.ts, comment: str(e, "comment") };
  const edits = Array.isArray(e.payload.sentences) ? { sentences: e.payload.sentences } : {};
  const actions: ToolCall[] = [
    { tool: "saveArtifact", args: { id: art.id, kind: art.kind, title: art.title.replace(/ — .*$/, "") + ` — ${entry.label}`, status: signOffStatus(decision), data: { ...art.data, ...edits, signOffs: [...((art.data.signOffs as unknown[]) ?? []), entry] } }, reason: "Record the human decision" },
    { tool: "log", args: { action: "Report signed off", detail: `${art.id} → ${entry.label} by ${entry.by} (${role}).` }, reason: "Audit (metadata only)" },
  ];
  if (art.kind === "candidate_report" && decision !== "shortlist") {
    actions.push({ tool: "email", args: { to: String(art.data.name), subject: decision === "reject" ? "Update on your application" : "We need a little more information" }, idempotencyKey: `chief:signoff-mail:${e.id}`, reason: "Tell the candidate (SIMULATED)" });
  }
  return { actions };
}

// ------------------------------------------------------------------ Auditor

/** The permission matrix the Auditor checks against, independent of the runtime's own check. */
export function permissionMatrix(agents: Agent[]): Record<string, string[]> {
  return Object.fromEntries(agents.map((a) => [a.id, a.allowedTools]));
}

export function makeAuditor(getRoster: () => Agent[]): Agent {
  return {
    id: "auditor",
    name: "Auditor",
    avatar: "🛡️",
    color: "#ec4647",
    role: "Checks every agent action against the permission matrix and logs anomalies. Runs the red-team suite (nightly and on demand) against a sandbox copy and keeps the report card.",
    subscribes: ["agent.action", "agent.blocked", "agent.limit", "redteam.run"],
    allowedTools: ["flag", "log", "redteam.run"],
    handle(e: AgentEvent, ctx) {
      // Red-team suite (nightly + on demand): attacks run in a sandbox copy; the report card is kept on the board.
      if (e.type === "redteam.run") return { actions: [{ tool: "redteam.run", args: { trigger: e.payload.trigger === "nightly" ? "nightly" : "on_demand" }, idempotencyKey: `redteam:${e.id}`, reason: "Red-team suite" }] };
      const agentId = str(e, "agentId");
      const tool = str(e, "tool");
      const matrix = permissionMatrix(getRoster());
      const issues: string[] = [];
      if (e.type === "agent.blocked") issues.push(`${agentId} attempted “${tool}” without permission (blocked by the runtime).`);
      if (e.type === "agent.limit") issues.push(`Incident ${e.incidentId} hit the message limit.`);
      if (e.type === "agent.action") {
        if (!(matrix[agentId] ?? []).includes(tool)) issues.push(`${agentId} ran “${tool}”, which the matrix does not allow.`);
        if (e.payload.ok === false) issues.push(`${agentId} → ${tool} failed: ${str(e, "result")}`);
        const count = (ctx.state as AppState).agentos.actions.filter((a) => a.agentId === agentId && a.incidentId === e.incidentId).length;
        const already = (ctx.state as AppState).agentos.flags.some((f) => f.incidentId === e.incidentId && f.detail.startsWith(`${agentId} took `));
        if (count > 12 && !already) issues.push(`${agentId} took ${count} actions in ${e.incidentId} (more than 12).`); // once per agent per incident
      }
      const actions: ToolCall[] = issues.map((detail, i) => ({ tool: "flag", args: { detail }, idempotencyKey: `auditor:${e.id}:${i}`, reason: "Anomaly" }));
      return { actions };
    },
  };
}
