// Admin: vote settings (escalation threshold, quorum, vote timeout). Validated, Admin only, logged (old → new).
import { audit } from "@/lib/engine/internal";
import type { AppState, EngineContext } from "@/lib/engine/types";
import type { AgentSettings } from "./types";

export const AGENT_SETTING_LIMITS: Record<keyof AgentSettings, [number, number]> = {
  escalateThreshold: [0.3, 0.95],
  quorum: [1, 5],
  voteTimeoutMinutes: [1, 240],
};

export function updateAgentSettings(prev: AppState, patch: Partial<AgentSettings>, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "admin") throw new Error("Only Admin can change agent vote settings.");
  const next = { ...prev.agentos.settings };
  const changes: string[] = [];
  for (const [k, v] of Object.entries(patch) as Array<[keyof AgentSettings, number | undefined]>) {
    if (v === undefined || next[k] === v) continue;
    const [min, max] = AGENT_SETTING_LIMITS[k];
    if (!Number.isFinite(v) || v < min || v > max) throw new Error(`${k} must be between ${min} and ${max}.`);
    if (k === "quorum" && !Number.isInteger(v)) throw new Error("quorum must be a whole number.");
    changes.push(`${k} ${next[k]} → ${v}`);
    next[k] = v;
  }
  if (!changes.length) return prev;
  const state: AppState = structuredClone(prev); // audit() bumps id counters: never touch the previous state
  state.agentos.settings = next;
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Agent vote settings changed", detail: `${changes.join("; ")}. Applies to votes opened from now on.` });
  return state;
}
