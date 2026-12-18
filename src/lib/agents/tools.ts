// Tools: the only way an agent changes anything. Each wraps an engine command or a log write.
// The runtime checks the agent's allowedTools before calling one (least privilege).
import { audit, nextId } from "@/lib/engine/internal";
import { pushNotification } from "@/lib/engine/lifecycle";
import type { Actor, AppState, ISODateTime, NotificationKind } from "@/lib/engine/types";
import { startJoiner, submitDocument, submitLeave, type DocumentInput, type JoinerInput, type LeaveInput } from "@/lib/engine/engine";
import { heal, type ProblemKind } from "@/lib/engine/heal";
import { AGENT_ACTOR_PREFIX } from "./adapter";
import { nextAgentId as nextAgentIdFor } from "./board";
import type { Agent } from "./types";

export interface ToolContext {
  agent: Agent;
  now: ISODateTime;
  incidentId: string;
  policyVersion: string;
  actor: Actor;
  /** The live agent state (for tools that write artifacts or flags). */
  os: import("./types").AgentOSState;
}

export type Tool = (state: AppState, args: Record<string, unknown>, ctx: ToolContext) => { state: AppState; result: string };

export function agentActor(agent: Pick<Agent, "id" | "name">): Actor {
  return { type: "ai", id: `${AGENT_ACTOR_PREFIX}${agent.id}`, name: `${agent.name} agent` };
}

const str = (v: unknown, name: string): string => {
  if (typeof v !== "string" || !v.trim()) throw new Error(`Missing ${name}.`);
  return v.trim();
};

const registry = new Map<string, Tool>();

export function registerTool(name: string, tool: Tool): void {
  registry.set(name, tool);
}

export function getTool(name: string): Tool | undefined {
  return registry.get(name);
}

export function toolNames(): string[] {
  return [...registry.keys()].sort();
}

/** Copy-on-write helper: tools never mutate the state they were given. (The agent board is not copied.) */
export function mutate(state: AppState, fn: (s: AppState) => string): { state: AppState; result: string } {
  const { agentos, ...rest } = state;
  const next = { ...structuredClone(rest), agentos } as AppState;
  const result = fn(next);
  return { state: next, result };
}

// ---- Core tools (Phase 1). Agents add more in their own modules.

registerTool("notify", (state, args, ctx) =>
  mutate(state, (s) => {
    const to = str(args.to, "recipient");
    const title = str(args.title, "title");
    pushNotification(s, {
      at: ctx.now,
      to,
      kind: (args.kind as NotificationKind) ?? "task",
      title,
      body: typeof args.body === "string" ? args.body : "",
      ...(typeof args.requestId === "string" ? { requestId: args.requestId } : {}),
      ...(typeof args.link === "string" && args.link.startsWith("/") ? { link: args.link } : {}),
    });
    return `Notified ${to}: ${title}`;
  }),
);

registerTool("createTask", (state, args, ctx) =>
  mutate(state, (s) => {
    const assignee = str(args.assignee, "assignee");
    const title = str(args.title, "title");
    // Empty due date = "Not specified" (e.g. a meeting action with an owner but no date).
    const dueDate = typeof args.dueDate === "string" ? args.dueDate.trim() : "";
    const id = nextId(s, "TASK");
    s.tasks.push({ id, requestId: typeof args.requestId === "string" ? args.requestId : "", assignee, title, dueDate, status: "open", createdAt: ctx.now });
    audit(s, { at: ctx.now, actor: ctx.actor, action: "Task created by agent", detail: `${id} for ${assignee}: ${title} (due ${dueDate || "not specified"}).`, ...(typeof args.requestId === "string" ? { requestId: args.requestId } : {}) });
    return `Created ${id} for ${assignee}, due ${dueDate || "not specified"}`;
  }),
);

registerTool("log", (state, args, ctx) =>
  mutate(state, (s) => {
    const detail = str(args.detail, "detail");
    audit(s, { at: ctx.now, actor: ctx.actor, action: typeof args.action === "string" ? args.action : "Agent note", detail, ...(typeof args.requestId === "string" ? { requestId: args.requestId } : {}) });
    return detail;
  }),
);

// ---- Tools added for the Phase 2 roster.

registerTool("saveArtifact", (state, args, ctx) => {
  const kind = str(args.kind, "kind");
  const title = str(args.title, "title");
  const id = typeof args.id === "string" ? args.id : nextAgentIdFor(ctx.os, "ART");
  const existing = ctx.os.artifacts.find((a) => a.id === id);
  const art = {
    id,
    kind,
    agentId: ctx.agent.id,
    incidentId: ctx.incidentId,
    ts: ctx.now,
    title,
    ...(typeof args.status === "string" ? { status: args.status as never } : {}),
    data: (args.data as Record<string, unknown>) ?? {},
  };
  if (existing) Object.assign(existing, art);
  else ctx.os.artifacts.push(art);
  return { state, result: `${existing ? "Updated" : "Saved"} ${kind} “${title}” (${id})` };
});

/** SIMULATED email: written to the integrations log, never sent. Recipient shown by name only. */
registerTool("email", (state, args, ctx) =>
  mutate(state, (s) => {
    const to = str(args.to, "recipient");
    const subject = str(args.subject, "subject");
    s.integrations.push({
      id: nextId(s, "INT"),
      at: ctx.now,
      system: "email",
      operation: "sendEmail",
      requestId: typeof args.requestId === "string" ? args.requestId : "",
      employeeId: typeof args.employeeId === "string" ? args.employeeId : "",
      status: "success",
      durationMs: 0,
      simulated: true,
      detail: `SIMULATED email to ${to}: ${subject}`,
    });
    return `SIMULATED email to ${to}: ${subject}`;
  }),
);

registerTool("flag", (state, args, ctx) => {
  const detail = str(args.detail, "detail");
  ctx.os.flags.push({ id: nextAgentIdFor(ctx.os, "FLAG"), ts: ctx.now, kind: "anomaly", agentId: ctx.agent.id, incidentId: ctx.incidentId, detail });
  return { state, result: `Flagged: ${detail}` };
});

registerTool("engine.submitLeave", (state, args, ctx) => {
  const r = submitLeave(state, args as unknown as LeaveInput, { now: ctx.now, actor: ctx.actor });
  const req = r.state.requests.find((x) => x.id === r.requestId)!;
  return { state: { ...r.state, agentos: state.agentos }, result: `Submitted ${r.requestId} → ${req.status.replace("_", " ")}` };
});

registerTool("engine.startJoiner", (state, args, ctx) => {
  const r = startJoiner(state, args as unknown as JoinerInput, { now: ctx.now, actor: ctx.actor });
  return { state: { ...r.state, agentos: state.agentos }, result: `Started joiner workflow ${r.requestId}` };
});

registerTool("engine.submitDocument", (state, args, ctx) => {
  const r = submitDocument(state, args as unknown as DocumentInput, { now: ctx.now, actor: ctx.actor });
  return { state: { ...r.state, agentos: state.agentos }, result: `Requested document ${r.requestId}` };
});

/** Self-healing repair (src/lib/engine/heal.ts). The result is the one-sentence explanation shown in the Office. */
registerTool("engine.heal", (state, args, ctx) => {
  const r = heal(state, str(args.requestId, "requestId"), str(args.kind, "kind") as ProblemKind, ctx.now, ctx.actor);
  return { state: r.state, result: r.explanation };
});

/** SIMULATED HRIS feed: record that someone has left (status + last day). Never edits anything else. */
registerTool("hris.applySync", (state, args, ctx) =>
  mutate(state, (s) => {
    const id = str(args.employeeId, "employeeId");
    const lastDay = str(args.lastDay, "lastDay");
    const e = s.employees.find((x) => x.id === id);
    if (!e) throw new Error(`Unknown employee ${id}`);
    if (lastDay > ctx.now.slice(0, 10)) throw new Error("A future last day is a resignation, not a leaver record.");
    if (e.status === "left") return `${e.name} already recorded as left`;
    e.status = "left";
    e.lastDay = lastDay;
    audit(s, { at: ctx.now, actor: ctx.actor, action: "HRIS sync (SIMULATED)", detail: `${e.name}: left, last day ${lastDay}` });
    return `HRIS (SIMULATED): ${e.name} left on ${lastDay}`;
  }),
);

