// Precedent: auto-approve a low-risk exception when HR has consistently approved similar cases before.
// It only ever approves — a case HR usually rejects still goes to a person.
import { getEmployee } from "./internal";
import type { AppState, HRRequest, PrecedentMatch, RuleId } from "./types";

const sameRules = (a: RuleId[], b: RuleId[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

function departmentOf(state: AppState, r: HRRequest): string | undefined {
  return getEmployee(state, r.employeeId)?.departmentId;
}

/** Past cases a person decided that look like `req`: same type, same failed rules, same department, similar length. */
export function similarDecidedCases(state: AppState, req: HRRequest, failing: RuleId[]): HRRequest[] {
  const dept = departmentOf(state, req);
  const tolerance = state.config.precedent.daysTolerance;
  return state.requests
    .filter(
      (r) =>
        r.id !== req.id &&
        r.type === req.type &&
        r.hrDecision !== undefined && // decided by a person — never learn from earlier precedent decisions
        sameRules(r.exceptionRuleIds, failing) &&
        departmentOf(state, r) === dept &&
        (req.payload.kind !== "leave" || (r.payload.kind === "leave" && Math.abs(r.payload.days - req.payload.days) <= tolerance)),
    )
    .sort((a, b) => b.hrDecision!.at.localeCompare(a.hrDecision!.at));
}

export function findPrecedent(state: AppState, req: HRRequest, failing: RuleId[]): PrecedentMatch | null {
  const cfg = state.config.precedent;
  if (!cfg.enabled || req.riskTier !== "low") return null;
  if (req.type !== "leave" && req.type !== "document") return null;
  if (failing.includes("connector.failed") || failing.includes("risk.humanRequired") || failing.includes("control.switchedOff")) return null;
  const similar = similarDecidedCases(state, req, failing);
  const approved = similar.filter((r) => r.hrDecision!.decision === "approve").length;
  if (similar.length < cfg.minCases || approved / similar.length < cfg.minApprovalRate) return null;
  return { requestIds: similar.map((r) => r.id), approved, total: similar.length };
}
