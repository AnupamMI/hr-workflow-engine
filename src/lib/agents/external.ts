// Put an outside event (a scenario, the UI, the API) on the board and let the roster react.
import type { AppState, ISODateTime } from "@/lib/engine/types";
import { emptyAgentOS, publish } from "./board";
import { ROSTER } from "./roster";
import { runAgents } from "./runtime";
import type { EventActor } from "./types";

export interface ExternalEvent {
  type: string;
  incidentId: string;
  payload: Record<string, unknown>;
  idempotencyKey: string;
  actor?: EventActor;
}

export function publishExternal(prev: AppState, e: ExternalEvent, now: ISODateTime): AppState {
  const os = structuredClone(prev.agentos ?? emptyAgentOS());
  publish(os, { ...e, actor: e.actor ?? { type: "external", id: "scenario", name: "Scenario" }, ts: now });
  return { ...prev, agentos: os };
}

/** Publish and run the roster in one go. */
export function raise(prev: AppState, e: ExternalEvent, now: ISODateTime): AppState {
  return runAgents(publishExternal(prev, e, now), ROSTER, now);
}

/** Run the roster on whatever the engine did since the last tick. */
export function agentTick(prev: AppState, now: ISODateTime): AppState {
  return runAgents(prev, ROSTER, now);
}
