"use client";
// Browser-side demo store: the engine state and the session (role + who you are) live in localStorage.
// Components read them with useSyncExternalStore; every change goes through an engine command.
import { useSyncExternalStore } from "react";
import { SCHEMA_VERSION, advanceClock, createSeedState, simulateEvents, type Actor, type AppState } from "@/lib/engine";

const STATE_KEY = "hr-demo:state";
const SESSION_KEY = "hr-demo:session";

export type Role = "employee" | "hr" | "admin";

export interface Session {
  role: Role;
  /** Which employee you are acting as in the Employee role. */
  employeeId: string;
  /** Which HR person you are acting as in the HR role. */
  hrId: string;
}

const DEFAULT_SESSION: Session = { role: "employee", employeeId: "e04", hrId: "e27" };

type Listener = () => void;

function createStore<T>(key: string, init: () => T, isValid: (v: unknown) => v is T) {
  let value: T | null = null;
  const listeners = new Set<Listener>();

  const read = (): T => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isValid(parsed)) return parsed;
      }
    } catch {
      // corrupt or unavailable storage — fall through to a fresh value
    }
    const fresh = init();
    write(fresh);
    return fresh;
  };

  const write = (v: T) => {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      // storage full or blocked (private mode): the demo still works for this tab
    }
  };

  const get = (): T => {
    if (value === null) value = read();
    return value;
  };

  const set = (next: T) => {
    value = next;
    write(next);
    listeners.forEach((l) => l());
  };

  const subscribe = (l: Listener) => {
    listeners.add(l);
    // Keep several open tabs in sync.
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) {
        value = null;
        l();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(l);
      window.removeEventListener("storage", onStorage);
    };
  };

  return { get, set, subscribe };
}

/** Real wall-clock time (used only to seed). */
const realNowISO = () => new Date().toISOString();

const stateStore = createStore<AppState>(
  STATE_KEY,
  () => createSeedState(realNowISO()),
  (v): v is AppState => typeof v === "object" && v !== null && (v as AppState).schemaVersion === SCHEMA_VERSION,
);

const sessionStore = createStore<Session>(
  SESSION_KEY,
  () => DEFAULT_SESSION,
  (v): v is Session => typeof v === "object" && v !== null && ["employee", "hr", "admin"].includes((v as Session).role),
);

const browserOnly = (): never => {
  throw new Error("The demo store is browser-only: render inside <ClientArea>.");
};

export function useAppState(): AppState {
  return useSyncExternalStore(stateStore.subscribe, stateStore.get, browserOnly);
}

export function useSession(): Session {
  return useSyncExternalStore(sessionStore.subscribe, sessionStore.get, browserOnly);
}

/** Current state, for event handlers (components should use useAppState). */
export function getState(): AppState {
  return stateStore.get();
}

export function getSession(): Session {
  return sessionStore.get();
}

export function setSession(patch: Partial<Session>): void {
  sessionStore.set({ ...sessionStore.get(), ...patch });
}

/** Run an engine command against the current state and save the result. Returns whatever the command returns. */
export function dispatch<R extends { state: AppState } | AppState>(command: (state: AppState) => R): R {
  const result = command(stateStore.get());
  stateStore.set("schemaVersion" in result ? result : result.state);
  return result;
}

export function resetDemo(): void {
  stateStore.set(createSeedState(realNowISO()));
}

/** The demo's "now": real time plus however far "Simulate time passing" has moved the clock. */
export function nowISO(): string {
  return new Date(Date.now() + stateStore.get().clockOffsetMs).toISOString();
}

/** Move the demo clock forward; overdue cases escalate. Returns how many moved. */
export function passTime(hours: number): number {
  const { state, escalated } = advanceClock(stateStore.get(), hours, {
    now: nowISO(),
    actor: currentActor(stateStore.get(), sessionStore.get()),
  });
  stateStore.set(state);
  return escalated;
}

export function simulate(count = 20): number {
  const { state, requestIds } = simulateEvents(stateStore.get(), { count, now: nowISO() });
  stateStore.set(state);
  return requestIds.length;
}

/** The engine actor for whoever is using the app right now. */
export function currentActor(state: AppState, session: Session): Actor {
  if (session.role === "admin") return { type: "admin", id: "admin", name: "Admin" };
  const id = session.role === "hr" ? session.hrId : session.employeeId;
  const e = state.employees.find((x) => x.id === id);
  return { type: session.role, id, name: e?.name ?? id };
}

