// The official request lifecycle and its side effects.
//
//   Submitted → Pending Approval → Approved / Rejected → Completed
//
// Every status change goes through setStatus(): it adds a timeline entry, an activity-log entry (who, action,
// from → to, time, comment) and an in-app notification for the requester. Task assignment and overdue reminders
// notify the owner of the step.
import { humanDate } from "./dates";
import { audit, nextId } from "./internal";
import type { Actor, AppNotification, AppState, HRRequest, ISODateTime, RequestStatus, StepStage, TimelineStage } from "./types";

export const STATUS_NAMES: Record<RequestStatus, string> = {
  submitted: "Submitted",
  pending_approval: "Pending Approval",
  approved: "Approved",
  rejected: "Rejected",
  completed: "Completed",
};

/** Allowed moves. Anything else is a bug. */
const NEXT: Record<RequestStatus, RequestStatus[]> = {
  submitted: ["pending_approval", "approved", "rejected"],
  pending_approval: ["approved", "rejected", "pending_approval"],
  approved: ["completed", "rejected", "pending_approval"],
  rejected: [],
  completed: ["rejected"], // only a reversed provisional approval
};

export function canMove(from: RequestStatus, to: RequestStatus): boolean {
  return NEXT[from].includes(to);
}

export const STAGE_TASK: Record<StepStage, string> = {
  approval: "Approve or reject",
  record: "Record the leave (update balance + notify)",
};

export function pushNotification(state: AppState, n: Omit<AppNotification, "id" | "read">): void {
  state.notifications.push({ id: nextId(state, "NTF"), read: false, ...n });
}

interface StatusChange {
  at: ISODateTime;
  actor: Actor;
  stage: TimelineStage;
  note: string;
  /** Activity-log action; defaults to "Status changed". */
  action?: string;
  comment?: string;
}

/** Move a request to a new status, with timeline, activity log and a notification to the requester. */
export function setStatus(state: AppState, req: HRRequest, to: RequestStatus, c: StatusChange): void {
  const from = req.status;
  if (from !== to && !canMove(from, to)) throw new Error(`${req.id} cannot move from ${STATUS_NAMES[from]} to ${STATUS_NAMES[to]}.`);
  req.status = to;
  req.timeline.push({ stage: c.stage, at: c.at, note: c.note, status: to });
  audit(state, {
    at: c.at,
    actor: c.actor,
    action: c.action ?? `Status: ${STATUS_NAMES[to]}`,
    detail: c.note,
    requestId: req.id,
    fromStatus: from,
    toStatus: to,
    ...(c.comment ? { comment: c.comment } : {}),
  });
  if (req.employeeId !== c.actor.id) {
    pushNotification(state, {
      at: c.at,
      to: req.employeeId,
      kind: "status",
      title: `${req.id}: ${STATUS_NAMES[from]} → ${STATUS_NAMES[to]}`,
      body: c.comment ? `${c.note} Comment: "${c.comment}"` : c.note,
      requestId: req.id,
    });
  }
}

/** The owner of the current step gets a task notification. */
export function notifyTask(state: AppState, req: HRRequest, at: ISODateTime, why = ""): void {
  if (!req.assignee || !req.stage) return;
  pushNotification(state, {
    at,
    to: req.assignee.id,
    kind: "task",
    title: `New task: ${STAGE_TASK[req.stage].toLowerCase()} · ${req.id}`,
    body: `${why}${req.slaDueAt ? `Due ${humanDate(req.slaDueAt.slice(0, 10))}, ${dueTime(req.slaDueAt)}.` : ""}`.trim(),
    requestId: req.id,
  });
}

/** "4:30 pm" in India time. */
export function dueTime(ts: ISODateTime): string {
  return new Date(ts).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
}

/** Unread notifications for one person (employee id, or "admin"), newest first. */
export function notificationsFor(state: AppState, to: string): AppNotification[] {
  return state.notifications.filter((n) => n.to === to).sort((a, b) => b.at.localeCompare(a.at));
}

export function markNotificationsRead(prev: AppState, to: string, ids?: string[]): AppState {
  const state = structuredClone(prev);
  for (const n of state.notifications) if (n.to === to && (!ids || ids.includes(n.id))) n.read = true;
  return state;
}
