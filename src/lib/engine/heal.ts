// Self-healing workflows. A health check finds stuck or broken person-steps and repairs them the way an HR ops
// person would — and explains each repair in one sentence (audit log + Office feed).
//   approver left / away  → reassign to the next available person up the approver chain
//   missing owner         → route from the start of the chain
//   step > 2× its SLA     → reroute to the next person (backup / manager's manager)
//   connector failed      → retry with backoff (15 min, then 30 min), then pause safely with a task for IT
// Never bypasses a red zone (termination, pay change, confidential case): those are not changed automatically;
// a person is told instead. Repairs never approve, reject or skip a decision.
import { addMs, dateOf, diffMs, humanDate } from "./dates";
import { SYSTEM_ACTOR, audit, clone, getEmployee, nextId } from "./internal";
import { notifyTask, pushNotification } from "./lifecycle";
import { slaHours } from "./risk";
import { APPROVER_ROLE_LABELS, approverChain, awaitingPerson, isUnavailable, nextAvailable, recordEscalation, routeToApprover } from "./routing";
import type { Actor, AppState, Approver, HRRequest, ISODateTime } from "./types";
import { decideException } from "./engine";
import { isAutomationOn, queueForPerson } from "@/lib/controls/switches";

const HOUR = 3600 * 1000;
export const HEAL_RULES = { slaMultiple: 2, retryBackoffMinutes: [15, 30], maxRetries: 3 } as const;

export type ProblemKind = "approver_left" | "approver_away" | "missing_owner" | "sla_2x" | "connector_failed";
export interface Problem {
  requestId: string;
  kind: ProblemKind;
  detail: string;
  redZone: boolean;
}

export const PROBLEM_LABELS: Record<ProblemKind, string> = {
  approver_left: "Approver has left",
  approver_away: "Approver is away",
  missing_owner: "No owner",
  sla_2x: `Stuck more than ${HEAL_RULES.slaMultiple}× its SLA`,
  connector_failed: "Connector failed",
};

/** Termination, pay change or a confidential case: always a person. */
export function isRedZone(r: HRRequest): boolean {
  if (r.payload.kind === "leaver") return r.payload.reason === "termination" || r.payload.reason === "disciplinary";
  if (r.payload.kind === "mover") return r.payload.newSalary !== undefined;
  if (r.payload.kind === "query") return !!r.payload.confidential;
  return false;
}

const role = (a: Approver) => `${a.name} (${APPROVER_ROLE_LABELS[a.role]})`;
const hoursSince = (from: ISODateTime | undefined, now: ISODateTime) => (from ? Math.round(diffMs(from, now) / HOUR) : 0);
const waitingSince = (r: HRRequest) => [...r.timeline].reverse().find((t) => t.stage !== "escalated")?.at ?? r.submittedAt;

export function retriesSoFar(state: AppState, requestId: string): ISODateTime[] {
  return state.audit.filter((a) => a.requestId === requestId && a.action === "Self-heal: retry").map((a) => a.at);
}

export function diagnose(state: AppState, now: ISODateTime): Problem[] {
  const today = dateOf(now);
  const out: Problem[] = [];
  for (const r of state.requests) {
    if (!awaitingPerson(r)) continue;
    const redZone = isRedZone(r);
    if (r.status === "pending_approval" && r.exceptionRuleIds.includes("connector.failed")) {
      const tries = retriesSoFar(state, r.id);
      if (tries.length >= HEAL_RULES.maxRetries) continue; // already paused for IT
      const wait = HEAL_RULES.retryBackoffMinutes[Math.max(0, tries.length - 1)]!; // 15 min after the 1st retry, 30 after the 2nd
      if (tries.length && diffMs(tries.at(-1)!, now) < wait * 60_000) continue; // backing off
      out.push({ requestId: r.id, kind: "connector_failed", detail: `a system call failed${tries.length ? ` (${tries.length} retr${tries.length === 1 ? "y" : "ies"} so far)` : ""}`, redZone });
      continue;
    }
    const a = r.assignee;
    const person = a ? getEmployee(state, a.id) : undefined;
    if (!a || !person) {
      out.push({ requestId: r.id, kind: "missing_owner", detail: "nobody owns the current step", redZone });
      continue;
    }
    if (person.status === "left") {
      out.push({ requestId: r.id, kind: "approver_left", detail: `approver ${person.name} left${person.lastDay ? ` on ${humanDate(person.lastDay)}` : ""}`, redZone });
      continue;
    }
    if (isUnavailable(state, a.id, today)) {
      out.push({ requestId: r.id, kind: "approver_away", detail: `approver ${person.name} is away today`, redZone });
      continue;
    }
    const sla = slaHours(state, r.priority);
    const stuck = hoursSince(waitingSince(r), now);
    // Already flagged overdue at the end of its chain: reported once, not on every check.
    if (stuck > HEAL_RULES.slaMultiple * sla && !r.slaBreachedAt) out.push({ requestId: r.id, kind: "sla_2x", detail: `waiting ${stuck} h, more than ${HEAL_RULES.slaMultiple}× its ${sla} h SLA`, redZone });
  }
  return out;
}

export interface HealResult {
  state: AppState;
  explanation: string;
  outcome: "reassigned" | "retried" | "paused" | "left_for_person" | "no_change";
}

/** Repair one problem. Re-diagnoses first, so a stale or repeated call changes nothing. */
export function heal(prev: AppState, requestId: string, kind: ProblemKind, now: ISODateTime, actor: Actor = SYSTEM_ACTOR, opts: { failureRate?: number } = {}): HealResult {
  const p = diagnose(prev, now).find((x) => x.requestId === requestId && x.kind === kind);
  if (!p) return { state: prev, explanation: `${requestId}: nothing to repair any more.`, outcome: "no_change" };
  const state = clone(prev);
  const r = state.requests.find((x) => x.id === requestId)!;
  const stuck = hoursSince(waitingSince(r), now);
  const head = stuck >= 1 ? `${r.id}: step stuck ${stuck} h` : `${r.id}: step blocked`;
  const log = (action: string, detail: string) => audit(state, { at: now, actor, action, detail, requestId: r.id });

  if (p.redZone) {
    const hr = state.companies.find((c) => c.id === getEmployee(state, r.employeeId)?.companyId)?.hrPartnerId;
    const explanation = `${head}: ${p.detail} → red zone (${r.type}), so nothing was changed automatically → HR and Admin asked to reassign it.`;
    if (hr) pushNotification(state, { at: now, to: hr, kind: "escalated", title: `${r.id} needs a person to reassign it`, body: `${PROBLEM_LABELS[p.kind]}. Red zone: agents don't change it.`, requestId: r.id });
    pushNotification(state, { at: now, to: "admin", kind: "escalated", title: `${r.id} needs a person to reassign it`, body: `${PROBLEM_LABELS[p.kind]}. Red zone: agents don't change it.`, requestId: r.id });
    log("Self-heal: left for a person (red zone)", explanation);
    return { state, explanation, outcome: "left_for_person" };
  }

  if (p.kind === "connector_failed") {
    const tries = retriesSoFar(state, r.id).length;
    log("Self-heal: retry", `${r.id}: retry ${tries + 1} of ${HEAL_RULES.maxRetries}`);
    let next: AppState;
    try {
      next = decideException(state, { requestId: r.id, decision: "approve", comment: `Automatic retry ${tries + 1} (self-healing)` }, { now, actor, ...(opts.failureRate !== undefined ? { failureRate: opts.failureRate } : {}) });
    } catch {
      next = state;
    }
    const after = next.requests.find((x) => x.id === r.id)!;
    if (after.status !== "pending_approval" || !after.exceptionRuleIds.includes("connector.failed")) {
      const explanation = `${r.id}: a system call had failed → retried (attempt ${tries + 1}) → it worked; the request continued.`;
      audit(next, { at: now, actor, action: "Self-healed", detail: explanation, requestId: r.id });
      return { state: next, explanation, outcome: "retried" };
    }
    if (tries + 1 >= HEAL_RULES.maxRetries) {
      next.tasks.push({ id: nextId(next, "TASK"), requestId: r.id, assignee: "it", title: `${r.id}: connector still failing after ${HEAL_RULES.maxRetries} retries — check the integration`, dueDate: dateOf(now), status: "open", createdAt: now });
      const explanation = `${r.id}: a system call failed ${HEAL_RULES.maxRetries + 1} times → paused safely (nothing half-done is undone or repeated) → task for IT.`;
      audit(next, { at: now, actor, action: "Self-heal: paused", detail: explanation, requestId: r.id });
      return { state: next, explanation, outcome: "paused" };
    }
    const explanation = `${r.id}: retry ${tries + 1} failed → next try in ${HEAL_RULES.retryBackoffMinutes[tries]} min.`;
    return { state: next, explanation, outcome: "retried" };
  }

  // Off switch: with self-healing reassign off, nothing moves on its own; a person is asked to reassign it.
  if (!isAutomationOn(state, "self_heal_reassign")) {
    const hr = state.companies.find((c) => c.id === getEmployee(state, r.employeeId)?.companyId)?.hrPartnerId;
    const explanation = `${head}: ${p.detail} → self-healing reassign is switched off → HR and Admin asked to reassign it.`;
    const body = `${PROBLEM_LABELS[p.kind]}. Self-healing reassign is switched off.`;
    if (hr) pushNotification(state, { at: now, to: hr, kind: "escalated", title: `${r.id} needs a person to reassign it`, body, requestId: r.id });
    pushNotification(state, { at: now, to: "admin", kind: "escalated", title: `${r.id} needs a person to reassign it`, body, requestId: r.id });
    queueForPerson(state, { key: `heal-${r.id}-${p.kind}`, title: `Reassign ${r.id}: ${p.detail}`, why: "Self-healing reassign is switched off.", queue: "hr", requestId: r.id, link: `/requests?id=${r.id}` }, now);
    log("Self-heal: switched off, left for a person", explanation);
    return { state, explanation, outcome: "left_for_person" };
  }

  // Reassign: next available person up the chain (from the start if there is no owner).
  const today = dateOf(now);
  const chain = approverChain(state, r);
  const from = r.assignee ?? null;
  const idx = from ? chain.findIndex((a) => a.id === from.id) : -1;
  const target = p.kind === "missing_owner" ? undefined : nextAvailable(state, chain, idx, today);
  if (p.kind === "missing_owner" || !target) {
    if (p.kind !== "missing_owner") {
      // Nobody further up: start again from the top of the chain (skips anyone away or gone).
      const before = r.assignee?.id;
      routeToApprover(state, r, now);
      if (r.assignee?.id === before) {
        const explanation = `${head}: ${p.detail} → nobody else available in the chain → left with ${from?.name ?? "nobody"}; HR notified.`;
        r.slaBreachedAt = now; // flagged overdue; not reported again
        pushNotification(state, { at: now, to: "admin", kind: "escalated", title: `${r.id} is stuck`, body: explanation, requestId: r.id });
        log("Self-heal: no one available", explanation);
        return { state, explanation, outcome: "no_change" };
      }
    } else routeToApprover(state, r, now);
    const explanation = `${head}: ${p.detail} → assigned to ${r.assignee ? role(r.assignee) : "HR"} → notified.`;
    log("Self-healed", explanation);
    return { state, explanation, outcome: "reassigned" };
  }
  r.assignee = target;
  r.slaDueAt = addMs(now, slaHours(state, r.priority) * HOUR);
  r.reminders = 0;
  const explanation = `${head}: ${p.detail} → reassigned to ${role(target)} → notified.`;
  recordEscalation(state, r, { at: now, from, to: target, reason: p.kind === "sla_2x" ? "sla_breach" : "approver_unavailable", note: explanation });
  notifyTask(state, r, now, "Reassigned by self-healing. ");
  if (r.employeeId) pushNotification(state, { at: now, to: r.employeeId, kind: "status", title: `${r.id} now waits for ${target.name}`, body: explanation, requestId: r.id });
  log("Self-healed", explanation);
  return { state, explanation, outcome: "reassigned" };
}
