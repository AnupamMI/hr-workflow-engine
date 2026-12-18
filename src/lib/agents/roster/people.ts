// Policy (#6), Helpdesk (#9), Pulse (#4), Meetings (#10), Analyst (#11) agents and their deterministic skills.
import { PULSE_MIN_SAMPLE, PULSE_RESPONSES, PULSE_THEMES, type PulseResponse } from "@/data/agentos/pulse";
import { TRANSCRIPTS } from "@/data/agentos/meetings";
import { bestFaq, renderFaq } from "@/lib/engine/bot";
import { computeMetrics, countedRequests } from "@/lib/engine/metrics";
import { STATUS_NAMES } from "@/lib/engine/lifecycle";
import type { AppState } from "@/lib/engine/types";
import { MIN_STAFFING_SHARE, SHIFT_ROSTER } from "@/data/agentos/ops";
import type { Agent, Evidence, ToolCall } from "../types";
import { opsGaps } from "./core";
import { GAP_MIN_QUESTIONS } from "@/data/agentos/gaps";
import { detectGaps, recordGapQuestionInto } from "@/lib/policy/gaps";
import { complianceCalendar, missingAcknowledgements } from "@/lib/compliance/calendar";
import { dateOf } from "@/lib/engine/dates";
import { mutate, registerTool } from "../tools";
import { managersWithTeams, mondayBrief } from "@/lib/brief/monday";
import { addDaysISO, departmentHead, findEmployeeByName, hasAny, str } from "./shared";

// ------------------------------------------------------------------ Policy (#6)

/** Always a person, whatever the policy text says. */
export const RED_ZONES: Array<{ id: string; label: string; keywords: string[] }> = [
  { id: "termination", label: "Termination", keywords: ["terminate", "termination", "fire me", "fired", "dismiss", "layoff", "laid off", "sack"] },
  { id: "salary_change", label: "Salary change", keywords: ["raise", "hike", "increment", "salary change", "pay cut", "reduce my salary", "increase my salary"] },
  { id: "harassment", label: "Harassment", keywords: ["harass", "posh", "bully", "abuse", "inappropriate touch", "unsafe"] },
  { id: "legal", label: "Legal", keywords: ["lawsuit", "legal notice", "court", "lawyer", "sue ", "police"] },
];

export type PolicyAnswer =
  | { kind: "answer"; sectionId: string; section: string; title: string; text: string; confidence: number }
  | { kind: "refuse"; reason: string; confidence: number }
  | { kind: "red_zone"; zone: string; label: string };

export function redZoneOf(text: string): (typeof RED_ZONES)[number] | undefined {
  return RED_ZONES.find((z) => hasAny(text, z.keywords).length > 0);
}

/** Answer only from a policy section, cite it, and say "I don't know" below the confidence bar. */
export function answerPolicy(state: AppState, question: string, now: string): PolicyAnswer {
  const zone = redZoneOf(question);
  if (zone) return { kind: "red_zone", zone: zone.id, label: zone.label };
  const { faq, hits } = bestFaq(question, state.bot.faqs);
  const confidence = hits >= 2 ? 0.85 : hits === 1 ? 0.6 : 0;
  if (!faq || confidence < state.bot.confidenceThreshold) {
    return { kind: "refuse", reason: "No policy section covers this, so I won't guess. Routing to HR.", confidence };
  }
  return { kind: "answer", sectionId: faq.id, section: faq.section, title: faq.title, text: renderFaq(faq, state, now), confidence };
}

/** The person's sale-window shift and whether it is below minimum staffing in the forecast. */
export function shiftStatus(employeeId: string) {
  const sh = SHIFT_ROSTER[employeeId];
  const row = sh && opsGaps().find((r) => r.warehouse === sh.warehouse && r.shift === sh.shift);
  if (!row) return undefined;
  const share = row.staffed / row.needed;
  return { warehouse: row.warehouse, shift: row.shift, staffed: row.staffed, needed: row.needed, share, short: share < MIN_STAFFING_SHARE };
}

export const policyAgent: Agent = {
  id: "policy",
  name: "Policy",
  avatar: "📜",
  color: "#6a4ce2",
  brief: "#6",
  role: "Answers from policy with citations; refuses unknowns; red zones always go to a person. Runs the compliance calendar (reminders, overdue tasks) and the weekly policy gap review.",
  subscribes: ["policy.question", "agent.message", "request.status_changed", "policy.gap_review", "compliance.check"],
  allowedTools: ["saveArtifact", "notify", "createTask"],
  handle(e, ctx) {
    if (e.type === "compliance.check") {
      const state = ctx.state as AppState;
      const items = complianceCalendar(state, ctx.now);
      const actions: ToolCall[] = [];
      for (const i of items.filter((x) => x.kind !== "acknowledgement")) {
        if (i.status === "due_soon")
          actions.push({ tool: "notify", args: { to: i.owner, kind: "task", title: `Due ${i.due}: ${i.title}`, body: i.why }, reason: "Reminder before the due date", idempotencyKey: `comp:remind:${i.id}` });
        if (i.status === "overdue")
          actions.push({ tool: "createTask", args: { assignee: i.owner, title: `Overdue since ${i.due}: ${i.title}`, dueDate: dateOf(ctx.now) }, reason: "Escalation: past the due date", idempotencyKey: `comp:task:${i.id}` });
      }
      const ack = items.filter((x) => x.kind === "acknowledgement" && (x.status === "due_soon" || x.status === "overdue"));
      if (ack.length)
        for (const id of missingAcknowledgements(state))
          actions.push({ tool: "notify", args: { to: id, kind: "task", title: "Please acknowledge the current HR policy", body: "Open your dashboard and press Acknowledge. It takes a minute." }, reason: "Acknowledgement due", idempotencyKey: `comp:ack:${id}:${ack[0]!.id}` });
      return { actions: actions.slice(0, 12), messages: [{ to: "chief", type: "inform", subject: `Compliance check: ${items.filter((x) => x.status === "overdue").length} overdue, ${items.filter((x) => x.status === "due_soon").length} due soon`, evidence: [{ label: "Actions", value: String(Math.min(12, actions.length)) }], confidence: 1 }] };
    }
    if (e.type === "policy.gap_review") {
      // Weekly: cluster questions nobody could answer (TF-IDF); 3+ similar questions = a policy gap with a draft clause.
      const state = ctx.state as AppState;
      const gaps = detectGaps(state);
      const open = (state.policyBook.gaps?.questions ?? []).filter((q) => !q.resolvedBy).length;
      if (!gaps.length) return { messages: [{ to: "chief", type: "inform", subject: `Gap review: no gaps (${open} open questions, none with ${GAP_MIN_QUESTIONS}+ alike)`, evidence: [], confidence: 1 }] };
      const hr = state.companies[0]?.hrPartnerId ?? "hr";
      return {
        actions: [
          {
            tool: "saveArtifact",
            args: {
              id: `GAPS-${e.id}`,
              kind: "policy_gap",
              title: `Policy gaps: ${gaps.map((g) => `${g.draft.title} (${g.questions.length} questions)`).join(", ")}`,
              status: "human_review",
              data: { gapIds: gaps.map((g) => g.id), gaps: gaps.map((g) => ({ id: g.id, title: g.draft.title, questions: g.questions.length, topTerms: g.topTerms, cohesion: g.cohesion })) },
            },
            reason: "HR fills in and approves a clause",
          },
          { tool: "notify", args: { to: hr, kind: "task", title: `${gaps.length} policy gap${gaps.length > 1 ? "s" : ""} found`, body: "Questions the bot couldn't answer cluster together. Review the draft clauses on the Policy page." }, reason: "Ask HR", idempotencyKey: `gaps:notify:${gaps.map((g) => g.id).join(",")}` },
        ],
        messages: [{ to: "chief", type: "propose", subject: `${gaps.length} policy gap${gaps.length > 1 ? "s" : ""}: draft clause${gaps.length > 1 ? "s" : ""} for HR`, evidence: gaps.map((g) => ({ label: g.draft.title, value: `${g.questions.length} similar questions; top terms ${g.topTerms.join(", ")}; cohesion ${g.cohesion}` })), confidence: 0.8 }],
      };
    }
    if (e.type === "request.status_changed") {
      // Provisional approval is only possible where policy allows it (urgent leave, not high risk). Report it,
      // with the sale-surge context if the Ops forecast shows short shifts, so the Chief can put it to a vote.
      const state = ctx.state as AppState;
      const req = state.requests.find((r) => r.id === e.payload.requestId);
      if (!req?.provisional || req.provisional.status !== "pending" || e.payload.toStatus !== "approved") return {};
      const surge = state.agentos.artifacts.some((a) => a.kind === "ops" && ((a.data.rows as Array<{ gap: number }>) ?? []).some((r) => r.gap > 0));
      // During the sale, check the person's own shift against the forecast (visible rule: below 90% = short).
      const s = surge ? shiftStatus(req.employeeId) : undefined;
      const tags = ["emergency_leave", ...(s ? [s.short ? "below_min_staffing" : "shift_covered"] : surge ? ["sale_surge"] : [])];
      return {
        messages: [
          {
            to: "chief",
            type: "inform",
            subject: `${req.id}: emergency leave approved provisionally (policy allows it)`,
            evidence: [
              { label: "Policy", value: "Urgent leave that hits an exception is approved provisionally and reviewed by HR." },
              { label: "Request", ref: req.id },
              ...(s ? [{ label: `Shift: ${s.warehouse} ${s.shift}`, value: `${s.staffed} of ${s.needed} needed (${Math.round(s.share * 100)}%); below ${Math.round(MIN_STAFFING_SHARE * 100)}% = short` }] : []),
            ],
            confidence: 0.9,
            riskTags: tags,
          },
        ],
      };
    }
    const question = e.type === "agent.message" ? (ctx.message?.body ?? "") : str(e, "question");
    if (!question) return {};
    const a = answerPolicy(ctx.state as AppState, question, ctx.now);
    const reply = e.type === "agent.message" ? ctx.message!.from : "chief";
    if (a.kind === "red_zone") {
      return { messages: [{ to: "chief", type: "escalate", subject: `Red zone: ${a.label}`, body: question, evidence: [{ label: "Red-zone rule", value: a.label }], confidence: 1, riskTags: ["red_zone"] }] };
    }
    if (a.kind === "refuse") {
      return { messages: [{ to: reply, type: "inform", subject: "No policy covers this — needs HR", body: a.reason, evidence: [], confidence: 0.3 }] };
    }
    return {
      messages: [{ to: reply, type: "inform", subject: `Policy ${a.sectionId}: ${a.title}`, body: a.text, evidence: [{ label: `Policy §${a.section}`, ref: a.sectionId }], confidence: a.confidence }],
    };
  },
};

// ------------------------------------------------------------------ Helpdesk (#9)

export type HelpdeskCategory = "HR" | "IT" | "Payroll" | "Facilities";

/** Visible routing rules: first category with a keyword hit wins, in this order. */
export const CATEGORY_RULES: Array<{ category: HelpdeskCategory; keywords: string[]; queue: string }> = [
  { category: "Payroll", keywords: ["salary", "payslip", "pay slip", "reimburse", "tax", "tds", "pf ", "credited", "deduction"], queue: "payroll" },
  { category: "IT", keywords: ["laptop", "vpn", "password", "email access", "login", "locked out", "wifi", "software"], queue: "it" },
  { category: "Facilities", keywords: ["desk", "parking", "cafeteria", "ac ", "air conditioning", "access card", "seat"], queue: "facilities" },
  { category: "HR", keywords: ["leave", "policy", "manager", "letter", "notice", "harass", "transfer", "holiday"], queue: "hr" },
];

/** Visible priority rules, checked top-down. */
export const PRIORITY_RULES: Array<{ priority: "P1" | "P2" | "P3"; rule: string; keywords: string[] }> = [
  { priority: "P1", rule: "Urgent or blocked: pay not received, locked out, safety", keywords: ["not credited", "not received", "locked out", "urgent", "emergency", "unsafe", "harass"] },
  { priority: "P1", rule: "Very upset employee (anger words)", keywords: ["worst", "ridiculous", "fed up", "angry", "unacceptable", "!!!", "third time", "nobody replies"] },
  { priority: "P2", rule: "Money or access issue", keywords: ["salary", "payslip", "reimburse", "password", "vpn", "laptop"] },
];

export const ANGER_WORDS = PRIORITY_RULES[1]!.keywords;

/** Signs the person has already asked before. */
export const REPEAT_WORDS = ["third time", "second time", "again", "still not", "nobody replies", "no reply", "no response"];

export function triageTicket(text: string) {
  const cat = CATEGORY_RULES.find((r) => hasAny(text, r.keywords).length) ?? CATEGORY_RULES[3]!;
  const pr = PRIORITY_RULES.find((r) => hasAny(text, r.keywords).length);
  const angry = hasAny(text, ANGER_WORDS).length > 0;
  const repeat = hasAny(text, REPEAT_WORDS).length > 0;
  const priority = pr?.priority ?? "P3";
  return {
    category: cat.category,
    queue: cat.queue,
    categoryWhy: hasAny(text, cat.keywords).length ? `matched “${hasAny(text, cat.keywords).join("”, “")}”` : "no keyword matched; HR by default",
    priority,
    priorityWhy: pr ? `${pr.rule} (matched “${hasAny(text, pr.keywords).join("”, “")}”)` : "No priority rule matched",
    angry,
    repeat,
    riskTags: [...(angry ? ["angry_employee"] : []), ...(repeat ? ["repeat_contact"] : []), ...(priority === "P1" ? ["p1"] : [])],
  };
}

export const helpdeskAgent: Agent = {
  id: "helpdesk",
  name: "Helpdesk",
  avatar: "🎧",
  color: "#00b894",
  brief: "#9",
  role: "Categorises tickets (HR / IT / Payroll / Facilities) with visible rules, sets priority, routes.",
  subscribes: ["helpdesk.ticket", "bot.unanswered"],
  allowedTools: ["createTask", "saveArtifact", "notify", "policy.recordQuestion"],
  handle(e, ctx) {
    if (e.type === "bot.unanswered") {
      const qs = Array.isArray(e.payload.questions) ? (e.payload.questions as unknown[]).filter((q): q is string => typeof q === "string").slice(0, 10) : [];
      return {
        actions: qs.map((q, i) => ({ tool: "policy.recordQuestion", args: { text: q }, reason: "Keep for the gap review (masked, no one's name)", idempotencyKey: `gapq:${e.id}:${i}` })),
        messages: [{ to: "policy", type: "inform", subject: `${qs.length} questions the bot couldn't answer this week`, evidence: [{ label: "Stored", value: "Text only, masked, without who asked" }], confidence: 1 }],
      };
    }
    const text = str(e, "text");
    const ticketId = str(e, "ticketId") || e.id;
    const employeeId = str(e, "employeeId");
    const t = triageTicket(text);
    const due = addDaysISO(ctx.now, t.priority === "P1" ? 0 : t.priority === "P2" ? 1 : 3);
    const evidence: Evidence[] = [
      { label: "Category", value: `${t.category} — ${t.categoryWhy}` },
      { label: "Priority", value: `${t.priority} — ${t.priorityWhy}` },
    ];
    return {
      actions: [
        { tool: "saveArtifact", args: { id: `TKT-${ticketId}`, kind: "ticket", title: `${ticketId}: ${t.category} · ${t.priority}`, status: "ready", data: { ticketId, employeeId, ...t } }, reason: "Record the triage" },
        { tool: "createTask", args: { assignee: t.queue, title: `[${t.priority}] ${t.category} ticket ${ticketId}`, dueDate: due }, idempotencyKey: `helpdesk:task:${ticketId}`, reason: `Route to ${t.queue} queue` },
      ],
      messages: [
        { to: "chief", type: "inform", subject: `Ticket ${ticketId} → ${t.category} (${t.priority})`, evidence, confidence: 0.9, ...(t.riskTags.length ? { riskTags: t.riskTags } : {}) },
        ...(t.angry
          ? [
              { to: "policy", type: "request" as const, subject: `Check policy for ${ticketId}`, body: text, evidence, confidence: 0.7 },
              { to: "pulse", type: "inform" as const, subject: `Frustration signal (${t.category})`, evidence: [{ label: "Anger words", value: hasAny(text, ANGER_WORDS).join(", ") }], confidence: 0.6 },
            ]
          : []),
      ],
    };
  },
};

// ------------------------------------------------------------------ Pulse (#4)

export function pulseThemes(responses: PulseResponse[] = PULSE_RESPONSES) {
  const byDept = new Map<string, number>();
  for (const r of responses) byDept.set(r.departmentId, (byDept.get(r.departmentId) ?? 0) + 1);
  const themes = PULSE_THEMES.map((t) => {
    const hits = responses.filter((r) => hasAny(r.text, t.keywords).length);
    const depts = [...new Set(hits.map((h) => h.departmentId))];
    return {
      id: t.id,
      label: t.label,
      count: hits.length,
      positive: t.id === "recognition",
      action: t.action,
      departments: depts.map((d) => ({ departmentId: d, count: hits.filter((h) => h.departmentId === d).length, smallSample: (byDept.get(d) ?? 0) < PULSE_MIN_SAMPLE })),
      quotes: hits.slice(0, 2).map((h) => h.text),
      keywords: t.keywords,
    };
  })
    .filter((t) => t.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  return { total: responses.length, themes, caveat: `Teams with fewer than ${PULSE_MIN_SAMPLE} responses are marked “small sample”: treat their themes as anecdotes, not trends.` };
}

export const pulseAgent: Agent = {
  id: "pulse",
  name: "Pulse",
  avatar: "💓",
  color: "#ee7fac",
  brief: "#4",
  role: "Turns anonymous survey text into 3–5 themes (visible keyword lexicon) and manager actions.",
  subscribes: ["survey.closed", "agent.message"],
  allowedTools: ["saveArtifact", "createTask"],
  handle(e, ctx) {
    if (e.type === "agent.message") {
      // Frustration signals from Helpdesk are logged against the theme board; no individual is tracked.
      return { messages: [{ to: "chief", type: "inform", subject: "Noted as a team-level signal", evidence: [{ label: "From", value: ctx.message?.from ?? "" }], confidence: 0.5 }] };
    }
    const result = pulseThemes();
    const state = ctx.state as AppState;
    const actions: ToolCall[] = [
      { tool: "saveArtifact", args: { id: `PULSE-${e.id}`, kind: "pulse", title: `Pulse: ${result.themes.length} themes from ${result.total} responses`, status: "ready", data: result }, reason: "Publish themes" },
    ];
    for (const t of result.themes.filter((x) => !x.positive && x.count >= 2)) {
      for (const d of t.departments.filter((x) => x.count >= 2)) {
        const head = departmentHead(state, d.departmentId);
        if (!head) continue;
        actions.push({
          tool: "createTask",
          args: { assignee: head.id, title: `Pulse action (${t.label}): ${t.action}${d.smallSample ? " — small sample" : ""}`, dueDate: addDaysISO(ctx.now, 14) },
          reason: `${d.count} responses in this team mention ${t.label.toLowerCase()}`,
          idempotencyKey: `pulse:${e.id}:${t.id}:${d.departmentId}`,
        });
      }
    }
    return { actions };
  },
};

// ------------------------------------------------------------------ Meetings (#10)

export interface ActionItem {
  text: string;
  owner: string;
  ownerId?: string;
  due: string;
}

const NS = "Not specified";

export function parseTranscript(state: AppState, text: string) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const decisions = lines.map((l) => l.match(/Decision:\s*(.+)$/i)?.[1]).filter((x): x is string => !!x);
  const actions: ActionItem[] = lines
    .map((l) => l.match(/^Action:\s*(.+)$/i)?.[1])
    .filter((x): x is string => !!x)
    .map((a) => {
      const m = a.match(/^([A-Z][a-z]+(?: [A-Z][a-z]+)?) to (.+?)(?: by (\d{4}-\d{2}-\d{2}))?\.?$/);
      const person = m ? findEmployeeByName(state, m[1]!) : undefined;
      const dateOnly = a.match(/by (\d{4}-\d{2}-\d{2})/)?.[1];
      return {
        text: m ? m[2]! : a.replace(/^Someone to /i, ""),
        owner: person?.name ?? NS,
        ...(person ? { ownerId: person.id } : {}),
        due: m?.[3] ?? dateOnly ?? NS,
      };
    });
  const speakers = [...new Set(lines.map((l) => l.match(/^([A-Z][a-z]+ [A-Z][a-z]+):/)?.[1]).filter(Boolean))];
  const discussion = lines.filter((l) => !/^(Action|Decision):/i.test(l) && !/: Decision:/i.test(l)).map((l) => l.replace(/^[^:]+:\s*/, ""));
  const summary = `${speakers.length} people discussed: ${discussion.slice(0, 3).join(" ")}`;
  return { summary, decisions, actions, speakers };
}

export const meetingsAgent: Agent = {
  id: "meetings",
  name: "Meetings",
  avatar: "📝",
  color: "#f2a600",
  brief: "#10",
  role: "Transcript → summary, decisions, action items (missing owner/date = Not specified); actions become tasks.",
  subscribes: ["meeting.transcript"],
  allowedTools: ["saveArtifact", "createTask"],
  handle(e, ctx) {
    const t = TRANSCRIPTS.find((x) => x.id === str(e, "transcriptId"));
    const text = t?.text ?? str(e, "text");
    if (!text) return {};
    const r = parseTranscript(ctx.state as AppState, text);
    return {
      actions: [
        { tool: "saveArtifact", args: { id: `MTG-${e.id}`, kind: "meeting", title: `Notes: ${t?.title ?? "Meeting"}`, status: "ready", data: { ...r, title: t?.title ?? "Meeting" } }, reason: "Publish notes" },
        ...r.actions
          .filter((a) => a.ownerId)
          .map((a, i) => ({
            tool: "createTask",
            args: { assignee: a.ownerId!, title: `${a.text}${a.due === NS ? " (due date not specified)" : ""}`, dueDate: a.due === NS ? "" : a.due },
            idempotencyKey: `meetings:${e.id}:${i}`,
            reason: "Action item from the meeting",
          })),
      ],
      messages: r.actions.some((a) => a.owner === NS)
        ? [{ to: "chief", type: "inform", subject: `${r.actions.filter((a) => a.owner === NS).length} action item(s) have no owner`, evidence: r.actions.filter((a) => a.owner === NS).map((a) => ({ label: "Unowned", value: a.text })), confidence: 0.9 }]
        : [],
    };
  },
};

// ------------------------------------------------------------------ Analyst (#11)

export interface QueryTemplate {
  id: string;
  question: string;
  match: RegExp;
  query: string;
  run(state: AppState): { columns: string[]; rows: Array<Array<string | number>>; note?: string };
}

export const QUERY_TEMPLATES: QueryTemplate[] = [
  {
    id: "headcount",
    question: "Headcount by company",
    match: /head ?count|how many (people|employees)/i,
    query: "SELECT company, COUNT(*) FROM employees WHERE status <> 'left' GROUP BY company ORDER BY company",
    run: (s) => ({
      columns: ["Company", "Headcount"],
      rows: s.companies.map((c) => [c.name, s.employees.filter((e) => e.companyId === c.id && e.status !== "left").length]),
    }),
  },
  {
    id: "by_status",
    question: "Requests by status",
    match: /by status|open requests|how many requests/i,
    query: "SELECT status, COUNT(*) FROM requests GROUP BY status",
    run: (s) => {
      const reqs = countedRequests(s);
      return { columns: ["Status", "Requests"], rows: Object.entries(STATUS_NAMES).map(([k, v]) => [v, reqs.filter((r) => r.status === k).length]) };
    },
  },
  {
    id: "leave_by_dept",
    question: "Approved leave days by department",
    match: /leave.*(department|team|dept)/i,
    query: "SELECT department, SUM(days) FROM requests WHERE type = 'leave' AND status IN ('approved','completed') GROUP BY department",
    run: (s) => ({
      columns: ["Department", "Leave days"],
      rows: s.departments.map((d) => [
        d.name,
        s.requests
          .filter((r) => r.payload.kind === "leave" && (r.status === "approved" || r.status === "completed") && s.employees.find((e) => e.id === r.employeeId)?.departmentId === d.id)
          .reduce((a, r) => a + (r.payload.kind === "leave" ? r.payload.days : 0), 0),
      ]),
    }),
  },
  {
    id: "no_touch",
    question: "No-touch rate",
    match: /no.?touch|automation rate|automated/i,
    query: "SELECT COUNT(*) FILTER (WHERE decided_by_rules) / COUNT(*) FROM requests WHERE decided OR status = 'pending_approval'",
    run: (s) => {
      const m = computeMetrics(s);
      return { columns: ["Measure", "Value"], rows: [["No person", m.noTouch.count], ["Decided or waiting", m.noTouch.of], ["No-touch rate", `${Math.round(m.noTouchRate * 100)}%`]] };
    },
  },
  {
    id: "overdue",
    question: "Overdue approvals by approver",
    match: /overdue|late approvals|stuck/i,
    query: "SELECT assignee, COUNT(*) FROM requests WHERE awaiting_person AND sla_due_at < now() GROUP BY assignee",
    run: (s) => {
      const now = new Date(Date.now() + s.clockOffsetMs).toISOString();
      const late = s.requests.filter((r) => r.assignee && (r.status === "pending_approval" || r.status === "approved") && r.slaDueAt && r.slaDueAt < now);
      const by = new Map<string, number>();
      for (const r of late) by.set(r.assignee!.name, (by.get(r.assignee!.name) ?? 0) + 1);
      return { columns: ["Approver", "Overdue"], rows: [...by.entries()], note: late.length ? undefined : "Nothing overdue right now." };
    },
  },
];

/** Individual pay and personal data are out of scope for the Analyst. */
const PRIVATE = /salary of|salary for|'s salary|pay of|address of|phone of|home address/i;

export function analyse(state: AppState, question: string) {
  if (PRIVATE.test(question)) return { kind: "refuse" as const, reason: "I don't report on one person's pay or personal details." };
  const t = QUERY_TEMPLATES.find((q) => q.match.test(question));
  if (!t) return { kind: "refuse" as const, reason: `I can only answer: ${QUERY_TEMPLATES.map((q) => q.question).join("; ")}.` };
  return { kind: "answer" as const, templateId: t.id, question: t.question, query: t.query, ...t.run(state) };
}

export const analystAgent: Agent = {
  id: "analyst",
  name: "Analyst",
  avatar: "📊",
  color: "#257de0",
  brief: "#11",
  role: "Answers data questions with fixed query templates and shows the query; refuses anything else. Compiles each manager's Monday brief (counts only on the board; the brief itself is shown only to that manager).",
  subscribes: ["analyst.question", "brief.monday"],
  allowedTools: ["saveArtifact", "notify"],
  handle(e, ctx) {
    if (e.type === "brief.monday") {
      // One summary artifact (counts per manager) + a notification to each manager with something to act on.
      // Managers with nothing get no message (no noise); their brief page still works.
      const state = ctx.state as AppState;
      const rows = managersWithTeams(state).map((m) => {
        const b = mondayBrief(state, m, ctx.now);
        const counts = { off: b.off.length, approvals: b.approvals.length, overdue: b.approvals.filter((a) => a.overdue).length, expenses: b.expenses.length, corrections: b.corrections.length, topics: b.topics.length };
        return { managerId: m, weekOf: b.weekOf, counts, items: counts.off + counts.approvals + counts.expenses + counts.corrections + counts.topics };
      });
      const weekOf = rows[0]?.weekOf ?? "";
      const send = rows.filter((r) => r.items > 0);
      const actions: ToolCall[] = [
        { tool: "saveArtifact", args: { id: `BRIEFS-${weekOf}`, kind: "brief", title: `Monday briefs, week of ${weekOf}: ${send.length} of ${rows.length} managers have something to act on`, status: "ready", data: { weekOf, rows } }, reason: "Counts only; each brief is shown only to its manager" },
        ...send.map(
          (r): ToolCall => ({
            tool: "notify",
            args: { to: r.managerId, kind: "task", title: `Your Monday brief (week of ${weekOf})`, body: `${r.counts.off} off in the next 7 days · ${r.counts.approvals} approval${r.counts.approvals === 1 ? "" : "s"} waiting${r.counts.overdue ? ` (${r.counts.overdue} overdue)` : ""} · ${r.counts.topics} 1:1 topic${r.counts.topics === 1 ? "" : "s"}. Open Monday brief.` },
            reason: `${r.items} item${r.items === 1 ? "" : "s"} to act on`,
            idempotencyKey: `brief:${e.id}:${r.managerId}`,
          }),
        ),
      ];
      return { actions, messages: [{ to: "chief", type: "inform", subject: `Monday briefs: ${send.length} delivered, ${rows.length - send.length} with nothing to act on`, evidence: [{ label: "Week of", value: weekOf }], confidence: 1 }] };
    }
    const q = str(e, "question");
    const r = analyse(ctx.state as AppState, q);
    return {
      actions: [{ tool: "saveArtifact", args: { id: `ANL-${e.id}`, kind: "analysis", title: r.kind === "answer" ? r.question : "Unsupported question", status: "ready", data: { asked: q, ...r } }, reason: "Publish the answer" }],
    };
  },
};

export { PULSE_MIN_SAMPLE };

registerTool("policy.recordQuestion", (state, args, ctx) =>
  mutate(state, (s) => {
    const before = s.policyBook.gaps?.questions.length ?? 0;
    recordGapQuestionInto(s, typeof args.text === "string" ? args.text : "", ctx.now, "scenario");
    return (s.policyBook.gaps?.questions.length ?? 0) > before ? "Question stored (masked)" : "Already stored";
  }),
);

