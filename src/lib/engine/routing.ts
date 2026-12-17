// Who acts on a case when the rules can't: approver chain, delegation while HR is away, and SLA escalation.
//   HR partner for the company → their backup (if they are on leave) → employee's manager → manager's manager.
// People who are on leave (marked away, or on approved leave today) are skipped.
import { addMs, dateOf, rangesOverlap } from "./dates";
import { SYSTEM_ACTOR, addTimeline, audit, clone, getEmployee, requireEmployee } from "./internal";
import { slaHours } from "./risk";
import type { AppState, Approver, ApproverRole, EngineContext, Escalation, HRRequest, ISODate, ISODateTime, LeavePayload } from "./types";

const HOUR = 3600 * 1000;

export const APPROVER_ROLE_LABELS: Record<ApproverRole, string> = {
  hr_partner: "HR partner",
  backup: "HR backup",
  hr_lead: "HR lead",
  manager: "manager",
  senior_manager: "manager's manager",
};

const APPROVED = new Set(["auto_approved", "hr_approved", "precedent_approved", "provisional_approved"]);

/** On approved leave today, marked away in HR, or no longer with the company. */
export function isUnavailable(state: AppState, personId: string, today: ISODate): boolean {
  const e = getEmployee(state, personId);
  if (!e || e.status === "left") return true;
  if (state.hrAvailability[personId]?.onLeave) return true;
  return state.requests.some(
    (r) =>
      r.employeeId === personId &&
      r.type === "leave" &&
      r.status === "completed" &&
      APPROVED.has(r.outcome ?? "") &&
      rangesOverlap(today, today, (r.payload as LeavePayload).startDate, (r.payload as LeavePayload).endDate),
  );
}

/** A case waiting on a person: an open exception, or a provisional approval not yet reviewed. */
export function awaitingPerson(r: HRRequest): boolean {
  return r.status === "pending_hr" || r.provisional?.status === "pending";
}

export function approverChain(state: AppState, req: HRRequest): Approver[] {
  const subject = getEmployee(state, req.employeeId);
  const companyId = subject?.companyId ?? (req.payload.kind === "joiner" ? req.payload.companyId : undefined);
  const managerId = subject ? subject.managerId : req.payload.kind === "joiner" ? req.payload.managerId : null;
  const partnerId = state.companies.find((c) => c.id === companyId)?.hrPartnerId;
  const partnerAway = partnerId ? state.hrAvailability[partnerId] : undefined;

  // Confidential help-bot cases (harassment, health, legal, manager conflict) stay inside HR:
  // HR partner → backup → the partner's own HR lead. Never the employee's manager, who may be involved.
  const confidential = req.payload.kind === "query" && req.payload.confidential;
  const hrLead = partnerId ? hrLeadFor(state, partnerId) : undefined;
  const candidates: Array<[string | null | undefined, ApproverRole]> = confidential
    ? [
        [partnerId, "hr_partner"],
        [partnerAway?.onLeave ? partnerAway.backupId : null, "backup"],
        [hrLead, "hr_lead"],
      ]
    : [
        [partnerId, "hr_partner"],
        [partnerAway?.onLeave ? partnerAway.backupId : null, "backup"],
        [managerId, "manager"],
        [managerId ? getEmployee(state, managerId)?.managerId : null, "senior_manager"],
      ];
  const seen = new Set<string>([req.employeeId]); // nobody approves their own case
  const chain: Approver[] = [];
  for (const [id, role] of candidates) {
    const e = id ? getEmployee(state, id) : undefined;
    if (!e || seen.has(e.id)) continue;
    seen.add(e.id);
    chain.push({ id: e.id, name: e.name, role });
  }
  return chain;
}

function nextAvailable(state: AppState, chain: Approver[], afterIndex: number, today: ISODate): Approver | undefined {
  return chain.slice(afterIndex + 1).find((a) => !isUnavailable(state, a.id, today));
}

/** The HR partner's own manager if they are in HR, otherwise the most senior HR person (whose manager is not HR). */
function hrLeadFor(state: AppState, partnerId: string): string | undefined {
  const lead = getEmployee(state, partnerId)?.managerId;
  if (lead && getEmployee(state, lead)?.isHR) return lead;
  return state.employees.find((e) => e.isHR && e.id !== partnerId && !getEmployee(state, e.managerId ?? "")?.isHR)?.id;
}

/** Last resort when the whole chain is away: any available HR person. */
function fallbackHR(state: AppState, req: HRRequest, today: ISODate): Approver | undefined {
  // (also the only fallback for confidential cases: it never picks a non-HR manager)
  const e = state.employees.find((x) => x.isHR && x.id !== req.employeeId && !isUnavailable(state, x.id, today));
  return e ? { id: e.id, name: e.name, role: "hr_partner" } : undefined;
}

function recordEscalation(state: AppState, req: HRRequest, esc: Escalation): void {
  req.escalations.push(esc);
  addTimeline(req, "escalated", esc.at, esc.note);
  audit(state, {
    at: esc.at,
    actor: SYSTEM_ACTOR,
    action: esc.reason === "sla_breach" ? "Escalated: SLA missed" : "Re-routed: approver unavailable",
    detail: esc.note,
    requestId: req.id,
  });
}

const who = (a: Approver) => `${a.name} (${APPROVER_ROLE_LABELS[a.role]})`;

/** Give a case its first approver and start the SLA clock. Skips anyone who is away. */
export function routeToApprover(state: AppState, req: HRRequest, at: ISODateTime, hours = slaHours(state, req.priority)): void {
  const today = dateOf(at);
  const chain = approverChain(state, req);
  const target = nextAvailable(state, chain, -1, today) ?? fallbackHR(state, req, today) ?? chain[0];
  if (!target) return;
  req.assignee = target;
  req.slaDueAt = addMs(at, hours * HOUR);
  req.slaBreachedAt = undefined;
  const skipped = chain.slice(0, Math.max(0, chain.findIndex((a) => a.id === target.id))).filter((a) => isUnavailable(state, a.id, today));
  if (skipped.length) {
    recordEscalation(state, req, {
      at,
      from: skipped[0],
      to: target,
      reason: "approver_unavailable",
      note: `${skipped.map((a) => a.name).join(", ")} ${skipped.length === 1 ? "is" : "are"} away, so this went to ${who(target)}.`,
    });
  }
}

/** Move a case one step up the chain. Returns false if there is nobody further up. */
function escalateOne(state: AppState, req: HRRequest, at: ISODateTime, reason: Escalation["reason"]): boolean {
  const today = dateOf(at);
  const chain = approverChain(state, req);
  const idx = chain.findIndex((a) => a.id === req.assignee?.id);
  const next = nextAvailable(state, chain, idx, today);
  if (!next) {
    if (reason === "sla_breach") {
      req.slaBreachedAt = at;
      req.slaDueAt = undefined;
      audit(state, {
        at,
        actor: SYSTEM_ACTOR,
        action: "SLA missed — no one further to escalate to",
        detail: `${req.assignee ? who(req.assignee) : "Nobody"} still has it; flagged as overdue.`,
        requestId: req.id,
      });
    }
    return false;
  }
  const from = req.assignee ?? null;
  req.assignee = next;
  req.slaDueAt = addMs(at, slaHours(state, req.priority) * HOUR);
  recordEscalation(state, req, {
    at,
    from,
    to: next,
    reason,
    note:
      reason === "sla_breach"
        ? `${from ? from.name : "The approver"} did not act within ${slaHours(state, req.priority)} h, so it moved to ${who(next)}.`
        : `${from ? from.name : "The approver"} is away, so it moved to ${who(next)}.`,
  });
  return true;
}

/** Escalate every case whose SLA ran out by `now` (several steps if it is very overdue). Mutates `state`. */
export function escalateOverdueInPlace(state: AppState, now: ISODateTime): number {
  let count = 0;
  for (const req of state.requests) {
    while (awaitingPerson(req) && req.slaDueAt && req.slaDueAt <= now) {
      if (!escalateOne(state, req, req.slaDueAt, "sla_breach")) break;
      count++;
    }
  }
  return count;
}

export function escalateOverdue(prev: AppState, ctx: EngineContext): { state: AppState; escalated: number } {
  const state = clone(prev);
  return { state, escalated: escalateOverdueInPlace(state, ctx.now) };
}

/** "Simulate time passing": move the demo clock forward and escalate whatever is now overdue. */
export function advanceClock(prev: AppState, hours: number, ctx: EngineContext): { state: AppState; escalated: number; now: ISODateTime } {
  if (!(hours > 0)) throw new Error("Hours must be positive.");
  const state = clone(prev);
  state.clockOffsetMs += hours * HOUR;
  const now = addMs(ctx.now, hours * HOUR);
  audit(state, { at: now, actor: ctx.actor, action: "Demo clock moved forward", detail: `+${hours} h (simulated time passing).` });
  return { state, escalated: escalateOverdueInPlace(state, now), now };
}

/** The demo's current time: real time plus however far the clock has been moved forward. */
export function demoNow(state: AppState, realNow: ISODateTime): ISODateTime {
  return addMs(realNow, state.clockOffsetMs);
}

export interface AvailabilityInput {
  hrId: string;
  onLeave: boolean;
  backupId?: string | null;
}

/** HR marks themselves away (with a backup) or back. Their open cases move on straight away. */
export function setHRAvailability(prev: AppState, input: AvailabilityInput, ctx: EngineContext): { state: AppState; rerouted: number } {
  const state = clone(prev);
  const hr = requireEmployee(state, input.hrId);
  if (!hr.isHR) throw new Error(`${hr.name} is not in HR.`);
  const backupId = input.onLeave ? (input.backupId ?? null) : (state.hrAvailability[hr.id]?.backupId ?? null);
  if (input.onLeave && backupId) {
    const backup = requireEmployee(state, backupId);
    if (backup.id === hr.id) throw new Error("Pick someone else as your backup.");
    if (backup.status === "left") throw new Error(`${backup.name} has left.`);
  }
  state.hrAvailability[hr.id] = { onLeave: input.onLeave, backupId, ...(input.onLeave ? { since: ctx.now } : {}) };
  const backupName = backupId ? getEmployee(state, backupId)?.name : undefined;
  audit(state, {
    at: ctx.now,
    actor: ctx.actor,
    action: input.onLeave ? "HR marked away" : "HR back",
    detail: input.onLeave
      ? `${hr.name} is away${backupName ? `; backup: ${backupName}` : " with no backup — cases go to managers"}.`
      : `${hr.name} is back and receives new cases again.`,
  });

  let rerouted = 0;
  if (input.onLeave) {
    for (const req of state.requests) {
      if (awaitingPerson(req) && req.assignee?.id === hr.id && escalateOne(state, req, ctx.now, "approver_unavailable")) rerouted++;
    }
  }
  return { state, rerouted };
}

/** Open cases assigned to this person (exceptions and provisional reviews). */
export function queueFor(state: AppState, approverId: string): HRRequest[] {
  return state.requests
    .filter((r) => awaitingPerson(r) && r.assignee?.id === approverId)
    .sort((a, b) => (a.slaDueAt ?? "~").localeCompare(b.slaDueAt ?? "~"));
}
