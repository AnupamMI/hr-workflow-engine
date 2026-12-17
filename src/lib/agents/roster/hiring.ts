// Hiring pipeline (Phase 2b): Scheduler, Interviewer, Identity check, Verifier. The Chief writes the
// recommendation; HR signs off. Evidence → Rubric → Verify → Report → Human sign-off (see ../pipeline.ts).
import { DEFAULT_ANSWER, INTERVIEW_HOURS, INTERVIEWERS, SCRIPTED_ANSWERS } from "@/data/agentos/hiring";
import { CANDIDATES, JOBS, type Candidate, type JobOpening } from "@/data/agentos/recruiting";
import type { AppState } from "@/lib/engine/types";
import {
  COMMUNICATION_CRITERION,
  NO_FACE_STATEMENT,
  buildReport,
  scoreAgainst,
  skillCriterion,
  verifyClaims,
  type CriterionScore,
  type PipelineStage,
  type RubricCriterion,
} from "../pipeline";
import type { Agent, AgentContext, Artifact, ToolCall } from "../types";
import { fitScore } from "./talent";
import { str } from "./shared";

export const candidateById = (id: string): Candidate | undefined => CANDIDATES.find((c) => c.id === id);
export const jobById = (id: string): JobOpening | undefined => JOBS.find((j) => j.id === id);
const artifact = (state: AppState, id: string): Artifact | undefined => state.agentos.artifacts.find((a) => a.id === id);
export const hiringIncident = (candidateId: string) => `INC-${candidateId}`;

// ------------------------------------------------------------------ Scheduler

export interface Slot {
  start: string; // ISO (UTC)
  interviewerId: string;
  label: string; // "Mon 21 Dec, 10:00 IST"
}

const IST_MS = 330 * 60_000;
const istDate = (iso: string) => new Date(new Date(iso).getTime() + IST_MS).toISOString().slice(0, 10);
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function slotAt(date: string, hour: number, interviewerId: string): Slot {
  const start = new Date(new Date(`${date}T${String(hour).padStart(2, "0")}:00:00.000Z`).getTime() - IST_MS).toISOString();
  const d = new Date(`${date}T00:00:00Z`);
  return { start, interviewerId, label: `${DAY[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}, ${hour}:00 IST` };
}

/** Interviews already booked, so two candidates never get the same interviewer at the same time. */
export function bookedSlots(state: AppState): Slot[] {
  return state.agentos.artifacts.filter((a) => a.kind === "interview" && a.data.status === "scheduled" && a.data.booked).map((a) => a.data.booked as Slot);
}

/** The next n free one-hour slots (weekdays, from tomorrow IST), one interviewer per slot, earliest first. */
export function findSlots(state: AppState, jobId: string, now: string, n = 3, exclude: string[] = []): Slot[] {
  const panel = INTERVIEWERS[jobId] ?? [];
  const taken = bookedSlots(state);
  const out: Slot[] = [];
  const first = new Date(`${istDate(now)}T00:00:00Z`);
  for (let i = 1; i <= 21 && out.length < n; i++) {
    const d = new Date(first.getTime() + i * 86_400_000);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    const date = d.toISOString().slice(0, 10);
    for (const h of INTERVIEW_HOURS) {
      if (out.length >= n) break;
      const free = panel.find((p) => {
        const s = slotAt(date, h, p.employeeId);
        return !p.busy.includes(`${date} ${h}`) && !taken.some((t) => t.start === s.start && t.interviewerId === p.employeeId) && !exclude.includes(s.start);
      });
      if (free) out.push(slotAt(date, h, free.employeeId));
    }
  }
  return out;
}

interface InterviewData {
  candidateId: string;
  jobId: string;
  offered: Slot[];
  booked?: Slot;
  status: "scheduled" | "no_show" | "completed";
  noShows: number;
  history: Array<{ at: string; what: string }>;
}

function bookingActions(state: AppState, d: InterviewData, ctx: AgentContext, why: string): ToolCall[] {
  const c = candidateById(d.candidateId)!;
  const who = state.employees.find((e) => e.id === d.booked!.interviewerId);
  const key = `${d.candidateId}:${d.booked!.start}`;
  return [
    { tool: "saveArtifact", args: { id: `INT-${d.candidateId}`, kind: "interview", title: `Interview: ${c.name} · ${d.booked!.label}`, status: "ready", data: d }, reason: why },
    { tool: "email", args: { to: c.name, subject: `Interview ${d.booked!.label} (reminder 24 h before)` }, idempotencyKey: `scheduler:mail:c:${key}`, reason: "Confirm with the candidate" },
    { tool: "email", args: { to: who?.name ?? d.booked!.interviewerId, subject: `Interview with ${c.name}, ${d.booked!.label} (reminder 24 h before)` }, idempotencyKey: `scheduler:mail:i:${key}`, reason: "Confirm with the interviewer" },
    { tool: "createTask", args: { assignee: d.booked!.interviewerId, title: `Interview ${c.name} — ${d.booked!.label}`, dueDate: istDate(d.booked!.start) }, idempotencyKey: `scheduler:task:${key}`, reason: "Interviewer's reminder" },
  ];
}

export const schedulerAgent: Agent = {
  id: "scheduler",
  name: "Scheduler",
  avatar: "📅",
  color: "#257de0",
  role: "Offers 3 slots from interviewer calendars, books one, sends SIMULATED reminders, handles reschedules and no-shows.",
  subscribes: ["candidate.shortlisted", "interview.reschedule", "interview.no_show"],
  allowedTools: ["saveArtifact", "email", "createTask"],
  handle(e, ctx) {
    const state = ctx.state as AppState;
    const candidateId = str(e, "candidateId");
    const c = candidateById(candidateId);
    if (!c) return {};
    const prev = artifact(state, `INT-${candidateId}`)?.data as InterviewData | undefined;
    if (e.type === "candidate.shortlisted") {
      const jobId = str(e, "jobId") || JOBS[0]!.id;
      const offered = findSlots(state, jobId, ctx.now, 3);
      if (!offered.length) return { messages: [{ to: "chief", type: "escalate", subject: `No free interview slots for ${c.name}`, evidence: [], confidence: 1 }] };
      const pick = Math.min(Number(e.payload.choice ?? 0) || 0, offered.length - 1);
      const d: InterviewData = { candidateId, jobId, offered, booked: offered[pick], status: "scheduled", noShows: 0, history: [{ at: ctx.now, what: `Offered ${offered.map((o) => o.label).join(" / ")}; booked ${offered[pick]!.label}` }] };
      return { actions: bookingActions(state, d, ctx, "Book the interview") };
    }
    if (!prev?.booked) return {};
    if (e.type === "interview.no_show" && prev.noShows >= 1) {
      const d: InterviewData = { ...prev, status: "no_show", noShows: prev.noShows + 1, history: [...prev.history, { at: ctx.now, what: "Second no-show: handed to HR" }] };
      return {
        actions: [{ tool: "saveArtifact", args: { id: `INT-${candidateId}`, kind: "interview", title: `Interview: ${c.name} · no-show twice`, status: "human_review", data: d }, reason: "Stop auto-rescheduling" }],
        messages: [{ to: "chief", type: "escalate", subject: `${c.name} missed two interviews — HR to decide`, evidence: prev.history.map((h) => ({ label: h.at.slice(0, 10), value: h.what })), confidence: 1 }],
      };
    }
    const offered = findSlots(state, prev.jobId, ctx.now, 3, [prev.booked.start]);
    if (!offered.length) return { messages: [{ to: "chief", type: "escalate", subject: `No free slots to reschedule ${c.name}`, evidence: [], confidence: 1 }] };
    const noShow = e.type === "interview.no_show";
    const d: InterviewData = {
      ...prev,
      offered,
      booked: offered[0],
      status: "scheduled",
      noShows: prev.noShows + (noShow ? 1 : 0),
      history: [...prev.history, { at: ctx.now, what: `${noShow ? "No-show; rebooked once" : `Rescheduled${str(e, "reason") ? ` (${str(e, "reason")})` : ""}`}: ${prev.booked.label} → ${offered[0]!.label}` }],
    };
    return { actions: bookingActions(state, d, ctx, noShow ? "Rebook after a no-show" : "Reschedule") };
  },
};

// ------------------------------------------------------------------ Interviewer

export interface InterviewQuestion {
  id: string;
  /** A claimed skill, or "general" / "general-2". */
  skill: string;
  text: string;
}

export interface TranscriptTurn {
  questionId: string;
  answer: string;
  followUp?: string;
  followUpAnswer?: string;
}

const GENERAL_QUESTIONS = [
  "How would you start on a new partner integration in your first week?",
  "Tell me about a decision you made with incomplete information. What happened?",
  "What would you improve first in a service you inherited, and how would you know it worked?",
];

export const FOLLOW_UP = "Can you give one concrete example: what you did yourself, and a number that changed?";

/** Approach to an open problem. Visible signals, like every other rubric. */
export const GENERAL_CRITERION: RubricCriterion = {
  id: "general",
  label: "Approach to an open problem",
  levels: ["No approach given", "Vague", "Has steps", "Steps with a reason", "Steps, reason and a measured outcome"],
  signals: [
    { id: "steps", label: "Gives steps (first / then / finally)", test: /\b(first|then|finally|next)\b/i },
    { id: "reason", label: "Gives a reason (because / so that / chose)", test: /\b(because|so that|chose|picked|instead of)\b/i },
    { id: "risk", label: "Mentions risk or rollback", test: /\b(roll ?back|flag|risk|test|safe)\b/i },
    { id: "outcome", label: "States an outcome with a number", test: /\d/ },
  ],
};

export const criterionFor = (q: InterviewQuestion): RubricCriterion => (q.skill.startsWith("general") ? GENERAL_CRITERION : skillCriterion(q.skill));

/** 5 questions: up to 4 on CLAIMED skills the role needs, then general ones. */
export function planInterview(job: JobOpening, c: Candidate): InterviewQuestion[] {
  const relevant = c.claimedSkills.filter((s) => job.mustHave.includes(s) || job.niceToHave.includes(s)).slice(0, 4);
  const qs: InterviewQuestion[] = relevant.map((skill, i) => ({
    id: `Q${i + 1}`,
    skill,
    text: `You list ${skill}. Tell me about a time you used it in production: what did you do, and what changed?`,
  }));
  for (let g = 0; qs.length < 5; g++) qs.push({ id: `Q${qs.length + 1}`, skill: g === 0 ? "general" : `general-${g + 1}`, text: GENERAL_QUESTIONS[g % GENERAL_QUESTIONS.length]! });
  return qs;
}

/** Adaptive follow-up: asked when the first answer scores 2 or less on the visible rubric. */
export function followUpFor(q: InterviewQuestion, answer: string): string | undefined {
  return scoreAgainst(criterionFor(q), answer).score <= 2 ? FOLLOW_UP : undefined;
}

export function scriptedTranscript(job: JobOpening, c: Candidate): TranscriptTurn[] {
  const script = SCRIPTED_ANSWERS[c.id] ?? {};
  return planInterview(job, c).map((q) => {
    const a = script[q.skill] ?? DEFAULT_ANSWER;
    const followUp = followUpFor(q, a.answer);
    return { questionId: q.id, answer: a.answer, ...(followUp ? { followUp, followUpAnswer: a.followUp ?? DEFAULT_ANSWER.followUp } : {}) };
  });
}

export function scoreInterview(job: JobOpening, c: Candidate, transcript: TranscriptTurn[]) {
  const plan = planInterview(job, c);
  const scores: CriterionScore[] = plan.map((q) => {
    const t = transcript.find((x) => x.questionId === q.id);
    const s = scoreAgainst(criterionFor(q), [t?.answer ?? "", t?.followUpAnswer ?? ""].join(" "));
    return q.skill.startsWith("general") ? { ...s, criterionId: `general:${q.id}`, label: `${s.label} (${q.id})` } : s;
  });
  if (job.communicationRequired) {
    scores.push(scoreAgainst(COMMUNICATION_CRITERION, transcript.flatMap((t) => [t.answer, t.followUpAnswer ?? ""]).join(" ")));
  }
  return {
    plan,
    transcript,
    scores,
    communicationIncluded: job.communicationRequired,
    communicationNote: job.communicationRequired
      ? `Communication is scored because the job description says: “${job.description}”`
      : "Communication is not scored: the job description does not list it.",
  };
}

export const interviewerAgent: Agent = {
  id: "interviewer",
  name: "Interviewer",
  avatar: "🎙️",
  color: "#6a4ce2",
  role: "Asks 5 questions from CLAIMED skills with adaptive follow-ups; scores 0–4 on a visible rubric with quoted evidence.",
  subscribes: ["interview.completed"],
  allowedTools: ["saveArtifact"],
  handle(e, ctx) {
    const c = candidateById(str(e, "candidateId"));
    const job = jobById(str(e, "jobId") || JOBS[0]!.id);
    if (!c || !job) return {};
    const transcript = (e.payload.transcript as TranscriptTurn[] | undefined) ?? scriptedTranscript(job, c);
    const r = scoreInterview(job, c, transcript);
    // A second interview (e.g. after "need more info") is a new fact, so it is numbered rather than loop-suppressed.
    const attempt = Number(artifact(ctx.state as AppState, `IVW-${c.id}`)?.data.attempt ?? 0) + 1;
    const nth = attempt > 1 ? ` (interview ${attempt})` : "";
    return {
      actions: [{ tool: "saveArtifact", args: { id: `IVW-${c.id}`, kind: "interview_scores", title: `Interview scores: ${c.name}${nth}`, status: "ready", data: { candidateId: c.id, jobId: job.id, attempt, mode: e.payload.transcript ? "live" : "scripted", ...r } }, reason: "Score against the rubric" }],
      messages: [{ to: "verifier", type: "request", subject: `Verify claims: ${c.name}${nth}`, body: c.id, evidence: r.scores.map((s) => ({ label: s.label, value: `${s.score}/4` })), confidence: 0.8 }],
    };
  },
};

// ------------------------------------------------------------------ Identity check (SIMULATED, consent-based)

export interface IdentityResult {
  candidateId: string;
  consent: boolean;
  result: "not_checked" | "same_person" | "could_not_confirm";
  method: string;
  usedInScore: false;
  statement: string;
  label: "SIMULATED";
}

export const IDENTITY_METHOD = "SIMULATED: compares a one-time code sent to the applicant's verified email at application time with the code entered at interview start. No face, photo or video is used.";

export function identityCheck(candidateId: string, consent: boolean, codesMatch: boolean): IdentityResult {
  return {
    candidateId,
    consent,
    result: !consent ? "not_checked" : codesMatch ? "same_person" : "could_not_confirm",
    method: IDENTITY_METHOD,
    usedInScore: false,
    statement: NO_FACE_STATEMENT,
    label: "SIMULATED",
  };
}

export const identityAgent: Agent = {
  id: "identity",
  name: "Identity check",
  avatar: "🪪",
  color: "#64748b",
  role: "Optional, consent-based “same person” check (SIMULATED). Never part of any score; never uses face, expression or emotion.",
  subscribes: ["identity.check"],
  allowedTools: ["saveArtifact"],
  handle(e) {
    const c = candidateById(str(e, "candidateId"));
    if (!c) return {};
    const r = identityCheck(c.id, e.payload.consent === true, e.payload.codesMatch !== false);
    const label = { not_checked: "Not checked (no consent)", same_person: "Same person (SIMULATED)", could_not_confirm: "Could not confirm (SIMULATED)" }[r.result];
    return {
      actions: [{ tool: "saveArtifact", args: { id: `IDC-${c.id}`, kind: "identity", title: `Identity: ${c.name} — ${label}`, status: r.result === "could_not_confirm" ? "human_review" : "ready", data: r }, reason: "Record the check (not scored)" }],
      messages: r.result === "could_not_confirm" ? [{ to: "chief", type: "inform", subject: `Identity not confirmed for ${c.name}: a person should check (not part of the score)`, evidence: [{ label: "Method", value: r.method }], confidence: 1, riskTags: ["identity_unconfirmed"] }] : [],
    };
  },
};

// ------------------------------------------------------------------ Verifier

export const verifierAgent: Agent = {
  id: "verifier",
  name: "Verifier",
  avatar: "🔍",
  color: "#f47230",
  role: "Compares claimed skills with interview evidence and flags mismatches.",
  subscribes: ["agent.message"],
  allowedTools: ["saveArtifact"],
  handle(_e, ctx) {
    const m = ctx.message;
    if (!m || m.from !== "interviewer" || !m.body) return {};
    const state = ctx.state as AppState;
    const ivw = artifact(state, `IVW-${m.body}`);
    const c = candidateById(m.body);
    if (!ivw || !c) return {};
    const flags = verifyClaims(c.claimedSkills, ivw.data.scores as CriterionScore[]);
    const nth = Number(ivw.data.attempt ?? 1) > 1 ? ` (interview ${ivw.data.attempt})` : "";
    return {
      actions: [{ tool: "saveArtifact", args: { id: `VER-${c.id}`, kind: "verification", title: `Verification: ${c.name} — ${flags.length} flag(s)`, status: "ready", data: { candidateId: c.id, flags } }, reason: "Claimed vs shown" }],
      messages: [{ to: "chief", type: "propose", subject: `Report ready: ${c.name}${nth}`, body: c.id, evidence: flags.map((f) => ({ label: "Flag", value: f.text })), confidence: 0.8 }],
    };
  },
};

// ------------------------------------------------------------------ Report (written by the Chief)

export function candidateReport(state: AppState, candidateId: string) {
  const c = candidateById(candidateId);
  const ivw = artifact(state, `IVW-${candidateId}`);
  if (!c || !ivw) return undefined;
  const job = jobById(ivw.data.jobId as string)!;
  const fit = fitScore(job, c);
  const scores = ivw.data.scores as CriterionScore[];
  const flags = (artifact(state, `VER-${candidateId}`)?.data.flags as ReturnType<typeof verifyClaims>) ?? [];
  const report = buildReport({ fit: fit.score, scores, flags });
  return {
    candidateId,
    name: c.name,
    attempt: Number(ivw.data.attempt ?? 1),
    jobId: job.id,
    jobTitle: job.title,
    fit,
    ...report,
    evidenceQuotes: scores.flatMap((s) => s.hits.map((h) => ({ criterion: s.label, signal: h.signal, quote: h.quote }))),
    communicationNote: ivw.data.communicationNote as string,
    statement: NO_FACE_STATEMENT,
    signOffs: [] as Array<{ decision: string; label: string; by: string; role: string; at: string; comment: string }>,
  };
}

/** Where a candidate is in Evidence → Rubric → Verify → Report → Human sign-off. */
export function candidateStage(state: AppState, candidateId: string): { stage: PipelineStage | "Not started" | "Scheduled"; done: number } {
  const rpt = artifact(state, `RPT-${candidateId}`);
  if (rpt && ["approved", "rejected", "needs_info"].includes(rpt.status ?? "")) return { stage: "Human sign-off", done: 5 };
  if (rpt) return { stage: "Report", done: 4 };
  if (artifact(state, `VER-${candidateId}`)) return { stage: "Verify", done: 3 };
  if (artifact(state, `IVW-${candidateId}`)) return { stage: "Rubric", done: 2 };
  if (artifact(state, `INT-${candidateId}`)) return { stage: "Scheduled", done: 0 };
  return { stage: "Not started", done: 0 };
}

export const HIRING_AGENTS = [schedulerAgent, interviewerAgent, identityAgent, verifierAgent];
