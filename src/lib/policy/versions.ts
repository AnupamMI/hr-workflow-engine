// Policy versions: snapshot, diff, record. No engine imports here (engine.ts calls recordVersionInto).
import { audit } from "@/lib/engine/internal";
import type { AppState, EngineContext, ISODateTime, RuleConfig } from "@/lib/engine/types";
import type { GoldenSummary, PolicyBook, PolicyRules, PolicyVersion } from "./types";

export function rulesOf(config: RuleConfig): PolicyRules {
  const rules: Partial<RuleConfig> = structuredClone(config);
  delete rules.steps;
  return rules as PolicyRules;
}

export function initialPolicyBook(config: RuleConfig, at: ISODateTime): PolicyBook {
  return { active: "v1", versions: [{ id: "v1", n: 1, rules: rulesOf(config), at, by: "System", note: "Initial policy" }], exceptions: [] };
}

/** Every versioned setting, with the words people see. */
export const POLICY_FIELDS: Array<{ path: string; label: string; unit?: string; kind: "number" | "boolean"; step?: number }> = [
  { path: "leave.autoApproveMaxDays", label: "Auto-approve leave up to", unit: "working days", kind: "number" },
  { path: "leave.teamClashLimit", label: "Teammates already off before a person decides", unit: "people", kind: "number" },
  { path: "leave.minNoticeDays", label: "Minimum notice", unit: "days", kind: "number" },
  { path: "documents.autoIssue", label: "Issue documents automatically", kind: "boolean" },
  { path: "provisional.enabled", label: "Approve urgent sick/emergency leave provisionally", kind: "boolean" },
  { path: "precedent.enabled", label: "Auto-approve exceptions HR always approves", kind: "boolean" },
  { path: "precedent.minCases", label: "…after this many similar cases", unit: "cases", kind: "number" },
  { path: "precedent.minApprovalRate", label: "…with at least this approval rate", kind: "number", step: 0.05 },
  { path: "precedent.daysTolerance", label: "…counting leave within ± days as similar", unit: "days", kind: "number" },
  { path: "sla.normalHours", label: "Approver deadline (normal)", unit: "hours", kind: "number" },
  { path: "sla.urgentHours", label: "Approver deadline (urgent)", unit: "hours", kind: "number" },
  { path: "ai.confidenceThreshold", label: "Ask HR: send to a person below confidence", kind: "number", step: 0.05 },
  { path: "learning.overrideThreshold", label: "Suggest a rule change after overrides", unit: "overrides", kind: "number" },
];

export function getPath(rules: PolicyRules, path: string): number | boolean {
  const [section, key] = path.split(".") as [keyof PolicyRules, string];
  return (rules[section] as unknown as Record<string, number | boolean>)[key]!;
}

export function setPath(rules: PolicyRules, path: string, value: number | boolean): PolicyRules {
  const next = structuredClone(rules);
  const [section, key] = path.split(".") as [keyof PolicyRules, string];
  (next[section] as unknown as Record<string, number | boolean>)[key] = value;
  return next;
}

export interface RuleChange {
  path: string;
  label: string;
  from: number | boolean;
  to: number | boolean;
}

export function diffRules(a: PolicyRules, b: PolicyRules): RuleChange[] {
  return POLICY_FIELDS.filter((f) => getPath(a, f.path) !== getPath(b, f.path)).map((f) => ({ path: f.path, label: f.label, from: getPath(a, f.path), to: getPath(b, f.path) }));
}

export const showValue = (v: number | boolean) => (typeof v === "boolean" ? (v ? "on" : "off") : String(v));

export function activeVersion(state: AppState): PolicyVersion {
  const book = state.policyBook;
  return book.versions.find((v) => v.id === book.active) ?? book.versions[book.versions.length - 1]!;
}

/**
 * After the rule settings changed in `state` (mutable), record them as a new version and make it active.
 * Returns the new version, or undefined if nothing versioned changed.
 */
export function recordVersionInto(state: AppState, ctx: EngineContext, note: string, meta: { golden?: GoldenSummary; rollbackOf?: string } = {}): PolicyVersion | undefined {
  if (!state.policyBook) return undefined;
  const rules = rulesOf(state.config);
  const changes = diffRules(activeVersion(state).rules, rules);
  if (!changes.length) return undefined;
  const n = Math.max(...state.policyBook.versions.map((v) => v.n)) + 1;
  const v: PolicyVersion = { id: `v${n}`, n, rules, at: ctx.now, by: ctx.actor.name, note, ...meta };
  state.policyBook.versions.push(v);
  state.policyBook.active = v.id;
  state.agentos.policyVersion = v.id; // agents pin new incidents to it; running incidents keep theirs
  // Engine-level changes are already logged rule by rule ("Rule changed"); a publish from the editor also gets one line.
  if (!meta.golden) return v;
  audit(state, {
    at: ctx.now,
    actor: ctx.actor,
    action: meta.rollbackOf ? "Policy rolled back" : "Policy version published",
    detail: `${v.id}${meta.rollbackOf ? ` (restores ${meta.rollbackOf})` : ""}: ${changes.map((c) => `${c.path} ${showValue(c.from)} → ${showValue(c.to)}`).join("; ")}${meta.golden ? ` · golden ${meta.golden.passed}/${meta.golden.total}` : ""}`,
  });
  return v;
}
