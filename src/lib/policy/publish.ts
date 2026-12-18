// Publishing and rolling back policy versions (group rules + company overrides). Both go through the golden
// scenarios for the group and for every company that overrides something; nothing is saved if one fails.
import { updateRuleConfig, type RuleConfigPatch } from "@/lib/engine/engine";
import type { AppState, EngineContext } from "@/lib/engine/types";
import { goldenSummary, runGoldenAll } from "./golden";
import type { PolicyOverrides, PolicyRules } from "./types";
import { OVERRIDABLE, activeVersion, clausesInForce, diffClauses, diffOverrides, diffProcesses, diffRules, processesInForce } from "./versions";
import type { ProcessSpec } from "@/lib/process/parse";
import { processGoldenSummary, runProcessGolden } from "@/lib/process/run";
import { syncClauseFaqsInto } from "./gaps";

function patchFor(from: PolicyRules, to: PolicyRules): RuleConfigPatch {
  const patch: Record<string, Record<string, number | boolean>> = {};
  for (const c of diffRules(from, to)) {
    const [section, key] = c.path.split(".") as [string, string];
    (patch[section] ??= {})[key] = c.to as number | boolean;
  }
  return patch as RuleConfigPatch;
}

function cleanOverrides(prev: AppState, ov: PolicyOverrides): PolicyOverrides {
  const out: PolicyOverrides = {};
  for (const [companyId, values] of Object.entries(ov)) {
    if (!prev.companies.some((c) => c.id === companyId)) throw new Error(`Unknown company ${companyId}`);
    const kept = Object.fromEntries(Object.entries(values).filter(([path]) => OVERRIDABLE.includes(path)));
    if (Object.keys(values).some((p) => !OVERRIDABLE.includes(p))) throw new Error("Only leave limits and document auto-issue can be set per company.");
    if (Object.keys(kept).length) out[companyId] = kept;
  }
  return out;
}

function apply(prev: AppState, rules: PolicyRules, overrides: PolicyOverrides, ctx: EngineContext, note: string, rollbackOf?: string, clauses?: string[], processes?: ProcessSpec[]): AppState {
  const ruleGolden = goldenSummary(runGoldenAll(rules, overrides, prev.companies));
  // Every process in force runs its own golden cases too; one failure blocks the version.
  const procGolden = (processes ?? processesInForce(prev)).map((p) => {
    const g = processGoldenSummary(runProcessGolden(prev, p));
    return { ...g, failed: g.failed.map((id) => `${p.id}/${id}`) };
  });
  const golden = procGolden.reduce((acc, g) => ({ passed: acc.passed + g.passed, total: acc.total + g.total, failed: [...acc.failed, ...g.failed] }), ruleGolden);
  if (golden.failed.length) throw new Error(`Blocked: golden scenario${golden.failed.length > 1 ? "s" : ""} ${golden.failed.join(", ")} fail${golden.failed.length > 1 ? "" : "s"}.`);
  const withOverrides = structuredClone(prev);
  withOverrides.policyBook.overrides = overrides;
  if (processes) withOverrides.policyBook.processes = structuredClone(processes);
  if (clauses) syncClauseFaqsInto(withOverrides, clauses, `v${Math.max(...prev.policyBook.versions.map((v) => v.n)) + 1}`);
  return updateRuleConfig(withOverrides, patchFor(activeVersion(prev).rules, rules), ctx, note, { golden, ...(rollbackOf ? { rollbackOf } : {}) });
}

export function publishPolicy(prev: AppState, draft: PolicyRules, note: string, ctx: EngineContext, overrides?: PolicyOverrides): AppState {
  if (ctx.actor.type !== "admin") throw new Error("Only Admin can publish a policy version.");
  const why = note.trim();
  if (why.length < 5) throw new Error("Say why the policy changes (a short note).");
  const active = activeVersion(prev);
  const ov = cleanOverrides(prev, overrides ?? prev.policyBook.overrides ?? {});
  if (!diffRules(active.rules, draft).length && !diffOverrides(prev.policyBook.overrides, ov).length) throw new Error("Nothing changed.");
  return apply(prev, draft, ov, ctx, why);
}

/** One click: restore an earlier version's rules and company overrides as a new version (history is never rewritten). */
export function rollbackPolicy(prev: AppState, versionId: string, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "admin") throw new Error("Only Admin can roll back the policy.");
  const target = prev.policyBook.versions.find((v) => v.id === versionId);
  if (!target) throw new Error(`Unknown version ${versionId}`);
  const ov = target.overrides ?? {};
  const cl = target.clauses ?? [];
  const pr = target.processes ?? [];
  if (!diffRules(activeVersion(prev).rules, target.rules).length && !diffOverrides(prev.policyBook.overrides, ov).length && !diffClauses(clausesInForce(prev), cl).length && !diffProcesses(processesInForce(prev), pr).length) throw new Error(`The active rules already match ${versionId}.`);
  try {
    return apply(prev, target.rules, ov, ctx, `Rollback to ${versionId}`, versionId, cl, pr);
  } catch (err) {
    throw new Error((err as Error).message.replace("Blocked:", `Blocked: ${versionId}`));
  }
}

/**
 * Publish a described process (Extra B2) as a new policy version. Admin only, like every policy version. Blocked
 * unless its golden cases (and every other golden scenario) pass. Same id = a new revision of that process.
 */
export function publishProcess(prev: AppState, spec: ProcessSpec, note: string, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "admin") throw new Error("Only Admin can publish a policy version (HR can draft and test).");
  if (!spec.steps.length && spec.autoApproveUpTo === undefined) throw new Error("Add at least one approval step.");
  if (spec.steps.some((s) => !(s.slaHours > 0 && s.slaHours <= 720))) throw new Error("Each step needs a time limit between 1 and 720 hours.");
  if (spec.limit && !(spec.limit.max > 0)) throw new Error("The limit must be above 0.");
  const g = runProcessGolden(prev, spec);
  if (!g.length) throw new Error("Nobody is covered by this process, so it can't be tested.");
  if (g.some((x) => !x.ok)) throw new Error(`Blocked: golden case${g.filter((x) => !x.ok).length > 1 ? "s" : ""} ${g.filter((x) => !x.ok).map((x) => x.id).join(", ")} fail.`);
  const list = [...processesInForce(prev).filter((p) => p.id !== spec.id), structuredClone(spec)];
  if (!diffProcesses(processesInForce(prev), list).length) throw new Error("Nothing changed: this process is already in force.");
  const why = note.trim() || `Process published: ${spec.name}`;
  return apply(prev, activeVersion(prev).rules, prev.policyBook.overrides ?? {}, ctx, why, undefined, undefined, list);
}

/** Take a process out of force (new version; roll back to bring it back). */
export function retireProcess(prev: AppState, processId: string, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "admin") throw new Error("Only Admin can publish a policy version.");
  const p = processesInForce(prev).find((x) => x.id === processId);
  if (!p) throw new Error(`${processId} is not in force.`);
  return apply(prev, activeVersion(prev).rules, prev.policyBook.overrides ?? {}, ctx, `Process retired: ${p.name}`, undefined, undefined, processesInForce(prev).filter((x) => x.id !== processId));
}

