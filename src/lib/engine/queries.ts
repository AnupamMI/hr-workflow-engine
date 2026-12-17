// Read-only helpers for the UI: employee context for HR cards, team calendar, queues.
import { addDays, dateOf, rangesOverlap } from "./dates";
import { getEmployee } from "./internal";
import { isActiveLeave, pendingLeaveDays } from "./rules";
import type { AppState, Employee, HRRequest, LeaveBalances, LeavePayload, LeaveType, Task } from "./types";

export function employeeName(state: AppState, req: HRRequest): string {
  const e = getEmployee(state, req.employeeId);
  if (e) return e.name;
  return req.payload.kind === "joiner" ? req.payload.name : req.employeeId;
}

export function availableBalances(state: AppState, employeeId: string): LeaveBalances {
  const bal = state.balances[employeeId] ?? { annual: 0, sick: 0, casual: 0 };
  const out = { ...bal };
  for (const t of Object.keys(out) as LeaveType[]) out[t] = bal[t] - pendingLeaveDays(state, employeeId, t);
  return out;
}

export interface TeamLeave {
  employee: Employee;
  requestId: string;
  startDate: string;
  endDate: string;
  leaveType: LeaveType;
  status: "approved" | "pending";
}

/** Leave taken by the employee's department colleagues in [from, to]. */
export function teamCalendar(state: AppState, employeeId: string, from: string, to: string): TeamLeave[] {
  const me = getEmployee(state, employeeId);
  if (!me) return [];
  return state.requests
    .filter((r) => isActiveLeave(r) && r.employeeId !== employeeId)
    .map((r) => ({ r, e: getEmployee(state, r.employeeId), p: r.payload as LeavePayload }))
    .filter(({ e, p }) => e && e.departmentId === me.departmentId && rangesOverlap(from, to, p.startDate, p.endDate))
    .map(({ r, e, p }) => ({
      employee: e!,
      requestId: r.id,
      startDate: p.startDate,
      endDate: p.endDate,
      leaveType: p.leaveType,
      status: r.status === "completed" || r.status === "approved" ? ("approved" as const) : ("pending" as const),
    }))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
}

export function requestsFor(state: AppState, employeeId: string): HRRequest[] {
  return state.requests
    .filter((r) => r.employeeId === employeeId)
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
}

export function tasksFor(state: AppState, assignee: string): Task[] {
  return state.tasks.filter((t) => t.assignee === assignee).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export function exceptionQueue(state: AppState): HRRequest[] {
  return state.requests
    .filter((r) => r.status === "pending_approval")
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
}

export interface ExceptionContext {
  employee?: Employee;
  manager?: Employee;
  balances?: LeaveBalances;
  available?: LeaveBalances;
  pastRequests: HRRequest[];
  teamLeaves: TeamLeave[];
}

/** Everything HR needs on an exception card. */
export function exceptionContext(state: AppState, req: HRRequest): ExceptionContext {
  const employee = getEmployee(state, req.employeeId);
  const manager = employee?.managerId ? getEmployee(state, employee.managerId) : undefined;
  let from = dateOf(req.submittedAt);
  let to = addDays(from, 30);
  if (req.payload.kind === "leave") {
    from = addDays(req.payload.startDate, -3);
    to = addDays(req.payload.endDate, 3);
  }
  return {
    employee,
    manager,
    balances: employee ? state.balances[employee.id] : undefined,
    available: employee ? availableBalances(state, employee.id) : undefined,
    pastRequests: requestsFor(state, req.employeeId).filter((r) => r.id !== req.id).slice(0, 5),
    teamLeaves: employee ? teamCalendar(state, employee.id, from, to) : [],
  };
}

export function directReports(state: AppState, managerId: string): Employee[] {
  return state.employees.filter((e) => e.managerId === managerId && e.status !== "left");
}
