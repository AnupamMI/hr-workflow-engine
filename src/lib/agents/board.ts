// The event board: an append-only, hash-chained log with publish/subscribe and replay.
import { GENESIS, canonical, sha256 } from "./hash";
import { DEFAULT_AGENT_SETTINGS, type AgentEvent, type AgentOSState, type EventType } from "./types";

export function emptyAgentOS(policyVersion = "v1"): AgentOSState {
  return { events: [], artifacts: [], messages: [], actions: [], flags: [], cursor: { audit: 0, documents: 0 }, pending: [], policyVersion, seq: 0, ballots: [], settings: { ...DEFAULT_AGENT_SETTINGS } };
}

export function nextAgentId(os: AgentOSState, prefix: string): string {
  os.seq += 1;
  return `${prefix}-${String(os.seq).padStart(5, "0")}`;
}

export type PublishInput = Omit<AgentEvent, "id" | "prevHash" | "hash" | "policyVersion"> & { policyVersion?: string };

/** The hash covers every field except the hash itself (prevHash included), so edits and reordering both show. */
export function eventHash(e: Omit<AgentEvent, "hash">): string {
  return sha256(canonical(e));
}

type Listener = (e: AgentEvent) => void;
const listeners = new Map<string, Set<Listener>>();

/** Subscribe to an event type ("*" for all). Returns an unsubscribe function. In-memory only (UI, tests). */
export function subscribe(type: EventType | "*", fn: Listener): () => void {
  const set = listeners.get(type) ?? new Set();
  set.add(fn);
  listeners.set(type, set);
  return () => set.delete(fn);
}

/**
 * Append an event. Mutates `os`. Publishing an idempotency key that is already on the board returns the
 * existing event and appends nothing.
 */
export function publish(os: AgentOSState, input: PublishInput): { event: AgentEvent; duplicate: boolean } {
  const existing = os.events.find((e) => e.idempotencyKey === input.idempotencyKey);
  if (existing) return { event: existing, duplicate: true };
  const prevHash = os.events.at(-1)?.hash ?? GENESIS;
  const base = { ...input, id: nextAgentId(os, "EV"), policyVersion: input.policyVersion ?? os.policyVersion, prevHash };
  const event: AgentEvent = { ...base, hash: eventHash(base) };
  os.events.push(event);
  os.pending.push(event.id);
  for (const fn of [...(listeners.get(event.type) ?? []), ...(listeners.get("*") ?? [])]) fn(event);
  return { event, duplicate: false };
}

export function eventsOfType(os: AgentOSState, type: EventType): AgentEvent[] {
  return os.events.filter((e) => e.type === type);
}

/** The board as it stood at a moment: every event with ts ≤ until (optionally one incident). */
export function replay(os: AgentOSState, until: string, incidentId?: string): AgentEvent[] {
  return os.events.filter((e) => e.ts <= until && (!incidentId || e.incidentId === incidentId));
}

/** Re-compute every hash. Returns the index of the first bad event, or -1 if the chain is intact. */
export function verifyChain(events: AgentEvent[]): { ok: boolean; brokenAt: number } {
  let prev = GENESIS;
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    const { hash, ...rest } = e;
    if (e.prevHash !== prev || eventHash(rest) !== hash) return { ok: false, brokenAt: i };
    prev = hash;
  }
  return { ok: true, brokenAt: -1 };
}
