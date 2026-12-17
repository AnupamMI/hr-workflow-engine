// Exception ledger: a named person may skip one "needs a person" rule for a limited time, with a reason and an
// approver. Exceptions never override a hard reject (balance, overlap, invalid dates). They expire by date.
import { audit, getEmployee, nextId, RULE_LABELS } from "@/lib/engine/internal";
import { addDays, dateOf, diffDays } from "@/lib/engine/dates";
import type { AppState, EngineContext, ISODate, RuleId, RuleResult } from "@/lib/engine/types";
import type { PolicyException } from "./types";

/** Rules a person may be excused from (all of them only send a case to a person; none is a hard reject). */
export const EXCEPTABLE_RULES: RuleId[] = ["leave.maxDays", "leave.teamClash", "leave.notice", "leave.saleMode"];
export const EXCEPTION_MAX_DAYS = 90;
export const SUGGEST_AFTER = 3;
export const SUGGEST_WINDOW_DAYS = 90;

export type ExceptionStatus = "active" | "expired" | "revoked" | "scheduled";

export function exceptionStatus(e: PolicyException, today: ISODate): ExceptionStatus {
  if (e.revokedAt) return "revoked";
  if (today > e.until) return "expired";
  if (today < e.from) return "scheduled";
  return "active";
}

export function activeException(state: AppState, employeeId: string, ruleId: RuleId, today: ISODate): PolicyException | undefined {
  return state.policyBook?.exceptions.find((e) => e.employeeId === employeeId && e.ruleId === ruleId && exceptionStatus(e, today) === "active");
}

/** Used by the rules engine: an active exception turns that rule's "needs a person" into a pass, and says so. */
export function applyExceptions(state: AppState, employeeId: string, results: RuleResult[], today: ISODate): RuleResult[] {
  if (!state.policyBook?.exceptions.length) return results;
  return results.map((r) => {
    if (r.outcome !== "exception" || !EXCEPTABLE_RULES.includes(r.ruleId)) return r;
    const ex = activeException(state, employeeId, r.ruleId, today);
    if (!ex) return r;
    return { ...r, outcome: "pass", message: `${r.message} Exception ${ex.id} applies (approved by ${ex.approvedBy.name}, until ${ex.until}).`, exceptionId: ex.id };
  });
}

export interface GrantInput {
  employeeId: string;
  ruleId: RuleId;
  reason: string;
  days: number;
  from?: ISODate;
}

export function grantException(prev: AppState, input: GrantInput, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "hr" && ctx.actor.type !== "admin") throw new Error("Only HR or Admin can grant an exception.");
  if (!EXCEPTABLE_RULES.includes(input.ruleId)) throw new Error(`"${RULE_LABELS[input.ruleId] ?? input.ruleId}" can't be excused: it is a hard rule.`);
  const emp = getEmployee(prev, input.employeeId);
  if (!emp || emp.status === "left") throw new Error("Choose a current employee.");
  if (!Number.isInteger(input.days) || input.days < 1 || input.days > EXCEPTION_MAX_DAYS) throw new Error(`An exception lasts 1–${EXCEPTION_MAX_DAYS} days.`);
  const reason = input.reason.trim();
  if (reason.length < 10) throw new Error("Give a reason (at least 10 characters).");
  if (ctx.actor.id === input.employeeId) throw new Error("You can't grant yourself an exception.");
  const today = dateOf(ctx.now);
  if (activeException(prev, input.employeeId, input.ruleId, today)) throw new Error(`${emp.name} already has an active exception for this rule.`);
  const state = structuredClone(prev);
  const from = input.from ?? today;
  const ex: PolicyException = { id: nextId(state, "EXC"), employeeId: emp.id, ruleId: input.ruleId, reason, from, until: addDays(from, input.days - 1), approvedBy: { id: ctx.actor.id, name: ctx.actor.name }, at: ctx.now };
  state.policyBook.exceptions.push(ex);
  // Metadata only: the reason stays in the ledger, not the audit log.
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Exception granted", detail: `${ex.id}: ${emp.name} · ${RULE_LABELS[ex.ruleId]} · ${ex.from} → ${ex.until}` });
  return state;
}

export function revokeException(prev: AppState, id: string, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "hr" && ctx.actor.type !== "admin") throw new Error("Only HR or Admin can revoke an exception.");
  const i = prev.policyBook.exceptions.findIndex((e) => e.id === id);
  if (i < 0) throw new Error(`Unknown exception ${id}`);
  if (prev.policyBook.exceptions[i]!.revokedAt) return prev;
  const state = structuredClone(prev);
  const ex = state.policyBook.exceptions[i]!;
  ex.revokedAt = ctx.now;
  ex.revokedBy = ctx.actor.name;
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Exception revoked", detail: ex.id });
  return state;
}

export interface PolicySuggestion {
  ruleId: RuleId;
  count: number;
  exceptionIds: string[];
  text: string;
}

/** The same rule excused for several people recently suggests the rule itself may be wrong. */
export function policySuggestions(state: AppState, today: ISODate): PolicySuggestion[] {
  const recent = (state.policyBook?.exceptions ?? []).filter((e) => !e.revokedAt && diffDays(dateOf(e.at), today) <= SUGGEST_WINDOW_DAYS);
  const byRule = new Map<RuleId, PolicyException[]>();
  for (const e of recent) byRule.set(e.ruleId, [...(byRule.get(e.ruleId) ?? []), e]);
  return [...byRule.entries()]
    .filter(([, list]) => list.length >= SUGGEST_AFTER)
    .map(([ruleId, list]) => ({
      ruleId,
      count: list.length,
      exceptionIds: list.map((e) => e.id),
      text: `“${RULE_LABELS[ruleId]}” was excused ${list.length} times in ${SUGGEST_WINDOW_DAYS} days. Consider changing the rule: simulate it on past requests first.`,
    }));
}
