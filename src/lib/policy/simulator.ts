// Replay past requests under different rules. Each request is evaluated twice at the time it was submitted, against
// the same data: once with the active rules and once with the draft. So every difference comes from the rule change.
import { evaluateDocument, evaluateLeave } from "@/lib/engine/rules";
import { getEmployee } from "@/lib/engine/internal";
import type { AppState, Decision, HRRequest } from "@/lib/engine/types";
import type { PolicyOverrides, PolicyRules } from "./types";

export type SimOutcome = "auto" | "person" | "rejected";
export const SIM_OUTCOME_LABELS: Record<SimOutcome, string> = { auto: "Approved, no person", person: "Needs a person", rejected: "Rejected" };
const toOutcome = (d: Decision): SimOutcome => (d === "approve" ? "auto" : d === "exception" ? "person" : "rejected");

export interface SimCounts {
  auto: number;
  person: number;
  rejected: number;
  /** Requests where the team-clash rule sent the case to a person. */
  clashes: number;
}

export interface SimChange {
  requestId: string;
  who: string;
  what: string;
  before: SimOutcome;
  after: SimOutcome;
  /** The rule results that differ (labels), e.g. "Auto-approve max days". */
  because: string[];
}

export interface SimResult {
  sample: number;
  before: SimCounts;
  after: SimCounts;
  changes: SimChange[];
}

function evaluate(state: AppState, r: HRRequest) {
  const emp = getEmployee(state, r.employeeId);
  if (!emp) return undefined;
  if (r.payload.kind === "leave") return evaluateLeave(state, emp, r.payload, r.submittedAt, r.id);
  if (r.payload.kind === "document") return evaluateDocument(state, emp, r.payload, r.submittedAt, r.id);
  return undefined;
}

/** Leave and document requests, newest first. */
export function replayable(state: AppState): HRRequest[] {
  return state.requests.filter((r) => r.payload.kind === "leave" || r.payload.kind === "document").sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
}

export function simulatePolicy(state: AppState, draft: PolicyRules, lastN: number, overrides?: PolicyOverrides): SimResult {
  const withDraft: AppState = {
    ...state,
    config: { ...structuredClone(draft), steps: state.config.steps },
    policyBook: { ...state.policyBook, overrides: overrides ?? state.policyBook.overrides ?? {} },
  };
  const sample = replayable(state).slice(0, lastN);
  const empty = (): SimCounts => ({ auto: 0, person: 0, rejected: 0, clashes: 0 });
  const before = empty();
  const after = empty();
  const changes: SimChange[] = [];
  for (const r of sample) {
    const a = evaluate(state, r);
    const b = evaluate(withDraft, r);
    if (!a || !b) continue;
    const oa = toOutcome(a.decision);
    const ob = toOutcome(b.decision);
    before[oa]++;
    after[ob]++;
    if (a.results.some((x) => x.ruleId === "leave.teamClash" && x.outcome === "exception")) before.clashes++;
    if (b.results.some((x) => x.ruleId === "leave.teamClash" && x.outcome === "exception")) after.clashes++;
    if (oa !== ob) {
      const because = b.results.filter((x) => a.results.find((y) => y.ruleId === x.ruleId)?.outcome !== x.outcome).map((x) => x.label);
      const p = r.payload;
      changes.push({
        requestId: r.id,
        who: getEmployee(state, r.employeeId)?.name ?? r.employeeId,
        what: p.kind === "leave" ? `${p.leaveType} leave, ${p.days} day${p.days === 1 ? "" : "s"}` : p.kind === "document" ? p.documentType.replace(/_/g, " ") : p.kind,
        before: oa,
        after: ob,
        because,
      });
    }
  }
  return { sample: before.auto + before.person + before.rejected, before, after, changes };
}
