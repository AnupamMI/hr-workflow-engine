// Learning from exceptions: when HR keeps overriding the same rule the same way, suggest a new setting to Admin.
// Suggestions are only ever applied by an explicit Admin action (acceptSuggestion) — never automatically.
import { audit, clone, RULE_LABELS } from "./internal";
import { updateRuleConfig } from "./engine";
import type { AppState, EngineContext, HRRequest, RuleId, RuleSuggestion } from "./types";

/** Minimum share of HR decisions on a rule that must be approvals before we suggest relaxing it. */
export const MIN_APPROVAL_SHARE = 0.75;

type NumericPath = "leave.autoApproveMaxDays" | "leave.teamClashLimit" | "leave.minNoticeDays";

const NUMERIC_RULES: Array<{
  ruleId: RuleId;
  path: NumericPath;
  key: "autoApproveMaxDays" | "teamClashLimit" | "minNoticeDays";
  /** Direction that relaxes the rule. */
  relax: "lower" | "raise";
  unit: string;
}> = [
  { ruleId: "leave.notice", path: "leave.minNoticeDays", key: "minNoticeDays", relax: "lower", unit: "days" },
  { ruleId: "leave.maxDays", path: "leave.autoApproveMaxDays", key: "autoApproveMaxDays", relax: "raise", unit: "days" },
  { ruleId: "leave.teamClash", path: "leave.teamClashLimit", key: "teamClashLimit", relax: "raise", unit: "people" },
];

function decidedOn(state: AppState, ruleId: RuleId): HRRequest[] {
  return state.requests.filter((r) => r.hrDecision && r.exceptionRuleIds.includes(ruleId));
}

export function computeSuggestions(state: AppState): RuleSuggestion[] {
  const threshold = state.config.learning.overrideThreshold;
  const out: RuleSuggestion[] = [];

  for (const rule of NUMERIC_RULES) {
    const current = state.config.leave[rule.key];
    // Only count decisions made while the rule had its current value.
    const decided = decidedOn(state, rule.ruleId).filter((r) => r.ruleCheck?.configSnapshot[rule.key] === current);
    const approved = decided.filter((r) => r.hrDecision!.decision === "approve");
    if (approved.length < threshold || approved.length / decided.length < MIN_APPROVAL_SHARE) continue;

    const values = approved
      .map((r) => r.ruleCheck!.results.find((x) => x.ruleId === rule.ruleId)?.value)
      .filter((v): v is number => typeof v === "number" && v >= 0);
    if (values.length < threshold) continue;

    // Pick the value that would have auto-handled `threshold` of the overrides — not the most extreme one.
    const sorted = [...values].sort((a, b) => (rule.relax === "lower" ? b - a : a - b));
    const proposed = sorted[threshold - 1];
    if (rule.relax === "lower" ? proposed >= current : proposed <= current) continue;

    const covered = values.filter((v) => (rule.relax === "lower" ? v >= proposed : v <= proposed)).length;
    out.push({
      id: `${rule.path}:${current}->${proposed}`,
      ruleId: rule.ruleId,
      configPath: rule.path,
      currentValue: current,
      proposedValue: proposed,
      overrideCount: approved.length,
      requestIds: approved.map((r) => r.id),
      message:
        `HR approved ${approved.length} requests blocked by "${RULE_LABELS[rule.ruleId]}"; ` +
        `${rule.relax} it from ${current} to ${proposed} ${rule.unit}? ` +
        `That would have auto-approved ${covered} of them.`,
    });
  }

  // Document auto-issue switched off, but HR approves them anyway.
  if (!state.config.documents.autoIssue) {
    const decided = decidedOn(state, "document.autoIssue").filter(
      (r) => r.ruleCheck?.configSnapshot.autoIssue === false && r.exceptionRuleIds.length === 1,
    );
    const approved = decided.filter((r) => r.hrDecision!.decision === "approve");
    if (approved.length >= threshold && approved.length / decided.length >= MIN_APPROVAL_SHARE) {
      out.push({
        id: "documents.autoIssue:false->true",
        ruleId: "document.autoIssue",
        configPath: "documents.autoIssue",
        currentValue: false,
        proposedValue: true,
        overrideCount: approved.length,
        requestIds: approved.map((r) => r.id),
        message: `HR approved ${approved.length} document requests that only stopped because auto-issue is off; turn auto-issue back on?`,
      });
    }
  }

  const dismissed = new Set(state.dismissedSuggestions);
  return out.filter((s) => !dismissed.has(s.id));
}

export function acceptSuggestion(prev: AppState, suggestionId: string, ctx: EngineContext): AppState {
  const suggestion = computeSuggestions(prev).find((s) => s.id === suggestionId);
  if (!suggestion) throw new Error("That suggestion is no longer available.");
  const [section, key] = suggestion.configPath.split(".") as ["leave" | "documents", string];
  const next = updateRuleConfig(
    prev,
    { [section]: { [key]: suggestion.proposedValue } },
    ctx,
    `accepted suggestion based on ${suggestion.overrideCount} HR overrides`,
  );
  return next;
}

export function dismissSuggestion(prev: AppState, suggestionId: string, ctx: EngineContext): AppState {
  const state = clone(prev);
  if (!state.dismissedSuggestions.includes(suggestionId)) state.dismissedSuggestions.push(suggestionId);
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Suggestion ignored", detail: suggestionId });
  return state;
}
