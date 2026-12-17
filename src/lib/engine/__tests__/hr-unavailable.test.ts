import { describe, expect, it } from "vitest";
import { addMs } from "../dates";
import { decideException, reviewProvisional, setWorkflowRisk, startLeaver, submitDocument, submitLeave, updateRuleConfig, type LeaveInput } from "../engine";
import { computeMetrics } from "../metrics";
import { advanceClock, approverChain, queueFor, setHRAvailability } from "../routing";
import type { AppState } from "../types";
import { NOW, asAdmin, asEmployee, asHR, base, req, stages } from "./helpers";

const H = 3600 * 1000;
const at = (hours: number) => addMs(NOW, hours * H);

function leave(s: AppState, input: Omit<LeaveInput, "leaveType"> & { leaveType?: LeaveInput["leaveType"] }, now = NOW) {
  return submitLeave(s, { leaveType: "annual", ...input }, asEmployee(s, input.employeeId, now));
}

/** Kavya (e04, Snapdeal Engineering) asks for a day off with only 4 days' notice → exception. */
const shortNotice = (s: AppState, now = NOW) => leave(s, { employeeId: "e04", startDate: "2026-12-21", endDate: "2026-12-21" }, now);

const away = (s: AppState, hrId: string, backupId: string | null = null) =>
  setHRAvailability(s, { hrId, onLeave: true, backupId }, asHR()).state;

describe("routing: who handles an exception", () => {
  it("goes to the company's HR partner with a 24 h SLA", () => {
    const { state, requestId } = shortNotice(base());
    const r = req(state, requestId);
    expect(r.assignee).toEqual({ id: "e27", name: "Deepak Sinha", role: "hr_partner" });
    expect(r.priority).toBe("normal");
    expect(r.slaDueAt).toBe(addMs(r.timeline[1].at, 24 * H));
    expect(r.timeline.at(-1)!.note).toMatch(/Assigned to Deepak Sinha, due within 24 h/);
    expect(queueFor(state, "e27").map((x) => x.id)).toEqual([requestId]);
  });

  it("builds the chain HR partner → backup (only while away) → manager → manager's manager", () => {
    const { state, requestId } = shortNotice(away(base(), "e27", "e29"));
    expect(approverChain(state, req(state, requestId)).map((a) => `${a.id}:${a.role}`)).toEqual([
      "e27:hr_partner", "e29:backup", "e02:manager", "e01:senior_manager",
    ]);
  });

  it("while HR is away, new cases go to their backup and the hand-off is logged", () => {
    const { state, requestId } = shortNotice(away(base(), "e27", "e29"));
    const r = req(state, requestId);
    expect(r.assignee).toMatchObject({ id: "e29", role: "backup" });
    expect(r.escalations).toMatchObject([{ reason: "approver_unavailable", from: { id: "e27" }, to: { id: "e29" } }]);
    expect(stages(state, requestId)).toContain("escalated");
    expect(state.audit.some((a) => a.action === "Re-routed: approver unavailable" && a.requestId === requestId)).toBe(true);
  });

  it("marking yourself away moves your open cases to the backup straight away", () => {
    const first = shortNotice(base());
    const { state, rerouted } = setHRAvailability(first.state, { hrId: "e27", onLeave: true, backupId: "e29" }, asHR());
    expect(rerouted).toBe(1);
    expect(req(state, first.requestId).assignee!.id).toBe("e29");
    expect(state.audit.find((a) => a.action === "HR marked away")!.detail).toBe("Deepak Sinha is away; backup: Varun Thakur.");
  });

  it("with no backup, or a backup who is also away, it goes to the employee's manager", () => {
    const noBackup = shortNotice(away(base(), "e27"));
    expect(req(noBackup.state, noBackup.requestId).assignee).toMatchObject({ id: "e02", role: "manager" });

    const bothAway = shortNotice(away(away(base(), "e29"), "e27", "e29"));
    expect(req(bothAway.state, bothAway.requestId).assignee).toMatchObject({ id: "e02", role: "manager" });
  });

  it("skips a manager who is on approved leave today and goes to the manager's manager", () => {
    let s = leave(base(), { employeeId: "e02", leaveType: "sick", startDate: "2026-12-17", endDate: "2026-12-17" }).state;
    s = away(s, "e27");
    const { state, requestId } = shortNotice(s);
    expect(req(state, requestId).assignee).toMatchObject({ id: "e01", role: "senior_manager" });
  });

  it("never assigns someone their own case", () => {
    const { state, requestId } = leave(base(), { employeeId: "e27", startDate: "2026-12-21", endDate: "2026-12-21" });
    expect(req(state, requestId).assignee!.id).toBe("e26"); // Stellaro's HR partner, also Deepak's manager
  });

  it("validates availability changes and routes to the partner again once they are back", () => {
    expect(() => setHRAvailability(base(), { hrId: "e04", onLeave: true }, asHR())).toThrow(/not in HR/);
    expect(() => setHRAvailability(base(), { hrId: "e27", onLeave: true, backupId: "e27" }, asHR())).toThrow(/someone else/);
    const back = setHRAvailability(away(base(), "e27", "e29"), { hrId: "e27", onLeave: false }, asHR()).state;
    const { state, requestId } = shortNotice(back);
    expect(req(state, requestId).assignee!.id).toBe("e27");
  });
});

describe("SLA escalation (Simulate time passing)", () => {
  it("escalates an overdue case to the next approver and logs it", () => {
    const { state: s0, requestId } = shortNotice(base());
    const early = advanceClock(s0, 12, asAdmin());
    expect(early.escalated).toBe(0);
    expect(early.state.clockOffsetMs).toBe(12 * H);

    const late = advanceClock(early.state, 13, asAdmin(at(12)));
    expect(late.escalated).toBe(1);
    const r = req(late.state, requestId);
    expect(r.assignee).toMatchObject({ id: "e02", role: "manager" });
    expect(r.escalations[0]).toMatchObject({ reason: "sla_breach", from: { id: "e27" }, to: { id: "e02" } });
    expect(r.escalations[0].at).toBe(req(s0, requestId).slaDueAt);
    expect(r.slaDueAt).toBe(addMs(r.escalations[0].at, 24 * H));
    expect(late.state.audit.filter((a) => a.action === "Escalated: SLA missed")).toHaveLength(1);
    expect(late.state.audit.some((a) => a.action === "Demo clock moved forward")).toBe(true);
  });

  it("walks up the whole chain if very overdue, then flags the case as overdue", () => {
    const { state: s0, requestId } = shortNotice(base());
    const { state, escalated } = advanceClock(s0, 100, asAdmin());
    const r = req(state, requestId);
    expect(escalated).toBe(2); // HR partner → manager → manager's manager
    expect(r.assignee!.id).toBe("e01");
    expect(r.slaBreachedAt).toBeDefined();
    expect(r.slaDueAt).toBeUndefined();
    expect(computeMetrics(state).escalations).toMatchObject({ slaBreaches: 2, requestsEscalated: 1, overdueNow: 1 });
  });

  it("urgent cases get a 4 h SLA", () => {
    const s = updateRuleConfig(base(), { provisional: { enabled: false } }, asAdmin());
    const { state, requestId } = leave(s, { employeeId: "e04", startDate: "2026-12-18", endDate: "2026-12-18", emergency: true });
    const r = req(state, requestId);
    expect(r).toMatchObject({ status: "pending_hr", priority: "urgent" });
    expect(r.slaDueAt).toBe(addMs(r.timeline[1].at, 4 * H));
    expect(advanceClock(state, 5, asAdmin()).escalated).toBe(1);
  });

  it("decided cases never escalate", () => {
    const { state: s0, requestId } = shortNotice(base());
    const s = decideException(s0, { requestId, decision: "approve", comment: "" }, asHR(at(1)));
    expect(advanceClock(s, 72, asAdmin()).escalated).toBe(0);
  });

  it("uses the SLA hours the Admin sets", () => {
    const s = updateRuleConfig(base(), { sla: { normalHours: 8 } }, asAdmin());
    const { state } = shortNotice(s);
    expect(advanceClock(state, 9, asAdmin()).escalated).toBe(1);
    expect(() => updateRuleConfig(base(), { sla: { urgentHours: 0 } }, asAdmin())).toThrow(/between 1 and 72/);
  });
});

describe("precedent auto-decision", () => {
  // Five short-notice, one-day leaves in Snapdeal Engineering that HR decided (different days, so no team clash).
  const PAST: Array<[string, string, "annual" | "casual"]> = [
    ["e03", "2026-12-18", "annual"],
    ["e05", "2026-12-21", "casual"],
    ["e01", "2026-12-22", "annual"],
    ["e02", "2026-12-23", "annual"],
    ["e02", "2026-12-18", "annual"],
  ];

  function history(decisions: Array<"approve" | "reject">, s = base()): AppState {
    decisions.forEach((decision, i) => {
      const [employeeId, day, leaveType] = PAST[i];
      const res = leave(s, { employeeId, leaveType, startDate: day, endDate: day });
      expect(req(res.state, res.requestId).exceptionRuleIds).toEqual(["leave.notice"]);
      s = decideException(res.state, { requestId: res.requestId, decision, comment: "" }, asHR());
    });
    return s;
  }

  const allApproved = () => history(["approve", "approve", "approve", "approve", "approve"]);

  it("auto-approves a low-risk case when ≥5 similar cases were approved ≥80% of the time, and shows them", () => {
    const { state, requestId } = shortNotice(allApproved());
    const r = req(state, requestId);
    expect(r).toMatchObject({ status: "completed", outcome: "precedent_approved", humanTouched: false });
    expect(r.precedent).toMatchObject({ approved: 5, total: 5 });
    expect(r.precedent!.requestIds).toHaveLength(5);
    expect(r.hrDecision).toBeUndefined();
    expect(r.exceptionRuleIds).toEqual(["leave.notice"]); // what it overrode, for the record
    expect(stages(state, requestId)).toEqual(["submitted", "rules_checked", "precedent_approved", "actions_executed", "completed"]);
    expect(state.balances.e04.annual).toBe(13);
    expect(state.audit.find((a) => a.requestId === requestId && a.action === "Approved by precedent")!.detail).toMatch(/HR approved 5 of 5 similar cases/);
    expect(computeMetrics(state).precedent.approved).toBe(1);
  });

  it("accepts exactly 80% approvals but not less", () => {
    const four = shortNotice(history(["approve", "approve", "reject", "approve", "approve"]));
    expect(req(four.state, four.requestId).outcome).toBe("precedent_approved");
    const three = shortNotice(history(["approve", "reject", "reject", "approve", "approve"]));
    expect(req(three.state, three.requestId).status).toBe("pending_hr");
  });

  it("needs at least 5 similar cases", () => {
    const { state, requestId } = shortNotice(history(["approve", "approve", "approve", "approve"]));
    expect(req(state, requestId).status).toBe("pending_hr");
  });

  it("only counts the same department, the same failed rules and a similar number of days", () => {
    const s = allApproved();
    const otherDept = leave(s, { employeeId: "e08", startDate: "2026-12-21", endDate: "2026-12-21" });
    expect(req(otherDept.state, otherDept.requestId).status).toBe("pending_hr");
    const longer = leave(s, { employeeId: "e04", startDate: "2026-12-21", endDate: "2026-12-23" }); // 3 days vs 1
    expect(req(longer.state, longer.requestId).status).toBe("pending_hr");
    const moreRules = leave(s, { employeeId: "e04", startDate: "2026-12-21", endDate: "2026-12-29" }); // + max days
    expect(req(moreRules.state, moreRules.requestId).status).toBe("pending_hr");
  });

  it("never auto-rejects, even when HR always rejected similar cases", () => {
    const { state, requestId } = shortNotice(history(["reject", "reject", "reject", "reject", "reject"]));
    expect(req(state, requestId).status).toBe("pending_hr");
  });

  it("does not learn from its own precedent decisions", () => {
    const first = shortNotice(allApproved());
    const second = leave(first.state, { employeeId: "e05", leaveType: "casual", startDate: "2026-12-22", endDate: "2026-12-22" });
    expect(req(second.state, second.requestId).precedent).toMatchObject({ total: 5 });
  });

  it("Admin can turn it off or change the thresholds", () => {
    const off = updateRuleConfig(allApproved(), { precedent: { enabled: false } }, asAdmin());
    expect(req(shortNotice(off).state, shortNotice(off).requestId).status).toBe("pending_hr");
    expect(off.audit.at(-1)!.detail).toBe("precedent.enabled: true → false");

    const lower = updateRuleConfig(history(["approve", "approve", "approve"]), { precedent: { minCases: 3 } }, asAdmin());
    const res = shortNotice(lower);
    expect(req(res.state, res.requestId).outcome).toBe("precedent_approved");
  });

  it("never applies to medium- or high-risk workflows", () => {
    const s = setWorkflowRisk(allApproved(), "leave", "medium", asAdmin());
    const { state, requestId } = shortNotice(s);
    expect(req(state, requestId)).toMatchObject({ status: "pending_hr", riskTier: "medium" });
  });
});

describe("urgent leave: provisional approval", () => {
  const emergency = (s = base()) => leave(s, { employeeId: "e04", startDate: "2026-12-18", endDate: "2026-12-18", emergency: true, reason: "Family emergency" });

  it("approves urgent emergency leave now and queues it for HR review", () => {
    const { state, requestId } = emergency();
    const r = req(state, requestId);
    expect(r).toMatchObject({ status: "completed", outcome: "provisional_approved", priority: "urgent", humanTouched: false });
    expect(r.provisional).toEqual({ status: "pending" });
    expect(r.exceptionRuleIds).toEqual(["leave.notice"]);
    expect(r.assignee!.id).toBe("e27");
    expect(r.slaDueAt).toBe(addMs(r.completedAt!, 24 * H));
    expect(stages(state, requestId)).toEqual(["submitted", "rules_checked", "provisional_approved", "actions_executed", "completed"]);
    expect(state.balances.e04.annual).toBe(13);
    expect(queueFor(state, "e27").map((x) => x.id)).toEqual([requestId]);
    expect(computeMetrics(state).provisional).toEqual({ total: 1, pendingReview: 1, confirmed: 0, reversed: 0 });
  });

  it("treats sick leave starting today or tomorrow as urgent", () => {
    const urgent = leave(base(), { employeeId: "e04", leaveType: "sick", startDate: "2026-12-17", endDate: "2026-12-23" }); // 5 days > limit
    expect(req(urgent.state, urgent.requestId).outcome).toBe("provisional_approved");
    const planned = leave(base(), { employeeId: "e04", leaveType: "sick", startDate: "2027-01-04", endDate: "2027-01-08" });
    expect(req(planned.state, planned.requestId).status).toBe("pending_hr");
  });

  it("still declines outright when the balance is too low", () => {
    const { state, requestId } = leave(base(), { employeeId: "e05", startDate: "2026-12-18", endDate: "2026-12-21", emergency: true });
    expect(req(state, requestId).outcome).toBe("auto_rejected");
  });

  it("HR can reverse it: leave days come back, payroll is corrected, the employee is told", () => {
    const { state: s0, requestId } = emergency();
    const s = reviewProvisional(s0, { requestId, decision: "reverse", comment: "Not an emergency" }, asHR(at(3)));
    const r = req(s, requestId);
    expect(r).toMatchObject({ status: "rejected", outcome: "hr_reversed", humanTouched: true });
    expect(r.provisional).toMatchObject({ status: "reversed", reviewedBy: "Deepak Sinha", comment: "Not an emergency" });
    expect(s.balances.e04.annual).toBe(14);
    expect(s.integrations.some((i) => i.requestId === requestId && i.operation === "reverseAttendance")).toBe(true);
    expect(stages(s, requestId).slice(-2)).toEqual(["hr_reviewed", "reversed"]);
    expect(computeMetrics(s).provisional.reversed).toBe(1);
  });

  it("HR can confirm it", () => {
    const { state: s0, requestId } = emergency();
    const s = reviewProvisional(s0, { requestId, decision: "confirm", comment: "" }, asHR(at(2)));
    expect(req(s, requestId)).toMatchObject({ status: "completed", provisional: { status: "confirmed" } });
    expect(s.balances.e04.annual).toBe(13);
    expect(() => reviewProvisional(s, { requestId, decision: "reverse", comment: "" }, asHR())).toThrow(/no provisional approval/);
  });

  it("unreviewed provisional approvals escalate like any other case", () => {
    const { state } = emergency();
    expect(advanceClock(state, 25, asAdmin()).escalated).toBe(1);
  });

  it("can be switched off: urgent cases then go to HR with the urgent SLA", () => {
    const s = updateRuleConfig(base(), { provisional: { enabled: false } }, asAdmin());
    const { state, requestId } = emergency(s);
    expect(req(state, requestId)).toMatchObject({ status: "pending_hr", priority: "urgent" });
  });
});

describe("risk tiers", () => {
  it("termination and disciplinary exits are high-risk and always need a person", () => {
    for (const reason of ["termination", "disciplinary"] as const) {
      const { state, requestId } = startLeaver(base(), { employeeId: "e05", lastDay: "2027-01-29", reason }, asHR());
      expect(req(state, requestId)).toMatchObject({ status: "pending_hr", riskTier: "high", exceptionRuleIds: ["risk.humanRequired"] });
      expect(state.itAccounts.find((a) => a.employeeId === "e05")!.active).toBe(true);
    }
    const resign = startLeaver(base(), { employeeId: "e05", lastDay: "2027-01-29", reason: "resignation" }, asHR());
    expect(req(resign.state, resign.requestId)).toMatchObject({ riskTier: "medium", outcome: "auto_completed" });
  });

  it("Admin can raise a workflow to high risk", () => {
    const s = setWorkflowRisk(base(), "document", "high", asAdmin());
    const { state, requestId } = submitDocument(s, { employeeId: "e04", documentType: "salary_certificate" }, asEmployee(s, "e04"));
    expect(req(state, requestId).exceptionReasons).toEqual(["This workflow is high-risk, so a person must approve it even when every rule passes."]);
    expect(s.audit.at(-1)!.detail).toBe("Document request: low → high");
  });

  it("high-risk leave is never approved provisionally or by precedent", () => {
    const s = setWorkflowRisk(base(), "leave", "high", asAdmin());
    const { state, requestId } = leave(s, { employeeId: "e04", startDate: "2026-12-18", endDate: "2026-12-18", emergency: true });
    expect(req(state, requestId).status).toBe("pending_hr");
  });
});
