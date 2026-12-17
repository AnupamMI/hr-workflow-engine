// Metrics for the Admin dashboard. Pure functions of state.
import { diffMs } from "./dates";
import { RULE_LABELS } from "./internal";
import type { AppState, HRRequest, RequestType, RuleId } from "./types";

export interface Metrics {
  total: number;
  open: number;
  closed: number;
  pendingHR: number;
  /** Share of closed requests finished with zero human action (0..1). */
  noTouchRate: number;
  /** Share of all requests that needed HR (0..1). */
  exceptionRate: number;
  topExceptionReasons: Array<{ ruleId: RuleId; label: string; count: number }>;
  avgCompletionMs: { auto: number | null; manual: number | null };
  byType: Array<{ type: RequestType; total: number; noTouch: number; toHR: number }>;
  outcomes: Record<string, number>;
}

/** A query that AI assist routed to another workflow is just a router: count the routed request instead. */
export function countedRequests(state: AppState): HRRequest[] {
  const routed = new Set(state.requests.map((r) => r.sourceRequestId).filter(Boolean));
  return state.requests.filter((r) => !(r.type === "query" && routed.has(r.id)));
}

export function wentToHR(r: HRRequest): boolean {
  return r.status === "pending_hr" || r.humanTouched;
}

const average = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function computeMetrics(state: AppState): Metrics {
  const reqs = countedRequests(state);
  const closed = reqs.filter((r) => r.status === "completed" || r.status === "rejected");
  const noTouch = closed.filter((r) => !r.humanTouched);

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
    pendingHR: reqs.filter((r) => r.status === "pending_hr").length,
    noTouchRate: closed.length ? noTouch.length / closed.length : 0,
    exceptionRate: reqs.length ? reqs.filter(wentToHR).length / reqs.length : 0,
    topExceptionReasons: [...reasonCounts.entries()]
      .map(([ruleId, count]) => ({ ruleId, label: RULE_LABELS[ruleId], count }))
      .sort((a, b) => b.count - a.count),
    avgCompletionMs: {
      auto: average(durations(noTouch)),
      manual: average(durations(closed.filter((r) => r.humanTouched))),
    },
    byType: types
      .map((type) => {
        const ofType = reqs.filter((r) => r.type === type);
        return {
          type,
          total: ofType.length,
          noTouch: ofType.filter((r) => r.status !== "pending_hr" && r.status !== "in_progress" && !r.humanTouched).length,
          toHR: ofType.filter(wentToHR).length,
        };
      })
      .filter((t) => t.total > 0),
    outcomes,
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
