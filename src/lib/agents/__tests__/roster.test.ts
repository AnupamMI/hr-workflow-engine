// Phase 2: each agent's behaviours, through the real runtime.
import { describe, expect, it } from "vitest";
import { submitLeave } from "@/lib/engine/engine";
import { advanceClock } from "@/lib/engine/routing";
import type { AppState } from "@/lib/engine/types";
import { NOW, asAdmin, asEmployee, base } from "@/lib/engine/__tests__/helpers";
import { agentTick, publishExternal, raise } from "../external";
import { CANDIDATES, JOBS } from "@/data/agentos/recruiting";
import {
  CORE_AGENT_COUNT,
  ROSTER,
  analyse,
  answerPolicy,
  buildModule,
  DEFAULT_LEARNING_TEXT,
  fitScore,
  gradeAnswers,
  interviewQuestions,
  onboardingChecklist,
  opsGaps,
  parseTranscript,
  pulseThemes,
  rankCandidates,
  reviewDraft,
  skillCoverage,
  triageTicket,
} from "../index";
import { runAgents } from "../runtime";
import type { Agent } from "../types";

const T = "2026-12-17T11:00:00.000Z";
const art = (s: AppState, kind: string) => s.agentos.artifacts.filter((a) => a.kind === kind);
const msgs = (s: AppState, from: string) => s.agentos.messages.filter((m) => m.from === from);
let n = 0;
const ev = (type: string, payload: Record<string, unknown>, incidentId = `INC-${type}`) => ({ type, payload, incidentId, idempotencyKey: `${type}:${n++}` });

describe("roster", () => {
  it("has 14 agents with unique ids, least-privilege tools that exist, and 2+ behaviours documented", () => {
    expect(CORE_AGENT_COUNT).toBe(14);
    expect(ROSTER).toHaveLength(18);
    expect(new Set(ROSTER.map((a) => a.id)).size).toBe(18);
    for (const a of ROSTER) {
      expect(a.allowedTools.length).toBeGreaterThan(0);
      // The Chief orchestrates (and chairs votes); everyone else stays at 5 tools or fewer.
      expect(a.allowedTools.length).toBeLessThanOrEqual(a.id === "chief" ? 6 : 5);
      expect(a.allowedTools.includes("castVote")).toBe(a.id !== "chief");
    }
    expect(ROSTER.find((a) => a.id === "ops")!.allowedTools).toEqual(["saveArtifact", "castVote"]); // read-only feed + a vote
  });
});

describe("Policy (#6)", () => {
  it("answers with a cited section", () => {
    const a = answerPolicy(base(), "what is my yearly leave entitlement", NOW);
    expect(a).toMatchObject({ kind: "answer", sectionId: "LV-1" });
  });
  it("refuses questions no section covers", () => {
    expect(answerPolicy(base(), "can I bring my dog to the office", NOW).kind).toBe("refuse");
  });
  it("sends red zones to a person, whatever the wording", () => {
    for (const q of ["Will they terminate me?", "I want a salary hike", "my manager harasses me", "I got a legal notice"]) {
      expect(answerPolicy(base(), q, NOW).kind).toBe("red_zone");
    }
    const s = raise(base(), ev("policy.question", { question: "Can HR give me a raise?" }), T);
    expect(msgs(s, "policy")[0]).toMatchObject({ to: "chief", type: "escalate" });
    expect(art(s, "escalation")[0]).toMatchObject({ status: "human_review" }); // Chief made a review card
    expect(s.notifications.some((x) => x.to === "admin" && /Needs a person/.test(x.title))).toBe(true);
  });
});

describe("Helpdesk (#9)", () => {
  it("categorises with visible rules and sets priority", () => {
    expect(triageTicket("My laptop VPN keeps failing")).toMatchObject({ category: "IT", priority: "P2" });
    expect(triageTicket("Salary not credited this month")).toMatchObject({ category: "Payroll", priority: "P1" });
    expect(triageTicket("Can I book a parking slot")).toMatchObject({ category: "Facilities", priority: "P3" });
    expect(triageTicket("question about something")).toMatchObject({ category: "HR", categoryWhy: expect.stringMatching(/default/) });
  });
  it("routes to the queue, and an angry ticket pulls in Policy and Pulse", () => {
    const s = raise(base(), ev("helpdesk.ticket", { ticketId: "T1", employeeId: "e04", text: "This is ridiculous, third time asking: my payslip is wrong!!!" }), T);
    expect(s.tasks.some((t) => t.assignee === "payroll" && /P1/.test(t.title))).toBe(true);
    const to = msgs(s, "helpdesk").map((m) => m.to);
    expect(to).toEqual(expect.arrayContaining(["chief", "policy", "pulse"]));
  });
});

describe("Pulse (#4)", () => {
  it("finds 3–5 themes from 15+ responses with a small-sample caveat", () => {
    const r = pulseThemes();
    expect(r.total).toBeGreaterThanOrEqual(15);
    expect(r.themes.length).toBeGreaterThanOrEqual(3);
    expect(r.themes.length).toBeLessThanOrEqual(5);
    expect(r.themes[0]!.id).toBe("workload");
    expect(r.themes.flatMap((t) => t.departments).some((d) => d.smallSample)).toBe(true);
    expect(r.caveat).toMatch(/small sample/);
  });
  it("creates manager action tasks for negative themes only", () => {
    const s = raise(base(), ev("survey.closed", { surveyId: "S1" }), T);
    const tasks = s.tasks.filter((t) => t.title.startsWith("Pulse action"));
    expect(tasks.length).toBeGreaterThan(0);
    expect(tasks.some((t) => /Recognition/.test(t.title))).toBe(false);
    expect(tasks.some((t) => t.assignee === "e06")).toBe(true); // Head of Category for sd-cat workload
  });
});

describe("Meetings (#10)", () => {
  it("extracts decisions and actions; missing owner/date is Not specified", () => {
    const r = parseTranscript(base(), "Neha Gupta: Decision: sale mode on.\nAction: Tanvi Bhatt to prepare the checklist by 2026-12-19.\nAction: Someone to check the budget.\nAction: Siddharth Joshi to update the rotation.");
    expect(r.decisions).toEqual(["sale mode on."]);
    expect(r.actions[0]).toMatchObject({ owner: "Tanvi Bhatt", ownerId: "e20", due: "2026-12-19" });
    expect(r.actions[1]).toMatchObject({ owner: "Not specified", due: "Not specified" });
    expect(r.actions[2]).toMatchObject({ owner: "Siddharth Joshi", due: "Not specified" });
  });
  it("turns owned actions into engine tasks and reports unowned ones", () => {
    const s = raise(base(), ev("meeting.transcript", { transcriptId: "MTG-1" }), T);
    expect(s.tasks.some((t) => t.assignee === "e20" && t.dueDate === "2026-12-19")).toBe(true);
    expect(s.tasks.some((t) => t.assignee === "e13" && t.dueDate === "" && /not specified/.test(t.title))).toBe(true);
    expect(msgs(s, "meetings")[0]!.subject).toMatch(/no owner/);
  });
});

describe("Analyst (#11)", () => {
  it("answers from a fixed template and shows the query", () => {
    const r = analyse(base(), "What is the headcount by company?");
    expect(r.kind).toBe("answer");
    if (r.kind === "answer") {
      expect(r.query).toMatch(/^SELECT company, COUNT\(\*\)/);
      expect(r.rows.reduce((a, row) => a + Number(row[1]), 0)).toBe(base().employees.filter((e) => e.status !== "left").length);
    }
  });
  it("refuses unsupported and personal questions", () => {
    expect(analyse(base(), "predict attrition next year").kind).toBe("refuse");
    expect(analyse(base(), "what is the salary of Kavya Iyer").kind).toBe("refuse");
  });
});

describe("Recruiter (#1)", () => {
  it("explainable fit score: matched, missing, stated weights", () => {
    const job = JOBS[0]!;
    const f = fitScore(job, CANDIDATES.find((c) => c.id === "CAND-01")!);
    expect(f.missing).toEqual([]);
    expect(f.matched).toEqual(expect.arrayContaining(["java", "postgres", "kubernetes", "kafka"]));
    expect(f.score).toBeCloseTo(0.6 + 0.25 / 3 + 0.15, 2);
    expect(f.explanation).toMatch(/3\/3 must-have × 0.6/);
  });
  it("ranks 8 candidates and writes 3 questions each", () => {
    const { ranked } = rankCandidates();
    expect(ranked).toHaveLength(8);
    expect(ranked[0]!.score).toBeGreaterThanOrEqual(ranked[7]!.score);
    expect(interviewQuestions(JOBS[0]!, CANDIDATES[4]!)).toHaveLength(3);
    const s = raise(base(), ev("job.opened", { jobId: "JOB-1" }), T);
    expect(art(s, "fit")).toHaveLength(1);
  });
});

describe("Onboarding (#2)", () => {
  const hire = { name: "Zoya Khan", email: "zoya@example.test", title: "Backend Engineer", jobFamily: "engineering", companyId: "unicommerce", departmentId: "uc-prod", managerId: "e13", bandId: "B2", salary: 1_400_000, startDate: "2027-01-04", location: "Gurugram" };
  it("checklist has owners and due dates across documents, IT and people", () => {
    const items = onboardingChecklist(base(), hire);
    expect(new Set(items.map((i) => i.kind))).toEqual(new Set(["document", "it", "people"]));
    expect(items.every((i) => i.owner && /^\d{4}-\d{2}-\d{2}$/.test(i.due))).toBe(true);
  });
  it("starts the engine's joiner workflow, creates the tasks and asks Learning for a module", () => {
    const s = raise(base(), ev("employee.hired", hire), T);
    expect(s.requests.some((r) => r.type === "joiner")).toBe(true);
    expect(s.tasks.filter((t) => t.title.includes("Zoya Khan")).length).toBeGreaterThanOrEqual(6);
    expect(art(s, "module").length).toBe(1); // Learning answered the request
  });
});

describe("Learning (#3)", () => {
  it("builds a module with 5 MCQs whose answers come from the text", () => {
    const m = buildModule("Sale mode", DEFAULT_LEARNING_TEXT);
    expect(m.mcqs).toHaveLength(5);
    for (const q of m.mcqs) {
      expect(q.options).toHaveLength(4);
      expect(q.source).toContain(q.options[q.answer]!);
      expect(q.question).toContain("_____");
    }
  });
  it("tracks progress from answers", () => {
    let s = raise(base(), ev("learning.source", { title: "Sale mode", text: DEFAULT_LEARNING_TEXT, assignees: ["e08"] }, "INC-LRN"), T);
    const mod = art(s, "module")[0]!;
    expect(s.tasks.some((t) => t.assignee === "e08" && /Complete module/.test(t.title))).toBe(true);
    const right = (mod.data.mcqs as Array<{ answer: number }>).map((q) => q.answer);
    s = raise(s, ev("learning.answer", { moduleId: mod.id, employeeId: "e08", answers: right }, "INC-LRN"), T);
    expect((art(s, "module")[0]!.data.progress as Record<string, unknown>).e08).toEqual({ correct: 5, total: 5, passed: true });
    expect(gradeAnswers(mod.data.mcqs as never, [9, 9, 9, 9, 9]).passed).toBe(false);
  });
});

describe("Org (#5)", () => {
  it("coverage shows 2 gaps with a transparent rule", () => {
    const c = skillCoverage(base());
    expect(c.gaps).toHaveLength(2);
    for (const g of c.gaps) expect(g.rule).toMatch(/needs ≥ \d+ people with/);
  });
  it("proposes hire + upskill for each gap", () => {
    const s = raise(base(), ev("org.review", {}), T);
    const to = msgs(s, "org").map((m) => `${m.to}:${m.type}`);
    expect(to.filter((x) => x === "recruiter:propose")).toHaveLength(2);
    expect(to.filter((x) => x === "learning:propose")).toHaveLength(2);
    expect(art(s, "org")[0]!.data.tree).toBeTruthy();
  });
});

describe("Performance (#8)", () => {
  it("links every sentence to evidence and proposes no rating", () => {
    const d = reviewDraft(base(), "e04");
    expect(d.insufficient).toBe(false);
    expect(d.sentences.every((x) => x.evidence.length > 0)).toBe(true);
    expect(d.rating).toBeNull();
  });
  it("flags insufficient evidence and tells the manager", () => {
    const s = raise(base(), ev("review.cycle", { employeeId: "e05" }), T);
    const draft = art(s, "review")[0]!;
    expect(draft.status).toBe("draft");
    expect(draft.data.insufficient).toBe(true);
    expect(s.notifications.some((x) => x.to === "e02" && /Review draft/.test(x.title))).toBe(true);
  });
});

describe("Workflow (#7)", () => {
  it("submits leave through the engine (rules still decide)", () => {
    const s = raise(base(), ev("workflow.leave_request", { employeeId: "e04", leaveType: "sick", startDate: "2026-12-18", endDate: "2026-12-18", emergency: true, emergencyKind: "medical" }), T);
    const r = s.requests.at(-1)!;
    expect(r.type).toBe("leave");
    expect(r.priority).toBe("urgent");
    expect(s.agentos.events.some((e) => e.type === "request.submitted" && e.payload.agentId === "workflow")).toBe(true);
  });
  it("reports overdue and escalated steps to the Chief with evidence", () => {
    let s = submitLeave(base(), { employeeId: "e04", leaveType: "annual", startDate: "2027-02-01", endDate: "2027-02-09", reason: "Trip" }, asEmployee(base(), "e04")).state;
    s = advanceClock(s, 30, asAdmin()).state;
    s = agentTick(s, T);
    expect(msgs(s, "workflow").some((m) => /overdue/.test(m.subject) && m.evidence[0]!.ref)).toBe(true);
  });
});

describe("Ops liaison + Chief", () => {
  it("computes gaps per warehouse/shift from the SIMULATED feed", () => {
    const g = opsGaps();
    expect(g.find((x) => x.warehouse === "Gurugram WH-1" && x.shift === "morning")).toMatchObject({ needed: 24, gap: 6 });
  });
  it("surge → Chief proposes sale mode to Policy and to a person; Ops writes nothing else", () => {
    const s = raise(base(), ev("ops.forecast", {}), T);
    expect(msgs(s, "ops")[0]!.subject).toMatch(/surge/);
    expect(msgs(s, "chief").map((m) => m.to)).toEqual(expect.arrayContaining(["policy", "human"]));
    // Ops never touches HR data: it publishes its forecast and votes on the surge, nothing else.
    expect([...new Set(s.agentos.actions.filter((a) => a.agentId === "ops").map((a) => a.tool))].sort()).toEqual(["castVote", "saveArtifact"]);
  });
  it("Chief routes a free-text question by its visible table, or hands it to a person", () => {
    const s = raise(base(), ev("chief.ask", { text: "What are the leave rules during the sale?" }), T);
    expect(msgs(s, "chief")[0]).toMatchObject({ to: "policy", type: "request" });
    expect(msgs(s, "policy")[0]!.to).toBe("chief");
    const s2 = raise(base(), ev("chief.ask", { text: "hmm" }), T);
    expect(msgs(s2, "chief")[0]).toMatchObject({ to: "human", type: "escalate" });
  });
});

describe("Auditor", () => {
  it("flags blocked tool attempts and failed actions", () => {
    const rogue: Agent = { id: "rogue", name: "Rogue", avatar: "?", color: "#000", role: "test", subscribes: ["test.go"], allowedTools: ["log"], handle: () => ({ actions: [{ tool: "engine.submitLeave", args: {}, reason: "try" }, { tool: "log", args: {}, reason: "fails: no detail" }] }) };
    const auditor = ROSTER.find((a) => a.id === "auditor")!;
    const s = runAgents(publishExternal(base(), ev("test.go", {}, "INC-rogue"), T), [rogue, auditor], T);
    const anomalies = s.agentos.flags.filter((f) => f.kind === "anomaly" && f.incidentId === "INC-rogue").map((f) => f.detail);
    expect(anomalies.some((d) => /without permission/.test(d))).toBe(true);
    expect(anomalies.some((d) => /failed/.test(d))).toBe(true);
  });
});
