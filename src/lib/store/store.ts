"use client";
// Browser-side demo store: the engine state and the session (role + who you are) live in localStorage.
// Components read them with useSyncExternalStore; every change goes through an engine command.
import { deliverDueReports } from "@/lib/reports/schedule";
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import { agentTick, publishExternal } from "@/lib/agents/external";
import { runScenario, runScenarioStep, scenarioById } from "@/lib/agents/scenarios";
import { advanceClock, createSeedState, loadState, simulateEvents, type Actor, type AppState } from "@/lib/engine";

const STATE_KEY = "hr-demo:state";
const SESSION_KEY = "hr-demo:session";

/** Portals. "platform" is the engineering console (system health, event board, API); it acts like Admin for data. */
export type Role = "employee" | "manager" | "hr" | "admin" | "platform";

export interface Session {
  role: Role;
  /** Which employee you are acting as in the Employee role. */
  employeeId: string;
  /** Which HR person you are acting as in the HR role. */
  hrId: string;
  /** Which manager you are acting as in the Manager role. */
  managerId: string;
}

const DEFAULT_SESSION: Session = { role: "employee", employeeId: "e04", hrId: "e27", managerId: "e02" };

type Listener = () => void;

/** Something the user should hear about storage (data reset, upgraded, or not saving). Shown once as a toast. */
export interface StorageNotice {
  tone: "info" | "warning";
  title: string;
  body: string;
}

let pendingNotice: StorageNotice | null = null;
let warnedNotSaving = false;

/** Take (and clear) the latest storage notice. */
export function takeStorageNotice(): StorageNotice | null {
  const n = pendingNotice;
  pendingNotice = null;
  return n;
}

/** `load` turns the raw stored text (or null) into a value and says whether it had to be fixed. */
function createStore<T>(key: string, load: (raw: string | null) => { value: T; changed: boolean }) {
  let value: T | null = null;
  const listeners = new Set<Listener>();

  const read = (): T => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      // storage blocked: start fresh for this tab
    }
    const { value: v, changed } = load(raw);
    if (changed) write(v);
    return v;
  };

  const write = (v: T) => {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      // Storage full or blocked (private mode): the demo still works in this tab, but say so once.
      if (!warnedNotSaving) {
        warnedNotSaving = true;
        pendingNotice = { tone: "warning", title: "Changes aren't being saved", body: "This browser's storage is full or blocked. The demo still works in this tab." };
      }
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

const stateStore = createStore<AppState>(STATE_KEY, (raw) => {
  const r = loadState(raw, realNowISO());
  if (r.status === "reset") pendingNotice = { tone: "warning", title: "Demo data was reset", body: `${r.reason} Fresh demo data has been loaded.` };
  if (r.status === "migrated") pendingNotice = { tone: "info", title: "Demo data upgraded", body: `Your saved data was updated from version ${r.from}. Nothing was lost.` };
  return { value: r.state, changed: r.status !== "ok" };
});

function isSession(v: unknown): v is Session {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Session;
  return ["employee", "manager", "hr", "admin", "platform"].includes(s.role) && typeof s.employeeId === "string" && typeof s.hrId === "string";
}

const sessionStore = createStore<Session>(SESSION_KEY, (raw) => {
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (isSession(parsed)) {
      // Sessions saved before the Manager role existed have no managerId.
      if (typeof parsed.managerId === "string") return { value: parsed, changed: false };
      return { value: { ...parsed, managerId: DEFAULT_SESSION.managerId }, changed: true };
    }
  } catch {
    // damaged — use the default
  }
  return { value: DEFAULT_SESSION, changed: true };
});

const browserOnly = (): never => {
  throw new Error("The demo store is browser-only: render inside <ClientArea>.");
};

export function useAppState(): AppState {
  return useSyncExternalStore(stateStore.subscribe, stateStore.get, browserOnly);
}

/** Inside a portal (/app/<portal>) the URL decides the role; PortalRoleProvider also saves it to the session. */
export const PortalRoleContext = createContext<Role | null>(null);

export function useSession(): Session {
  const stored = useSyncExternalStore(sessionStore.subscribe, sessionStore.get, browserOnly);
  const portalRole = useContext(PortalRoleContext);
  return useMemo(() => (portalRole && stored.role !== portalRole ? { ...stored, role: portalRole } : stored), [stored, portalRole]);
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

/**
 * Save a new state after letting the AgentOS roster react to what changed. If the agent layer fails, the
 * engine's change is still saved (fail-safe): agents never block the workflow.
 */
function commit(next: AppState): void {
  try {
    next = agentTick(next, new Date(Date.now() + next.clockOffsetMs).toISOString());
  } catch {
    // keep the engine's state as it is
  }
  stateStore.set(next);
}

/** Run an engine command against the current state and save the result. Returns whatever the command returns. */
export function dispatch<R extends { state: AppState } | AppState>(command: (state: AppState) => R): R {
  const result = command(stateStore.get());
  commit("schemaVersion" in result ? result : result.state);
  return result;
}

/** Put a person's action (a sign-off, a shortlist…) on the agent board, signed with who did it, and let agents react. */
export function raiseAgentEvent(type: string, payload: Record<string, unknown>, incidentId: string): void {
  const s = stateStore.get();
  const actor = currentActor(s, sessionStore.get());
  const key = `ui:${type}:${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`;
  commit(publishExternal(s, { type, payload, incidentId, idempotencyKey: key, actor: { type: "human", id: actor.id, name: actor.name } }, nowISO()));
}

/** The id for the next run of a scenario: the first run uses the plain incidents, later ones get their own (·r2…). */
export function nextScenarioRunId(id: number): string {
  const s = stateStore.get();
  const runs = new Set(s.agentos.events.filter((e) => e.actor.id === `scenario-${id}`).map((e) => e.incidentId.split("·")[1] ?? "r1"));
  return runs.size === 0 ? "run" : `r${runs.size + 1}`;
}

/** Run a whole scenario as a new case. Returns the run id. */
export function runScenarioNow(id: number): string {
  const runId = nextScenarioRunId(id);
  commit(runScenario(stateStore.get(), id, nowISO(), runId));
  return runId;
}

/** Run one step of a scenario (the Office plays them one at a time). Returns where the step's events start. */
export function runScenarioStepNow(id: number, index: number, runId: string): number {
  const s = stateStore.get();
  const before = s.agentos.events.length;
  const sc = scenarioById(id);
  if (sc) commit(runScenarioStep(s, sc, index, nowISO(), runId));
  return before;
}

export function resetDemo(): void {
  stateStore.set(createSeedState(realNowISO()));
}

/** The demo's "now": real time plus however far "Simulate time passing" has moved the clock. */
export function nowISO(): string {
  return new Date(Date.now() + stateStore.get().clockOffsetMs).toISOString();
}

/** Move the demo clock forward: overdue steps get a reminder; very overdue ones escalate. */
export function passTime(hours: number): { reminders: number; escalated: number; calls: number; reports: number } {
  const { state, escalated, reminders, calls = 0 } = advanceClock(stateStore.get(), hours, {
    now: nowISO(),
    actor: currentActor(stateStore.get(), sessionStore.get()),
  });
  // Scheduled reports that fell due while the clock moved go out (SIMULATED email).
  const delivered = deliverDueReports(state, new Date(Date.now() + state.clockOffsetMs).toISOString());
  commit(delivered.state);
  return { reminders, escalated, calls, reports: delivered.sent };
}

export function simulate(count = 20): number {
  const { state, requestIds } = simulateEvents(stateStore.get(), { count, now: nowISO() });
  commit(state);
  return requestIds.length;
}

/** The engine actor for whoever is using the app right now. */
export function currentActor(state: AppState, session: Session): Actor {
  if (session.role === "admin") return { type: "admin", id: "admin", name: "Admin" };
  if (session.role === "platform") return { type: "admin", id: "platform", name: "Platform engineer" };
  const id = session.role === "hr" ? session.hrId : session.role === "manager" ? session.managerId : session.employeeId;
  const e = state.employees.find((x) => x.id === id);
  return { type: session.role, id, name: e?.name ?? id };
}


/** Whose notifications the current user sees: their employee id, or "admin". */
export function notificationRecipient(session: Session): string {
  if (session.role === "admin" || session.role === "platform") return "admin";
  return session.role === "hr" ? session.hrId : session.role === "manager" ? session.managerId : session.employeeId;
}
