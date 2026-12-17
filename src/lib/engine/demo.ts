// One-click demo paths: "Try: approval" and "Try: rejection". The employee submits a leave that needs
// approval (longer than the auto-approve limit), then the owner of the approval step (their manager)
// approves or rejects it with a comment. Everything goes through the normal engine commands.
import { addDays, addMs, addWorkingDays, dateOf, nextWorkingDay, workingDaysBetween } from "./dates";
import { decideException, submitLeave } from "./engine";
import { getEmployee, requireEmployee } from "./internal";
import { availableBalances } from "./queries";
import { evaluateLeave } from "./rules";
import { employeeActor } from "./seed";
import type { AppState, EngineContext, LeaveType } from "./types";

export const DEMO_COMMENTS = {
  approve: "Enjoy the break — Arjun will cover your reviews.",
  reject: "That's our release week, so I can't spare you then. Please pick dates after the 20th.",
} as const;

export interface DemoResult {
  state: AppState;
  requestId: string;
}

/** Submit a leave that needs approval, then the approver decides. Throws if no valid dates can be found. */
export function runDemoScenario(prev: AppState, employeeId: string, decision: "approve" | "reject", ctx: EngineContext): DemoResult {
  const employee = requireEmployee(prev, employeeId);
  if (!employee.managerId) throw new Error(`${employee.name} has no manager to approve leave. Pick someone else.`);
  const today = dateOf(ctx.now);
  const len = prev.config.leave.autoApproveMaxDays + 1; // one more than the limit → needs the manager
  const available = availableBalances(prev, employeeId);
  const leaveType: LeaveType | undefined = (["annual", "casual", "sick"] as LeaveType[]).find((t) => available[t] >= len);
  if (!leaveType) throw new Error(`${employee.name} doesn't have ${len} days of leave left for the demo.`);

  // First window from ~5 weeks out (clear of the leave form's quick-fill dates) where the only problem is the
  // length: no overlap, team clash or notice issue.
  for (let week = 0; week < 26; week++) {
    const start = nextWorkingDay(addDays(today, 35 + week * 7), prev.holidays);
    const end = addWorkingDays(start, len, prev.holidays);
    const days = workingDaysBetween(start, end, prev.holidays);
    const check = evaluateLeave(prev, employee, { kind: "leave", leaveType, startDate: start, endDate: end, days, reason: "" }, ctx.now);
    const flagged = check.results.filter((r) => r.outcome !== "pass").map((r) => r.ruleId);
    if (check.decision !== "exception" || flagged.join() !== "leave.maxDays") continue;

    const reason = decision === "approve" ? "Family trip" : "Cousin's wedding";
    const sub = submitLeave(prev, { employeeId, leaveType, startDate: start, endDate: end, reason }, { ...ctx, actor: employeeActor(employee) });
    const req = sub.state.requests.find((r) => r.id === sub.requestId)!;
    const owner = req.assignee ? getEmployee(sub.state, req.assignee.id) : undefined;
    if (!owner) throw new Error("No one is available to approve it.");
    const decideCtx: EngineContext = {
      ...ctx,
      now: addMs(ctx.now, 60_000),
      actor: { type: owner.isHR ? "hr" : "manager", id: owner.id, name: owner.name },
    };
    const state = decideException(sub.state, { requestId: sub.requestId, decision, comment: DEMO_COMMENTS[decision] }, decideCtx);
    return { state, requestId: sub.requestId };
  }
  throw new Error("Couldn't find free dates for the demo in the next six months.");
}
