// Recruiter (#1), Onboarding (#2), Learning (#3), Org (#5), Performance (#8) agents and their deterministic skills.
import { MIN_REVIEW_EVIDENCE, PERFORMANCE_EVIDENCE } from "@/data/agentos/performance";
import { CANDIDATES, JOBS, type Candidate, type JobOpening } from "@/data/agentos/recruiting";
import { DEPARTMENT_NEEDS, EMPLOYEE_SKILLS } from "@/data/agentos/skills";
import { JOINER_DOCUMENTS } from "@/data/agentos/hiring";
import { sha256 } from "../hash";
import { buildReport, scoreAgainst, type CriterionScore, type RecommendationBands, type RubricCriterion, type VerifyFlag } from "../pipeline";
import type { AppState, Employee } from "@/lib/engine/types";
import type { Agent, ToolCall } from "../types";
import { addDaysISO, departmentHead, str } from "./shared";

// ------------------------------------------------------------------ Recruiter (#1)

/** Weights are shown with every score. */
export const FIT_WEIGHTS = { mustHave: 0.6, niceToHave: 0.25, experience: 0.15 } as const;

export function fitScore(job: JobOpening, c: Candidate) {
  const has = (s: string) => c.claimedSkills.includes(s);
  const mustMatched = job.mustHave.filter(has);
  const niceMatched = job.niceToHave.filter(has);
  const parts = {
    mustHave: mustMatched.length / job.mustHave.length,
    niceToHave: job.niceToHave.length ? niceMatched.length / job.niceToHave.length : 0,
    experience: Math.min(1, c.years / job.minYears),
  };
  const score = FIT_WEIGHTS.mustHave * parts.mustHave + FIT_WEIGHTS.niceToHave * parts.niceToHave + FIT_WEIGHTS.experience * parts.experience;
  return {
    candidateId: c.id,
    name: c.name,
    score: Math.round(score * 100) / 100,
    parts,
    matched: [...mustMatched, ...niceMatched],
    missing: job.mustHave.filter((s) => !has(s)),
    explanation: `${mustMatched.length}/${job.mustHave.length} must-have × ${FIT_WEIGHTS.mustHave} + ${niceMatched.length}/${job.niceToHave.length} nice-to-have × ${FIT_WEIGHTS.niceToHave} + experience ${c.years}/${job.minYears} yrs (capped at 1) × ${FIT_WEIGHTS.experience}`,
    note: "Scores use skills the candidate claims; the interview verifies them.",
  };
}

export function interviewQuestions(job: JobOpening, c: Candidate): string[] {
  const missing = job.mustHave.filter((s) => !c.claimedSkills.includes(s));
  const claimed = c.claimedSkills.filter((s) => job.mustHave.includes(s) || job.niceToHave.includes(s));
  // Up to 2 on claimed skills, then gaps, then general ones — always 3.
  const qs = [
    ...claimed.slice(0, 2).map((s) => `Walk me through a production problem you solved with ${s}. What did you measure before and after?`),
    ...missing.map((s) => `The role needs ${s}. How would you get productive with it in your first month?`),
    `Which part of “${job.title}” would you find hardest, and why?`,
    "Tell me about a time you had to learn a new tool quickly for a deadline.",
  ];
  return qs.slice(0, 3);
}

export function rankCandidates(jobId = JOBS[0]!.id) {
  const job = JOBS.find((j) => j.id === jobId)!;
  return { job, ranked: CANDIDATES.map((c) => ({ ...fitScore(job, c), questions: interviewQuestions(job, c) })).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)) };
}

export const recruiterAgent: Agent = {
  id: "recruiter",
  name: "Recruiter",
  avatar: "🧲",
  color: "#257de0",
  brief: "#1",
  role: "Explainable fit scores (matched / missing skills, stated weights) and 3 interview questions per candidate.",
  subscribes: ["job.opened", "agent.message"],
  allowedTools: ["saveArtifact"],
  handle(e, ctx) {
    if (e.type === "agent.message") {
      if (ctx.message?.type !== "propose") return {};
      return { messages: [{ to: ctx.message.from, type: "inform", subject: `${ctx.message.subject}: can open a requisition once HR approves the headcount`, evidence: [{ label: "Proposal", value: ctx.message.subject }], confidence: 0.7 }] };
    }
    const { job, ranked } = rankCandidates(str(e, "jobId") || undefined);
    return {
      actions: [{ tool: "saveArtifact", args: { id: `FIT-${job.id}`, kind: "fit", title: `Shortlist: ${job.title}`, status: "ready", data: { job, ranked, weights: FIT_WEIGHTS } }, reason: "Rank candidates" }],
      messages: [{ to: "chief", type: "propose", subject: `Top candidates for ${job.title}: ${ranked.slice(0, 3).map((r) => `${r.name} (${r.score})`).join(", ")}`, evidence: ranked.slice(0, 3).map((r) => ({ label: r.name, value: r.explanation })), confidence: 0.75 }],
    };
  },
};

// ------------------------------------------------------------------ Onboarding (#2)

export interface ChecklistItem {
  title: string;
  owner: string;
  ownerLabel: string;
  due: string;
  kind: "people" | "it" | "document";
}

export function onboardingChecklist(state: AppState, hire: { employeeId?: string; name: string; managerId: string; departmentId: string; startDate: string; companyId: string }): ChecklistItem[] {
  const hr = state.companies.find((c) => c.id === hire.companyId)?.hrPartnerId ?? "hr";
  const buddy = state.employees.find((e) => e.departmentId === hire.departmentId && e.id !== hire.managerId && e.status === "active");
  const name = (id: string) => state.employees.find((e) => e.id === id)?.name ?? id;
  const at = (n: number) => addDaysISO(hire.startDate, n);
  return [
    { title: `Send welcome pack and offer letter copy to ${hire.name}`, owner: hr, ownerLabel: name(hr), due: at(-5), kind: "document" },
    { title: `Verify ID and education documents for ${hire.name}`, owner: hr, ownerLabel: name(hr), due: at(0), kind: "document" },
    { title: `Laptop ready for ${hire.name}`, owner: "it", ownerLabel: "IT queue", due: at(-2), kind: "it" },
    { title: `Email, VPN and tool accounts for ${hire.name}`, owner: "it", ownerLabel: "IT queue", due: at(-1), kind: "it" },
    { title: `Day-1 welcome 1:1 with ${hire.name}`, owner: hire.managerId, ownerLabel: name(hire.managerId), due: at(0), kind: "people" },
    ...(buddy ? [{ title: `Be ${hire.name}'s onboarding buddy (first 30 days)`, owner: buddy.id, ownerLabel: buddy.name, due: at(0), kind: "people" as const }] : []),
    { title: `30-day check-in with ${hire.name}`, owner: hire.managerId, ownerLabel: name(hire.managerId), due: at(30), kind: "people" },
  ];
}

export const DOC_BANDS: RecommendationBands = {
  high: "Documents consistent — HR to sign off",
  mid: "Minor mismatch — HR to check",
  low: "Mismatch — HR to check before Day 1",
  thin: "Documents missing — ask the joiner",
};

const DOC_FIELDS: Array<[string, string]> = [
  ["name", "Name"],
  ["dateOfBirth", "Date of birth"],
  ["degree", "Degree"],
  ["idLast4", "ID (last 4 digits)"],
];

/** Same pipeline, for joiner documents: declared vs read from the document (SIMULATED reader). */
export function documentCheck(declared: Record<string, string>, extracted: Record<string, string>) {
  const rows = DOC_FIELDS.map(([key, label]) => ({ key, label, declared: declared[key] ?? "", extracted: extracted[key] ?? "", match: !!declared[key] && declared[key] === extracted[key] }));
  const matched = rows.filter((r) => r.match);
  const score: CriterionScore = {
    criterionId: "documents",
    label: "Declared details match the documents",
    score: Math.round((4 * matched.length) / rows.length),
    level: `${matched.length} of ${rows.length} fields match`,
    hits: matched.map((r) => ({ signal: `${r.label} matches`, quote: `${r.label}: ${r.extracted}` })),
  };
  const flags: VerifyFlag[] = rows.filter((r) => !r.match).map((r) => ({ id: `doc:${r.key}`, severity: "warning", text: `${r.label}: declared “${r.declared || "—"}”, document shows “${r.extracted || "—"}”.`, evidence: [] }));
  return { rows, ...buildReport({ fit: matched.length / rows.length, scores: [score], flags, minEvidence: 1, bands: DOC_BANDS }), reader: "SIMULATED document reader (no file leaves the browser)" };
}

export const onboardingAgent: Agent = {
  id: "onboarding",
  name: "Onboarding",
  avatar: "🎒",
  color: "#f47230",
  brief: "#2",
  role: "Starts the joiner workflow and a checklist with owners and due dates (documents, IT, people).",
  subscribes: ["employee.hired", "onboarding.documents"],
  allowedTools: ["engine.startJoiner", "createTask", "saveArtifact"],
  handle(e, ctx) {
    if (e.type === "onboarding.documents") {
      const name = str(e, "joinerName");
      const docs = JOINER_DOCUMENTS[name];
      if (!docs) return {};
      const r = documentCheck(docs.declared, docs.extracted);
      return { actions: [{ tool: "saveArtifact", args: { id: `DOC-${name.replace(/\s+/g, "-")}`, kind: "doc_check", title: `Documents: ${name} — ${r.recommendation}`, status: "human_review", data: { name, ...r } }, reason: "HR signs off" }] };
    }
    const p = e.payload as Record<string, string | number>;
    const hire = { name: String(p.name), managerId: String(p.managerId), departmentId: String(p.departmentId), startDate: String(p.startDate), companyId: String(p.companyId) };
    const items = onboardingChecklist(ctx.state as AppState, hire);
    const actions: ToolCall[] = [
      {
        tool: "engine.startJoiner",
        args: { name: hire.name, email: String(p.email), title: String(p.title), jobFamily: String(p.jobFamily), companyId: hire.companyId, departmentId: hire.departmentId, managerId: hire.managerId, bandId: String(p.bandId), salary: Number(p.salary), startDate: hire.startDate, location: String(p.location) },
        idempotencyKey: `onboarding:joiner:${e.id}`,
        reason: "Joiner workflow (accounts, payroll, courses) in the engine",
      },
      ...items.map((it, i) => ({ tool: "createTask", args: { assignee: it.owner, title: it.title, dueDate: it.due }, idempotencyKey: `onboarding:${e.id}:${i}`, reason: `Checklist (${it.kind})` })),
      { tool: "saveArtifact", args: { id: `ONB-${e.id}`, kind: "onboarding", title: `Onboarding: ${hire.name}`, status: "ready", data: { hire, items } }, reason: "Publish the checklist" },
    ];
    return {
      actions,
      messages: [{ to: "learning", type: "request", subject: `Prepare a first-week module for ${hire.name}`, body: String(p.title), evidence: [{ label: "Start date", value: hire.startDate }], confidence: 0.8 }],
    };
  },
};

// ------------------------------------------------------------------ Learning (#3)

export interface Mcq {
  question: string;
  options: string[];
  answer: number;
  source: string;
}

const STOP = new Set(["about", "after", "before", "their", "there", "which", "would", "should", "every", "these", "those", "within", "where", "while"]);

/** Key term of a sentence: a number if any, else its longest content word. */
function keyTerm(sentence: string): string | undefined {
  const num = sentence.match(/\b\d[\d,.%]*\b/)?.[0];
  if (num) return num;
  return (sentence.match(/[A-Za-z][A-Za-z-]{5,}/g) ?? []).filter((w) => !STOP.has(w.toLowerCase())).sort((a, b) => b.length - a.length || a.localeCompare(b))[0];
}

export function buildModule(title: string, text: string) {
  const sentences = text.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.split(" ").length >= 6);
  const withTerm = sentences.map((s) => ({ s, term: keyTerm(s) })).filter((x): x is { s: string; term: string } => !!x.term);
  const terms = [...new Set(withTerm.map((x) => x.term))];
  const mcqs: Mcq[] = withTerm.slice(0, 5).map(({ s, term }) => {
    const distractors = terms.filter((t) => t !== term).sort((a, b) => sha256(a + s).localeCompare(sha256(b + s))).slice(0, 3);
    const options = [term, ...distractors].sort((a, b) => sha256(a).localeCompare(sha256(b)));
    return { question: s.replace(term, "_____"), options, answer: options.indexOf(term), source: s };
  });
  return {
    title,
    summary: sentences.slice(0, 3),
    mcqs,
    note: mcqs.length < 5 ? `Only ${mcqs.length} questions: the text is short.` : undefined,
  };
}

export function gradeAnswers(mcqs: Mcq[], answers: number[]) {
  const correct = mcqs.filter((q, i) => answers[i] === q.answer).length;
  return { correct, total: mcqs.length, passed: correct >= Math.ceil(mcqs.length * 0.6) };
}

export const DEFAULT_LEARNING_TEXT = `Sale-mode leave rules apply from 20 December to 5 January. During sale mode, at most 2 people per team can be on planned leave on the same day. Emergency leave is always allowed and is approved provisionally within 4 hours. Shift swaps must be agreed by both employees and approved by the shift lead. Overtime above 8 hours a week needs finance approval before the shift starts. Every picker completes the safety refresher before their first sale shift.`;

export const learningAgent: Agent = {
  id: "learning",
  name: "Learning",
  avatar: "🎓",
  color: "#008a17",
  brief: "#3",
  role: "Turns a text into a module with 5 multiple-choice questions; tracks progress.",
  subscribes: ["learning.source", "learning.answer", "agent.message"],
  allowedTools: ["saveArtifact", "createTask"],
  handle(e, ctx) {
    if (e.type === "learning.answer") {
      const art = (ctx.state as AppState).agentos.artifacts.find((a) => a.id === str(e, "moduleId"));
      if (!art) return {};
      const mcqs = (art.data.mcqs as Mcq[]) ?? [];
      const g = gradeAnswers(mcqs, (e.payload.answers as number[]) ?? []);
      const progress = { ...((art.data.progress as Record<string, unknown>) ?? {}), [str(e, "employeeId")]: g };
      return { actions: [{ tool: "saveArtifact", args: { id: art.id, kind: art.kind, title: art.title, status: art.status, data: { ...art.data, progress } }, idempotencyKey: `learning:grade:${e.id}`, reason: "Record progress" }] };
    }
    const title = e.type === "agent.message" ? `First week: ${ctx.message?.body ?? "new joiner"}` : str(e, "title") || "Module";
    const text = e.type === "agent.message" ? DEFAULT_LEARNING_TEXT : str(e, "text") || DEFAULT_LEARNING_TEXT;
    const m = buildModule(title, text);
    const assignees = ((e.payload.assignees as string[]) ?? []).filter(Boolean);
    return {
      actions: [
        { tool: "saveArtifact", args: { id: `LRN-${e.id}`, kind: "module", title: m.title, status: "ready", data: { ...m, assignees, progress: {} } }, reason: "Publish the module" },
        ...assignees.map((a) => ({ tool: "createTask", args: { assignee: a, title: `Complete module: ${m.title}`, dueDate: addDaysISO(ctx.now, 7) }, idempotencyKey: `learning:${e.id}:${a}`, reason: "Assign the module" })),
      ],
    };
  },
};

// ------------------------------------------------------------------ Org (#5)

export function orgTree(state: AppState) {
  type Node = { id: string; name: string; title: string; reports: Node[] };
  const active = state.employees.filter((e) => e.status !== "left");
  const build = (e: Employee): Node => ({ id: e.id, name: e.name, title: e.title, reports: active.filter((x) => x.managerId === e.id).map(build) });
  return active.filter((e) => !e.managerId || !active.some((x) => x.id === e.managerId)).map(build);
}

export function skillCoverage(state: AppState) {
  const rows = Object.entries(DEPARTMENT_NEEDS).flatMap(([departmentId, needs]) =>
    needs.map((n) => {
      const holders = state.employees.filter((e) => e.departmentId === departmentId && e.status !== "left" && (EMPLOYEE_SKILLS[e.id] ?? []).includes(n.skill));
      return { departmentId, department: state.departments.find((d) => d.id === departmentId)?.name ?? departmentId, skill: n.skill, min: n.min, have: holders.length, holders: holders.map((h) => h.name), shortfall: Math.max(0, n.min - holders.length) };
    }),
  );
  const gaps = rows
    .filter((r) => r.shortfall > 0)
    .sort((a, b) => b.shortfall - a.shortfall || a.have - b.have || a.departmentId.localeCompare(b.departmentId))
    .slice(0, 2)
    .map((g) => ({ ...g, rule: `${g.department} needs ≥ ${g.min} people with “${g.skill}”; has ${g.have}${g.have === 1 ? " (single point of failure)" : ""}.` }));
  return { rows, gaps };
}

export const orgAgent: Agent = {
  id: "org",
  name: "Org",
  avatar: "🌳",
  color: "#6a4ce2",
  brief: "#5",
  role: "Org tree and skill coverage; finds the top 2 gaps with a transparent rule and proposes hire or upskill.",
  subscribes: ["org.review", "hris.sync"],
  allowedTools: ["saveArtifact", "hris.applySync"],
  handle(e, ctx) {
    if (e.type === "hris.sync") {
      const left = Array.isArray(e.payload.left) ? (e.payload.left as Array<{ employeeId?: unknown; lastDay?: unknown }>) : [];
      return { actions: left.slice(0, 5).map((l, i) => ({ tool: "hris.applySync", args: { employeeId: l.employeeId, lastDay: l.lastDay }, reason: "SIMULATED HRIS feed: record a leaver", idempotencyKey: `hris:${e.id}:${i}` })) };
    }
    const state = ctx.state as AppState;
    const cov = skillCoverage(state);
    return {
      actions: [{ tool: "saveArtifact", args: { id: `ORG-${e.id}`, kind: "org", title: `Skill coverage: ${cov.gaps.length} gap(s)`, status: "ready", data: { tree: orgTree(state), ...cov } }, reason: "Publish coverage" }],
      messages: cov.gaps.flatMap((g) => [
        { to: "recruiter", type: "propose" as const, subject: `Hire for ${g.skill} in ${g.department}`, evidence: [{ label: "Rule", value: g.rule }], confidence: 0.7 },
        { to: "learning", type: "propose" as const, subject: `Upskill ${g.department} in ${g.skill}`, body: `${g.department}: ${g.skill}`, evidence: [{ label: "Rule", value: g.rule }], confidence: 0.7 },
      ]),
    };
  },
};

// ------------------------------------------------------------------ Performance (#8)

/** Review rubric: visible signals over the evidence text. The agent never proposes a rating. */
export const REVIEW_CRITERIA: RubricCriterion[] = [
  {
    id: "impact",
    label: "Impact",
    levels: ["No evidence", "Activity only", "Delivered something", "Delivered with a result", "Several measured results"],
    signals: [
      { id: "delivered", label: "Delivered or shipped something", test: /\b(shipped|delivered|wrote|built|ran)\b/i },
      { id: "measured", label: "A measured change (from → to, %)", test: /(→|from .+ to|\d+%)/i },
      { id: "reduced", label: "Reduced cost, time or errors", test: /\b(down|cut|reduced|fewer)\b/i },
      { id: "scale", label: "Names users, orders or a service", test: /\b(users|orders|service|page|outage)\b/i },
    ],
  },
  {
    id: "collaboration",
    label: "Collaboration",
    levels: ["No evidence", "One mention", "Helped others", "Helped and taught", "Recognised by several peers"],
    signals: [
      { id: "helped", label: "Helped a colleague", test: /\bhelped\b/i },
      { id: "taught", label: "Taught or mentored", test: /\b(mentor|onboarded|brown-bag|taught)/i },
      { id: "peer", label: "Peer kudos on record", test: /Recognised by peers/ },
      { id: "team", label: "Work for the team", test: /\bteam\b/i },
    ],
  },
];

export const REVIEW_BANDS: RecommendationBands = {
  high: "Draft ready for the manager to edit and approve",
  mid: "Draft ready — some areas have thin evidence",
  low: "Discuss with the employee before finalising",
  thin: "Insufficient evidence — collect more before writing the review",
};

export function reviewDraft(state: AppState, employeeId: string) {
  const e = state.employees.find((x) => x.id === employeeId);
  const items = PERFORMANCE_EVIDENCE.filter((x) => x.employeeId === employeeId);
  const courses = state.courses.filter((c) => c.employeeId === employeeId);
  const sentences = items.map((it) => ({
    text: it.kind === "kudos" ? `Recognised by peers: ${it.text}` : it.kind === "goal" ? `Goal: ${it.text}` : `Delivered: ${it.text}`,
    evidence: [it.id],
  }));
  if (courses.length) sentences.push({ text: `Learning: ${courses.length} course(s) assigned (${courses.map((c) => c.courseName).slice(0, 2).join(", ")}).`, evidence: courses.map((c) => `course:${c.courseId}`) });
  const insufficient = items.length < MIN_REVIEW_EVIDENCE;
  const corpus = sentences.map((x) => (/[.!?]$/.test(x.text) ? x.text : `${x.text}.`)).join(" ");
  const scores = REVIEW_CRITERIA.map((c) => scoreAgainst(c, corpus));
  const flags: VerifyFlag[] = insufficient ? [{ id: "insufficient", severity: "warning", text: `Only ${items.length} evidence item(s); ${MIN_REVIEW_EVIDENCE} needed.`, evidence: items.map((i) => i.id) }] : [];
  const pipeline = buildReport({ scores, flags, minEvidence: insufficient ? 99 : 1, bands: REVIEW_BANDS });
  return {
    pipeline,
    employeeId,
    name: e?.name ?? employeeId,
    sentences,
    evidence: items,
    insufficient,
    flag: insufficient ? `Insufficient evidence: ${items.length} item(s), need ${MIN_REVIEW_EVIDENCE}. Ask the manager for more before rating.` : undefined,
    rating: null as null | string,
    note: "Draft only. The manager edits and approves; no rating is proposed.",
  };
}

export const performanceAgent: Agent = {
  id: "performance",
  name: "Performance",
  avatar: "🏁",
  color: "#00b894",
  brief: "#8",
  role: "Evidence-linked review drafts for the manager to edit and approve; flags insufficient evidence.",
  subscribes: ["review.cycle"],
  allowedTools: ["saveArtifact", "notify"],
  handle(e, ctx) {
    const state = ctx.state as AppState;
    const id = str(e, "employeeId");
    const d = reviewDraft(state, id);
    const manager = state.employees.find((x) => x.id === id)?.managerId ?? departmentHead(state, state.employees.find((x) => x.id === id)?.departmentId ?? "")?.id;
    return {
      actions: [
        { tool: "saveArtifact", args: { id: `REV-${id}-${e.id}`, kind: "review", title: `Review draft: ${d.name}`, status: "draft", data: { ...d, managerId: manager ?? null, cycle: str(e, "cycle") || null } }, reason: "Draft for manager" },
        ...(manager
          ? [{ tool: "notify", args: { to: manager, title: `Review draft ready: ${d.name}`, body: d.insufficient ? d.flag : "Edit and approve it in Manager → Performance.", link: "/app/manager/performance" }, reason: "Tell the manager" }]
          : []),
      ],
      messages: d.insufficient ? [{ to: "chief", type: "inform", subject: `Insufficient evidence for ${d.name}'s review`, evidence: [{ label: "Items", value: String(d.evidence.length) }], confidence: 0.9, riskTags: ["insufficient_evidence"] }] : [],
    };
  },
};
