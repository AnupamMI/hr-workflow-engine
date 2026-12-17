// Rule evaluation. Pure: reads state, never changes it.
import { LEAVE_MAX_FUTURE_DAYS, LEAVE_MAX_PAST_DAYS, RESIGNATION_NOTICE_DAYS } from "@/data/leavePolicy";
import { dateOf, diffDays, humanDate, isValidISODate, rangesOverlap, workingDaysBetween } from "./dates";
import { RULE_LABELS, formatINR, getEmployee } from "./internal";
import { applyExceptions } from "@/lib/policy/exceptions";
import { configFor } from "@/lib/policy/versions";
import { saleModeRule } from "@/lib/workforce/staffing";
import { joinerBudgetRule } from "@/lib/workforce/finance";
import type {
  AppState,
  Decision,
  DocumentPayload,
  Employee,
  HRRequest,
  ISODateTime,
  JoinerPayload,
  LeavePayload,
  LeaverPayload,
  LeaveType,
  MoverPayload,
  RuleCheck,
  RuleId,
  RuleResult,
  RuleOutcome,
} from "./types";

function result(
  ruleId: RuleId,
  outcome: RuleOutcome,
  message: string,
  extra: Partial<RuleResult> = {},
): RuleResult {
  return { ruleId, label: RULE_LABELS[ruleId], outcome, message, ...extra };
}

export function decide(results: RuleResult[]): Decision {
  if (results.some((r) => r.outcome === "reject")) return "reject";
  if (results.some((r) => r.outcome === "exception")) return "exception";
  return "approve";
}

function snapshot(state: AppState, companyId?: string): RuleCheck["configSnapshot"] {
  const c = companyId ? configFor(state, companyId) : state.config;
  return { ...c.leave, autoIssue: c.documents.autoIssue };
}

/** Final step of every check: apply the person's ledger exceptions, decide, and stamp the policy version. */
function check(state: AppState, results: RuleResult[], now: ISODateTime, employeeId?: string): RuleCheck {
  const final = employeeId ? applyExceptions(state, employeeId, results, dateOf(now)) : results;
  const companyId = employeeId ? getEmployee(state, employeeId)?.companyId : undefined;
  return { decision: decide(final), results: final, configSnapshot: snapshot(state, companyId), checkedAt: now, ...(state.policyBook ? { policyVersion: state.policyBook.active } : {}) };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Approved or still-pending leave (pending counts so two requests can't both spend the same balance). */
export function isActiveLeave(r: HRRequest): boolean {
  if (r.type !== "leave") return false;
  if (r.status === "pending_approval" || r.status === "submitted" || r.status === "approved") return true;
  return (
    r.status === "completed" &&
    (r.outcome === "auto_approved" || r.outcome === "hr_approved" || r.outcome === "precedent_approved" || r.outcome === "provisional_approved")
  );
}

/** Leave days already requested but not yet decided. */
export function pendingLeaveDays(state: AppState, employeeId: string, type: LeaveType, excludeId?: string): number {
  return state.requests
    .filter(
      (r) =>
        r.id !== excludeId &&
        r.employeeId === employeeId &&
        r.payload.kind === "leave" &&
        r.payload.leaveType === type &&
        // Approved but not yet recorded: the balance isn't deducted yet, so keep the days set aside.
        (r.status === "pending_approval" || r.status === "submitted" || r.status === "approved"),
    )
    .reduce((sum, r) => sum + (r.payload as LeavePayload).days, 0);
}

/** Teammates (same department) who are off for at least one day of the range. */
export function teammatesOff(
  state: AppState,
  employee: Employee,
  start: string,
  end: string,
  excludeId?: string,
): Employee[] {
  const ids = new Set<string>();
  for (const r of state.requests) {
    if (r.id === excludeId || r.employeeId === employee.id || !isActiveLeave(r)) continue;
    const p = r.payload as LeavePayload;
    if (!rangesOverlap(start, end, p.startDate, p.endDate)) continue;
    const mate = getEmployee(state, r.employeeId);
    if (mate && mate.departmentId === employee.departmentId && mate.status !== "left") ids.add(mate.id);
  }
  return state.employees.filter((e) => ids.has(e.id));
}

export function evaluateLeave(
  state: AppState,
  employee: Employee,
  payload: LeavePayload,
  now: ISODateTime,
  excludeRequestId?: string,
): RuleCheck {
  const { leave } = configFor(state, employee.companyId); // group rules + this company's overrides
  const results: RuleResult[] = [];
  const today = dateOf(now);

  // 1. Valid dates & employee — hard reject.
  const datesOk =
    isValidISODate(payload.startDate) && isValidISODate(payload.endDate) && payload.endDate >= payload.startDate;
  const days = datesOk ? workingDaysBetween(payload.startDate, payload.endDate, state.holidays) : 0;
  if (!datesOk) {
    results.push(result("leave.validDates", "reject", "End date is before start date or a date is invalid."));
    return check(state, results, now, employee.id);
  }
  if (days === 0) {
    results.push(
      result("leave.validDates", "reject", "The selected dates are all weekends or public holidays — no leave needed."),
    );
    return check(state, results, now, employee.id);
  }
  if (employee.status === "left") {
    results.push(result("leave.validDates", "reject", "Employee has left the company."));
    return check(state, results, now, employee.id);
  }
  if (diffDays(payload.startDate, today) > LEAVE_MAX_PAST_DAYS) {
    results.push(result("leave.validDates", "reject", `Leave starts more than ${LEAVE_MAX_PAST_DAYS} days ago. Please talk to HR to correct older attendance.`));
    return check(state, results, now, employee.id);
  }
  if (diffDays(today, payload.startDate) > LEAVE_MAX_FUTURE_DAYS) {
    results.push(result("leave.validDates", "reject", `Leave can be planned up to ${LEAVE_MAX_FUTURE_DAYS} days ahead.`));
    return check(state, results, now, employee.id);
  }
  results.push(result("leave.validDates", "pass", `${plural(days, "working day")} requested.`));

  // 2. Balance — hard reject.
  const balance = state.balances[employee.id]?.[payload.leaveType] ?? 0;
  const pending = pendingLeaveDays(state, employee.id, payload.leaveType, excludeRequestId);
  const available = balance - pending;
  results.push(
    result(
      "leave.balance",
      available >= days ? "pass" : "reject",
      available >= days
        ? `${plural(available, "day")} of ${payload.leaveType} leave available, ${days} needed.`
        : `Needs ${plural(days, "day")} of ${payload.leaveType} leave but only ${available} available` +
            (pending ? ` (${pending} already pending).` : "."),
      { expected: `≥ ${days} days`, actual: `${available} days`, value: available, threshold: days },
    ),
  );

  // 2b. Overlap / duplicate — hard reject: the same day can't be taken twice.
  const clash = state.requests.find(
    (r) =>
      r.id !== excludeRequestId &&
      r.employeeId === employee.id &&
      isActiveLeave(r) &&
      r.payload.kind === "leave" &&
      rangesOverlap(r.payload.startDate, r.payload.endDate, payload.startDate, payload.endDate),
  );
  if (clash && clash.payload.kind === "leave") {
    const same = clash.payload.startDate === payload.startDate && clash.payload.endDate === payload.endDate;
    const range = clash.payload.startDate === clash.payload.endDate ? humanDate(clash.payload.startDate) : `${humanDate(clash.payload.startDate)} – ${humanDate(clash.payload.endDate)}`;
    results.push(
      result(
        "leave.overlap",
        "reject",
        same ? `Duplicate: ${clash.id} already covers exactly these dates (${range}).` : `Overlaps your leave ${clash.id} (${range}).`,
        { expected: "no overlap", actual: clash.id },
      ),
    );
  } else {
    results.push(result("leave.overlap", "pass", "No other leave on these dates."));
  }

  // 3. Auto-approve max days.
  results.push(
    result(
      "leave.maxDays",
      days <= leave.autoApproveMaxDays ? "pass" : "exception",
      days <= leave.autoApproveMaxDays
        ? `${plural(days, "day")} is within the auto-approve limit of ${leave.autoApproveMaxDays}.`
        : `${plural(days, "day")} is more than the auto-approve limit of ${leave.autoApproveMaxDays} days.`,
      { expected: `≤ ${leave.autoApproveMaxDays} days`, actual: `${days} days`, value: days, threshold: leave.autoApproveMaxDays },
    ),
  );

  // 4. Team clash.
  const off = teammatesOff(state, employee, payload.startDate, payload.endDate, excludeRequestId);
  const names = off.map((e) => e.name).join(", ");
  results.push(
    result(
      "leave.teamClash",
      off.length <= leave.teamClashLimit ? "pass" : "exception",
      off.length === 0
        ? "No one else in the team is off on these dates."
        : off.length <= leave.teamClashLimit
          ? `${plural(off.length, "teammate")} also off (${names}); limit is ${leave.teamClashLimit}.`
          : `${plural(off.length, "teammate")} already off on these dates (${names}); limit is ${leave.teamClashLimit}.`,
      {
        expected: `≤ ${leave.teamClashLimit} others off`,
        actual: `${off.length} others off`,
        value: off.length,
        threshold: leave.teamClashLimit,
      },
    ),
  );

  // 5. Minimum notice (calendar days between submission and start).
  const notice = diffDays(today, payload.startDate);
  const exempt = state.policy.noticeExempt.includes(payload.leaveType);
  results.push(
    result(
      "leave.notice",
      exempt || notice >= leave.minNoticeDays ? "pass" : "exception",
      exempt
        ? `${capitalise(payload.leaveType)} leave does not need advance notice.`
        : notice >= leave.minNoticeDays
          ? `${plural(notice, "day")} notice given (minimum ${leave.minNoticeDays}).`
          : notice < 0
            ? `Leave starts ${plural(-notice, "day")} in the past; minimum notice is ${leave.minNoticeDays} days.`
            : `Needs ${leave.minNoticeDays} days' notice, request gives ${notice}.`,
      exempt
        ? {}
        : { expected: `≥ ${leave.minNoticeDays} days`, actual: `${notice} days`, value: notice, threshold: leave.minNoticeDays },
    ),
  );

  // 6. Sale mode (only while it is on): warehouse leave in the sale window needs a person; emergencies pass.
  const sale = saleModeRule(state, employee.id, payload.startDate, payload.endDate, !!payload.emergency);
  if (sale) results.push(sale);

  return check(state, results, now, employee.id);
}

export function evaluateDocument(state: AppState, employee: Employee, payload: DocumentPayload, now: ISODateTime, excludeRequestId?: string): RuleCheck {
  const results: RuleResult[] = [];
  results.push(
    configFor(state, employee.companyId).documents.autoIssue
      ? result("document.autoIssue", "pass", "Auto-issue is on.")
      : result("document.autoIssue", "exception", "Document auto-issue is turned off, so HR must review every request.", {
          expected: "on",
          actual: "off",
        }),
  );
  const type = payload.documentType;
  if (type === "experience_letter" || type === "relieving_letter") {
    // Brief: experience and relieving letters always need HR approval; they are generated automatically on approval.
    results.push(
      result(
        "document.eligibility",
        "exception",
        `${type === "experience_letter" ? "Experience" : "Relieving"} letters need HR approval first${employee.status === "active" ? " (requested by a current employee)" : ""}. It is generated automatically once approved.`,
        { expected: "HR approval", actual: employee.status === "active" ? "active employee" : employee.status.replace("_", " ") },
      ),
    );
  } else if ((type === "salary_certificate" || type === "noc") && employee.status === "left") {
    results.push(
      result("document.eligibility", "exception", `${type === "noc" ? "NOC" : "Salary certificate"} requested by someone who has left.`, {
        expected: "active or on notice",
        actual: "left",
      }),
    );
  } else {
    results.push(result("document.eligibility", "pass", "Employee is eligible for this document."));
  }
  const open = state.requests.find(
    (r) =>
      r.id !== excludeRequestId &&
      r.employeeId === employee.id &&
      r.payload.kind === "document" &&
      r.payload.documentType === payload.documentType &&
      (r.status === "pending_approval" || r.status === "submitted"),
  );
  if (open) {
    results.push(result("document.duplicate", "reject", `Already requested: ${open.id} is still open. You'll be told when it's done.`, { expected: "no open request", actual: open.id }));
  } else {
    results.push(result("document.duplicate", "pass", "No open request for the same document."));
  }
  return check(state, results, now, employee.id);
}

function bandResult(state: AppState, ruleId: RuleId, bandId: string, salary: number): RuleResult {
  const band = state.salaryBands.find((b) => b.id === bandId);
  if (!band) return result(ruleId, "reject", `Unknown salary band ${bandId}.`);
  const range = `${formatINR(band.min)}–${formatINR(band.max)}`;
  const ok = salary >= band.min && salary <= band.max;
  return result(
    ruleId,
    ok ? "pass" : "exception",
    ok
      ? `${formatINR(salary)} is within band ${band.id} (${range}).`
      : `${formatINR(salary)} is outside band ${band.id} (${range}).`,
    { expected: range, actual: formatINR(salary), value: salary },
  );
}

export function evaluateJoiner(state: AppState, payload: JoinerPayload, now: ISODateTime, excludeRequestId?: string): RuleCheck {
  const budget = joinerBudgetRule(state, payload.departmentId, payload.salary, excludeRequestId);
  return check(state, [bandResult(state, "joiner.salaryBand", payload.bandId, payload.salary), ...(budget ? [budget] : [])], now);
}

/** True if `candidateId` is `employeeId` or reports (directly or indirectly) to them. */
export function isInReportingLine(state: AppState, employeeId: string, candidateId: string): boolean {
  let cur: string | null = candidateId;
  for (let guard = 0; cur && guard < 100; guard++) {
    if (cur === employeeId) return true;
    cur = getEmployee(state, cur)?.managerId ?? null;
  }
  return false;
}

export function evaluateMover(state: AppState, employee: Employee, payload: MoverPayload, now: ISODateTime): RuleCheck {
  const results: RuleResult[] = [];
  const deptId = payload.newDepartmentId ?? employee.departmentId;
  const dept = state.departments.find((d) => d.id === deptId);
  const managerId = payload.newManagerId ?? employee.managerId;
  const manager = managerId ? getEmployee(state, managerId) : undefined;

  if (!dept) {
    results.push(result("mover.managerValid", "reject", `Unknown department ${deptId}.`));
  } else if (managerId && !manager) {
    results.push(result("mover.managerValid", "reject", `Unknown manager ${managerId}.`));
  } else if (manager && isInReportingLine(state, employee.id, manager.id)) {
    results.push(
      result("mover.managerValid", "reject", `${manager.name} reports to ${employee.name}, so cannot be their manager.`),
    );
  } else if (manager && manager.status !== "active") {
    results.push(result("mover.managerValid", "exception", `New manager ${manager.name} is not active (${manager.status}).`));
  } else if (manager && manager.companyId !== dept.companyId) {
    results.push(
      result(
        "mover.managerValid",
        "exception",
        `New manager ${manager.name} works in a different company from the new department — cross-company move needs HR.`,
      ),
    );
  } else {
    results.push(result("mover.managerValid", "pass", manager ? `Reports to ${manager.name}.` : "No manager change."));
  }

  results.push(
    bandResult(state, "mover.salaryBand", payload.newBandId ?? employee.bandId, payload.newSalary ?? employee.salary),
  );
  return check(state, results, now);
}

export function evaluateLeaver(state: AppState, employee: Employee, payload: LeaverPayload, now: ISODateTime): RuleCheck {
  const results: RuleResult[] = [];
  if (employee.status === "left") {
    results.push(result("leaver.noticeServed", "reject", `${employee.name} has already left.`));
    return check(state, results, now);
  }
  if (payload.reason === "resignation") {
    const served = diffDays(dateOf(now), payload.lastDay);
    results.push(
      result(
        "leaver.noticeServed",
        served >= RESIGNATION_NOTICE_DAYS ? "pass" : "exception",
        served >= RESIGNATION_NOTICE_DAYS
          ? `${served} days' notice given (${RESIGNATION_NOTICE_DAYS} required).`
          : `Only ${Math.max(served, 0)} days' notice against ${RESIGNATION_NOTICE_DAYS} required — HR to decide on notice buy-out.`,
        { expected: `≥ ${RESIGNATION_NOTICE_DAYS} days`, actual: `${served} days`, value: served },
      ),
    );
  } else {
    results.push(result("leaver.noticeServed", "pass", `Notice rule does not apply to ${payload.reason.replace("_", " ")}.`));
  }
  return check(state, results, now);
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
