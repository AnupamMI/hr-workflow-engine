// The workflow engine. Every command is (state, input, ctx) => { state, ... } and never mutates its input.
import { recordVersionInto } from "@/lib/policy/versions";
import { AUTOMATIONS, isAutomationOn } from "@/lib/controls/switches";
import type { GoldenSummary } from "@/lib/policy/types";
import { classifyQuery } from "./ai";
import { runSteps } from "./connectors";
import { addMs, dateOf, isValidISODate, workingDaysBetween } from "./dates";
import {
  AI_ACTOR,
  RULE_LABELS,
  SYSTEM_ACTOR,
  addTimeline,
  audit,
  clone,
  getEmployee,
  getWorkflow,
  logIntegration,
  requireEmployee,
  requireRequest,
} from "./internal";
import { findPrecedent } from "./precedent";
import { assessRisk, priorityFor, slaHours } from "./risk";
import { STATUS_NAMES, setStatus } from "./lifecycle";
import { APPROVER_ROLE_LABELS, routeToApprover } from "./routing";
import {
  decide,
  evaluateDocument,
  evaluateJoiner,
  evaluateLeave,
  evaluateLeaver,
  evaluateMover,
  pendingLeaveDays,
} from "./rules";
import type {
  EmergencyKind,
  Actor,
  AppState,
  DocumentType,
  EngineContext,
  EventType,
  HRRequest,
  ISODateTime,
  JobFamily,
  JoinerPayload,
  LeavePayload,
  LeaverPayload,
  LeaveType,
  MoverPayload,
  QueryPayload,
  HandoffSummary,
  Priority,
  RequestPayload,
  RequestType,
  RiskTier,
  RuleCheck,
  RuleConfig,
  RuleResult,
  SuggestedAction,
  TimelineEntry,
  WorkflowId,
} from "./types";

export interface CommandResult {
  state: AppState;
  requestId: string;
}

const RULES_CHECK_MS = 120;

const EVENT_FOR: Record<RequestType, EventType> = {
  leave: "leave.requested",
  document: "document.requested",
  joiner: "employee.joined",
  mover: "employee.moved",
  leaver: "employee.left",
  query: "query.submitted",
};

// ------------------------------------------------------------------ helpers

function createRequest(
  state: AppState,
  type: RequestType,
  employeeId: string,
  payload: RequestPayload,
  ctx: EngineContext,
  sourceRequestId?: string,
): HRRequest {
  const risk = assessRisk(state, type, payload);
  const req: HRRequest = {
    id: nextRequestId(state),
    type,
    event: EVENT_FOR[type],
    employeeId,
    submittedBy: ctx.actor.id,
    submittedAt: ctx.now,
    status: "submitted",
    payload,
    exceptionReasons: [],
    exceptionRuleIds: [],
    humanTouched: false,
    timeline: [],
    completedSteps: [],
    ...(sourceRequestId ? { sourceRequestId } : {}),
    riskTier: risk.tier,
    ...(risk.reason ? { riskReason: risk.reason } : {}),
    priority: priorityFor(payload, ctx.now),
    escalations: [],
  };
  state.requests.push(req);
  req.timeline.push({ stage: "submitted", at: ctx.now, note: `Submitted by ${ctx.actor.name}.`, status: "submitted" });
  audit(state, {
    at: ctx.now,
    actor: ctx.actor,
    action: `Submitted (${req.event})`,
    detail: `${getWorkflow(state, type as WorkflowId).name} ${req.id} submitted.`,
    requestId: req.id,
    fromStatus: null,
    toStatus: "submitted",
  });
  return req;
}

function nextRequestId(state: AppState): string {
  state.seq += 1;
  return `REQ-${1000 + state.seq}`;
}

function notify(state: AppState, req: HRRequest, at: ISODateTime, to: string, subject: string): void {
  const detail = `Sent "${subject}" to ${to}.`;
  logIntegration(state, {
    at, system: "email", operation: "notify", requestId: req.id, employeeId: req.employeeId,
    status: "success", durationMs: 180, detail,
  });
  audit(state, { at, actor: SYSTEM_ACTOR, action: "Notification sent", detail, requestId: req.id, system: "email" });
}

function employeeLabel(state: AppState, req: HRRequest): { name: string; email: string } {
  const e = getEmployee(state, req.employeeId);
  if (e) return { name: e.name, email: e.email };
  if (req.payload.kind === "joiner") return { name: req.payload.name, email: req.payload.email };
  return { name: req.employeeId, email: `${req.employeeId}@example` };
}

/** Record a rule check, then reject / send to HR / run actions. */
function applyRuleCheck(state: AppState, req: HRRequest, check: RuleCheck, ctx: EngineContext, actor = SYSTEM_ACTOR): void {
  const at = addMs(ctx.now, RULES_CHECK_MS);
  if (req.riskTier === "high") {
    check.results.push({
      ruleId: "risk.humanRequired",
      label: RULE_LABELS["risk.humanRequired"],
      outcome: "exception",
      message: `${req.riskReason ?? "This workflow"} is high-risk, so a person must approve it even when every rule passes.`,
      expected: "a person approves",
      actual: "high risk",
    });
    check.decision = decide(check.results);
  }
  // Off switch: an automation that is off never decides on its own; the request goes to a person's queue.
  if (check.decision === "approve") {
    const automation = req.type === "document" ? AUTOMATIONS.find((a) => a.id === "auto_issue_documents")! : AUTOMATIONS.find((a) => a.id === "auto_approve")!;
    if (!isAutomationOn(state, automation.id)) {
      check.results.push({
        ruleId: "control.switchedOff",
        label: RULE_LABELS["control.switchedOff"],
        outcome: "exception",
        message: `${automation.label} is switched off (owner: ${automation.owner}), so a person decides.`,
        expected: "automation on",
        actual: "switched off",
      });
      check.decision = decide(check.results);
    }
  }
  req.ruleCheck = check;
  for (const r of check.results) {
    audit(state, {
      at,
      actor,
      action: r.outcome === "pass" ? `Rule passed: ${r.label}` : `Rule ${r.outcome === "reject" ? "rejected" : "flagged"}: ${r.label}`,
      detail: r.message,
      requestId: req.id,
      ruleId: r.ruleId,
    });
  }
  const passed = check.results.filter((r) => r.outcome === "pass").length;
  addTimeline(req, "rules_checked", at, `${passed} of ${check.results.length} rules passed.`);

  if (check.decision === "reject") {
    const failed = check.results.filter((r) => r.outcome === "reject");
    req.outcome = "auto_rejected";
    req.completedAt = at;
    setStatus(state, req, "rejected", {
      at,
      actor,
      stage: "rejected",
      note: `Automatically rejected: ${failed.map((r) => r.message).join(" ")}`,
      action: "Rejected by the rules",
    });
    const who = employeeLabel(state, req);
    notify(state, req, at, who.email, "Request declined");
    return;
  }

  if (check.decision === "exception") {
    const failing = check.results.filter((r) => r.outcome === "exception");
    const precedent = isAutomationOn(state, "auto_approve") ? findPrecedent(state, req, failing.map((r) => r.ruleId)) : null;
    if (precedent) {
      approveByPrecedent(state, req, failing, precedent, ctx, at);
      return;
    }
    if (req.type === "leave" && req.priority === "urgent" && state.config.provisional.enabled && isAutomationOn(state, "provisional_approval") && req.riskTier !== "high") {
      approveProvisionally(state, req, failing, ctx, at);
      return;
    }
    sendToHR(state, req, failing, at, actor);
    return;
  }

  approveAndContinue(state, req, ctx, at, {
    actor,
    stage: "auto_completed",
    note: "Approved automatically: every rule passed, no person needed.",
    action: "Approved by the rules",
  });
}

/**
 * Approved (by rules, precedent, provisional or a person). Leave then waits for HR to record it
 * (update balance + notify); every other workflow runs its system actions straight away and completes.
 */
function approveAndContinue(
  state: AppState,
  req: HRRequest,
  ctx: EngineContext,
  at: ISODateTime,
  c: { actor: Actor; stage: TimelineEntry["stage"]; note: string; action: string; comment?: string; failureRate?: number },
): void {
  req.outcome = req.humanTouched
    ? "hr_approved"
    : req.precedent
      ? "precedent_approved"
      : req.provisional
        ? "provisional_approved"
        : req.type === "leave" || req.type === "document"
          ? "auto_approved"
          : "auto_completed";
  req.slaDueAt = undefined;
  req.stage = undefined;
  req.reminders = 0;
  setStatus(state, req, "approved", { at, actor: c.actor, stage: c.stage, note: c.note, action: c.action, ...(c.comment ? { comment: c.comment } : {}) });
  if (req.type === "leave") {
    req.stage = "record";
    routeToApprover(state, req, at, slaHours(state, "normal"));
    addTimeline(
      req,
      "approved",
      at,
      `Next: ${req.assignee ? `${req.assignee.name} (${APPROVER_ROLE_LABELS[req.assignee.role]})` : "HR"} records it — updates the balance and notifies everyone.`,
    );
    return;
  }
  executeAndComplete(state, req, ctx, at, c.failureRate);
}

function recordExceptions(state: AppState, req: HRRequest, failing: RuleResult[]): void {
  req.exceptionReasons = failing.map((r) => r.message);
  req.exceptionRuleIds = failing.map((r) => r.ruleId);
  req.suggestedAction = suggestAction(state, req, failing);
}

/** Low-risk exception that HR has consistently approved in similar cases: approve it, show the evidence. */
function approveByPrecedent(
  state: AppState,
  req: HRRequest,
  failing: RuleResult[],
  precedent: NonNullable<HRRequest["precedent"]>,
  ctx: EngineContext,
  at: ISODateTime,
): void {
  recordExceptions(state, req, failing);
  req.precedent = precedent;
  const note =
    `Approved by precedent: HR approved ${precedent.approved} of ${precedent.total} similar cases ` +
    `(${failing.map((r) => r.label).join(", ")}, same department). Examples: ${precedent.requestIds.slice(0, 3).join(", ")}.`;
  approveAndContinue(state, req, ctx, at, { actor: SYSTEM_ACTOR, stage: "precedent_approved", note, action: "Approved by precedent" });
}

/** Urgent leave that hit an exception: approve now so the employee isn't stuck, and ask HR to review it later. */
function approveProvisionally(state: AppState, req: HRRequest, failing: RuleResult[], ctx: EngineContext, at: ISODateTime): void {
  recordExceptions(state, req, failing);
  req.provisional = { status: "pending" };
  const note = `Approved provisionally because it is urgent. HR reviews it when recording: ${failing.map((r) => r.message).join(" ")}`;
  approveAndContinue(state, req, ctx, at, { actor: SYSTEM_ACTOR, stage: "provisional_approved", note, action: "Approved provisionally (urgent)" });
}

/** A person must decide: the employee's manager for leave, HR for everything else. */
function sendToHR(state: AppState, req: HRRequest, failing: RuleResult[], at: ISODateTime, actor = SYSTEM_ACTOR): void {
  recordExceptions(state, req, failing);
  req.stage = "approval";
  req.reminders = 0;
  routeToApprover(state, req, at);
  const assigned = req.assignee
    ? ` Owner: ${req.assignee.name} (${APPROVER_ROLE_LABELS[req.assignee.role]}), due within ${slaHours(state, req.priority)} h${req.priority === "urgent" ? " (urgent)" : ""}.`
    : "";
  setStatus(state, req, "pending_approval", {
    at,
    actor,
    stage: "sent_to_hr",
    note: `Needs approval: ${failing.map((r) => r.label).join(", ")}.${assigned}`,
    action: "Sent for approval",
  });
}

/** Run the workflow's actions; on a connector failure the request goes to HR for a retry. */
function executeAndComplete(state: AppState, req: HRRequest, ctx: EngineContext, at: ISODateTime, failureRate?: number, actor: Actor = SYSTEM_ACTOR): void {
  const res = runSteps(state, req, ctx, at, { failureRate });
  if (!res.ok) {
    const step = res.failedStep!;
    sendToHR(
      state,
      req,
      [
        {
          ruleId: "connector.failed",
          label: RULE_LABELS["connector.failed"],
          outcome: "exception",
          message: `"${step.name}" failed: ${res.failureDetail} Earlier steps are done; retry to finish.`,
        },
      ],
      res.at,
    );
    return;
  }
  const systems = [...new Set(getWorkflow(state, req.type as WorkflowId).steps.filter((s) => req.completedSteps.includes(s.id)).map((s) => s.system))];
  addTimeline(req, "actions_executed", res.at, `${req.completedSteps.length} action(s) run across ${systems.length} system(s).`);
  req.completedAt = res.at;
  req.stage = undefined;
  req.slaDueAt = undefined;
  setStatus(state, req, "completed", {
    at: res.at,
    actor,
    stage: "completed",
    note: req.record ? `Recorded by ${req.record.by}: balance updated, employee and manager notified.` : req.humanTouched ? "Completed after a person approved it." : "Completed with no human action.",
    action: "Completed",
  });
}

// ---------------------------------------------------------- suggestions for HR

function pastOverrideNote(state: AppState, req: HRRequest, ruleId: string): string {
  const similar = state.requests.filter(
    (r) => r.id !== req.id && r.hrDecision && r.exceptionRuleIds.includes(ruleId as never),
  );
  if (similar.length < 2) return "";
  const approved = similar.filter((r) => r.hrDecision!.decision === "approve").length;
  return ` HR approved ${approved} of ${similar.length} past cases blocked by this rule.`;
}

export function suggestAction(state: AppState, req: HRRequest, failing: RuleResult[]): SuggestedAction {
  if (req.payload.kind === "query" && req.payload.conversationId) {
    return req.payload.confidential
      ? { action: "review", reason: "Confidential: reply in the conversation, offer a private call, and keep notes out of shared channels." }
      : { action: "review", reason: "Reply in the conversation (an AI-suggested reply is available), then mark it resolved." };
  }
  const ids = failing.map((r) => r.ruleId);
  const history = failing[0] ? pastOverrideNote(state, req, failing[0].ruleId) : "";

  switch (req.payload.kind) {
    case "leave": {
      if (ids.includes("leave.teamClash")) {
        return { action: "review", reason: `Team cover is thin on these dates — check with the manager or suggest other dates.${history}` };
      }
      const notice = failing.find((r) => r.ruleId === "leave.notice");
      if (notice && (notice.value ?? 0) < 0) {
        return { action: "review", reason: `Leave is backdated — confirm it was agreed with the manager.${history}` };
      }
      const balance = req.ruleCheck?.results.find((r) => r.ruleId === "leave.balance");
      const spare = (balance?.value ?? 0) - req.payload.days;
      if (ids.length === 1 && ids[0] === "leave.notice") {
        return { action: "approve", reason: `Only the notice rule failed; balance is fine and the team is covered.${history}` };
      }
      if (ids.length === 1 && ids[0] === "leave.maxDays" && spare >= 2) {
        return { action: "approve", reason: `Long leave, but balance covers it with ${spare} days to spare and the team is covered.${history}` };
      }
      return { action: "review", reason: `More than one rule failed — check the details before deciding.${history}` };
    }
    case "document":
      if (ids.includes("document.eligibility")) {
        return { action: "review", reason: "Confirm why the document is needed (visa, bank, new job) before issuing." };
      }
      return { action: "approve", reason: "Employee is eligible; it only stopped because auto-issue is off." };
    case "joiner":
    case "mover": {
      if (ids.includes("connector.failed")) break;
      const band = failing.find((r) => r.ruleId.endsWith("salaryBand"));
      if (band) {
        return { action: "review", reason: "Salary is outside the band — needs compensation sign-off before approving." };
      }
      return { action: "review", reason: "Check the new reporting line with both managers." };
    }
    case "leaver":
      if (ids.includes("connector.failed")) break;
      return { action: "review", reason: "Agree a notice buy-out or move the last day, then approve." };
    case "query": {
      const c = req.payload.classification;
      if (c.workflow === "leaver") return { action: "review", reason: "Looks like a resignation — talk to the employee, then start the Leaver workflow." };
      if (c.workflow === "mover") return { action: "review", reason: "Looks like a transfer or promotion request — loop in the manager, then start the Mover workflow." };
      if (c.workflow === "joiner") return { action: "review", reason: "About onboarding — check with Talent Acquisition." };
      return { action: "review", reason: "Read the message and reply, or raise the right request on the employee's behalf." };
    }
  }
  return { action: "approve", reason: "Rules already passed; a system call failed. Approve to retry the remaining steps." };
}

// --------------------------------------------------------------- commands

export interface LeaveInput {
  employeeId: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason?: string;
  /** Emergency leave: urgent, and approved provisionally if a rule would otherwise hold it up. */
  emergency?: boolean;
  emergencyKind?: EmergencyKind;
}

/** Event: leave.requested */
export function submitLeave(prev: AppState, input: LeaveInput, ctx: EngineContext, sourceRequestId?: string): CommandResult {
  const state = clone(prev);
  const requestId = submitLeaveInto(state, input, ctx, sourceRequestId);
  return { state, requestId };
}

export function submitLeaveInto(state: AppState, input: LeaveInput, ctx: EngineContext, sourceRequestId?: string): string {
  const employee = requireEmployee(state, input.employeeId);
  const days =
    isValidISODate(input.startDate) && isValidISODate(input.endDate)
      ? workingDaysBetween(input.startDate, input.endDate, state.holidays)
      : 0;
  const payload: LeavePayload = {
    kind: "leave",
    leaveType: input.leaveType,
    startDate: input.startDate,
    endDate: input.endDate,
    days,
    reason: input.reason?.trim() ?? "",
    ...(input.emergency ? { emergency: true } : {}),
    ...(input.emergency && input.emergencyKind ? { emergencyKind: input.emergencyKind } : {}),
  };
  const req = createRequest(state, "leave", employee.id, payload, ctx, sourceRequestId);
  applyRuleCheck(state, req, evaluateLeave(state, employee, payload, ctx.now, req.id), ctx);
  return req.id;
}

export interface DocumentInput {
  employeeId: string;
  documentType: DocumentType;
  purpose?: string;
}

/** Event: document.requested */
export function submitDocument(prev: AppState, input: DocumentInput, ctx: EngineContext, sourceRequestId?: string): CommandResult {
  const state = clone(prev);
  const requestId = submitDocumentInto(state, input, ctx, sourceRequestId);
  return { state, requestId };
}

export function submitDocumentInto(state: AppState, input: DocumentInput, ctx: EngineContext, sourceRequestId?: string): string {
  const employee = requireEmployee(state, input.employeeId);
  const payload = { kind: "document" as const, documentType: input.documentType, purpose: input.purpose?.trim() ?? "" };
  const req = createRequest(state, "document", employee.id, payload, ctx, sourceRequestId);
  applyRuleCheck(state, req, evaluateDocument(state, employee, payload, ctx.now, req.id), ctx);
  return req.id;
}

export type JoinerInput = Omit<JoinerPayload, "kind">;

/** Next free employee id, e.g. "e31". */
export function nextEmployeeId(state: AppState): string {
  const taken = new Set(state.employees.map((e) => e.id));
  for (const r of state.requests) if (r.type === "joiner") taken.add(r.employeeId);
  let n = 1;
  for (const id of taken) n = Math.max(n, Number(id.replace(/\D/g, "")) + 1);
  return `e${String(n).padStart(2, "0")}`;
}

/** Event: employee.joined */
export function startJoiner(prev: AppState, input: JoinerInput, ctx: EngineContext): CommandResult {
  const state = clone(prev);
  const dept = state.departments.find((d) => d.id === input.departmentId);
  if (!dept) throw new Error(`Unknown department: ${input.departmentId}`);
  if (!getEmployee(state, input.managerId)) throw new Error(`Unknown manager: ${input.managerId}`);
  const payload: JoinerPayload = { kind: "joiner", ...input, companyId: dept.companyId };
  const req = createRequest(state, "joiner", nextEmployeeId(state), payload, ctx);
  applyRuleCheck(state, req, evaluateJoiner(state, payload, ctx.now, req.id), ctx);
  return { state, requestId: req.id };
}

export interface MoverInput {
  employeeId: string;
  moveType: "transfer" | "promotion";
  newTitle?: string;
  newDepartmentId?: string;
  newManagerId?: string;
  newBandId?: string;
  newSalary?: number;
  newJobFamily?: JobFamily;
  effectiveDate: string;
}

/** Event: employee.moved */
export function startMover(prev: AppState, input: MoverInput, ctx: EngineContext): CommandResult {
  const state = clone(prev);
  const employee = requireEmployee(state, input.employeeId);
  const { employeeId, ...rest } = input;
  const payload: MoverPayload = {
    kind: "mover",
    ...rest,
    previous: {
      title: employee.title,
      departmentId: employee.departmentId,
      managerId: employee.managerId,
      bandId: employee.bandId,
      salary: employee.salary,
      jobFamily: employee.jobFamily,
    },
  };
  const req = createRequest(state, "mover", employeeId, payload, ctx);
  applyRuleCheck(state, req, evaluateMover(state, employee, payload, ctx.now), ctx);
  return { state, requestId: req.id };
}

export interface LeaverInput {
  employeeId: string;
  lastDay: string;
  reason: LeaverPayload["reason"];
}

/** Event: employee.left */
export function startLeaver(prev: AppState, input: LeaverInput, ctx: EngineContext): CommandResult {
  const state = clone(prev);
  const employee = requireEmployee(state, input.employeeId);
  const payload: LeaverPayload = { kind: "leaver", lastDay: input.lastDay, reason: input.reason };
  const req = createRequest(state, "leaver", employee.id, payload, ctx);
  applyRuleCheck(state, req, evaluateLeaver(state, employee, payload, ctx.now), ctx);
  return { state, requestId: req.id };
}

export interface QueryInput {
  employeeId: string;
  text: string;
}

/**
 * Free-text query → AI assist classifies it. Confident + complete leave/document requests are routed to that
 * workflow automatically (the new request still goes through the normal rules); everything else goes to HR.
 */
export function submitQuery(prev: AppState, input: QueryInput, ctx: EngineContext): CommandResult & { routedRequestId?: string } {
  const state = clone(prev);
  const employee = requireEmployee(state, input.employeeId);
  const classification = classifyQuery(input.text, dateOf(ctx.now), state.holidays);
  const payload: QueryPayload = { kind: "query", text: input.text.trim(), classification };
  const req = createRequest(state, "query", employee.id, payload, ctx);
  const threshold = state.config.ai.confidenceThreshold;
  const at = addMs(ctx.now, RULES_CHECK_MS);

  audit(state, {
    at,
    actor: AI_ACTOR,
    action: `Classified as ${classification.workflow} (${Math.round(classification.confidence * 100)}%)`,
    detail: classification.explanation,
    requestId: req.id,
    ruleId: "ai.confidence",
  });

  const problems: string[] = [];
  if (classification.confidence < threshold) {
    problems.push(
      `AI confidence ${Math.round(classification.confidence * 100)}% is below the ${Math.round(threshold * 100)}% threshold.`,
    );
  } else if (classification.workflow === "leave" && !classification.startDate) {
    problems.push("Looks like a leave request, but no dates were found in the message.");
  } else if (classification.workflow === "document" && !classification.documentType) {
    problems.push("Looks like a document request, but it is unclear which document.");
  } else if (classification.workflow !== "leave" && classification.workflow !== "document") {
    problems.push(`Looks like a ${classification.workflow} request — only HR can start that workflow.`);
  }

  const result: RuleResult = {
    ruleId: "ai.confidence",
    label: RULE_LABELS["ai.confidence"],
    outcome: problems.length ? "exception" : "pass",
    message: problems.length ? problems.join(" ") : `Confident (${Math.round(classification.confidence * 100)}%) with all details found.`,
    expected: `≥ ${Math.round(threshold * 100)}%`,
    actual: `${Math.round(classification.confidence * 100)}%`,
    value: classification.confidence,
    threshold,
  };
  req.ruleCheck = {
    decision: problems.length ? "exception" : "approve",
    results: [result],
    configSnapshot: { ...state.config.leave, autoIssue: state.config.documents.autoIssue },
    checkedAt: at,
  };
  addTimeline(req, "rules_checked", at, `AI assist: ${classification.workflow}, ${Math.round(classification.confidence * 100)}% confident.`);

  if (problems.length) {
    sendToHR(state, req, [result], at, AI_ACTOR);
    return { state, requestId: req.id };
  }

  const childCtx: EngineContext = { ...ctx, now: at };
  const routedRequestId =
    classification.workflow === "leave"
      ? submitLeaveInto(
          state,
          {
            employeeId: employee.id,
            leaveType: classification.leaveType ?? "annual",
            startDate: classification.startDate!,
            endDate: classification.endDate ?? classification.startDate!,
            reason: input.text.trim(),
          },
          childCtx,
          req.id,
        )
      : submitDocumentInto(
          state,
          { employeeId: employee.id, documentType: classification.documentType!, purpose: input.text.trim() },
          childCtx,
          req.id,
        );

  req.outcome = "auto_completed";
  req.completedAt = at;
  setStatus(state, req, "approved", { at, actor: AI_ACTOR, stage: "auto_completed", note: `Understood by AI assist and routed to ${routedRequestId}.`, action: "Routed by AI assist" });
  setStatus(state, req, "completed", { at, actor: AI_ACTOR, stage: "completed", note: `Handled by ${routedRequestId}.`, action: "Completed" });
  return { state, requestId: req.id, routedRequestId };
}

export interface HRDecisionInput {
  requestId: string;
  decision: "approve" | "reject";
  comment: string;
}

/**
 * The owner of the approval step decides: the employee's manager for leave, HR for other workflows.
 * HR may also decide any approval (an override, recorded as such). Rejecting needs a comment.
 */
export function decideException(prev: AppState, input: HRDecisionInput, ctx: EngineContext): AppState {
  const state = clone(prev);
  const req = requireRequest(state, input.requestId);
  if (req.status !== "pending_approval") throw new Error(`${req.id} is not waiting for approval (status: ${STATUS_NAMES[req.status]}).`);
  if (ctx.actor.id === req.employeeId) throw new Error("You can't decide your own request.");
  const isOwner = req.assignee?.id === ctx.actor.id;
  if (!isOwner && ctx.actor.type !== "hr" && ctx.actor.type !== "system" && ctx.actor.type !== "ai") {
    throw new Error(`Only ${req.assignee?.name ?? "the owner"} (or HR) can decide ${req.id}.`);
  }
  const comment = input.comment.trim();
  if (input.decision === "reject" && !comment) throw new Error("Add a comment saying why it is rejected.");

  if (input.decision === "approve" && req.payload.kind === "leave") {
    const balance = state.balances[req.employeeId]?.[req.payload.leaveType] ?? 0;
    const pending = pendingLeaveDays(state, req.employeeId, req.payload.leaveType, req.id);
    if (balance - pending < req.payload.days) {
      throw new Error(`Cannot approve: balance is now ${balance - pending} days, request needs ${req.payload.days}.`);
    }
  }

  const isRetry = req.exceptionRuleIds.includes("connector.failed");
  const role = ctx.actor.type === "hr" ? "HR" : "Manager";
  req.humanTouched = true;
  req.slaDueAt = undefined;
  const onBehalf = req.assignee && !isOwner ? ` (on behalf of ${req.assignee.name})` : "";
  req.hrDecision = { decision: input.decision, comment, by: ctx.actor.name, at: ctx.now };
  const overridden = req.exceptionRuleIds.map((id) => RULE_LABELS[id]).join(", ");
  const verb = input.decision === "approve" ? (isRetry ? "Retry approved" : "Approved") : "Rejected";
  const note = `${verb} by ${ctx.actor.name}${onBehalf}.${input.decision === "approve" && !isRetry && overridden ? ` Overrode: ${overridden}.` : ""}`;

  if (input.decision === "reject") {
    req.outcome = "hr_rejected";
    req.completedAt = ctx.now;
    req.stage = undefined;
    setStatus(state, req, "rejected", { at: ctx.now, actor: ctx.actor, stage: "hr_decided", note, action: `${role} rejected`, comment });
    notify(state, req, ctx.now, employeeLabel(state, req).email, "Request rejected");
    settleProvisional(req, ctx);
    return state;
  }

  if (req.type === "query") {
    req.outcome = "hr_approved";
    req.completedAt = ctx.now;
    req.stage = undefined;
    setStatus(state, req, "approved", { at: ctx.now, actor: ctx.actor, stage: "hr_decided", note, action: `${role} approved`, ...(comment ? { comment } : {}) });
    setStatus(state, req, "completed", { at: ctx.now, actor: ctx.actor, stage: "completed", note: "Resolved by HR.", action: "Completed" });
    notify(state, req, ctx.now, employeeLabel(state, req).email, "Reply from HR");
    return state;
  }

  if (isRetry && req.type !== "leave") {
    // Approved already; a system call failed. Retry the remaining actions.
    req.stage = undefined;
    setStatus(state, req, "approved", { at: ctx.now, actor: ctx.actor, stage: "hr_decided", note, action: "Retry approved", ...(comment ? { comment } : {}) });
    executeAndComplete(state, req, ctx, ctx.now, ctx.failureRate ?? 0); // a retry normally succeeds (demo); tests can make it fail
    return state;
  }

  approveAndContinue(state, req, ctx, ctx.now, { actor: ctx.actor, stage: "hr_decided", note, action: `${role} approved`, ...(comment ? { comment } : {}), failureRate: isRetry ? 0 : undefined });
  return state;
}

export interface RecordInput {
  requestId: string;
}

/**
 * Step 4 of the leave workflow: HR records the approved leave (update balance, notify employee and manager,
 * sync payroll) and the request becomes Completed. If a system call fails it stays Approved; record again to retry.
 */
export function recordLeave(prev: AppState, input: RecordInput, ctx: EngineContext): AppState {
  const state = clone(prev);
  const req = requireRequest(state, input.requestId);
  if (req.type !== "leave" || req.status !== "approved" || req.stage !== "record") throw new Error(`${req.id} is not waiting to be recorded.`);
  if (ctx.actor.type !== "hr" && req.assignee?.id !== ctx.actor.id) throw new Error("Only HR can record leave.");
  if (ctx.actor.id === req.employeeId) throw new Error("You can't record your own leave.");
  const onBehalf = req.assignee && req.assignee.id !== ctx.actor.id ? ` (task was ${req.assignee.name}'s)` : "";
  addTimeline(req, "recorded", ctx.now, `${ctx.actor.name} is recording the leave${onBehalf}.`);
  const failureRate = ctx.failureRate ?? 0;
  const res = runSteps(state, req, ctx, ctx.now, { failureRate });
  if (!res.ok) {
    addTimeline(req, "recorded", res.at, `"${res.failedStep!.name}" failed: ${res.failureDetail} Earlier steps are done; record again to retry.`);
    audit(state, { at: res.at, actor: ctx.actor, action: "Recording failed — retry", detail: res.failureDetail ?? "", requestId: req.id });
    return state;
  }
  req.record = { by: ctx.actor.name, at: res.at };
  if (req.provisional?.status === "pending") {
    req.provisional = { status: "confirmed", reviewedBy: ctx.actor.name, reviewedAt: res.at };
  }
  const systems = [...new Set(getWorkflow(state, "leave").steps.filter((s) => req.completedSteps.includes(s.id)).map((s) => s.system))];
  addTimeline(req, "actions_executed", res.at, `${req.completedSteps.length} action(s) run across ${systems.length} system(s).`);
  req.completedAt = res.at;
  req.stage = undefined;
  req.slaDueAt = undefined;
  setStatus(state, req, "completed", {
    at: res.at,
    actor: ctx.actor,
    stage: "completed",
    note: `Recorded by ${ctx.actor.name}: balance updated, employee and manager notified.`,
    action: "HR recorded the leave",
  });
  return state;
}

/** A provisional approval that later needed HR (e.g. a system call failed): the HR decision is the review. */
function settleProvisional(req: HRRequest, ctx: EngineContext): void {
  if (req.provisional?.status !== "pending") return;
  const confirmed = req.status === "completed";
  req.provisional = { status: confirmed ? "confirmed" : "reversed", reviewedBy: ctx.actor.name, reviewedAt: ctx.now };
}

export interface ProvisionalReviewInput {
  requestId: string;
  decision: "confirm" | "reverse";
  comment: string;
}

/** HR reviews a provisional approval. Reversing gives the leave days back and tells the employee. */
export function reviewProvisional(prev: AppState, input: ProvisionalReviewInput, ctx: EngineContext): AppState {
  const state = clone(prev);
  const req = requireRequest(state, input.requestId);
  if (req.provisional?.status !== "pending") throw new Error(`${req.id} has no provisional approval waiting for review.`);
  if (req.status === "pending_approval") throw new Error(`${req.id} is waiting for an approval decision first.`);
  const comment = input.comment.trim();
  if (input.decision === "reverse" && !comment) throw new Error("Add a comment saying why it is reversed.");
  req.humanTouched = true;
  req.provisional = { status: input.decision === "confirm" ? "confirmed" : "reversed", reviewedBy: ctx.actor.name, reviewedAt: ctx.now, ...(comment ? { comment } : {}) };
  addTimeline(req, "hr_reviewed", ctx.now, `${input.decision === "confirm" ? "Confirmed" : "Reversed"} by ${ctx.actor.name}${comment ? `: "${comment}"` : "."}`);
  audit(state, {
    at: ctx.now,
    actor: ctx.actor,
    action: input.decision === "confirm" ? "HR confirmed provisional approval" : "HR reversed provisional approval",
    detail: comment ? `Comment: "${comment}"` : "No comment.",
    requestId: req.id,
    ruleId: req.exceptionRuleIds[0],
  });
  if (input.decision === "confirm") return state;
  req.slaDueAt = undefined;
  req.stage = undefined;

  if (req.payload.kind === "leave" && req.completedSteps.includes("deduct-balance")) {
    const bal = state.balances[req.employeeId];
    bal[req.payload.leaveType] += req.payload.days;
    audit(state, {
      at: ctx.now, actor: SYSTEM_ACTOR, action: "Leave balance restored",
      detail: `Gave back ${req.payload.days} ${req.payload.leaveType} day(s); ${bal[req.payload.leaveType]} now.`, requestId: req.id, system: "hris",
    });
  }
  if (req.completedSteps.includes("sync-attendance")) {
    logIntegration(state, {
      at: ctx.now, system: "payroll", operation: "reverseAttendance", requestId: req.id, employeeId: req.employeeId,
      status: "success", durationMs: 240, detail: "Removed the leave from payroll attendance.",
    });
  }
  req.outcome = "hr_reversed";
  req.completedAt = ctx.now;
  setStatus(state, req, "rejected", {
    at: ctx.now,
    actor: ctx.actor,
    stage: "reversed",
    note: req.completedSteps.includes("deduct-balance") ? "Provisional approval reversed; leave days restored." : "Provisional approval reversed.",
    action: "HR reversed provisional approval",
    comment,
  });
  notify(state, req, ctx.now, employeeLabel(state, req).email, "Leave approval reversed by HR");
  return state;
}

/** Mark a follow-up task (laptop return, courses, settlement) as done. */
export function completeTask(prev: AppState, taskId: string, ctx: EngineContext): AppState {
  const state = clone(prev);
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) throw new Error(`Unknown task: ${taskId}`);
  if (task.status === "done") return state;
  task.status = "done";
  task.doneAt = ctx.now;
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Task completed", detail: task.title, requestId: task.requestId });
  return state;
}

// ------------------------------------------------------------------ admin

const CONFIG_SECTIONS = ["leave", "documents", "ai", "learning", "sla", "precedent", "provisional"] as const;
type ConfigSection = (typeof CONFIG_SECTIONS)[number];

export type RuleConfigPatch = { [K in ConfigSection]?: Partial<RuleConfig[K]> };

const LIMITS: Record<string, [number, number]> = {
  "leave.autoApproveMaxDays": [0, 30],
  "leave.teamClashLimit": [0, 20],
  "leave.minNoticeDays": [0, 90],
  "ai.confidenceThreshold": [0, 1],
  "learning.overrideThreshold": [2, 20],
  "sla.normalHours": [1, 168],
  "sla.urgentHours": [1, 72],
  "precedent.minCases": [2, 50],
  "precedent.minApprovalRate": [0.5, 1],
  "precedent.daysTolerance": [0, 10],
};

/** Admin edits a rule setting. Every change is audited; rules are never changed without this call. */
export function updateRuleConfig(prev: AppState, patch: RuleConfigPatch, ctx: EngineContext, why = "", meta: { golden?: GoldenSummary; rollbackOf?: string } = {}): AppState {
  const state = clone(prev);
  for (const section of CONFIG_SECTIONS) {
    const changes = patch[section];
    if (!changes) continue;
    const target = state.config[section] as Record<string, number | boolean>;
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined || target[key] === value) continue;
      const path = `${section}.${key}`;
      if (typeof value === "number") {
        const [min, max] = LIMITS[path] ?? [-Infinity, Infinity];
        if (!Number.isFinite(value) || value < min || value > max) throw new Error(`${path} must be between ${min} and ${max}.`);
      }
      audit(state, {
        at: ctx.now,
        actor: ctx.actor,
        action: "Rule changed",
        detail: `${path}: ${target[key]} → ${value}${why ? ` (${why})` : ""}`,
      });
      target[key] = value;
    }
  }
  // Every change of the versioned rules becomes a new policy version (decisions record which one they used).
  recordVersionInto(state, ctx, why || "Settings change", meta);
  return state;
}

/** Admin turns a workflow step on or off. Locked (core) steps cannot be turned off. */
export function setStepEnabled(prev: AppState, workflowId: WorkflowId, stepId: string, enabled: boolean, ctx: EngineContext): AppState {
  const state = clone(prev);
  const step = getWorkflow(state, workflowId).steps.find((s) => s.id === stepId);
  if (!step) throw new Error(`Unknown step ${workflowId}/${stepId}`);
  if (step.locked && !enabled) throw new Error(`"${step.name}" is a core step and cannot be turned off.`);
  state.config.steps[workflowId] = { ...state.config.steps[workflowId], [stepId]: enabled };
  audit(state, {
    at: ctx.now,
    actor: ctx.actor,
    action: enabled ? "Step turned on" : "Step turned off",
    detail: `${getWorkflow(state, workflowId).name}: ${step.name}`,
    system: step.system,
  });
  return state;
}

/** Admin sets a workflow's risk tier. High means a person approves every request. */
export function setWorkflowRisk(prev: AppState, workflowId: WorkflowId, tier: RiskTier, ctx: EngineContext): AppState {
  const state = clone(prev);
  const wf = getWorkflow(state, workflowId);
  if (wf.risk === tier) return state;
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Risk tier changed", detail: `${wf.name}: ${wf.risk} → ${tier}` });
  wf.risk = tier;
  return state;
}

export interface TicketInput {
  employeeId: string;
  conversationId: string;
  summary: HandoffSummary;
  /** Metadata-only reason (never message text): it is written to the audit log. */
  reason: string;
  confidential: boolean;
  priority: Priority;
}

/** Help bot hand-over: a ticket that goes through the same routing, SLA and escalation as any exception. Mutates `state`. */
export function openTicketInto(state: AppState, input: TicketInput, ctx: EngineContext): HRRequest {
  const payload: QueryPayload = {
    kind: "query",
    text: "",
    classification: { workflow: "unknown", confidence: 0, matchedKeywords: [], explanation: "Handed over by the help bot." },
    conversationId: input.conversationId,
    confidential: input.confidential,
    handoff: input.summary,
  };
  const req = createRequest(state, "query", input.employeeId, payload, ctx);
  req.priority = input.priority;
  const at = addMs(ctx.now, RULES_CHECK_MS);
  const result: RuleResult = { ruleId: "bot.handoff", label: RULE_LABELS["bot.handoff"], outcome: "exception", message: input.reason };
  req.ruleCheck = {
    decision: "exception",
    results: [result],
    configSnapshot: { ...state.config.leave, autoIssue: state.config.documents.autoIssue },
    checkedAt: at,
  };
  addTimeline(req, "rules_checked", at, "Help bot handed the conversation to a person.");
  sendToHR(state, req, [result], at, AI_ACTOR);
  return req;
}
