// Phase 2b: hiring pipeline + the reusable Evidence → Rubric → Verify → Report → Human sign-off pipeline.
import { describe, expect, it } from "vitest";
import { CANDIDATES, JOBS } from "@/data/agentos/recruiting";
import type { AppState } from "@/lib/engine/types";
import { base } from "@/lib/engine/__tests__/helpers";
import { publishExternal, raise } from "../external";
import { COMMUNICATION_CRITERION, NO_FACE_STATEMENT, PIPELINE_STAGES, buildReport, scoreAgainst, skillCriterion } from "../pipeline";
import {
  FOLLOW_UP,
  GENERAL_CRITERION,
  REVIEW_CRITERIA,
  candidateReport,
  candidateStage,
  documentCheck,
  findSlots,
  followUpFor,
  identityCheck,
  planInterview,
  reviewDraft,
  scoreInterview,
  scriptedTranscript,
} from "../roster";
import { runScenario } from "../scenarios";

const T = "2026-12-17T10:00:00.000Z";
const JOB = JOBS[0]!;
const cand = (id: string) => CANDIDATES.find((c) => c.id === id)!;
const art = (s: AppState, id: string) => s.agentos.artifacts.find((a) => a.id === id);
let n = 0;
const ev = (type: string, payload: Record<string, unknown>, extra: Partial<{ incidentId: string; actor: { type: "human"; id: string; name: string } }> = {}) => ({
  type,
  payload,
  incidentId: extra.incidentId ?? `INC-${String(payload.candidateId ?? type)}`,
  idempotencyKey: `${type}:${n++}`,
  ...(extra.actor ? { actor: extra.actor } : {}),
});
const shortlist = (s: AppState, id: string) => raise(s, ev("candidate.shortlisted", { candidateId: id, jobId: "JOB-1" }), T);
const interview = (s: AppState, id: string, transcript?: unknown) => raise(s, ev("interview.completed", { candidateId: id, jobId: "JOB-1", ...(transcript ? { transcript } : {}) }), T);
const hr = { type: "human" as const, id: "e29", name: "Varun Thakur" };

describe("Scheduler", () => {
  it("offers 3 weekday slots from interviewer calendars, skipping busy hours", () => {
    const slots = findSlots(base(), "JOB-1", T, 3);
    expect(slots.map((x) => [x.label, x.interviewerId])).toEqual([
      ["Fri 18 Dec, 10:00 IST", "e14"], // e13 busy at 10
      ["Fri 18 Dec, 11:00 IST", "e14"],
      ["Fri 18 Dec, 12:00 IST", "e13"],
    ]);
    expect(slots[0]!.start).toBe("2026-12-18T04:30:00.000Z");
  });
  it("books, sends SIMULATED emails, sets a reminder task, and never double-books", () => {
    let s = shortlist(base(), "CAND-01");
    const d = art(s, "INT-CAND-01")!.data;
    expect(d.status).toBe("scheduled");
    expect((d.offered as unknown[]).length).toBe(3);
    const mails = s.integrations.filter((i) => i.system === "email");
    expect(mails).toHaveLength(2);
    expect(mails.every((m) => m.simulated && /^SIMULATED email/.test(m.detail))).toBe(true);
    expect(s.tasks.some((t) => t.assignee === "e14" && /Interview Rhea Kapoor/.test(t.title))).toBe(true);
    s = shortlist(s, "CAND-02");
    expect((art(s, "INT-CAND-02")!.data.booked as { label: string }).label).toBe("Fri 18 Dec, 11:00 IST");
  });
  it("reschedules, rebooks once after a no-show, then hands a second no-show to HR", () => {
    let s = shortlist(base(), "CAND-01");
    const first = (art(s, "INT-CAND-01")!.data.booked as { start: string }).start;
    s = raise(s, ev("interview.reschedule", { candidateId: "CAND-01", reason: "candidate travelling" }), T);
    const second = art(s, "INT-CAND-01")!.data;
    expect((second.booked as { start: string }).start).not.toBe(first);
    expect((second.history as Array<{ what: string }>).at(-1)!.what).toMatch(/Rescheduled \(candidate travelling\)/);
    s = raise(s, ev("interview.no_show", { candidateId: "CAND-01" }), T);
    expect(art(s, "INT-CAND-01")!.data).toMatchObject({ status: "scheduled", noShows: 1 });
    s = raise(s, ev("interview.no_show", { candidateId: "CAND-01" }), T);
    expect(art(s, "INT-CAND-01")).toMatchObject({ status: "human_review", data: { status: "no_show", noShows: 2 } });
    expect(s.notifications.some((x) => /missed two interviews/.test(x.title))).toBe(true);
  });
});

describe("Interviewer", () => {
  it("asks 5 questions from CLAIMED skills, then general ones", () => {
    expect(planInterview(JOB, cand("CAND-01")).map((q) => q.skill)).toEqual(["java", "postgres", "kubernetes", "kafka", "general"]);
    const none = planInterview(JOB, cand("CAND-05")); // claims javascript/react only
    expect(none).toHaveLength(5);
    expect(none.every((q) => q.skill.startsWith("general"))).toBe(true);
  });
  it("asks an adaptive follow-up only when the first answer is thin", () => {
    const t = scriptedTranscript(JOB, cand("CAND-01"));
    expect(t.find((x) => x.questionId === "Q1")!.followUp).toBeUndefined(); // strong java answer
    expect(t.find((x) => x.questionId === "Q4")!.followUp).toBe(FOLLOW_UP); // "I used Kafka for order events."
    expect(followUpFor({ id: "Q", skill: "java", text: "" }, "Java.")).toBe(FOLLOW_UP);
  });
  it("scores 0–4 on a visible rubric with quoted evidence", () => {
    const r = scoreInterview(JOB, cand("CAND-01"), scriptedTranscript(JOB, cand("CAND-01")));
    const java = r.scores.find((x) => x.criterionId === "skill:java")!;
    expect(java.score).toBe(4);
    expect(java.level).toBe(skillCriterion("java").levels[4]);
    for (const h of java.hits) expect(scriptedTranscript(JOB, cand("CAND-01"))[0]!.answer).toContain(h.quote);
    expect(scoreAgainst(skillCriterion("java"), "").score).toBe(0);
  });
  it("scores communication ONLY when the job description lists it, with a stated rubric", () => {
    const t = scriptedTranscript(JOB, cand("CAND-01"));
    const withComm = scoreInterview(JOB, cand("CAND-01"), t);
    expect(withComm.scores.some((x) => x.criterionId === "communication")).toBe(true);
    expect(withComm.communicationNote).toMatch(/job description says/);
    const noComm = scoreInterview({ ...JOB, communicationRequired: false }, cand("CAND-01"), t);
    expect(noComm.scores.some((x) => x.criterionId === "communication")).toBe(false);
    expect(noComm.communicationNote).toMatch(/not scored/);
  });
  it("never uses face, expression, emotion, tone or accent in any rubric", () => {
    const all = [skillCriterion("java"), COMMUNICATION_CRITERION, GENERAL_CRITERION, ...REVIEW_CRITERIA];
    for (const c of all) for (const sig of c.signals) expect(`${sig.label} ${sig.test.source}`).not.toMatch(/face|expression|emotion|smile|tone|accent|video|photo/i);
    expect(NO_FACE_STATEMENT).toMatch(/never used in any score/);
  });
});

describe("Identity check (SIMULATED, consent-based)", () => {
  it("does nothing without consent and is never used in a score", () => {
    expect(identityCheck("CAND-01", false, true)).toMatchObject({ result: "not_checked", usedInScore: false, label: "SIMULATED" });
    expect(identityCheck("CAND-01", true, false).result).toBe("could_not_confirm");
  });
  it("the report score is identical whatever the identity result", () => {
    const run = (consent: boolean, codesMatch: boolean) => {
      let s = raise(base(), ev("identity.check", { candidateId: "CAND-01", consent, codesMatch }), T);
      s = interview(s, "CAND-01");
      return art(s, "RPT-CAND-01")!.data;
    };
    const a = run(false, true);
    const b = run(true, false);
    expect(b.overall).toBe(a.overall);
    expect(b.recommendation).toBe(a.recommendation);
  });
  it("a failed match goes to a person, not the score", () => {
    const s = raise(base(), ev("identity.check", { candidateId: "CAND-01", consent: true, codesMatch: false }), T);
    expect(art(s, "IDC-CAND-01")!.status).toBe("human_review");
    expect(s.agentos.messages.some((m) => m.from === "identity" && /not part of the score/.test(m.subject))).toBe(true);
  });
});

describe("Verifier + Chief recommendation", () => {
  it("flags claimed skills the interview did not show", () => {
    const s = interview(base(), "CAND-04");
    const flags = art(s, "VER-CAND-04")!.data.flags as Array<{ id: string }>;
    expect(flags.map((f) => f.id)).toEqual(expect.arrayContaining(["mismatch:kubernetes", "mismatch:java"]));
    expect(flags.some((f) => f.id === "mismatch:kafka")).toBe(false);
  });
  it("writes a recommendation with confidence for HR — not a decision", () => {
    const s = interview(base(), "CAND-01");
    const rpt = art(s, "RPT-CAND-01")!;
    expect(rpt.status).toBe("human_review");
    expect(rpt.data).toMatchObject({ recommendation: "Recommend shortlist", needsHumanSignOff: true });
    expect(rpt.data.confidence as number).toBeGreaterThan(0.5);
    expect(rpt.data.formula).toMatch(/0.4 × fit/);
    expect((rpt.data.evidenceQuotes as unknown[]).length).toBeGreaterThan(3);
    expect(s.notifications.some((x) => x.to === "e29" && /Candidate report ready/.test(x.title))).toBe(true);
    const weak = art(interview(base(), "CAND-04"), "RPT-CAND-04")!.data;
    expect(weak.overall as number).toBeLessThan(rpt.data.overall as number);
    expect((weak.gaps as string[]).length).toBeGreaterThan(0);
  });
});

describe("Human sign-off", () => {
  const ready = () => interview(base(), "CAND-01");
  it("HR decides; the decision is recorded and logged (metadata only)", () => {
    const s = raise(ready(), ev("pipeline.signoff", { artifactId: "RPT-CAND-01", decision: "shortlist", role: "hr", comment: "Strong" }, { incidentId: "INC-CAND-01", actor: hr }), T);
    const rpt = art(s, "RPT-CAND-01")!;
    expect(rpt.status).toBe("approved");
    expect(rpt.data.signOffs).toEqual([expect.objectContaining({ decision: "shortlist", by: "Varun Thakur", role: "hr" })]);
    expect(candidateStage(s, "CAND-01")).toEqual({ stage: "Human sign-off", done: 5 });
    const log = s.audit.find((a) => a.action === "Report signed off")!;
    expect(log.detail).toBe("RPT-CAND-01 → Shortlisted by Varun Thakur (hr).");
  });
  it("refuses a sign-off from the wrong role; a rejection emails the candidate (SIMULATED)", () => {
    let s = raise(ready(), ev("pipeline.signoff", { artifactId: "RPT-CAND-01", decision: "shortlist", role: "employee" }, { incidentId: "INC-CAND-01", actor: { type: "human", id: "e04", name: "Kavya" } }), T);
    expect(art(s, "RPT-CAND-01")!.status).toBe("human_review");
    expect(s.audit.some((a) => a.action === "Sign-off refused")).toBe(true);
    s = raise(s, ev("pipeline.signoff", { artifactId: "RPT-CAND-01", decision: "reject", role: "hr" }, { incidentId: "INC-CAND-01", actor: hr }), T);
    expect(art(s, "RPT-CAND-01")!.status).toBe("rejected");
    expect(s.integrations.some((i) => i.detail === "SIMULATED email to Rhea Kapoor: Update on your application")).toBe(true);
  });
  it("the candidate can request a human review", () => {
    const s = raise(ready(), ev("candidate.review_requested", { candidateId: "CAND-01", reason: "My Kafka answer was cut off" }), T);
    expect(art(s, "RPT-CAND-01")!.data.humanReviewRequested).toMatchObject({ reason: "My Kafka answer was cut off" });
    expect(s.tasks.some((t) => t.assignee === "e29" && /asked for a human review/.test(t.title))).toBe(true);
  });
});

describe("Same pipeline, reused", () => {
  it("performance review: evidence → rubric with quotes → report → manager sign-off with edits", () => {
    const d = reviewDraft(base(), "e04");
    expect(d.pipeline.scores.find((x) => x.criterionId === "impact")!.hits.length).toBeGreaterThan(1);
    expect(d.pipeline.recommendation).not.toMatch(/insufficient/i);
    expect(reviewDraft(base(), "e05").pipeline.recommendation).toMatch(/Insufficient evidence/);
    let s = raise(base(), ev("review.cycle", { employeeId: "e04" }, { incidentId: "INC-REV" }), T);
    const id = s.agentos.artifacts.find((a) => a.kind === "review")!.id;
    s = raise(s, ev("pipeline.signoff", { artifactId: id, decision: "approve", role: "manager", sentences: [{ text: "Edited by manager.", evidence: ["EVD-1"] }] }, { incidentId: "INC-REV", actor: { type: "human", id: "e02", name: "Priya" } }), T);
    expect(art(s, id)).toMatchObject({ status: "approved", data: { sentences: [{ text: "Edited by manager." }] } });
  });
  it("onboarding documents: declared vs read (SIMULATED), mismatches flagged, HR signs off", () => {
    expect(documentCheck({ name: "A", idLast4: "1" }, { name: "A", idLast4: "1" }).flags).toHaveLength(2); // missing fields
    let s = raise(base(), ev("onboarding.documents", { joinerName: "Arnav Sethi" }, { incidentId: "INC-DOC" }), T);
    const doc = art(s, "DOC-Arnav-Sethi")!;
    expect(doc.status).toBe("human_review");
    expect((doc.data.flags as unknown[]).length).toBe(2); // name + date of birth
    expect(JSON.stringify(doc.data)).not.toMatch(/\d{5,}/); // ID numbers are last-4 only
    s = raise(s, ev("onboarding.documents", { joinerName: "Zoya Khan" }, { incidentId: "INC-DOC" }), T);
    expect(art(s, "DOC-Zoya-Khan")!.data.recommendation).toBe("Documents consistent — HR to sign off");
  });
  it("names the five stages, and bands cannot skip the human", () => {
    expect(PIPELINE_STAGES).toEqual(["Evidence", "Rubric", "Verify", "Report", "Human sign-off"]);
    expect(buildReport({ scores: [], flags: [] }).needsHumanSignOff).toBe(true);
  });
});

describe("Scenario 6", () => {
  it("runs end-to-end and stops at the human decision", () => {
    const s = runScenario(base(), 6, T, "t1");
    expect(art(s, "FIT-JOB-1")).toBeTruthy();
    expect(art(s, "INT-CAND-01")!.data.status).toBe("scheduled");
    expect(art(s, "IDC-CAND-01")!.data.result).toBe("same_person");
    expect(candidateStage(s, "CAND-01")).toEqual({ stage: "Report", done: 4 });
    expect(candidateReport(s, "CAND-01")!.recommendation).toBe("Recommend shortlist");
    expect(s.agentos.flags).toEqual([]);
    // Running it again (new run id) is a new case, not a replay: it produces a fresh report and no anomalies.
    const again = runScenario(s, 6, T, "r2");
    expect(again.agentos.events.length).toBeGreaterThan(s.agentos.events.length);
    expect(again.agentos.flags).toEqual([]);
    expect(art(again, "RPT-CAND-01")!.data.attempt).toBe(2);
    expect(again.agentos.events.some((e) => e.incidentId === "INC-CAND-01·r2")).toBe(true);
  });
  it("replays are blocked by idempotency", () => {
    const s = runScenario(base(), 6, T, "same");
    const again = runScenario(s, 6, T, "same");
    expect(again.agentos.events.length).toBe(s.agentos.events.length);
    expect(publishExternal(again, { type: "job.opened", incidentId: "INC-JOB-1", payload: {}, idempotencyKey: "scn:same:6:0" }, T).agentos.events.length).toBe(s.agentos.events.length);
  });
});
