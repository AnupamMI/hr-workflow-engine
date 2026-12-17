// Simulated connectors: IT / Identity, Payroll, Learning platform, Email — plus internal HR system (HRIS) steps.
// Nothing leaves the browser. Every external call is written to the integrations log with `simulated: true`.
import { commonCourses, coursesByJobFamily, managerCourses } from "@/data/courses";
import { addMs, dateOf, parseDate } from "./dates";
import {
  SYSTEM_ACTOR,
  SYSTEM_LABELS,
  audit,
  ctxRandom,
  formatINR,
  getEmployee,
  getWorkflow,
  isStepEnabled,
  logIntegration,
  nextId,
  simulatedLatency,
} from "./internal";
import { issueDocumentInto } from "./documents";
import type {
  AppState,
  Employee,
  EngineContext,
  HRRequest,
  ISODateTime,
  ITAccount,
  JoinerPayload,
  LeavePayload,
  LeaverPayload,
  MoverPayload,
  DocumentPayload,
  WorkflowId,
  WorkflowStep,
} from "./types";

type StepHandler = (state: AppState, req: HRRequest, at: ISODateTime) => string;

const MANAGER_BANDS = new Set(["B4", "B5"]);

export function accessGroupsFor(e: Pick<Employee, "companyId" | "departmentId" | "jobFamily" | "bandId">): string[] {
  const groups = [`all-${e.companyId}`, `dept-${e.departmentId}`, `${e.jobFamily}-tools`];
  if (MANAGER_BANDS.has(e.bandId)) groups.push("people-managers");
  return groups;
}

function emp(state: AppState, req: HRRequest): Employee {
  const e = getEmployee(state, req.employeeId);
  if (!e) throw new Error(`Employee ${req.employeeId} not found for ${req.id}`);
  return e;
}

function account(state: AppState, employeeId: string): ITAccount {
  let acc = state.itAccounts.find((a) => a.employeeId === employeeId);
  if (!acc) {
    acc = { employeeId, username: "", active: false, laptopId: null, accessGroups: [] };
    state.itAccounts.push(acc);
  }
  return acc;
}

function addTask(state: AppState, req: HRRequest, assignee: string, title: string, dueDate: string, at: ISODateTime) {
  state.tasks.push({ id: nextId(state, "TASK"), requestId: req.id, assignee, title, dueDate, status: "open", createdAt: at });
}

function assignCourses(state: AppState, req: HRRequest, e: Employee, includeCommon: boolean, at: ISODateTime): string {
  const wanted = [
    ...(includeCommon ? commonCourses : []),
    ...coursesByJobFamily[e.jobFamily],
    ...(MANAGER_BANDS.has(e.bandId) ? managerCourses : []),
  ];
  const have = new Set(state.courses.filter((c) => c.employeeId === e.id).map((c) => c.courseId));
  const added = wanted.filter((c) => !have.has(c.id));
  for (const c of added) {
    state.courses.push({ employeeId: e.id, courseId: c.id, courseName: c.name, requestId: req.id, assignedAt: at });
  }
  if (added.length) {
    const due = dateOf(addMs(at, 14 * 24 * 3600 * 1000));
    addTask(state, req, e.id, `Complete ${added.length} assigned course${added.length > 1 ? "s" : ""}`, due, at);
    return `Assigned ${added.length} course(s): ${added.map((c) => c.name).join(", ")}.`;
  }
  return "No new courses needed — all role courses already assigned.";
}

function proRated(entitlement: number, startDate: string): number {
  const month = parseDate(startDate).getUTCMonth(); // 0-11
  return Math.round((entitlement * (12 - month)) / 12);
}

const handlers: Record<string, StepHandler> = {
  // ---- Leave
  "hris.deductLeave": (state, req) => {
    const p = req.payload as LeavePayload;
    const bal = state.balances[req.employeeId];
    bal[p.leaveType] -= p.days;
    return `Deducted ${p.days} ${p.leaveType} day(s); ${bal[p.leaveType]} left.`;
  },
  "email.leaveDecision": (state, req) => `Sent "Leave approved" email to ${emp(state, req).email}.`,
  "email.leaveManagerFyi": (state, req) => {
    const e = emp(state, req);
    const m = e.managerId ? getEmployee(state, e.managerId) : undefined;
    return m ? `Sent FYI to manager ${m.name} (${m.email}).` : "No manager to notify.";
  },
  "payroll.syncAttendance": (_state, req) => {
    const p = req.payload as LeavePayload;
    return `Marked ${p.startDate} → ${p.endDate} as ${p.leaveType} leave in attendance.`;
  },

  // ---- Documents
  "hris.generateDocument": (state, req, at) => {
    const p = req.payload as DocumentPayload;
    const d = issueDocumentInto(state, { employeeId: req.employeeId, requestId: req.id, documentType: p.documentType, purpose: p.purpose }, at);
    return `Generated ${d.title.toLowerCase()} ${d.refNo}.`;
  },
  "email.sendDocument": (state, req) => `Emailed the document to ${emp(state, req).email}.`,

  // ---- Joiner
  "hris.createEmployee": (state, req) => {
    const p = req.payload as JoinerPayload;
    if (!getEmployee(state, req.employeeId)) {
      state.employees.push({
        id: req.employeeId,
        name: p.name,
        email: p.email,
        title: p.title,
        jobFamily: p.jobFamily,
        companyId: p.companyId,
        departmentId: p.departmentId,
        managerId: p.managerId,
        bandId: p.bandId,
        salary: p.salary,
        joinDate: p.startDate,
        location: p.location,
        status: "active",
      });
      const ent = state.policy.annualEntitlement;
      state.balances[req.employeeId] = {
        annual: proRated(ent.annual, p.startDate),
        sick: proRated(ent.sick, p.startDate),
        casual: proRated(ent.casual, p.startDate),
      };
    }
    return `Created employee record ${req.employeeId} for ${p.name}, starting ${p.startDate}.`;
  },
  "it.createAccount": (state, req) => {
    const e = emp(state, req);
    const acc = account(state, e.id);
    acc.username = e.email.split("@")[0];
    acc.active = true;
    acc.accessGroups = accessGroupsFor(e);
    return `Created account ${e.email} with groups: ${acc.accessGroups.join(", ")}.`;
  },
  "it.assignLaptop": (state, req) => {
    const acc = account(state, req.employeeId);
    acc.laptopId = `LAP-${1000 + (simulatedLatency(req.id + "laptop") % 9000)}`;
    return `Assigned laptop ${acc.laptopId}; ready on day one.`;
  },
  "payroll.addEmployee": (state, req) => {
    const e = emp(state, req);
    state.payroll.push({ employeeId: e.id, bandId: e.bandId, salary: e.salary, active: true });
    return `Added to payroll in band ${e.bandId} at ${formatINR(e.salary)} a year.`;
  },
  "learning.assignCourses": (state, req, at) => assignCourses(state, req, emp(state, req), req.type === "joiner", at),
  "email.welcome": (state, req) => {
    const e = emp(state, req);
    const m = e.managerId ? getEmployee(state, e.managerId) : undefined;
    return `Sent welcome email to ${e.email}${m ? ` (cc ${m.name})` : ""}.`;
  },

  // ---- Mover
  "hris.updateEmployee": (state, req) => {
    const p = req.payload as MoverPayload;
    const e = emp(state, req);
    const changes: string[] = [];
    if (p.newTitle && p.newTitle !== e.title) {
      e.title = p.newTitle;
      changes.push(`title → ${p.newTitle}`);
    }
    if (p.newDepartmentId && p.newDepartmentId !== e.departmentId) {
      const dept = state.departments.find((d) => d.id === p.newDepartmentId)!;
      e.departmentId = dept.id;
      e.companyId = dept.companyId;
      changes.push(`department → ${dept.name}`);
    }
    if (p.newManagerId && p.newManagerId !== e.managerId) {
      e.managerId = p.newManagerId;
      changes.push(`manager → ${getEmployee(state, p.newManagerId)?.name}`);
    }
    if (p.newJobFamily && p.newJobFamily !== e.jobFamily) {
      e.jobFamily = p.newJobFamily;
      changes.push(`job family → ${p.newJobFamily}`);
    }
    if (p.newBandId && p.newBandId !== e.bandId) {
      e.bandId = p.newBandId;
      changes.push(`band → ${p.newBandId}`);
    }
    if (p.newSalary && p.newSalary !== e.salary) {
      e.salary = p.newSalary;
      changes.push(`salary → ${formatINR(p.newSalary)}`);
    }
    return changes.length ? `Updated ${changes.join(", ")} (effective ${p.effectiveDate}).` : "No HR record changes.";
  },
  "it.updateAccess": (state, req) => {
    const e = emp(state, req);
    const acc = account(state, e.id);
    const before = new Set(acc.accessGroups);
    acc.accessGroups = accessGroupsFor(e);
    const added = acc.accessGroups.filter((g) => !before.has(g));
    const removed = [...before].filter((g) => !acc.accessGroups.includes(g));
    return `Access updated. Added: ${added.join(", ") || "none"}. Removed: ${removed.join(", ") || "none"}.`;
  },
  "payroll.updateBand": (state, req) => {
    const e = emp(state, req);
    let rec = state.payroll.find((p) => p.employeeId === e.id);
    if (!rec) {
      rec = { employeeId: e.id, bandId: e.bandId, salary: e.salary, active: true };
      state.payroll.push(rec);
    }
    rec.bandId = e.bandId;
    rec.salary = e.salary;
    return `Payroll set to band ${e.bandId}, ${formatINR(e.salary)} a year.`;
  },
  "email.notifyMove": (state, req) => {
    const e = emp(state, req);
    const prev = (req.payload as MoverPayload).previous;
    const oldMgr = prev?.managerId ? getEmployee(state, prev.managerId)?.name : undefined;
    const newMgr = e.managerId ? getEmployee(state, e.managerId)?.name : undefined;
    return `Notified ${e.name}${oldMgr ? `, ${oldMgr}` : ""}${newMgr && newMgr !== oldMgr ? `, ${newMgr}` : ""}.`;
  },

  // ---- Leaver
  "hris.markLeaver": (state, req, at) => {
    const p = req.payload as LeaverPayload;
    const e = emp(state, req);
    e.lastDay = p.lastDay;
    e.status = p.lastDay <= dateOf(at) ? "left" : "notice";
    return `Marked ${e.name} as ${e.status === "left" ? "left" : "serving notice"}; last day ${p.lastDay}.`;
  },
  "it.revokeAccess": (state, req) => {
    const p = req.payload as LeaverPayload;
    const acc = account(state, req.employeeId);
    acc.active = false;
    acc.accessGroups = [];
    return `Disabled account and removed all access (effective end of ${p.lastDay}).`;
  },
  "it.laptopReturn": (state, req, at) => {
    const p = req.payload as LeaverPayload;
    const acc = account(state, req.employeeId);
    const laptop = acc.laptopId ?? "assigned laptop";
    addTask(state, req, req.employeeId, `Return ${laptop} to IT`, p.lastDay, at);
    return `Created laptop return task for ${laptop}, due ${p.lastDay}.`;
  },
  "payroll.stopPayroll": (state, req) => {
    const p = req.payload as LeaverPayload;
    const rec = state.payroll.find((r) => r.employeeId === req.employeeId);
    if (rec) rec.active = false;
    return `Payroll stops after ${p.lastDay}.`;
  },
  "payroll.finalSettlement": (state, req, at) => {
    const p = req.payload as LeaverPayload;
    const e = emp(state, req);
    const bal = state.balances[e.id];
    addTask(state, req, "payroll", `Process full & final settlement for ${e.name}`, p.lastDay, at);
    return `Created final settlement task (leave encashment: ${bal?.annual ?? 0} annual days).`;
  },
  "hris.experienceLetter": (state, req, at) => {
    const d = issueDocumentInto(state, { employeeId: req.employeeId, requestId: req.id, documentType: "experience_letter" }, at);
    return `Generated experience letter ${d.refNo}, to be released on the last day.`;
  },
  "email.farewell": (state, req) => `Sent exit checklist email to ${emp(state, req).email}.`,
};

export interface StepRunResult {
  ok: boolean;
  /** Time after the last step ran. */
  at: ISODateTime;
  failedStep?: WorkflowStep;
  failureDetail?: string;
}

/**
 * Run all not-yet-completed steps of a request's workflow, in order, starting at `startAt`.
 * Stops at the first failed connector call. HRIS (internal) steps never fail.
 */
export function runSteps(
  state: AppState,
  req: HRRequest,
  ctx: EngineContext,
  startAt: ISODateTime,
  opts: { failureRate?: number } = {},
): StepRunResult {
  const wf = getWorkflow(state, req.type as WorkflowId);
  const failureRate = opts.failureRate ?? ctx.failureRate ?? 0;
  const random = ctxRandom(ctx);
  let at = startAt;

  for (const step of wf.steps) {
    if (req.completedSteps.includes(step.id)) continue;
    const external = step.system !== "hris";

    if (!isStepEnabled(state, wf.id, step.id)) {
      audit(state, {
        at,
        actor: SYSTEM_ACTOR,
        action: `Skipped: ${step.name}`,
        detail: "Step is turned off in the rule editor.",
        requestId: req.id,
        system: step.system,
      });
      if (external) {
        logIntegration(state, {
          at, system: step.system, operation: step.action, requestId: req.id, employeeId: req.employeeId,
          status: "skipped", durationMs: 0, detail: "Step disabled by Admin.",
        });
      }
      continue;
    }

    const handler = handlers[`${step.system}.${step.action}`];
    if (!handler) throw new Error(`No connector handler for ${step.system}.${step.action}`);

    if (external && failureRate > 0 && random() < failureRate) {
      const durationMs = 5000;
      const detail = `${SYSTEM_LABELS[step.system]} did not respond (simulated timeout).`;
      logIntegration(state, {
        at, system: step.system, operation: step.action, requestId: req.id, employeeId: req.employeeId,
        status: "failed", durationMs, detail,
      });
      audit(state, { at, actor: SYSTEM_ACTOR, action: `Failed: ${step.name}`, detail, requestId: req.id, system: step.system, ruleId: "connector.failed" });
      return { ok: false, at: addMs(at, durationMs), failedStep: step, failureDetail: detail };
    }

    const durationMs = simulatedLatency(req.id + step.id);
    const detail = handler(state, req, at);
    if (external) {
      logIntegration(state, {
        at, system: step.system, operation: step.action, requestId: req.id, employeeId: req.employeeId,
        status: "success", durationMs, detail,
      });
    }
    audit(state, { at, actor: SYSTEM_ACTOR, action: step.name, detail, requestId: req.id, system: step.system });
    req.completedSteps.push(step.id);
    at = addMs(at, durationMs);
  }
  return { ok: true, at };
}
