import { describe, expect, it } from "vitest";
import { classifyQuery, extractDates } from "../ai";
import { decideException, submitQuery } from "../engine";
import { computeMetrics } from "../metrics";
import { asEmployee, asHR, base, req } from "./helpers";

const TODAY = "2026-12-17"; // Thursday
const h = base().holidays;

describe("AI assist — date extraction", () => {
  it.each([
    ["from 22 to 24 Dec", ["2026-12-22", "2026-12-24"]],
    ["on 2027-01-04", ["2027-01-04"]],
    ["22nd December and 23rd December", ["2026-12-22", "2026-12-23"]],
    ["Jan 5th", ["2027-01-05"]], // no year, already past this year → next year
    ["22/12/2026 till 23/12/2026", ["2026-12-22", "2026-12-23"]],
    ["tomorrow", ["2026-12-18"]],
    ["day after tomorrow", ["2026-12-19"]],
    ["next monday", ["2026-12-21"]],
    ["no dates here", []],
  ])("%s", (text, expected) => {
    expect(extractDates(text, TODAY).map((d) => d.date)).toEqual(expected);
  });
});

describe("AI assist — classification", () => {
  it("classifies a leave request and extracts the range", () => {
    const c = classifyQuery("I need leave from 22 to 24 Dec for a family function", TODAY, h);
    expect(c).toMatchObject({ workflow: "leave", leaveType: "annual", startDate: "2026-12-22", endDate: "2026-12-24" });
    expect(c.confidence).toBeGreaterThanOrEqual(0.6);
  });

  it("detects sick leave and durations", () => {
    expect(classifyQuery("Not feeling well today, taking sick leave", TODAY, h)).toMatchObject({ workflow: "leave", leaveType: "sick", startDate: TODAY, endDate: TODAY });
    expect(classifyQuery("Need time off tomorrow for 3 days", TODAY, h)).toMatchObject({ startDate: "2026-12-18", endDate: "2026-12-22" });
  });

  it("classifies documents, resignations and transfers", () => {
    expect(classifyQuery("Can I get my experience letter?", TODAY, h)).toMatchObject({ workflow: "document", documentType: "experience_letter" });
    expect(classifyQuery("Salary certificate for a visa application please", TODAY, h)).toMatchObject({ workflow: "document", documentType: "salary_certificate" });
    expect(classifyQuery("I want to resign, what is my notice period?", TODAY, h).workflow).toBe("leaver");
    expect(classifyQuery("Can I transfer to the Bengaluru team?", TODAY, h).workflow).toBe("mover");
  });

  it("is not confident about unrelated or mixed messages", () => {
    expect(classifyQuery("hello there", TODAY, h)).toMatchObject({ workflow: "unknown", confidence: 0.1 });
    expect(classifyQuery("I want to transfer teams and also need leave", TODAY, h).confidence).toBeLessThan(0.6);
  });
});

describe("query.submitted", () => {
  it("routes a confident leave query to the leave workflow automatically", () => {
    const s0 = base();
    const res = submitQuery(s0, { employeeId: "e04", text: "I need leave on 4 Jan 2027" }, asEmployee(s0, "e04"));
    const q = req(res.state, res.requestId);
    const child = req(res.state, res.routedRequestId!);
    expect(q).toMatchObject({ status: "completed", outcome: "auto_completed" });
    expect(child).toMatchObject({ type: "leave", sourceRequestId: q.id, outcome: "auto_approved" });
    expect(res.state.audit.find((a) => a.actor.type === "ai")!.action).toMatch(/Classified as leave/);
    // The router query is not double counted in metrics.
    expect(computeMetrics(res.state).total).toBe(1);
  });

  it("sends a low-confidence query to HR with the reason", () => {
    const s0 = base();
    const res = submitQuery(s0, { employeeId: "e04", text: "Who do I talk to about my payslip?" }, asEmployee(s0, "e04"));
    const q = req(res.state, res.requestId);
    expect(q.status).toBe("pending_approval");
    expect(q.exceptionRuleIds).toEqual(["ai.confidence"]);
    expect(q.exceptionReasons[0]).toMatch(/below the 60% threshold/);
    const s = decideException(res.state, { requestId: q.id, decision: "approve", comment: "Replied by email" }, asHR());
    expect(req(s, q.id).outcome).toBe("hr_approved");
  });

  it("sends a resignation to HR with a suggestion to start the Leaver workflow", () => {
    const s0 = base();
    const res = submitQuery(s0, { employeeId: "e04", text: "I want to resign, my last day would be in January" }, asEmployee(s0, "e04"));
    const q = req(res.state, res.requestId);
    expect(q.exceptionReasons[0]).toMatch(/only HR can start/);
    expect(q.suggestedAction!.reason).toMatch(/Leaver workflow/);
  });

  it("sends a leave query without dates to HR", () => {
    const s0 = base();
    const res = submitQuery(s0, { employeeId: "e04", text: "I want to take some vacation soon" }, asEmployee(s0, "e04"));
    expect(req(res.state, res.requestId).exceptionReasons[0]).toMatch(/no dates were found/);
  });
});
