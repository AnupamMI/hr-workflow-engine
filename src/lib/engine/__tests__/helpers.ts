import { createBaseState, employeeActor } from "../seed";
import type { Actor, AppState, EngineContext } from "../types";

/** Thursday 17 Dec 2026, 10:00 UTC. */
export const NOW = "2026-12-17T10:00:00.000Z";

export const HR: Actor = { type: "hr", id: "e27", name: "Deepak Sinha" };
export const ADMIN: Actor = { type: "admin", id: "admin", name: "Admin" };

export function base(): AppState {
  return createBaseState(NOW);
}

export function asEmployee(state: AppState, id: string, now = NOW): EngineContext {
  return { now, actor: employeeActor(state.employees.find((e) => e.id === id)!) };
}

export const asHR = (now = NOW): EngineContext => ({ now, actor: HR });
export const asAdmin = (now = NOW): EngineContext => ({ now, actor: ADMIN });

export function req(state: AppState, id: string) {
  const r = state.requests.find((x) => x.id === id);
  if (!r) throw new Error(`no request ${id}`);
  return r;
}

export const stages = (state: AppState, id: string) => req(state, id).timeline.map((t) => t.stage);
