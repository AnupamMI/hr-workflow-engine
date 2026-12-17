// The steps of a request, each with an OWNER and a DUE DATE, for the status timeline and the
// "Next task: <owner>, due <date>" banner. Derived from the request, so it can never disagree with it.
//
// Leave:   1 Submitted (employee) → 2 Rules check (system) → 3 Manager approval (manager, unless the rules
//          decide) → 4 HR records it: update balance + notify (HR) → Completed
// Others:  1 Submitted → 2 Rules check → 3 Approval (HR, only if a rule flags it) → 4 System actions → Completed
import { addMs, dateOf, diffMs } from "./dates";
import { getEmployee } from "./internal";
import { APPROVER_ROLE_LABELS, approverChain } from "./routing";
import { slaHours } from "./risk";
import type { AppState, HRRequest, ISODateTime } from "./types";

export type StepKey = "submitted" | "rules" | "approval" | "record" | "actions";
export type StepState = "done" | "current" | "upcoming" | "skipped";

export interface StepView {
  key: StepKey;
  name: string;
  /** Who owns the step (a name, "System", or the expected owner for upcoming steps). */
  owner: string;
  ownerRole: string;
  state: StepState;
  /** When it must be done (current steps; upcoming steps show the SLA instead). */
  dueAt?: ISODateTime;
  /** Expected time allowed, for upcoming person-steps. */
  slaHours?: number;
  doneAt?: ISODateTime;
  /** What happened, or why it was skipped. */
  note?: string;
  overdue?: boolean;
}

export interface NextTask {
  step: string;
  owner: string;
  ownerId: string;
  ownerRole: string;
  dueAt?: ISODateTime;
  overdue: boolean;
}

const HOUR = 3_600_000;

function expectedOwner(state: AppState, req: HRRequest, stage: "approval" | "record"): { name: string; role: string } {
  const chain = approverChain(state, { ...req, stage, status: stage === "record" ? "approved" : "pending_approval" });
  const first = chain[0];
  return first ? { name: first.name, role: APPROVER_ROLE_LABELS[first.role] } : { name: "HR", role: "HR" };
}

/** "manager" or "HR", from the activity-log entry of the decision. */
function decidedByRole(state: AppState, req: HRRequest): string {
  const entry = state.audit.find((a) => a.requestId === req.id && a.fromStatus === "pending_approval" && (a.toStatus === "approved" || a.toStatus === "rejected"));
  if (!entry) return "approver";
  if (entry.actor.type === "hr") return "HR";
  return getEmployee(state, req.employeeId)?.managerId === entry.actor.id ? "manager" : "senior manager";
}

export function requestSteps(state: AppState, req: HRRequest, now?: ISODateTime): StepView[] {
  const employee = getEmployee(state, req.employeeId);
  const steps: StepView[] = [];
  const isOverdue = (due?: string) => !!(now && due && diffMs(now, due) < 0) || !!req.slaBreachedAt;

  steps.push({
    key: "submitted",
    name: "Submitted",
    owner: req.submittedBy === req.employeeId ? (employee?.name ?? "Employee") : (getEmployee(state, req.submittedBy)?.name ?? "HR"),
    ownerRole: req.submittedBy === req.employeeId ? "employee" : "HR",
    state: "done",
    doneAt: req.submittedAt,
  });

  const check = req.ruleCheck;
  const failed = check?.results.filter((r) => r.outcome !== "pass") ?? [];
  steps.push({
    key: "rules",
    name: "Auto check",
    owner: "System",
    ownerRole: "automatic",
    state: check ? "done" : "current",
    ...(check ? { doneAt: check.checkedAt } : {}),
    note: !check
      ? "Checking…"
      : check.decision === "approve"
        ? `All ${check.results.length} rules passed.`
        : check.decision === "reject"
          ? `Rejected: ${failed.filter((r) => r.outcome === "reject").map((r) => r.label).join(", ")}.`
          : `Needs a person: ${failed.map((r) => r.label).join(", ")}.`,
  });

  const isLeave = req.type === "leave";
  const decidedByRules = check?.decision === "approve" || req.precedent || (req.provisional && !req.hrDecision);
  const rejectedByRules = req.outcome === "auto_rejected";

  // Step 3: approval
  const approvalName = isLeave ? "Manager approval" : "Approval";
  if (req.hrDecision) {
    steps.push({
      key: "approval",
      name: approvalName,
      owner: req.hrDecision.by,
      ownerRole: decidedByRole(state, req),
      state: "done",
      doneAt: req.hrDecision.at,
      note: `${req.hrDecision.decision === "approve" ? "Approved" : "Rejected"}${req.hrDecision.comment ? `: "${req.hrDecision.comment}"` : "."}`,
    });
  } else if (req.status === "pending_approval" && req.assignee) {
    steps.push({
      key: "approval",
      name: approvalName,
      owner: req.assignee.name,
      ownerRole: APPROVER_ROLE_LABELS[req.assignee.role],
      state: "current",
      ...(req.slaDueAt ? { dueAt: req.slaDueAt } : {}),
      overdue: isOverdue(req.slaDueAt),
    });
  } else if (rejectedByRules || decidedByRules) {
    const who = expectedOwner(state, req, "approval");
    steps.push({
      key: "approval",
      name: approvalName,
      owner: who.name,
      ownerRole: who.role,
      state: "skipped",
      note: rejectedByRules
        ? "Not needed: the rules rejected it."
        : req.precedent
          ? "Not needed: approved by precedent."
          : req.provisional
            ? "Not needed yet: approved provisionally (urgent)."
            : "Not needed: the rules approved it.",
    });
  } else {
    const who = expectedOwner(state, req, "approval");
    steps.push({ key: "approval", name: approvalName, owner: who.name, ownerRole: who.role, state: "upcoming", slaHours: slaHours(state, req.priority), note: isLeave ? "Only if a rule flags it." : "Only if a rule flags it." });
  }

  // Step 4: record (leave) or system actions (others)
  if (isLeave) {
    const name = "HR records it (update balance + notify)";
    if (req.record) {
      steps.push({ key: "record", name, owner: req.record.by, ownerRole: "HR", state: "done", doneAt: req.record.at });
    } else if (req.status === "approved" && req.stage === "record" && req.assignee) {
      steps.push({
        key: "record",
        name,
        owner: req.assignee.name,
        ownerRole: APPROVER_ROLE_LABELS[req.assignee.role],
        state: "current",
        ...(req.slaDueAt ? { dueAt: req.slaDueAt } : {}),
        overdue: isOverdue(req.slaDueAt),
        ...(req.provisional?.status === "pending" ? { note: "Also review the provisional approval." } : {}),
      });
    } else if (req.status === "rejected") {
      const who = expectedOwner(state, req, "record");
      steps.push({ key: "record", name, owner: who.name, ownerRole: who.role, state: "skipped", note: "Not needed: rejected." });
    } else {
      const who = expectedOwner(state, req, "record");
      steps.push({ key: "record", name, owner: who.name, ownerRole: who.role, state: "upcoming", slaHours: slaHours(state, "normal") });
    }
  } else {
    const name = "System actions";
    steps.push({
      key: "actions",
      name,
      owner: "System",
      ownerRole: "automatic",
      state: req.status === "completed" ? "done" : req.status === "rejected" ? "skipped" : "upcoming",
      ...(req.status === "completed" && req.completedAt ? { doneAt: req.completedAt } : {}),
      ...(req.status === "rejected" ? { note: "Not needed: rejected." } : {}),
    });
  }
  return steps;
}

/** The step waiting on a person right now: "Next task: <owner>, due <date>". */
export function nextTask(state: AppState, req: HRRequest, now?: ISODateTime): NextTask | undefined {
  const cur = requestSteps(state, req, now).find((s) => s.state === "current" && s.key !== "rules");
  if (!cur || !req.assignee) return undefined;
  return {
    step: cur.name,
    owner: cur.owner,
    ownerId: req.assignee.id,
    ownerRole: cur.ownerRole,
    ...(cur.dueAt ? { dueAt: cur.dueAt } : {}),
    overdue: !!cur.overdue,
  };
}

/** Due date an upcoming step would get if it started at `at`. */
export function dueFrom(state: AppState, at: ISODateTime, hours = slaHours(state, "normal")): ISODateTime {
  return addMs(at, hours * HOUR);
}

export type QueueGroupKey = "overdue" | "today" | "later";

export interface QueueGroup {
  key: QueueGroupKey;
  label: string;
  requests: HRRequest[];
}

const GROUP_LABELS: Record<QueueGroupKey, string> = { overdue: "Overdue", today: "Due today", later: "Later" };

/**
 * Split a queue by when the current step is due: Overdue (past due), Due today (India calendar day), Later.
 * Within each group urgent requests come first, then the earliest due. Empty groups are left out.
 */
export function groupQueue(state: AppState, requests: HRRequest[], now: ISODateTime): QueueGroup[] {
  const today = dateOf(now);
  const due = (r: HRRequest) => nextTask(state, r, now)?.dueAt ?? r.slaDueAt;
  const groups: Record<QueueGroupKey, HRRequest[]> = { overdue: [], today: [], later: [] };
  for (const r of requests) {
    const d = due(r);
    // Overdue first: an escalated step can be overdue with no due date of its own left.
    const overdue = !!nextTask(state, r, now)?.overdue || (!!d && d <= now);
    const key: QueueGroupKey = overdue ? "overdue" : d && dateOf(d) === today ? "today" : "later";
    groups[key].push(r);
  }
  const order = (a: HRRequest, b: HRRequest) =>
    Number(b.priority === "urgent") - Number(a.priority === "urgent") || (due(a) ?? "~").localeCompare(due(b) ?? "~");
  return (Object.keys(groups) as QueueGroupKey[])
    .filter((k) => groups[k].length)
    .map((k) => ({ key: k, label: GROUP_LABELS[k], requests: groups[k].sort(order) }));
}
