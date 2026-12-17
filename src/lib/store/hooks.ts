"use client";
import { currentActor, nowISO, useAppState, useSession } from "./store";
import type { EngineContext } from "@/lib/engine";

/** State, session and the person currently using the app. */
export function useCurrent() {
  const state = useAppState();
  const session = useSession();
  const actor = currentActor(state, session);
  const me = state.employees.find((e) => e.id === session.employeeId) ?? state.employees[0];
  /** Fresh engine context for a command run right now. */
  const ctx = (): EngineContext => ({ now: nowISO(), actor });
  return { state, session, actor, me, ctx };
}
