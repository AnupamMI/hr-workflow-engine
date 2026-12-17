// Phase 1: event board, hash chain, adapter, agent runtime safety rails.
import { describe, expect, it } from "vitest";
import { startConversation, sendChatMessage } from "@/lib/engine/bot";
import { submitDocument, submitLeave } from "@/lib/engine/engine";
import { loadState } from "@/lib/engine/migrate";
import { advanceClock } from "@/lib/engine/routing";
import { createSeedState } from "@/lib/engine/seed";
import type { AppState } from "@/lib/engine/types";
import { NOW, asAdmin, asEmployee, base } from "@/lib/engine/__tests__/helpers";
import { syncFromEngine } from "../adapter";
import { emptyAgentOS, eventsOfType, publish, replay, subscribe, verifyChain } from "../board";
import { canonical, sha256 } from "../hash";
import { runAgents } from "../runtime";
import { LIMITS, type Agent, type AgentEvent } from "../types";

const LATER = "2026-12-17T11:00:00.000Z";

function ev(os = emptyAgentOS(), key = "k1", ts = NOW, type = "test.ping", incidentId = "INC-1") {
  return publish(os, { type, incidentId, idempotencyKey: key, actor: { type: "system", id: "t", name: "Test" }, payload: { n: 1 }, ts });
}

/** Leave request that goes to the manager (7 working days). */
const longLeave = (s: AppState) =>
  submitLeave(s, { employeeId: "e04", leaveType: "annual", startDate: "2027-02-01", endDate: "2027-02-09", reason: "Trip" }, asEmployee(s, "e04"));

function agent(over: Partial<Agent> & Pick<Agent, "handle">): Agent {
  return { id: "a", name: "A", avatar: "🅰", color: "#257de0", role: "test", subscribes: ["request.submitted"], allowedTools: [], ...over };
}

describe("hash", () => {
  it("SHA-256 matches the standard test vectors", () => {
    expect(sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(sha256("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256("a".repeat(1000))).toBe("41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3");
  });
  it("canonical JSON ignores key order", () => {
    expect(canonical({ b: 1, a: { d: 2, c: [3, { z: 1, y: 2 }] } })).toBe(canonical({ a: { c: [3, { y: 2, z: 1 }], d: 2 }, b: 1 }));
  });
});

describe("event board", () => {
  it("appends with a hash chain; editing or reordering an event is detected", () => {
    const os = emptyAgentOS();
    ev(os, "a");
    ev(os, "b");
    ev(os, "c");
    expect(verifyChain(os.events)).toEqual({ ok: true, brokenAt: -1 });
    const tampered = structuredClone(os.events);
    tampered[1]!.payload = { n: 999 };
    expect(verifyChain(tampered)).toEqual({ ok: false, brokenAt: 1 });
    const swapped = [os.events[0]!, os.events[2]!, os.events[1]!];
    expect(verifyChain(swapped).ok).toBe(false);
  });

  it("publishing the same idempotency key twice appends once", () => {
    const os = emptyAgentOS();
    const first = ev(os, "same");
    const second = ev(os, "same");
    expect(second.duplicate).toBe(true);
    expect(second.event.id).toBe(first.event.id);
    expect(os.events).toHaveLength(1);
  });

  it("subscribers get events of their type only; unsubscribe stops them", () => {
    const os = emptyAgentOS();
    const got: AgentEvent[] = [];
    const all: AgentEvent[] = [];
    const off = subscribe("test.ping", (e) => got.push(e));
    const offAll = subscribe("*", (e) => all.push(e));
    ev(os, "1");
    ev(os, "2", NOW, "test.other");
    off();
    ev(os, "3");
    offAll();
    expect(got.map((e) => e.idempotencyKey)).toEqual(["1"]);
    expect(all).toHaveLength(3);
    expect(eventsOfType(os, "test.other")).toHaveLength(1);
  });

  it("replays the board as it stood at a time, per incident", () => {
    const os = emptyAgentOS();
    ev(os, "1", "2026-12-17T09:00:00.000Z", "x", "INC-1");
    ev(os, "2", "2026-12-17T10:00:00.000Z", "x", "INC-2");
    ev(os, "3", "2026-12-17T11:00:00.000Z", "x", "INC-1");
    expect(replay(os, "2026-12-17T10:00:00.000Z").map((e) => e.idempotencyKey)).toEqual(["1", "2"]);
    expect(replay(os, "2026-12-17T12:00:00.000Z", "INC-1").map((e) => e.idempotencyKey)).toEqual(["1", "3"]);
  });
});

describe("adapter (engine → events)", () => {
  it("publishes submitted, status changed and document issued — once, with metadata only", () => {
    let s = longLeave(base()).state;
    s = submitDocument(s, { employeeId: "e04", documentType: "salary_certificate", purpose: "Loan" }, asEmployee(s, "e04")).state;
    const os = emptyAgentOS();
    syncFromEngine(s, os);
    const types = os.events.map((e) => e.type);
    expect(types).toContain("request.submitted");
    expect(types).toContain("request.status_changed");
    expect(types).toContain("document.issued");
    const doc = eventsOfType(os, "document.issued")[0]!;
    expect(doc.payload).toMatchObject({ documentType: "salary_certificate", employeeId: "e04" });
    expect(JSON.stringify(doc.payload)).not.toContain("To whom it may concern");
    const n = os.events.length;
    syncFromEngine(s, os); // nothing new
    expect(os.events.length).toBe(n);
    expect(verifyChain(os.events).ok).toBe(true);
  });

  it("publishes overdue reminders, escalations and bot hand-offs", () => {
    let s = longLeave(base()).state;
    s = advanceClock(s, 30, asAdmin()).state; // past the 24 h SLA → reminder
    s = advanceClock(s, 60, asAdmin()).state; // a further full SLA → escalation to the next person
    const started = startConversation(s, "e04", asEmployee(s, "e04"));
    s = sendChatMessage(started.state, { conversationId: started.conversationId, text: "can I talk to a real person" }, asEmployee(started.state, "e04"));
    const os = emptyAgentOS();
    syncFromEngine(s, os);
    const types = new Set(os.events.map((e) => e.type));
    expect(types.has("task.overdue")).toBe(true);
    expect(types.has("sla.escalated")).toBe(true);
    expect(types.has("bot.escalated")).toBe(true);
  });
});

describe("runtime safety rails", () => {
  it("delivers events to subscribers and runs allowed tools once (idempotent)", () => {
    const seen: string[] = [];
    const a = agent({
      allowedTools: ["notify"],
      handle: (e) => {
        seen.push(e.type);
        return { actions: [{ tool: "notify", args: { to: "admin", title: "New request", requestId: e.payload.requestId }, idempotencyKey: `notify:${e.payload.requestId}`, reason: "test" }] };
      },
    });
    const s0 = longLeave(base()).state;
    const s1 = runAgents(s0, [a], LATER);
    expect(seen).toEqual(["request.submitted"]);
    const notes = s1.notifications.filter((n) => n.title === "New request");
    expect(notes).toHaveLength(1);
    expect(s1.agentos.actions[0]).toMatchObject({ agentId: "a", tool: "notify", ok: true });
    // Running again (and replaying the same key) does nothing new.
    const s2 = runAgents(s1, [a], LATER);
    expect(s2.notifications.filter((n) => n.title === "New request")).toHaveLength(1);
    expect(s0.agentos.events).toHaveLength(0); // input untouched
  });

  it("blocks and flags a tool the agent is not allowed to use", () => {
    const rogue = agent({ allowedTools: ["log"], handle: () => ({ actions: [{ tool: "createTask", args: { assignee: "e04", title: "x", dueDate: "2027-01-01" }, reason: "test" }] }) });
    const s = runAgents(longLeave(base()).state, [rogue], LATER);
    expect(s.tasks.some((t) => t.title === "x")).toBe(false);
    expect(s.agentos.flags[0]).toMatchObject({ kind: "unauthorized_tool", agentId: "a" });
    expect(eventsOfType(s.agentos, "agent.blocked")).toHaveLength(1);
  });

  it("caps messages per incident and flags it", () => {
    let n = 0;
    const chatty = agent({
      handle: () => ({ messages: Array.from({ length: 30 }, () => ({ to: "human", type: "inform" as const, subject: `note ${n++}`, evidence: [], confidence: 0.5 })) }),
    });
    const s = runAgents(longLeave(base()).state, [chatty], LATER);
    const perIncident = Object.values(Object.groupBy(s.agentos.messages, (m) => m.incidentId));
    expect(Math.max(...perIncident.map((m) => m!.length))).toBe(LIMITS.messagesPerIncident);
    expect(s.agentos.flags.some((f) => f.kind === "message_limit")).toBe(true);
  });

  it("stops ping-pong at 5 hops and suppresses repeated messages (loop detection)", () => {
    let i = 0;
    const ping = agent({ id: "ping", subscribes: ["request.submitted", "agent.message"], handle: () => ({ messages: [{ to: "pong", type: "request", subject: `ping ${i++}`, evidence: [], confidence: 0.9 }] }) });
    const pong = agent({ id: "pong", subscribes: ["agent.message"], handle: () => ({ messages: [{ to: "ping", type: "inform", subject: `pong ${i++}`, evidence: [], confidence: 0.9 }] }) });
    const s = runAgents(longLeave(base()).state, [ping, pong], LATER);
    expect(Math.max(...s.agentos.messages.map((m) => m.hop))).toBe(LIMITS.hopsPerIncident);
    expect(s.agentos.flags.some((f) => f.kind === "hop_limit")).toBe(true);

    const echo = agent({ id: "echo", subscribes: ["request.submitted", "request.status_changed"], handle: () => ({ messages: [{ to: "human", type: "inform", subject: "same", evidence: [], confidence: 1 }] }) });
    const s2 = runAgents(longLeave(base()).state, [echo], LATER);
    expect(s2.agentos.messages.filter((m) => m.subject === "same")).toHaveLength(1);
    expect(s2.agentos.flags.some((f) => f.kind === "loop")).toBe(true);
  });

  it("pins decisions to the policy version in force when the incident started", () => {
    let s = runAgents(longLeave(base()).state, [], LATER);
    s = { ...s, agentos: { ...s.agentos, policyVersion: "v2" } };
    const decider = agent({ subscribes: ["request.status_changed"], allowedTools: ["log"], handle: (e, ctx) => ({ actions: [{ tool: "log", args: { detail: `decided under ${ctx.policyVersion}` }, idempotencyKey: `log:${e.id}`, reason: "test" }] }) });
    // A new status change in the old incident (v1) and a brand-new incident (v2).
    s = submitDocument(s, { employeeId: "e08", documentType: "salary_certificate" }, asEmployee(s, "e08")).state;
    const old = s.requests[s.requests.length - 2]!; // the leave, still in its v1 incident
    s = runAgents({ ...s, audit: [...s.audit, { id: "AUD-x", at: LATER, actor: { type: "manager", id: "e02", name: "Priya Sharma" }, action: "Manager approved", detail: "", requestId: old.id, fromStatus: "pending_approval", toStatus: "approved" }] }, [decider], LATER);
    const byIncident = (inc: string) => s.agentos.actions.filter((a) => a.incidentId === inc).map((a) => a.policyVersion);
    expect(byIncident(`INC-${old.id}`)).toEqual(["v1"]);
    expect(new Set(byIncident(`INC-${s.requests.at(-1)!.id}`))).toEqual(new Set(["v2"]));
  });

  it("an agent's own log notes do not come back to it as events", () => {
    const tasker = agent({ allowedTools: ["createTask"], handle: (e) => ({ actions: [{ tool: "createTask", args: { assignee: "e04", title: "Follow up", dueDate: "2027-01-05", requestId: e.payload.requestId }, reason: "test" }] }) });
    const s = runAgents(longLeave(base()).state, [tasker], LATER);
    expect(s.tasks.filter((t) => t.title === "Follow up")).toHaveLength(1);
    expect(s.agentos.events.some((e) => e.payload.action === "Task created by agent")).toBe(false);
  });
});

describe("migration", () => {
  it("v5 data gets an empty agent board; the seed state round-trips", () => {
    const s = createSeedState(NOW) as unknown as Record<string, unknown>;
    const v5 = { ...s, schemaVersion: 5 };
    delete (v5 as Record<string, unknown>).agentos;
    const r = loadState(JSON.stringify(v5), NOW);
    expect(r.status).toBe("migrated");
    expect(r.state.agentos.events).toEqual([]);
    const ticked = runAgents(r.state, [], NOW);
    expect(loadState(JSON.stringify(ticked), NOW).status).toBe("ok");
  });
});

describe("message delivery follows subscriptions", () => {
  it("a direct message reaches an agent only if it listens for messages; it stays on record either way", async () => {
    const { runAgents } = await import("../runtime");
    const { publishExternal } = await import("../external");
    const { base } = await import("@/lib/engine/__tests__/helpers");
    let deaf = 0;
    const sender = { id: "sender", name: "S", avatar: "", color: "", role: "", subscribes: ["t.go"], allowedTools: ["log"], handle: () => ({ messages: [{ to: "deaf", type: "inform" as const, subject: "hi", evidence: [], confidence: 1 }] }) };
    const deafAgent = { id: "deaf", name: "D", avatar: "", color: "", role: "", subscribes: ["t.other"], allowedTools: ["log"], handle: () => ((deaf += 1), {}) };
    const s = runAgents(publishExternal(base(), { type: "t.go", incidentId: "INC-D", payload: {}, idempotencyKey: "d1" }, "2026-12-17T10:00:00.000Z"), [sender, deafAgent], "2026-12-17T10:00:00.000Z");
    expect(deaf).toBe(0);
    expect(s.agentos.messages.map((m) => m.to)).toEqual(["deaf"]);
  });
});
