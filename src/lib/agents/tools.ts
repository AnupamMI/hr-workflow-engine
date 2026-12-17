// Tools: the only way an agent changes anything. Each wraps an engine command or a log write.
// The runtime checks the agent's allowedTools before calling one (least privilege).
import { audit, nextId } from "@/lib/engine/internal";
import { pushNotification } from "@/lib/engine/lifecycle";
import type { Actor, AppState, ISODateTime, NotificationKind } from "@/lib/engine/types";
import { AGENT_ACTOR_PREFIX } from "./adapter";
import type { Agent } from "./types";

export interface ToolContext {
  agent: Agent;
  now: ISODateTime;
  incidentId: string;
  policyVersion: string;
  actor: Actor;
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

/** Copy-on-write helper: tools never mutate the state they were given. */
function mutate(state: AppState, fn: (s: AppState) => string): { state: AppState; result: string } {
  const next = structuredClone(state);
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
    });
    return `Notified ${to}: ${title}`;
  }),
);

registerTool("createTask", (state, args, ctx) =>
  mutate(state, (s) => {
    const assignee = str(args.assignee, "assignee");
    const title = str(args.title, "title");
    const dueDate = str(args.dueDate, "due date");
    const id = nextId(s, "TASK");
    s.tasks.push({ id, requestId: typeof args.requestId === "string" ? args.requestId : "", assignee, title, dueDate, status: "open", createdAt: ctx.now });
    audit(s, { at: ctx.now, actor: ctx.actor, action: "Task created by agent", detail: `${id} for ${assignee}: ${title} (due ${dueDate}).`, ...(typeof args.requestId === "string" ? { requestId: args.requestId } : {}) });
    return `Created ${id} for ${assignee}, due ${dueDate}`;
  }),
);

registerTool("log", (state, args, ctx) =>
  mutate(state, (s) => {
    const detail = str(args.detail, "detail");
    audit(s, { at: ctx.now, actor: ctx.actor, action: typeof args.action === "string" ? args.action : "Agent note", detail, ...(typeof args.requestId === "string" ? { requestId: args.requestId } : {}) });
    return detail;
  }),
);
