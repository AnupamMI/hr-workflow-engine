import { describe, expect, it } from "vitest";
import { decideException, submitDocument, submitLeave, type LeaveInput } from "../engine";
import { setHRAvailability } from "../routing";
import type { AppState } from "../types";
import { HR, NOW, asEmployee, asHR, base, req } from "./helpers";

// NOW is Thursday 17 Dec 2026. 19–20 Dec is a weekend; 25 Dec (Fri) is Christmas.

function leave(s: AppState, input: Omit<LeaveInput, "leaveType"> & Partial<Pick<LeaveInput, "leaveType">>) {
  const r = submitLeave(s, { leaveType: "annual", ...input }, asEmployee(s, input.employeeId));
  return { state: r.state, r: req(r.state, r.requestId) };
}

const failed = (r: ReturnType<typeof req>) => r.ruleCheck!.results.filter((x) => x.outcome !== "pass").map((x) => x.ruleId);

describe("edge cases: overlapping and duplicate leave", () => {
  it("rejects leave that overlaps an approved leave, naming it", () => {
    const a = leave(base(), { employeeId: "e04", startDate: "2027-01-04", endDate: "2027-01-05" });
    expect(a.r.status).toBe("approved");
    const b = leave(a.state, { employeeId: "e04", startDate: "2027-01-05", endDate: "2027-01-06" });
    expect(b.r.status).toBe("rejected");
    expect(b.r.ruleCheck!.results.find((x) => x.ruleId === "leave.overlap")!.message).toContain(`Overlaps your leave ${a.r.id}`);
  });

  it("rejects an exact duplicate, even of a request still waiting for HR", () => {
    const a = leave(base(), { employeeId: "e04", startDate: "2027-01-04", endDate: "2027-01-08" }); // 5 days → HR
    expect(a.r.status).toBe("pending_approval");
    const b = leave(a.state, { employeeId: "e04", startDate: "2027-01-04", endDate: "2027-01-08" });
    expect(b.r.status).toBe("rejected");
    expect(b.r.ruleCheck!.results.find((x) => x.ruleId === "leave.overlap")!.message).toMatch(/^Duplicate/);
  });

  it("overlap check spans leave types (sick on top of annual is still the same day)", () => {
    const a = leave(base(), { employeeId: "e04", startDate: "2027-01-04", endDate: "2027-01-04" });
    const b = leave(a.state, { employeeId: "e04", leaveType: "sick", startDate: "2027-01-04", endDate: "2027-01-04" });
    expect(failed(b.r)).toContain("leave.overlap");
  });

  it("a declined leave does not block applying again for the same dates", () => {
    const a = leave(base(), { employeeId: "e04", startDate: "2027-01-04", endDate: "2027-01-08" });
    const s = decideException(a.state, { requestId: a.r.id, decision: "reject", comment: "Release crunch" }, asHR());
    const b = leave(s, { employeeId: "e04", startDate: "2027-01-04", endDate: "2027-01-05" });
    expect(failed(b.r)).not.toContain("leave.overlap");
  });

  it("someone else's leave on the same dates is a team question, not an overlap", () => {
    const a = leave(base(), { employeeId: "e03", startDate: "2027-01-04", endDate: "2027-01-04" });
    const b = leave(a.state, { employeeId: "e04", startDate: "2027-01-04", endDate: "2027-01-04" });
    expect(failed(b.r)).not.toContain("leave.overlap");
  });

  it("rejects a second request for a document that is still open", () => {
    let s = base();
    const first = submitDocument(s, { employeeId: "e04", documentType: "experience_letter" }, asEmployee(s, "e04")); // HR checks
    s = first.state;
    expect(req(s, first.requestId).status).toBe("pending_approval");
    const second = submitDocument(s, { employeeId: "e04", documentType: "experience_letter" }, asEmployee(s, "e04"));
    const r = req(second.state, second.requestId);
    expect(r.status).toBe("rejected");
    expect(r.ruleCheck!.results.find((x) => x.ruleId === "document.duplicate")!.message).toContain(first.requestId);
  });

  it("a completed document can be requested again", () => {
    let s = base();
    s = submitDocument(s, { employeeId: "e04", documentType: "salary_certificate" }, asEmployee(s, "e04")).state;
    const again = submitDocument(s, { employeeId: "e04", documentType: "salary_certificate" }, asEmployee(s, "e04"));
    expect(req(again.state, again.requestId).status).toBe("completed");
  });
});

describe("edge cases: balance", () => {
  it("rejects when the balance is zero", () => {
    const s = base();
    s.balances.e04.casual = 0;
    const { r } = leave(s, { employeeId: "e04", leaveType: "casual", startDate: "2027-01-04", endDate: "2027-01-04" });
    expect(r.status).toBe("rejected");
    expect(r.ruleCheck!.results.find((x) => x.ruleId === "leave.balance")!.message).toContain("only 0 available");
  });

  it("pending days count against the balance (no double spending)", () => {
    // e05 has 1 annual day. A pending 1-day leave uses it up.
    const s = base();
    s.config.leave.minNoticeDays = 30; // make the first one wait for HR
    const a = leave(s, { employeeId: "e05", startDate: "2027-01-04", endDate: "2027-01-04" });
    expect(a.r.status).toBe("pending_approval");
    const b = leave(a.state, { employeeId: "e05", startDate: "2027-01-11", endDate: "2027-01-11" });
    expect(b.r.status).toBe("rejected");
    expect(failed(b.r)).toContain("leave.balance");
  });
});

describe("edge cases: weekends, holidays and dates", () => {
  it("rejects a weekend-only request", () => {
    const { r } = leave(base(), { employeeId: "e04", startDate: "2026-12-19", endDate: "2026-12-20" });
    expect(r.status).toBe("rejected");
    expect(r.ruleCheck!.results[0].message).toMatch(/weekends or public holidays/);
  });

  it("rejects a holiday + weekend only request (Christmas Fri to Sun)", () => {
    const { r } = leave(base(), { employeeId: "e04", startDate: "2026-12-25", endDate: "2026-12-27" });
    expect(r.status).toBe("rejected");
  });

  it("does not count the weekend or holiday inside a longer range", () => {
    const { r } = leave(base(), { employeeId: "e04", startDate: "2026-12-24", endDate: "2026-12-28" }); // Thu, (Fri hol), Sat, Sun, Mon
    expect(r.payload.kind === "leave" && r.payload.days).toBe(2);
  });

  it("rejects end before start", () => {
    const { r } = leave(base(), { employeeId: "e04", startDate: "2027-01-08", endDate: "2027-01-04" });
    expect(r.status).toBe("rejected");
    expect(failed(r)).toEqual(["leave.validDates"]);
  });

  it("recent past annual leave goes to HR with a clear reason", () => {
    const { r } = leave(base(), { employeeId: "e04", startDate: "2026-12-14", endDate: "2026-12-14" });
    expect(r.status).toBe("pending_approval");
    expect(r.ruleCheck!.results.find((x) => x.ruleId === "leave.notice")!.message).toMatch(/3 days in the past/);
  });

  it("recent past sick leave is fine (no notice needed)", () => {
    const { r } = leave(base(), { employeeId: "e04", leaveType: "sick", startDate: "2026-12-16", endDate: "2026-12-16" });
    expect(r.status).toBe("approved");
  });

  it("rejects leave more than 30 days in the past", () => {
    const { r } = leave(base(), { employeeId: "e04", leaveType: "sick", startDate: "2026-11-02", endDate: "2026-11-02" });
    expect(r.status).toBe("rejected");
    expect(r.ruleCheck!.results[0].message).toMatch(/more than 30 days ago/);
  });

  it("rejects leave more than a year ahead", () => {
    const { r } = leave(base(), { employeeId: "e04", startDate: "2028-01-10", endDate: "2028-01-10" });
    expect(r.status).toBe("rejected");
  });
});

describe("edge cases: managers and HR applying for their own leave", () => {
  it("a manager's own exception never lands with themselves", () => {
    const { r } = leave(base(), { employeeId: "e02", startDate: "2027-01-04", endDate: "2027-01-08" });
    expect(r.status).toBe("pending_approval");
    expect(r.assignee?.id).not.toBe("e02");
    expect(r.assignee).toMatchObject({ id: "e01", role: "manager" }); // her own manager
  });

  it("with the manager away, it goes on to HR", () => {
    const s = base();
    s.hrAvailability.e01 = { onLeave: true, backupId: null };
    const { r } = leave(s, { employeeId: "e02", startDate: "2027-01-04", endDate: "2027-01-08" });
    expect(r.assignee).toMatchObject({ id: "e27", role: "hr_partner" });
  });

  it("the HR partner's own leave goes to someone else", () => {
    // Shalini (e26) is the HR partner for her own company.
    const { r } = leave(base(), { employeeId: "e26", startDate: "2027-01-04", endDate: "2027-01-08" });
    expect(r.status).toBe("pending_approval");
    expect(r.assignee?.id).not.toBe("e26");
  });

  it("a manager cannot approve their own request", () => {
    const s = setHRAvailability(base(), { hrId: "e27", onLeave: true, backupId: null }, { now: NOW, actor: HR }).state;
    const { state, r } = leave(s, { employeeId: "e02", startDate: "2027-01-04", endDate: "2027-01-08" });
    expect(() => decideException(state, { requestId: r.id, decision: "approve", comment: "" }, asEmployee(state, "e02"))).toThrow();
  });
});
