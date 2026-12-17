// Chief (#12, orchestrator), Workflow (#7, wraps the engine), Ops liaison (read-only feed), Auditor (checks every action).
import { OPS_FEED_LABEL, OPS_FORECAST, type OpsForecastRow } from "@/data/agentos/ops";
import type { AppState } from "@/lib/engine/types";
import type { Agent, AgentEvent, AgentOutput, ToolCall } from "../types";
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
  role: "Wraps the workflow engine: submits requests, watches overdue steps and reports them with evidence.",
  subscribes: ["workflow.leave_request", "task.overdue", "sla.escalated"],
  allowedTools: ["engine.submitLeave", "engine.submitDocument", "notify"],
  handle(e, ctx) {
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
          type: e.type === "sla.escalated" ? "escalate" : "inform",
          subject: e.type === "sla.escalated" ? `${requestId} escalated: ${str(e, "action")}${again}` : `${requestId} is overdue${again}`,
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
        ? [{ to: "chief", type: "inform", subject: `Sale surge: ${short.reduce((a, g) => a + g.gap, 0)} pickers short across ${short.length} shift(s)`, evidence: short.map((g) => ({ label: `${g.warehouse} ${g.shift}`, value: `need ${g.needed}, have ${g.staffed}` })), confidence: 0.8 }]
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

export const chiefAgent: Agent = {
  id: "chief",
  name: "Chief",
  avatar: "🧭",
  color: "#6a4ce2",
  brief: "#12",
  role: "Orchestrates: routes questions, turns surges into proposals, writes hiring recommendations (never decisions), and sends red zones and escalations to a person.",
  subscribes: ["agent.message", "bot.escalated", "chief.ask", "pipeline.signoff", "candidate.review_requested"],
  allowedTools: ["notify", "saveArtifact", "email", "log", "createTask"],
  handle(e, ctx) {
    const state = ctx.state as AppState;
    if (e.type === "pipeline.signoff") return signOff(state, e);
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
    if (m.type === "escalate") {
      return {
        actions: [
          { tool: "notify", args: { to: "admin", kind: "escalated", title: `Needs a person: ${m.subject}`, body: m.evidence.map((x) => `${x.label}: ${x.value ?? x.ref ?? ""}`).join(" · ") }, idempotencyKey: `chief:notify:${m.id}`, reason: "Escalation goes to a person" },
          { tool: "saveArtifact", args: { id: `ESC-${m.id}`, kind: "escalation", title: m.subject, status: "human_review", data: { from: m.from, evidence: m.evidence, body: m.body ?? "" } }, reason: "Review card" },
        ],
      };
    }
    if (m.from === "ops" && /surge/i.test(m.subject)) {
      return {
        messages: [
          { to: "policy", type: "propose", subject: "Turn on sale-mode leave rules for the surge window", body: "sale mode leave rules", evidence: m.evidence, confidence: 0.7 },
          { to: "human", type: "propose", subject: "Approve sale-mode rules and shift offers", evidence: m.evidence, confidence: 0.7 },
        ],
      };
    }
    return {};
  },
};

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
    role: "Checks every agent action against the permission matrix and logs anomalies.",
    subscribes: ["agent.action", "agent.blocked", "agent.limit"],
    allowedTools: ["flag", "log"],
    handle(e: AgentEvent, ctx) {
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
        if (count > 12) issues.push(`${agentId} took ${count} actions in ${e.incidentId} (more than 12).`);
      }
      const actions: ToolCall[] = issues.map((detail, i) => ({ tool: "flag", args: { detail }, idempotencyKey: `auditor:${e.id}:${i}`, reason: "Anomaly" }));
      return { actions };
    },
  };
}
