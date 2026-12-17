// Publishing and rolling back policy versions. Both go through the golden scenarios; nothing is saved if one fails.
import { updateRuleConfig, type RuleConfigPatch } from "@/lib/engine/engine";
import type { AppState, EngineContext } from "@/lib/engine/types";
import { goldenSummary, runGolden } from "./golden";
import type { PolicyRules } from "./types";
import { activeVersion, diffRules } from "./versions";

function patchFor(from: PolicyRules, to: PolicyRules): RuleConfigPatch {
  const patch: Record<string, Record<string, number | boolean>> = {};
  for (const c of diffRules(from, to)) {
    const [section, key] = c.path.split(".") as [string, string];
    (patch[section] ??= {})[key] = c.to;
  }
  return patch as RuleConfigPatch;
}

export function publishPolicy(prev: AppState, draft: PolicyRules, note: string, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "admin") throw new Error("Only Admin can publish a policy version.");
  const why = note.trim();
  if (why.length < 5) throw new Error("Say why the policy changes (a short note).");
  const current = activeVersion(prev).rules;
  if (!diffRules(current, draft).length) throw new Error("Nothing changed.");
  const golden = goldenSummary(runGolden(draft));
  if (golden.failed.length) throw new Error(`Blocked: golden scenario${golden.failed.length > 1 ? "s" : ""} ${golden.failed.join(", ")} fail${golden.failed.length > 1 ? "" : "s"}.`);
  return updateRuleConfig(prev, patchFor(current, draft), ctx, why, { golden });
}

/** One click: restore an earlier version's rules as a new version (history is never rewritten). */
export function rollbackPolicy(prev: AppState, versionId: string, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "admin") throw new Error("Only Admin can roll back the policy.");
  const target = prev.policyBook.versions.find((v) => v.id === versionId);
  if (!target) throw new Error(`Unknown version ${versionId}`);
  const current = activeVersion(prev).rules;
  if (!diffRules(current, target.rules).length) throw new Error(`The active rules already match ${versionId}.`);
  const golden = goldenSummary(runGolden(target.rules));
  if (golden.failed.length) throw new Error(`Blocked: ${versionId} fails golden scenario${golden.failed.length > 1 ? "s" : ""} ${golden.failed.join(", ")}.`);
  return updateRuleConfig(prev, patchFor(current, target.rules), ctx, `Rollback to ${versionId}`, { golden, rollbackOf: versionId });
}
