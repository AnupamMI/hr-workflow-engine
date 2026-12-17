import { describe, expect, it } from "vitest";
import { decideException, submitDocument, submitLeave, updateRuleConfig } from "../engine";
import { acceptSuggestion, computeSuggestions, dismissSuggestion } from "../learning";
import type { AppState } from "../types";
import { asAdmin, asEmployee, asHR, base } from "./helpers";

/** Short-notice one-day leave for `employeeId` starting on `start` (submitted on 17 Dec). */
function shortNotice(s: AppState, employeeId: string, start: string, decision: "approve" | "reject"): AppState {
  const { state, requestId } = submitLeave(s, { employeeId, leaveType: "annual", startDate: start, endDate: start }, asEmployee(s, employeeId));
  return decideException(state, { requestId, decision, comment: decision === "reject" ? "Too short notice" : "" }, asHR());
}

// Notice given: 21 Dec → 4 days, 22 Dec → 5, 23 Dec → 6 (each person is in a different team, so no clashes).
function threeApprovals(): AppState {
  let s = base();
  s = shortNotice(s, "e04", "2026-12-21", "approve");
  s = shortNotice(s, "e08", "2026-12-22", "approve");
  s = shortNotice(s, "e14", "2026-12-23", "approve");
  return s;
}

describe("learning from exceptions", () => {
  it("suggests nothing until HR has overridden the same rule 3 times", () => {
    let s = base();
    s = shortNotice(s, "e04", "2026-12-21", "approve");
    s = shortNotice(s, "e08", "2026-12-22", "approve");
    expect(computeSuggestions(s)).toEqual([]);
  });

  it("after 3 approvals blocked by min-notice, suggests lowering it — without changing the rule", () => {
    const s = threeApprovals();
    const [sug] = computeSuggestions(s);
    expect(sug).toMatchObject({
      ruleId: "leave.notice",
      configPath: "leave.minNoticeDays",
      currentValue: 7,
      proposedValue: 4,
      overrideCount: 3,
    });
    expect(sug.message).toBe(
      'HR approved 3 requests blocked by "Minimum notice"; lower it from 7 to 4 days? That would have auto-approved 3 of them.',
    );
    expect(s.config.leave.minNoticeDays).toBe(7);
  });

  it("does not suggest relaxing a rule HR mostly upholds", () => {
    let s = threeApprovals();
    s = shortNotice(s, "e18", "2026-12-21", "reject");
    s = shortNotice(s, "e23", "2026-12-22", "reject");
    expect(computeSuggestions(s)).toEqual([]); // 3 of 5 approved = 60% < 75%
  });

  it("Admin can accept: the rule changes, the change is audited and the suggestion goes away", () => {
    const s = threeApprovals();
    const [sug] = computeSuggestions(s);
    const next = acceptSuggestion(s, sug.id, asAdmin());
    expect(next.config.leave.minNoticeDays).toBe(4);
    expect(next.audit.at(-1)).toMatchObject({ action: "Rule changed", actor: { type: "admin" } });
    expect(next.audit.at(-1)!.detail).toMatch(/leave.minNoticeDays: 7 → 4 \(accepted suggestion based on 3 HR overrides\)/);
    expect(computeSuggestions(next)).toEqual([]);
  });

  it("Admin can ignore: the suggestion is hidden and nothing changes", () => {
    const s = threeApprovals();
    const [sug] = computeSuggestions(s);
    const next = dismissSuggestion(s, sug.id, asAdmin());
    expect(computeSuggestions(next)).toEqual([]);
    expect(next.config.leave.minNoticeDays).toBe(7);
  });

  it("only counts overrides made under the current setting", () => {
    const s = updateRuleConfig(threeApprovals(), { leave: { minNoticeDays: 10 } }, asAdmin());
    expect(computeSuggestions(s)).toEqual([]);
  });

  it("suggests raising the max-days limit when HR keeps approving longer leave", () => {
    let s = base();
    for (const id of ["e04", "e08", "e14"]) {
      const { state, requestId } = submitLeave(s, { employeeId: id, leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-07" }, asEmployee(s, id));
      s = decideException(state, { requestId, decision: "approve", comment: "" }, asHR());
    }
    expect(computeSuggestions(s)[0]).toMatchObject({ configPath: "leave.autoApproveMaxDays", currentValue: 3, proposedValue: 4 });
  });

  it("suggests turning document auto-issue back on", () => {
    let s = updateRuleConfig(base(), { documents: { autoIssue: false } }, asAdmin());
    for (const id of ["e04", "e08", "e14"]) {
      const { state, requestId } = submitDocument(s, { employeeId: id, documentType: "salary_certificate" }, asEmployee(s, id));
      s = decideException(state, { requestId, decision: "approve", comment: "" }, asHR());
    }
    const [sug] = computeSuggestions(s);
    expect(sug).toMatchObject({ configPath: "documents.autoIssue", proposedValue: true });
    expect(acceptSuggestion(s, sug.id, asAdmin()).config.documents.autoIssue).toBe(true);
  });
});
