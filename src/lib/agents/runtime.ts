// Delivers board events to agents and applies their output under the safety rails:
// least privilege, idempotent actions, per-incident message/hop caps, loop detection, policy-version pinning.
import type { AppState, ISODateTime } from "@/lib/engine/types";
import { syncFromEngine } from "./adapter";
import { emptyAgentOS, nextAgentId, publish } from "./board";
import { expireBallots, recallSnoozedCalls } from "./consensus";
import { agentActor, getTool } from "./tools";
import { isAgentOn, queueForAgent, queueForPerson } from "@/lib/controls/switches";
import { LIMITS, type Agent, type AgentEvent, type AgentMessage, type AgentOSState, type Flag } from "./types";

/** Safety valve against runaway processing in one tick. */
const MAX_DELIVERIES_PER_TICK = 2000;

export function pinnedVersion(os: AgentOSState, incidentId: string): string {
  return os.events.find((e) => e.incidentId === incidentId)?.policyVersion ?? os.policyVersion;
}

function flag(os: AgentOSState, f: Omit<Flag, "id">): void {
  os.flags.push({ id: nextAgentId(os, "FLAG"), ...f });
}

function recipients(os: AgentOSState, agents: Agent[], ev: AgentEvent): { agent: Agent; message?: AgentMessage }[] {
  if (ev.type === "agent.message") {
    const m = os.messages.find((x) => x.id === ev.payload.messageId);
    if (!m) return [];
    // An agent receives messages only if it listens for them; a reply to one that doesn't stays on record (feed).
    return agents
      .filter((a) => a.id !== m.from && a.subscribes.includes("agent.message") && (m.to === a.id || m.to === "*"))
      .map((agent) => ({ agent, message: m }));
  }
  const from = typeof ev.payload.agentId === "string" ? ev.payload.agentId : undefined;
  return agents.filter((a) => (a.subscribes.includes(ev.type) || a.subscribes.includes("*")) && a.id !== from).map((agent) => ({ agent }));
}

function deliver(state: AppState, os: AgentOSState, agents: Agent[], ev: AgentEvent, now: ISODateTime): AppState {
  const policyVersion = pinnedVersion(os, ev.incidentId);
  for (const { agent, message } of recipients(os, agents, ev)) {
    // Off switch: a switched-off agent does nothing. Real work it would have picked up goes to a person's queue
    // (one card per incident); chatter between agents and votes are simply not answered (an abstention).
    if (!isAgentOn(state, agent.id)) {
      if (!ev.type.startsWith("agent.") && !ev.type.startsWith("vote.")) {
        queueForPerson(
          { ...state, agentos: os },
          { key: `off-${agent.id}-${ev.incidentId}`, title: `${agent.name} agent is off: “${ev.type.replace(/[._]/g, " ")}” needs a person`, why: `${agent.name} agent is switched off, so its work comes to a person. It would have: ${agent.role}`, queue: queueForAgent(agent.id), incidentId: ev.incidentId, agentId: agent.id },
          now,
        );
      }
      continue;
    }
    let out;
    try {
      out = agent.handle(ev, { state, now, policyVersion, message });
    } catch (e) {
      flag(os, { ts: now, kind: "tool_error", agentId: agent.id, incidentId: ev.incidentId, detail: `handle() threw: ${(e as Error).message}` });
      continue;
    }

    for (const call of out.actions ?? []) {
      const key = call.idempotencyKey ?? `${agent.id}:${call.tool}:${ev.id}`;
      if (os.actions.some((a) => a.key === key)) continue; // idempotent: already done
      if (!agent.allowedTools.includes(call.tool)) {
        flag(os, { ts: now, kind: "unauthorized_tool", agentId: agent.id, incidentId: ev.incidentId, detail: `${agent.name} tried “${call.tool}”, which it is not allowed to use. Blocked.` });
        publish(os, {
          type: "agent.blocked",
          incidentId: ev.incidentId,
          idempotencyKey: `blocked:${key}`,
          actor: { type: "system", id: "runtime", name: "Runtime" },
          ts: now,
          policyVersion,
          payload: { agentId: agent.id, tool: call.tool, reason: call.reason },
        });
        continue;
      }
      const tool = getTool(call.tool);
      let ok = false;
      let result: string;
      try {
        if (!tool) throw new Error(`No tool “${call.tool}”.`);
        const r = tool(state, call.args, { agent, now, incidentId: ev.incidentId, policyVersion, actor: agentActor(agent), os });
        state = { ...r.state, agentos: os };
        ok = true;
        result = r.result;
      } catch (e) {
        result = (e as Error).message;
        flag(os, { ts: now, kind: "tool_error", agentId: agent.id, incidentId: ev.incidentId, detail: `${call.tool}: ${result}` });
      }
      os.actions.push({ key, agentId: agent.id, tool: call.tool, incidentId: ev.incidentId, eventId: ev.id, policyVersion, ts: now, ok, result });
      publish(os, {
        type: "agent.action",
        incidentId: ev.incidentId,
        idempotencyKey: `act:${key}`,
        actor: { type: "agent", id: agent.id, name: agent.name },
        ts: now,
        policyVersion,
        payload: { agentId: agent.id, tool: call.tool, ok, result, reason: call.reason, ...(typeof call.args.requestId === "string" ? { requestId: call.args.requestId } : {}) },
      });
    }

    for (const m of out.messages ?? []) {
      const inIncident = os.messages.filter((x) => x.incidentId === ev.incidentId);
      const hop = (message?.hop ?? 0) + 1;
      if (inIncident.length >= LIMITS.messagesPerIncident) {
        if (!os.flags.some((f) => f.kind === "message_limit" && f.incidentId === ev.incidentId)) {
          flag(os, { ts: now, kind: "message_limit", agentId: agent.id, incidentId: ev.incidentId, detail: `Stopped at ${LIMITS.messagesPerIncident} messages for this incident; handing to a person.` });
          publish(os, { type: "agent.limit", incidentId: ev.incidentId, idempotencyKey: `limit:msg:${ev.incidentId}`, actor: { type: "system", id: "runtime", name: "Runtime" }, ts: now, policyVersion, payload: { limit: "messages" } });
        }
        continue;
      }
      if (hop > LIMITS.hopsPerIncident) {
        flag(os, { ts: now, kind: "hop_limit", agentId: agent.id, incidentId: ev.incidentId, detail: `Message chain reached ${LIMITS.hopsPerIncident} hops; “${m.subject}” not sent.` });
        continue;
      }
      if (inIncident.some((x) => x.from === agent.id && x.to === m.to && x.type === m.type && x.subject === m.subject)) {
        flag(os, { ts: now, kind: "loop", agentId: agent.id, incidentId: ev.incidentId, detail: `Repeated message “${m.subject}” to ${m.to} suppressed (loop).` });
        continue;
      }
      const msg: AgentMessage = { ...m, confidence: Math.max(0, Math.min(1, m.confidence)), id: nextAgentId(os, "MSG"), from: agent.id, ts: now, incidentId: ev.incidentId, hop };
      os.messages.push(msg);
      publish(os, {
        type: "agent.message",
        incidentId: ev.incidentId,
        idempotencyKey: `msg:${msg.id}`,
        actor: { type: "agent", id: agent.id, name: agent.name },
        ts: now,
        policyVersion,
        payload: { messageId: msg.id, from: msg.from, to: msg.to, type: msg.type, subject: msg.subject, hop, agentId: agent.id, ...(msg.riskTags?.length ? { riskTags: msg.riskTags } : {}) },
      });
    }
  }
  return state;
}

/**
 * One tick: read new engine activity onto the board, then deliver every pending event (and the events that
 * creates) to the agents. Returns a new state; the input is not changed.
 */
export function runAgents(prev: AppState, agents: Agent[], now: ISODateTime): AppState {
  const os: AgentOSState = structuredClone(prev.agentos ?? emptyAgentOS());
  let state: AppState = { ...prev, agentos: os };
  syncFromEngine(state, os);
  expireBallots(os, now); // voters who missed the deadline abstain; the ballot is counted
  recallSnoozedCalls(os, now); // "Later" calls ring again once the SLA has passed
  let n = 0;
  while (os.pending.length && n++ < MAX_DELIVERIES_PER_TICK) {
    const id = os.pending.shift()!;
    const ev = os.events.find((e) => e.id === id);
    if (ev) state = deliver(state, os, agents, ev, now);
    // Engine changes made by tools (e.g. a status change) become events on the next sync.
    syncFromEngine(state, os);
  }
  return { ...state, agentos: os };
}
