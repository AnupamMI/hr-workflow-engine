// Off switches: one per automation and one per agent, each with an owner and a change log. Admin flips them
// (Settings); Platform sees their status. A switched-off automation or agent never fails silently: its work goes
// to a person's queue. Any automation added later starts OFF until someone turns it on.
import { audit } from "@/lib/engine/internal";
import { routeGapsToPeople } from "@/lib/workforce/staffing";
import type { AppState, EngineContext, ISODateTime } from "@/lib/engine/types";

export type AutomationId = "auto_approve" | "provisional_approval" | "auto_issue_documents" | "shift_offers" | "self_heal_reassign";

export interface Automation {
  id: AutomationId;
  label: string;
  /** What it does when on. */
  does: string;
  /** Where the work goes when it is off. */
  whenOff: string;
  /** Who is accountable for it. */
  owner: string;
  /** On by default only for automations that shipped with the first release; anything newer starts OFF. */
  launch: boolean;
}

export const AUTOMATIONS: Automation[] = [
  { id: "auto_approve", label: "Auto-approve", does: "Requests that pass every rule are approved without a person (also precedent approvals).", whenOff: "Requests that pass every rule wait in the approver's queue, marked “Auto-approve is switched off”.", owner: "HR operations", launch: true },
  { id: "provisional_approval", label: "Provisional approval", does: "Urgent sick or emergency leave is approved at once, then checked by HR.", whenOff: "Urgent leave waits in the approver's queue like any other exception.", owner: "HR operations", launch: true },
  { id: "auto_issue_documents", label: "Auto-issued documents", does: "Eligible letters are generated and issued straight away.", whenOff: "Document requests go to HR to check and issue.", owner: "HR operations", launch: true },
  { id: "shift_offers", label: "Shift offers", does: "Staffing gaps list the people the rules allow, ready to offer a shift.", whenOff: "Offers are refused; each staffing gap becomes a card in the HR review queue to arrange cover by hand.", owner: "Operations", launch: true },
  { id: "self_heal_reassign", label: "Self-healing reassign", does: "Steps stuck with someone who left, is away, or is past 2× SLA are reassigned up the chain.", whenOff: "Stuck steps stay put; HR and Admin are notified and a “reassign” card goes to the HR review queue.", owner: "Platform", launch: true },
];

const AGENT_OWNERS: Array<[string, string[]]> = [
  ["Talent acquisition", ["recruiter", "scheduler", "interviewer", "identity", "verifier"]],
  ["HR operations", ["onboarding", "learning", "performance", "org", "helpdesk", "policy"]],
  ["People team", ["pulse", "meetings"]],
  ["Operations", ["ops"]],
];

/** Who is accountable for an agent; anything not listed belongs to Platform. */
export function agentOwner(agentId: string): string {
  return AGENT_OWNERS.find(([, ids]) => ids.includes(agentId))?.[0] ?? "Platform";
}

/** Agents that keep the safety rails running cannot be switched off. */
export const REQUIRED_AGENTS = ["chief", "auditor"];

export interface ControlChange {
  at: ISODateTime;
  by: string;
  target: string;
  label: string;
  to: "on" | "off";
  reason: string;
}

export interface ControlsState {
  automations: Partial<Record<string, boolean>>;
  agentsOff: string[];
  log: ControlChange[];
}

export function controlsOf(state: Pick<AppState, "controls">): ControlsState {
  return state.controls ?? { automations: {}, agentsOff: [], log: [] };
}

/** On only if set on, or (never set) a launch automation. Unknown or newer automations are OFF. */
export function isAutomationOn(state: Pick<AppState, "controls">, id: string): boolean {
  const set = controlsOf(state).automations[id];
  if (typeof set === "boolean") return set;
  return AUTOMATIONS.find((a) => a.id === id)?.launch ?? false;
}

export function isAgentOn(state: Pick<AppState, "controls">, agentId: string): boolean {
  return REQUIRED_AGENTS.includes(agentId) || !controlsOf(state).agentsOff.includes(agentId);
}

function requireAdmin(ctx: EngineContext): void {
  if (ctx.actor.type !== "admin") throw new Error("Only Admin can change off switches.");
}

function record(state: AppState, change: Omit<ControlChange, "at" | "by">, ctx: EngineContext): void {
  const c = controlsOf(state);
  state.controls = { ...c, log: [...c.log, { at: ctx.now, by: ctx.actor.name, ...change }] };
  audit(state, { at: ctx.now, actor: ctx.actor, action: `Switch ${change.to === "on" ? "on" : "off"}: ${change.label}`, detail: change.reason ? `Reason given (${change.reason.length} chars).` : "No reason given." });
}

/** Turn an automation on or off. Returns a new state. */
export function setAutomation(prev: AppState, id: AutomationId, on: boolean, ctx: EngineContext, reason = ""): AppState {
  requireAdmin(ctx);
  const a = AUTOMATIONS.find((x) => x.id === id);
  if (!a) throw new Error(`Unknown automation “${id}”.`);
  if (isAutomationOn(prev, id) === on) return prev;
  const state = structuredClone(prev);
  const c = controlsOf(state);
  state.controls = { ...c, automations: { ...c.automations, [id]: on } };
  record(state, { target: `automation:${id}`, label: a.label, to: on ? "on" : "off", reason: reason.trim() }, ctx);
  if (id === "shift_offers" && !on) routeGapsToPeople(state, ctx.now);
  return state;
}

/** Turn an agent on or off (Chief and Auditor always stay on). */
export function setAgentEnabled(prev: AppState, agentId: string, name: string, on: boolean, ctx: EngineContext, reason = ""): AppState {
  requireAdmin(ctx);
  if (REQUIRED_AGENTS.includes(agentId)) throw new Error(`${name} keeps the safety rails running and cannot be switched off.`);
  if (isAgentOn(prev, agentId) === on) return prev;
  const state = structuredClone(prev);
  const c = controlsOf(state);
  state.controls = { ...c, agentsOff: on ? c.agentsOff.filter((x) => x !== agentId) : [...c.agentsOff, agentId] };
  record(state, { target: `agent:${agentId}`, label: `${name} agent`, to: on ? "on" : "off", reason: reason.trim() }, ctx);
  return state;
}

/** The human queue a switched-off agent's work goes to. */
export function queueForAgent(agentId: string): "hr" | "admin" {
  return ["auditor", "analyst", "ops", "chief", "workflow"].includes(agentId) ? "admin" : "hr";
}

export interface ManualWork {
  /** Stable key: one card per key, however often the work comes up. */
  key: string;
  title: string;
  /** Why a person has it: which switch is off. */
  why: string;
  queue: "hr" | "admin";
  incidentId?: string;
  link?: string;
  agentId?: string;
  requestId?: string;
}

/** Put work a switched-off automation or agent would have done into a person's queue (the review queue). Mutates `state`. */
export function queueForPerson(state: AppState, w: ManualWork, at: ISODateTime): boolean {
  const id = `MAN-${w.key}`;
  if (state.agentos.artifacts.some((a) => a.id === id)) return false;
  state.agentos.artifacts.push({
    id,
    kind: "manual",
    agentId: w.agentId ?? "controls",
    incidentId: w.incidentId ?? id,
    ts: at,
    title: w.title,
    status: "human_review",
    data: { why: w.why, queue: w.queue, ...(w.link ? { link: w.link } : {}), ...(w.requestId ? { requestId: w.requestId } : {}) },
  });
  return true;
}

/** A person marks a "work for a person" card (from a switched-off agent) as handled. */
export function resolveManualCard(prev: AppState, cardId: string, ctx: EngineContext): AppState {
  const card = prev.agentos.artifacts.find((a) => a.id === cardId && a.kind === "manual");
  if (!card) throw new Error(`Unknown card ${cardId}.`);
  if (card.status !== "human_review") return prev;
  const state = structuredClone(prev);
  const c = state.agentos.artifacts.find((a) => a.id === cardId)!;
  c.status = "approved";
  c.data = { ...c.data, handledBy: ctx.actor.name, handledAt: ctx.now };
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Handled by a person", detail: `${cardId}: ${c.title}` });
  return state;
}
