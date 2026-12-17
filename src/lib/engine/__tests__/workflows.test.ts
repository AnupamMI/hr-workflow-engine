import { describe, expect, it } from "vitest";
import {
  completeTask,
  decideException,
  setStepEnabled,
  startJoiner,
  startLeaver,
  startMover,
  recordLeave,
  submitDocument,
  submitLeave,
  updateRuleConfig,
  type JoinerInput,
} from "../engine";
import type { AppState } from "../types";
import { asAdmin, asEmployee, asHR, base, req, stages } from "./helpers";

const joiner = (overrides: Partial<JoinerInput> = {}): JoinerInput => ({
  name: "Aarav Jain",
  email: "aarav.jain@snapdeal.example",
  title: "Software Engineer",
  jobFamily: "engineering",
  companyId: "snapdeal",
  departmentId: "sd-eng",
  managerId: "e02",
  bandId: "B2",
  salary: 1_200_000,
  startDate: "2027-01-04",
  location: "New Delhi",
  ...overrides,
});

const systemsCalled = (s: AppState, requestId: string) =>
  [...new Set(s.integrations.filter((i) => i.requestId === requestId).map((i) => i.system))].sort();

describe("document.requested", () => {
  it("auto-issues a salary certificate", () => {
    const s0 = base();
    const { state, requestId } = submitDocument(s0, { employeeId: "e04", documentType: "salary_certificate", purpose: "Loan" }, asEmployee(s0, "e04"));
    expect(req(state, requestId).outcome).toBe("auto_approved");
    expect(state.documents).toMatchObject([{ employeeId: "e04", documentType: "salary_certificate", requestId }]);
    expect(state.integrations.at(-1)!.operation).toBe("sendDocument");
  });

  it("sends an experience letter for a current employee to HR, then issues it on approval", () => {
    const s0 = base();
    const { state, requestId } = submitDocument(s0, { employeeId: "e04", documentType: "experience_letter" }, asEmployee(s0, "e04"));
    expect(req(state, requestId).exceptionRuleIds).toEqual(["document.eligibility"]);
    expect(state.documents).toHaveLength(0);
    const s = decideException(state, { requestId, decision: "approve", comment: "Visa" }, asHR());
    expect(s.documents).toHaveLength(1);
  });

  it("sends everything to HR when auto-issue is turned off", () => {
    const s0 = updateRuleConfig(base(), { documents: { autoIssue: false } }, asAdmin());
    const { state, requestId } = submitDocument(s0, { employeeId: "e04", documentType: "salary_certificate" }, asEmployee(s0, "e04"));
    expect(req(state, requestId).exceptionRuleIds).toEqual(["document.autoIssue"]);
    expect(req(state, requestId).suggestedAction!.action).toBe("approve");
  });
});

describe("employee.joined (Joiner)", () => {
  it("creates the employee, IT account, laptop, payroll record, courses and welcome email", () => {
    const { state, requestId } = startJoiner(base(), joiner(), asHR());
    const r = req(state, requestId);
    expect(r.outcome).toBe("auto_completed");
    expect(r.employeeId).toBe("e31");

    const e = state.employees.find((x) => x.id === "e31")!;
    expect(e).toMatchObject({ name: "Aarav Jain", managerId: "e02", status: "active" });
    expect(state.balances.e31).toEqual({ annual: 18, sick: 10, casual: 6 }); // January start → full year
    expect(state.itAccounts.find((a) => a.employeeId === "e31")).toMatchObject({ active: true, accessGroups: expect.arrayContaining(["dept-sd-eng", "engineering-tools"]) });
    expect(state.itAccounts.find((a) => a.employeeId === "e31")!.laptopId).toMatch(/^LAP-\d{4}$/);
    expect(state.payroll.find((p) => p.employeeId === "e31")).toMatchObject({ bandId: "B2", salary: 1_200_000, active: true });
    expect(state.courses.filter((c) => c.employeeId === "e31").map((c) => c.courseId)).toEqual([
      "c-coc", "c-infosec", "c-posh", "c-secure-code", "c-eng-onboard",
    ]);
    expect(state.tasks).toMatchObject([{ assignee: "e31", title: "Complete 5 assigned courses" }]);
    expect(systemsCalled(state, requestId)).toEqual(["email", "it", "learning", "payroll"]);
  });

  it("sends a salary outside the band to HR without creating anything", () => {
    const { state, requestId } = startJoiner(base(), joiner({ salary: 1_900_000 }), asHR());
    expect(req(state, requestId).exceptionReasons[0]).toMatch(/outside band B2/);
    expect(state.employees).toHaveLength(30);
    const s = decideException(state, { requestId, decision: "approve", comment: "Comp approved" }, asHR());
    expect(s.employees).toHaveLength(31);
    expect(req(s, requestId).outcome).toBe("hr_approved");
  });

  it("gives the next joiner a fresh id", () => {
    const a = startJoiner(base(), joiner(), asHR());
    const b = startJoiner(a.state, joiner({ name: "Diya Lal", email: "diya.lal@snapdeal.example" }), asHR());
    expect(req(b.state, b.requestId).employeeId).toBe("e32");
  });
});

describe("employee.moved (Mover)", () => {
  it("a salary change is high-risk: it waits for a person even though every rule passes", () => {
    const { state, requestId } = startMover(base(), { employeeId: "e04", moveType: "promotion", newTitle: "Senior Software Engineer", newBandId: "B3", newSalary: 1_700_000, effectiveDate: "2027-01-01" }, asHR());
    const r = req(state, requestId);
    expect(r).toMatchObject({ status: "pending_approval", riskTier: "high", riskReason: "Salary or band change", exceptionRuleIds: ["risk.humanRequired"] });
    expect(state.employees.find((e) => e.id === "e04")!.bandId).toBe("B2");
  });

  it("a transfer without a pay change stays medium-risk and runs on its own", () => {
    const { state, requestId } = startMover(base(), { employeeId: "e04", moveType: "transfer", newDepartmentId: "sd-cat", newManagerId: "e06", effectiveDate: "2027-01-01" }, asHR());
    expect(req(state, requestId)).toMatchObject({ riskTier: "medium", outcome: "auto_completed" });
  });

  it("promotion, once approved, updates HR record and payroll band", () => {
    const started = startMover(base(), { employeeId: "e04", moveType: "promotion", newTitle: "Senior Software Engineer", newBandId: "B3", newSalary: 1_700_000, effectiveDate: "2027-01-01" }, asHR());
    const requestId = started.requestId;
    const state = decideException(started.state, { requestId, decision: "approve", comment: "Comp approved" }, asHR());
    expect(req(state, requestId).outcome).toBe("hr_approved");
    expect(state.employees.find((e) => e.id === "e04")).toMatchObject({ title: "Senior Software Engineer", bandId: "B3", salary: 1_700_000 });
    expect(state.payroll.find((p) => p.employeeId === "e04")).toMatchObject({ bandId: "B3", salary: 1_700_000 });
    expect(req(state, requestId).payload).toMatchObject({ previous: { bandId: "B2", salary: 1_250_000 } });
  });

  it("promotion into a manager band assigns the new-manager course and access group", () => {
    const started = startMover(base(), { employeeId: "e03", moveType: "promotion", newBandId: "B4", newSalary: 2_600_000, effectiveDate: "2027-01-01" }, asHR());
    const state = decideException(started.state, { requestId: started.requestId, decision: "approve", comment: "" }, asHR());
    expect(state.courses.some((c) => c.employeeId === "e03" && c.courseId === "c-new-manager")).toBe(true);
    expect(state.itAccounts.find((a) => a.employeeId === "e03")!.accessGroups).toContain("people-managers");
  });

  it("transfer changes department, manager and access", () => {
    const { state, requestId } = startMover(base(), { employeeId: "e04", moveType: "transfer", newDepartmentId: "sd-cat", newManagerId: "e06", newJobFamily: "sales", effectiveDate: "2027-01-01" }, asHR());
    expect(state.employees.find((e) => e.id === "e04")).toMatchObject({ departmentId: "sd-cat", managerId: "e06" });
    const groups = state.itAccounts.find((a) => a.employeeId === "e04")!.accessGroups;
    expect(groups).toContain("dept-sd-cat");
    expect(groups).not.toContain("dept-sd-eng");
    expect(state.integrations.find((i) => i.requestId === requestId && i.operation === "updateAccess")!.detail).toMatch(/Removed: dept-sd-eng/);
  });

  it("rejects making someone report to their own report", () => {
    const { state, requestId } = startMover(base(), { employeeId: "e02", moveType: "transfer", newManagerId: "e04", effectiveDate: "2027-01-01" }, asHR());
    expect(req(state, requestId).outcome).toBe("auto_rejected");
  });

  it("sends a cross-company move and an out-of-band salary to HR", () => {
    const a = startMover(base(), { employeeId: "e04", moveType: "transfer", newDepartmentId: "sd-cat", newManagerId: "e11", effectiveDate: "2027-01-01" }, asHR());
    expect(req(a.state, a.requestId).exceptionRuleIds).toEqual(["mover.managerValid"]);
    const b = startMover(base(), { employeeId: "e04", moveType: "promotion", newBandId: "B3", newSalary: 3_000_000, effectiveDate: "2027-01-01" }, asHR());
    expect(req(b.state, b.requestId).exceptionRuleIds).toEqual(["mover.salaryBand", "risk.humanRequired"]);
  });
});

describe("employee.left (Leaver)", () => {
  it("revokes access, creates laptop + settlement tasks, stops payroll, issues experience letter", () => {
    const { state, requestId } = startLeaver(base(), { employeeId: "e05", lastDay: "2027-01-29", reason: "resignation" }, asHR());
    expect(req(state, requestId).outcome).toBe("auto_completed");
    expect(state.employees.find((e) => e.id === "e05")).toMatchObject({ status: "notice", lastDay: "2027-01-29" });
    expect(state.itAccounts.find((a) => a.employeeId === "e05")).toMatchObject({ active: false, accessGroups: [] });
    expect(state.payroll.find((p) => p.employeeId === "e05")!.active).toBe(false);
    expect(state.tasks.map((t) => [t.assignee, t.title])).toEqual([
      ["e05", "Return LAP-2005 to IT"],
      ["payroll", "Process full & final settlement for Vikram Singh"],
    ]);
    expect(state.documents).toMatchObject([{ employeeId: "e05", documentType: "experience_letter" }]);
    expect(systemsCalled(state, requestId)).toEqual(["email", "it", "payroll"]);
  });

  it("sends a resignation with short notice to HR", () => {
    const { state, requestId } = startLeaver(base(), { employeeId: "e05", lastDay: "2026-12-31", reason: "resignation" }, asHR());
    expect(req(state, requestId).exceptionReasons[0]).toMatch(/Only 14 days' notice against 30/);
  });

  it("lets the employee complete a task", () => {
    const { state } = startLeaver(base(), { employeeId: "e05", lastDay: "2027-01-29", reason: "resignation" }, asHR());
    const task = state.tasks[0];
    const s = completeTask(state, task.id, asEmployee(state, "e05"));
    expect(s.tasks[0]).toMatchObject({ status: "done", doneAt: expect.any(String) });
    expect(s.audit.at(-1)!.action).toBe("Task completed");
  });
});

describe("workflow step toggles (no-code editor)", () => {
  it("skips a disabled step and logs it as skipped", () => {
    const s0 = setStepEnabled(base(), "leave", "notify-manager", false, asAdmin());
    const sub = submitLeave(s0, { employeeId: "e04", leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-04" }, asEmployee(s0, "e04"));
    const requestId = sub.requestId;
    const state = recordLeave(sub.state, { requestId }, asHR());
    const calls = state.integrations.filter((i) => i.requestId === requestId);
    expect(calls.find((c) => c.operation === "leaveManagerFyi")!.status).toBe("skipped");
    expect(req(state, requestId).outcome).toBe("auto_approved");
    expect(s0.audit.at(-1)).toMatchObject({ action: "Step turned off", actor: { type: "admin" } });
  });

  it("refuses to turn off a core step", () => {
    expect(() => setStepEnabled(base(), "leave", "deduct-balance", false, asAdmin())).toThrow(/core step/);
  });

  it("joiner without laptop step still completes", () => {
    const s0 = setStepEnabled(base(), "joiner", "assign-laptop", false, asAdmin());
    const { state } = startJoiner(s0, joiner(), asHR());
    expect(state.itAccounts.find((a) => a.employeeId === "e31")!.laptopId).toBeNull();
  });
});

describe("connector failures", () => {
  it("sends the request to HR; approving retries only the remaining steps", () => {
    const { state, requestId } = startJoiner(base(), joiner(), { ...asHR(), failureRate: 1, random: () => 0 });
    const r = req(state, requestId);
    expect(r.status).toBe("pending_approval");
    expect(r.exceptionRuleIds).toEqual(["connector.failed"]);
    expect(r.completedSteps).toEqual(["create-employee"]);
    expect(state.integrations.at(-1)).toMatchObject({ system: "it", status: "failed" });
    expect(stages(state, requestId)).toEqual(["submitted", "rules_checked", "auto_completed", "sent_to_hr"]);

    const s = decideException(state, { requestId, decision: "approve", comment: "Retry" }, asHR());
    expect(req(s, requestId).status).toBe("completed");
    expect(s.employees.filter((e) => e.id === "e31")).toHaveLength(1);
    expect(s.payroll.filter((p) => p.employeeId === "e31")).toHaveLength(1);
  });
});

describe("admin rule config", () => {
  it("validates ranges and audits every change", () => {
    const s = updateRuleConfig(base(), { leave: { minNoticeDays: 5, teamClashLimit: 2 } }, asAdmin());
    expect(s.config.leave).toMatchObject({ minNoticeDays: 5, teamClashLimit: 2 });
    expect(s.audit.map((a) => a.detail)).toEqual(["leave.minNoticeDays: 7 → 5", "leave.teamClashLimit: 1 → 2"]);
    expect(() => updateRuleConfig(base(), { leave: { minNoticeDays: -1 } }, asAdmin())).toThrow(/between 0 and 90/);
  });
});
