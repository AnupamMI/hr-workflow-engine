// Metrics for the Admin dashboard. Pure functions of state.
import { diffMs } from "./dates";
import { RULE_LABELS } from "./internal";
import type { AppState, HRRequest, RequestType, RuleId } from "./types";

/** The numbers behind a rate, so every tile can say "5 of 6 requests". */
export interface Ratio {
  count: number;
  of: number;
}

export interface Metrics {
  total: number;
  open: number;
  closed: number;
  /** Waiting for an approval decision (Pending Approval). */
  pendingHR: number;
  /** Approved leave waiting for HR to record it. */
  awaitingRecord: number;
  /**
   * Requests decided with zero human action (approved or rejected by the rules) ÷ requests that are decided OR
   * waiting for an approval decision. A case waiting for approval counts as touched. Requests still being checked
   * are left out. HR recording an approved leave is clerical and does not make it "touched". (0..1)
   */
  noTouchRate: number;
  noTouch: Ratio;
  /** Share of all requests that needed a person (0..1). */
  exceptionRate: number;
  exceptions: Ratio;
  topExceptionReasons: Array<{ ruleId: RuleId; label: string; count: number }>;
  avgCompletionMs: { auto: number | null; manual: number | null };
  /** How many finished requests each average is over. */
  completedCount: { auto: number; manual: number };
  byType: Array<{ type: RequestType; total: number; noTouch: number; toHR: number }>;
  outcomes: Record<string, number>;
  escalations: {
    /** Times a case moved because the SLA ran out. */
    slaBreaches: number;
    /** Times a case moved because the approver was away (delegation). */
    reroutes: number;
    /** Distinct requests that moved at least once. */
    requestsEscalated: number;
    /** Open cases still past their SLA with nobody further to escalate to. */
    overdueNow: number;
  };
  precedent: { approved: number };
  provisional: { total: number; pendingReview: number; confirmed: number; reversed: number };
}

/** A query that AI assist routed to another workflow is just a router: count the routed request instead. */
export function countedRequests(state: AppState): HRRequest[] {
  const routed = new Set(state.requests.map((r) => r.sourceRequestId).filter(Boolean));
  return state.requests.filter((r) => !(r.type === "query" && routed.has(r.id)));
}

export function wentToHR(r: HRRequest): boolean {
  return r.status === "pending_approval" || r.humanTouched;
}

const average = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** The request sets behind each metric (also used by the "Why?" trace, so a tile and its trace can't disagree). */
export function metricSets(state: AppState) {
  const reqs = countedRequests(state);
  const closed = reqs.filter((r) => r.status === "completed" || r.status === "rejected");
  const waitingOnPerson = reqs.filter((r) => r.status === "pending_approval");
  const decided = reqs.filter((r) => r.status === "approved" || r.status === "completed" || r.status === "rejected");
  const decidable = [...decided, ...waitingOnPerson];
  const noTouch = decided.filter((r) => !r.humanTouched);
  const toHR = reqs.filter(wentToHR);
  const autoDone = closed.filter((r) => !r.humanTouched && r.completedAt);
  const manualDone = closed.filter((r) => r.humanTouched && r.completedAt);
  return { reqs, closed, decidable, noTouch, toHR, autoDone, manualDone };
}

export function computeMetrics(state: AppState): Metrics {
  const { reqs, closed, decidable, noTouch, toHR, autoDone, manualDone } = metricSets(state);

  const reasonCounts = new Map<RuleId, number>();
  for (const r of reqs.filter(wentToHR)) {
    for (const id of new Set(r.exceptionRuleIds)) reasonCounts.set(id, (reasonCounts.get(id) ?? 0) + 1);
  }

  const durations = (xs: HRRequest[]) => xs.filter((r) => r.completedAt).map((r) => diffMs(r.submittedAt, r.completedAt!));

  const types: RequestType[] = ["leave", "document", "joiner", "mover", "leaver", "query"];
  const outcomes: Record<string, number> = {};
  for (const r of closed) outcomes[r.outcome ?? "unknown"] = (outcomes[r.outcome ?? "unknown"] ?? 0) + 1;

  return {
    total: reqs.length,
    open: reqs.length - closed.length,
    closed: closed.length,
    pendingHR: reqs.filter((r) => r.status === "pending_approval").length,
    awaitingRecord: reqs.filter((r) => r.status === "approved").length,
    noTouchRate: decidable.length ? noTouch.length / decidable.length : 0,
    noTouch: { count: noTouch.length, of: decidable.length },
    exceptionRate: reqs.length ? toHR.length / reqs.length : 0,
    exceptions: { count: toHR.length, of: reqs.length },
    topExceptionReasons: [...reasonCounts.entries()]
      .map(([ruleId, count]) => ({ ruleId, label: RULE_LABELS[ruleId], count }))
      .sort((a, b) => b.count - a.count),
    avgCompletionMs: {
      auto: average(durations(closed.filter((r) => !r.humanTouched))),
      manual: average(durations(closed.filter((r) => r.humanTouched))),
    },
    completedCount: { auto: autoDone.length, manual: manualDone.length },
    byType: types
      .map((type) => {
        const ofType = reqs.filter((r) => r.type === type);
        return {
          type,
          total: ofType.length,
          noTouch: ofType.filter((r) => r.status !== "pending_approval" && r.status !== "submitted" && !r.humanTouched).length,
          toHR: ofType.filter(wentToHR).length,
        };
      })
      .filter((t) => t.total > 0),
    outcomes,
    escalations: {
      slaBreaches: reqs.reduce((n, r) => n + r.escalations.filter((e) => e.reason === "sla_breach").length, 0),
      reroutes: reqs.reduce((n, r) => n + r.escalations.filter((e) => e.reason === "approver_unavailable").length, 0),
      requestsEscalated: reqs.filter((r) => r.escalations.length > 0).length,
      overdueNow: reqs.filter((r) => r.slaBreachedAt && (r.status === "pending_approval" || r.provisional?.status === "pending")).length,
    },
    precedent: { approved: reqs.filter((r) => r.precedent).length },
    provisional: {
      total: reqs.filter((r) => r.provisional).length,
      pendingReview: reqs.filter((r) => r.provisional?.status === "pending").length,
      confirmed: reqs.filter((r) => r.provisional?.status === "confirmed").length,
      reversed: reqs.filter((r) => r.provisional?.status === "reversed").length,
    },
  };
}

/** "4.2 s", "3 h 10 m", "2 d 4 h" */
export function formatDuration(ms: number | null): string {
  if (ms === null) return "—";
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ${m % 60} m`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}
