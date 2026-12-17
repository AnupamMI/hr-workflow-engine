// Emergency calls. Employees can call their approver ("Call now"), approvers can call the employee, and an
// urgent step still waiting after 30 minutes gets an automatic call through a SIMULATED voice connector
// (Exotel/Twilio-style): first the owner, then the next person in the chain if the owner doesn't answer.
//
// Every number here is synthetic (+91-90000-0xxxx). Logs only ever hold the masked form (+91-9XXXX-X0012).
import { addMs, dateOf, nextWorkingDay } from "./dates";
import { SYSTEM_ACTOR, addTimeline, audit, clone, getEmployee, logIntegration, requireEmployee } from "./internal";
import { pushNotification } from "./lifecycle";
import { APPROVER_ROLE_LABELS, approverChain, awaitingPerson, isUnavailable } from "./routing";
import { slaHours } from "./risk";
import { availableBalances } from "./queries";
import type { AppState, CallRecord, EmergencyKind, EngineContext, HRRequest, ISODateTime, LeaveType } from "./types";

/** The company-wide HR emergency line (synthetic). */
export const HR_EMERGENCY_LINE = "+91-90000-99999";
export const AUTO_CALL_AFTER_MIN = 30;

/** Synthetic number for a person: e12 → +91-90000-00012. */
export function phoneFor(personId: string): string {
  const n = Number(personId.replace(/\D/g, "")) || 0;
  return `+91-90000-${String(n).padStart(5, "0")}`;
}

/** +91-90000-00012 → +91-9XXXX-X0012 (only the last 4 digits show). */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return `+91-9XXXX-X${digits.slice(-4)}`;
}

export interface CallTarget {
  id: string;
  name: string;
  role: string;
  phone: string;
  phoneMasked: string;
}

/** Who an employee should call in an emergency: their manager, or HR if the manager is away. */
export function callTarget(state: AppState, employeeId: string, now: ISODateTime): CallTarget {
  const me = requireEmployee(state, employeeId);
  const manager = me.managerId ? getEmployee(state, me.managerId) : undefined;
  if (manager && manager.status !== "left" && !isUnavailable(state, manager.id, dateOf(now))) {
    return { id: manager.id, name: manager.name, role: "Manager", phone: phoneFor(manager.id), phoneMasked: maskPhone(phoneFor(manager.id)) };
  }
  // Manager away: the HR person who would record the leave (HR partner, or their backup).
  const probe = { id: "probe", type: "leave", employeeId, status: "approved", stage: "record", escalations: [], priority: "urgent", payload: { kind: "leave" } } as unknown as HRRequest;
  const hr = approverChain(state, probe).find((a) => !isUnavailable(state, a.id, dateOf(now)));
  if (hr) return { id: hr.id, name: hr.name, role: APPROVER_ROLE_LABELS[hr.role], phone: phoneFor(hr.id), phoneMasked: maskPhone(phoneFor(hr.id)) };
  return { id: "hr-line", name: "HR emergency line", role: "HR", phone: HR_EMERGENCY_LINE, phoneMasked: maskPhone(HR_EMERGENCY_LINE) };
}

function recordCall(state: AppState, req: HRRequest | undefined, employeeId: string, call: CallRecord): void {
  if (req) {
    req.calls = [...(req.calls ?? []), call];
    addTimeline(req, "called", call.at, `${call.by} called ${call.to.name} (${call.phone}): ${OUTCOME[call.outcome]}.`);
  }
  const detail = `${call.by} → ${call.to.name} (${call.to.role}) on ${call.phone}: ${OUTCOME[call.outcome]}.`;
  audit(state, {
    at: call.at,
    actor: call.auto ? SYSTEM_ACTOR : { type: "employee", id: "caller", name: call.by },
    action: call.auto ? "Auto-call placed (simulated)" : "Call placed",
    detail,
    ...(req ? { requestId: req.id } : {}),
    system: "voice",
  });
  logIntegration(state, {
    at: call.at,
    system: "voice",
    operation: call.auto ? "autoCall" : "clickToCall",
    requestId: req?.id ?? "",
    employeeId,
    status: "success",
    durationMs: call.outcome === "connected" ? 42_000 : call.outcome === "no_answer" ? 30_000 : 0,
    detail,
  });
}

const OUTCOME: Record<CallRecord["outcome"], string> = {
  connected: "connected",
  no_answer: "no answer",
  simulated: "call opened on the caller's phone (simulated)",
};

/** Log a "Call now" / "Call employee" tap. The call itself happens on the person's phone via a tel: link. */
export function logCall(
  prev: AppState,
  input: { requestId?: string; employeeId: string; toId: string; toName: string; toRole: string; phone: string },
  ctx: EngineContext,
): AppState {
  const state = clone(prev);
  const req = input.requestId ? state.requests.find((r) => r.id === input.requestId) : undefined;
  recordCall(state, req, input.employeeId, {
    at: ctx.now,
    by: ctx.actor.name,
    to: { id: input.toId, name: input.toName, role: input.toRole },
    phone: maskPhone(input.phone),
    outcome: "simulated",
    auto: false,
  });
  return state;
}

/**
 * Urgent steps still waiting 30 minutes after they started get an automatic call: the owner first; if the
 * owner doesn't answer, the next person in the chain. Once per step. In this demo the simulated connector
 * never gets an answer from the owner (so the chain is visible) and the next person always picks up.
 */
export function autoCallUrgentInPlace(state: AppState, now: ISODateTime): number {
  let placed = 0;
  for (const req of state.requests) {
    if (req.priority !== "urgent" || !awaitingPerson(req) || !req.assignee || !req.slaDueAt) continue;
    const started = addMs(req.slaDueAt, -slaHours(state, "urgent") * 3_600_000);
    const callAt = addMs(started, AUTO_CALL_AFTER_MIN * 60_000);
    if (callAt > now) continue;
    const stepKey = `${req.stage ?? "approval"}:${req.slaDueAt}`;
    if (req.calls?.some((c) => c.auto && c.stepKey === stepKey)) continue;

    const owner = req.assignee;
    const base = { by: "System (auto-call)", auto: true, stepKey };
    recordCall(state, req, req.employeeId, { ...base, at: callAt, to: { id: owner.id, name: owner.name, role: APPROVER_ROLE_LABELS[owner.role] }, phone: maskPhone(phoneFor(owner.id)), outcome: "no_answer" });
    pushNotification(state, { at: callAt, to: owner.id, kind: "overdue", title: `Missed call: urgent ${req.id}`, body: "An urgent step is waiting for you. Please act on it now.", requestId: req.id });
    placed++;

    const chain = approverChain(state, req);
    const next = chain[chain.findIndex((a) => a.id === owner.id) + 1];
    const at2 = addMs(callAt, 60_000);
    if (next) {
      recordCall(state, req, req.employeeId, { ...base, at: at2, to: { id: next.id, name: next.name, role: APPROVER_ROLE_LABELS[next.role] }, phone: maskPhone(phoneFor(next.id)), outcome: "connected" });
      pushNotification(state, { at: at2, to: next.id, kind: "escalated", title: `Urgent call: ${req.id}`, body: `${owner.name} didn't answer. Please make sure this urgent request is handled.`, requestId: req.id });
    } else {
      recordCall(state, req, req.employeeId, { ...base, at: at2, to: { id: "hr-line", name: "HR emergency line", role: "HR" }, phone: maskPhone(HR_EMERGENCY_LINE), outcome: "connected" });
    }
    placed++;
  }
  return placed;
}

// ------------------------------------------------------------ emergencies from the help bot

const EMERGENCY_WORDS: Array<{ re: RegExp; kind: EmergencyKind }> = [
  { re: /\b(accident|accidnet|crash|ghayal|chot lag)/i, kind: "accident" },
  { re: /\b(hospital|aspatal|hospitali[sz]ed|admitted|icu|ambulance|medical emergency|bimar|tabiyat)/i, kind: "medical" },
  { re: /\b(emergency|emergancy|urgent|turant|jaldi|family emergency|ghar pe emergency)/i, kind: "family" },
];

/** "emergency hai", "hospital mein hoon", "accident ho gaya" … → the kind of emergency, or undefined. */
export function detectEmergency(text: string): EmergencyKind | undefined {
  return EMERGENCY_WORDS.find((w) => w.re.test(text))?.kind;
}

/** A one-day emergency leave starting today (or the next working day), using a type with balance left. */
export function emergencyLeaveInput(state: AppState, employeeId: string, kind: EmergencyKind, now: ISODateTime) {
  const day = nextWorkingDay(dateOf(now), state.holidays);
  const left = availableBalances(state, employeeId);
  const order: LeaveType[] = kind === "family" ? ["casual", "annual", "sick"] : ["sick", "casual", "annual"];
  const leaveType = order.find((t) => left[t] >= 1) ?? order[0]!;
  const reason = { medical: "Medical emergency", family: "Family emergency", accident: "Accident" }[kind];
  return { employeeId, leaveType, startDate: day, endDate: day, reason, emergency: true as const, emergencyKind: kind };
}
