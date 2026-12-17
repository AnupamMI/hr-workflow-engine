// Risk tiers and priority. High-risk requests always need a person; urgent ones get a shorter SLA.
import { addDays, dateOf } from "./dates";
import { getWorkflow } from "./internal";
import type { AppState, ISODateTime, Priority, RequestPayload, RequestType, RiskCondition, RiskTier, WorkflowId } from "./types";

const RANK: Record<RiskTier, number> = { low: 0, medium: 1, high: 2 };

function conditionMet(condition: RiskCondition, payload: RequestPayload): boolean {
  switch (condition) {
    case "salary_change":
      return (
        payload.kind === "mover" &&
        ((payload.newSalary !== undefined && payload.newSalary !== payload.previous?.salary) ||
          (payload.newBandId !== undefined && payload.newBandId !== payload.previous?.bandId))
      );
    case "termination":
      return payload.kind === "leaver" && payload.reason === "termination";
    case "disciplinary":
      return payload.kind === "leaver" && payload.reason === "disciplinary";
  }
}

/** The workflow's tier, raised by any matching override (e.g. a salary change makes a Mover high-risk). */
export function assessRisk(state: AppState, type: RequestType, payload: RequestPayload): { tier: RiskTier; reason?: string } {
  const wf = getWorkflow(state, type as WorkflowId);
  let tier = wf.risk;
  let reason: string | undefined;
  for (const o of wf.riskOverrides ?? []) {
    if (RANK[o.tier] > RANK[tier] && conditionMet(o.condition, payload)) {
      tier = o.tier;
      reason = o.label;
    }
  }
  return { tier, reason };
}

/** Urgent: emergency leave, or sick leave starting today or tomorrow. */
export function priorityFor(payload: RequestPayload, now: ISODateTime): Priority {
  if (payload.kind !== "leave") return "normal";
  if (payload.emergency) return "urgent";
  return payload.leaveType === "sick" && payload.startDate <= addDays(dateOf(now), 1) ? "urgent" : "normal";
}

export function slaHours(state: AppState, priority: Priority): number {
  return priority === "urgent" ? state.config.sla.urgentHours : state.config.sla.normalHours;
}
