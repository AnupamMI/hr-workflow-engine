import { describe, expect, it } from "vitest";
import { decideException, recordLeave, submitLeave, updateRuleConfig } from "../engine";
import type { AppState } from "../types";
import { asAdmin, asEmployee, asHR, base, req, stages } from "./helpers";

function leave(state: AppState, employeeId: string, startDate: string, endDate: string, leaveType: "annual" | "sick" | "casual" = "annual") {
  return submitLeave(state, { employeeId, leaveType, startDate, endDate }, asEmployee(state, employeeId));
}

describe("leave.requested — rules", () => {
  it("auto-approves short leave, then HR records it (balance + notify) and it completes", () => {
    const s0 = base();
    const sub = leave(s0, "e04", "2027-01-04", "2027-01-05");
    let r = req(sub.state, sub.requestId);
    expect(r.status).toBe("approved");
    expect(r.outcome).toBe("auto_approved");
    expect(r.humanTouched).toBe(false);
    expect(r).toMatchObject({ stage: "record", assignee: { id: "e27", role: "hr_partner" } });
    expect(sub.state.balances.e04.annual).toBe(14); // not deducted until HR records it

    const state = recordLeave(sub.state, { requestId: sub.requestId }, asHR("2026-12-17T11:00:00.000Z"));
    const requestId = sub.requestId;
    r = req(state, requestId);
    expect(r.status).toBe("completed");
    expect(r.record).toMatchObject({ by: "Deepak Sinha" });
    expect(stages(state, requestId)).toEqual(["submitted", "rules_checked", "auto_completed", "approved", "recorded", "actions_executed", "completed"]);
    expect(state.balances.e04.annual).toBe(12);
    expect(r.ruleCheck!.results.every((x) => x.outcome === "pass")).toBe(true);

    const calls = state.integrations.filter((i) => i.requestId === requestId);
    expect(calls.map((c) => `${c.system}.${c.operation}`)).toEqual(["email.leaveDecision", "email.leaveManagerFyi", "payroll.syncAttendance"]);
    expect(calls.every((c) => c.status === "success" && c.simulated)).toBe(true);
    expect(r.completedAt! > r.submittedAt).toBe(true);
  });

  it("never mutates the input state", () => {
    const s0 = base();
    const before = JSON.stringify(s0);
    leave(s0, "e04", "2027-01-04", "2027-01-05");
    expect(JSON.stringify(s0)).toBe(before);
  });

  it("writes an audit entry for the event, every rule and every action", () => {
    const sub = leave(base(), "e04", "2027-01-04", "2027-01-05");
    const requestId = sub.requestId;
    const state = recordLeave(sub.state, { requestId }, asHR());
    const entries = state.audit.filter((a) => a.requestId === requestId);
    expect(entries[0]).toMatchObject({ action: "Submitted (leave.requested)", actor: { type: "employee", id: "e04" }, fromStatus: null, toStatus: "submitted" });
    expect(entries.filter((a) => a.ruleId?.startsWith("leave.")).map((a) => a.ruleId)).toEqual([
      "leave.validDates", "leave.balance", "leave.overlap", "leave.maxDays", "leave.teamClash", "leave.notice",
    ]);
    expect(entries.filter((a) => a.system).map((a) => a.system)).toEqual(["hris", "email", "email", "payroll"]);
  });

  it("auto-rejects when the balance is too low and leaves the balance alone", () => {
    const { state, requestId } = leave(base(), "e05", "2027-01-04", "2027-01-05"); // e05 has 1 annual day
    const r = req(state, requestId);
    expect(r.status).toBe("rejected");
    expect(r.outcome).toBe("auto_rejected");
    expect(r.humanTouched).toBe(false);
    expect(stages(state, requestId)).toEqual(["submitted", "rules_checked", "rejected"]);
    expect(r.ruleCheck!.results.find((x) => x.ruleId === "leave.balance")!.message).toMatch(/only 1 available/);
    expect(state.balances.e05.annual).toBe(1);
  });

  it("counts pending requests against the balance", () => {
    let s = base(); // e24 has 2 annual days
    s = leave(s, "e24", "2026-12-21", "2026-12-22").state; // short notice → pending HR, 2 days
    const { state, requestId } = leave(s, "e24", "2027-01-11", "2027-01-11");
    expect(req(state, requestId).outcome).toBe("auto_rejected");
    expect(req(state, requestId).ruleCheck!.results[1].message).toMatch(/2 already pending/);
  });

  it("rejects invalid dates and dates that are only weekends/holidays", () => {
    const a = leave(base(), "e04", "2027-01-05", "2027-01-04");
    expect(req(a.state, a.requestId).ruleCheck!.results[0]).toMatchObject({ ruleId: "leave.validDates", outcome: "reject" });
    const b = leave(base(), "e04", "2026-12-25", "2026-12-27");
    expect(req(b.state, b.requestId).ruleCheck!.results[0].message).toMatch(/weekends or public holidays/);
  });

  it("sends long leave to the employee's manager with the exact rule and a suggested action", () => {
    const { state, requestId } = leave(base(), "e04", "2027-01-04", "2027-01-08");
    const r = req(state, requestId);
    expect(r.status).toBe("pending_approval");
    expect(r.assignee).toMatchObject({ id: "e02", role: "manager" });
    expect(r.exceptionRuleIds).toEqual(["leave.maxDays"]);
    expect(r.exceptionReasons[0]).toBe("5 days is more than the auto-approve limit of 3 days.");
    expect(r.suggestedAction).toMatchObject({ action: "approve" });
    expect(stages(state, requestId)).toEqual(["submitted", "rules_checked", "sent_to_hr"]);
    expect(state.balances.e04.annual).toBe(14);
  });

  it("sends short-notice leave to HR; sick leave is notice-exempt", () => {
    const a = leave(base(), "e04", "2026-12-21", "2026-12-21");
    expect(req(a.state, a.requestId).exceptionReasons).toEqual(["Needs 7 days' notice, request gives 4."]);
    const b = leave(base(), "e04", "2026-12-17", "2026-12-17", "sick");
    expect(req(b.state, b.requestId).outcome).toBe("auto_approved");
  });

  it("flags a team clash when more teammates are off than the limit", () => {
    let s = base();
    s = leave(s, "e03", "2027-01-04", "2027-01-05").state;
    s = leave(s, "e05", "2027-01-04", "2027-01-04", "casual").state;
    const { state, requestId } = leave(s, "e04", "2027-01-04", "2027-01-04");
    const r = req(state, requestId);
    expect(r.exceptionRuleIds).toEqual(["leave.teamClash"]);
    expect(r.exceptionReasons[0]).toContain("Arjun Nair");
    expect(r.exceptionReasons[0]).toContain("Vikram Singh");
    expect(r.suggestedAction!.action).toBe("review");
  });

  it("lists every failing rule when several fail", () => {
    const { state, requestId } = leave(base(), "e04", "2026-12-21", "2026-12-29");
    expect(req(state, requestId).exceptionRuleIds).toEqual(["leave.maxDays", "leave.notice"]);
  });

  it("follows the rule settings the Admin changes", () => {
    const s = updateRuleConfig(base(), { leave: { autoApproveMaxDays: 5 } }, asAdmin());
    const { state, requestId } = leave(s, "e04", "2027-01-04", "2027-01-08");
    expect(req(state, requestId).outcome).toBe("auto_approved");
  });
});

describe("HR decisions on leave exceptions", () => {
  const pending = () => leave(base(), "e04", "2027-01-04", "2027-01-08");

  it("approve (HR override) → Approved, HR records → balance deducted, Completed, human-touched", () => {
    const { state, requestId } = pending();
    let s = decideException(state, { requestId, decision: "approve", comment: "Cover arranged" }, asHR("2026-12-17T14:00:00.000Z"));
    let r = req(s, requestId);
    expect(r.status).toBe("approved");
    expect(r.outcome).toBe("hr_approved");
    expect(r.humanTouched).toBe(true);
    expect(r.hrDecision).toMatchObject({ decision: "approve", comment: "Cover arranged", by: "Deepak Sinha" });
    expect(s.audit.find((a) => a.requestId === requestId && a.action === "HR approved")).toMatchObject({
      actor: { type: "hr" },
      fromStatus: "pending_approval",
      toStatus: "approved",
      comment: "Cover arranged",
    });
    s = recordLeave(s, { requestId }, asHR("2026-12-17T15:00:00.000Z"));
    r = req(s, requestId);
    expect(r.status).toBe("completed");
    expect(s.balances.e04.annual).toBe(9);
    expect(stages(s, requestId)).toEqual(["submitted", "rules_checked", "sent_to_hr", "hr_decided", "approved", "recorded", "actions_executed", "completed"]);
  });

  it("reject → closed, employee notified, balance untouched", () => {
    const { state, requestId } = pending();
    const s = decideException(state, { requestId, decision: "reject", comment: "Busy release week" }, asHR());
    expect(req(s, requestId)).toMatchObject({ status: "rejected", outcome: "hr_rejected", humanTouched: true });
    expect(s.balances.e04.annual).toBe(14);
    expect(s.integrations.at(-1)!.detail).toMatch(/Request rejected/);
  });

  it("refuses to decide a request that is not waiting for HR", () => {
    const { state, requestId } = leave(base(), "e04", "2027-01-04", "2027-01-05");
    expect(() => decideException(state, { requestId, decision: "approve", comment: "" }, asHR())).toThrow(/not waiting for approval/);
  });

  it("refuses to approve if the balance no longer covers the leave", () => {
    let s = base();
    const a = leave(s, "e24", "2026-12-21", "2026-12-22"); // 2 days, short notice → HR
    s = { ...a.state, balances: { ...a.state.balances, e24: { ...a.state.balances.e24, annual: 1 } } };
    expect(() => decideException(s, { requestId: a.requestId, decision: "approve", comment: "" }, asHR())).toThrow(/balance is now 1/);
  });
});
