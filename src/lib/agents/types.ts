// AgentOS core types: events on the board, messages between agents, agents, and the state the layer keeps.
import type { AppState, ISODateTime } from "@/lib/engine/types";

export type EventType =
  | "request.submitted"
  | "request.status_changed"
  | "task.overdue"
  | "sla.escalated"
  | "document.issued"
  | "bot.escalated"
  | "call.placed"
  | "agent.message"
  | "agent.action"
  | "agent.blocked"
  | "agent.limit"
  | (string & {}); // agents and scenarios may add their own types

export interface EventActor {
  type: "engine" | "agent" | "human" | "system" | "external";
  id: string;
  name: string;
}

export interface AgentEvent<P = Record<string, unknown>> {
  id: string;
  type: EventType;
  incidentId: string;
  /** Publishing the same key twice is a no-op: the first event wins. */
  idempotencyKey: string;
  actor: EventActor;
  payload: P;
  /** Policy version in force when the event was published; decisions on it are pinned to this. */
  policyVersion: string;
  ts: ISODateTime;
  /** Hash of the previous event ("0"×64 for the first): any edit breaks the chain. */
  prevHash: string;
  hash: string;
}

export type MessageType = "inform" | "request" | "propose" | "vote" | "escalate";

export interface Evidence {
  label: string;
  /** e.g. a request id, a policy section, an event id. */
  ref?: string;
  value?: string;
}

export interface AgentMessage {
  id: string;
  from: string;
  /** An agent id, or "*" for everyone subscribed to agent messages, or "human". */
  to: string;
  type: MessageType;
  subject: string;
  body?: string;
  evidence: Evidence[];
  /** 0–1 */
  confidence: number;
  ts: ISODateTime;
  incidentId: string;
  /** How many messages led to this one within the incident (0 = reacting to a non-message event). */
  hop: number;
  /** Risk tags (e.g. "angry_employee", "red_zone"). Any tag makes the Chief call a vote (red zones go straight to a person). */
  riskTags?: string[];
}

/** One agent's vote. Weight is set by the system (VOTE_WEIGHTS), never by the voter. */
export interface Vote {
  agentId: string;
  /** 0–1; undefined = abstained. */
  risk?: number;
  weight: number;
  reason: string;
  ts: ISODateTime;
  abstained?: "chose" | "timeout";
}

export type BallotOutcome = "autonomous" | "escalate" | "human";

export interface Ballot {
  id: string;
  incidentId: string;
  subject: string;
  riskTags: string[];
  voters: string[];
  votes: Vote[];
  evidence: Evidence[];
  recommendedAction: string;
  /** The request in this incident was approved provisionally, which policy allows. */
  provisional: boolean;
  openedAt: ISODateTime;
  deadline: ISODateTime;
  status: "open" | "closed";
  closedAt?: ISODateTime;
  /** Weighted mean risk of the votes cast. */
  score?: number;
  threshold: number;
  outcome?: BallotOutcome;
  /** Plain reason for the outcome, e.g. "score 0.76 ≥ threshold 0.70". */
  why?: string;
  /** Machine key for the reason: below_threshold | threshold | split | no_quorum. */
  reasonKind?: string;
}

export interface AgentSettings {
  /** Weighted risk at or above this escalates to a person (Admin; default 0.7). */
  escalateThreshold: number;
  /** Fewer votes cast than this → a person decides. */
  quorum: number;
  /** Voters who have not answered by then abstain. */
  voteTimeoutMinutes: number;
}

export interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
  /** Defaults to agentId:tool:eventId. Same key twice → done once. */
  idempotencyKey?: string;
  reason: string;
}

export interface AgentOutput {
  actions?: ToolCall[];
  messages?: Array<Omit<AgentMessage, "id" | "from" | "ts" | "incidentId" | "hop">>;
}

export interface AgentContext {
  /** Read-only view of the app state at delivery time. */
  state: Readonly<AppState>;
  now: ISODateTime;
  /** The version the incident is pinned to. */
  policyVersion: string;
  /** The message, when the event is an agent.message. */
  message?: AgentMessage;
}

export interface Agent {
  id: string;
  name: string;
  /** Emoji or short glyph shown in the office. */
  avatar: string;
  /** CSS colour for the avatar ring. */
  color: string;
  /** Which brief item this agent serves, e.g. "#7". */
  brief?: string;
  role: string;
  subscribes: EventType[];
  /** Least privilege: the only tools this agent may call. */
  allowedTools: string[];
  handle(event: AgentEvent, ctx: AgentContext): AgentOutput;
}

export interface Flag {
  id: string;
  ts: ISODateTime;
  kind: "unauthorized_tool" | "message_limit" | "hop_limit" | "loop" | "duplicate_action" | "tool_error" | "anomaly";
  agentId?: string;
  incidentId: string;
  detail: string;
}

export interface ActionRecord {
  key: string;
  agentId: string;
  tool: string;
  incidentId: string;
  eventId: string;
  policyVersion: string;
  ts: ISODateTime;
  ok: boolean;
  result: string;
}

/** Something an agent produced for people to see: a fit-score table, survey themes, a review draft… */
export interface Artifact {
  id: string;
  kind: string;
  agentId: string;
  incidentId: string;
  ts: ISODateTime;
  title: string;
  /** Pipeline / sign-off state where relevant. */
  status?: "draft" | "ready" | "approved" | "rejected" | "needs_info" | "human_review";
  data: Record<string, unknown>;
}

export interface AgentOSState {
  events: AgentEvent[];
  artifacts: Artifact[];
  messages: AgentMessage[];
  actions: ActionRecord[];
  flags: Flag[];
  /** How far the adapter has read the engine's logs. */
  cursor: { audit: number; documents: number };
  /** Events published but not yet delivered to agents. */
  pending: string[];
  policyVersion: string;
  seq: number;
  ballots: Ballot[];
  settings: AgentSettings;
  /** Red-team report card runs (Extra B3), newest last. */
  redteam?: import("./redteam").RedTeamRun[];
}

export const DEFAULT_AGENT_SETTINGS: AgentSettings = { escalateThreshold: 0.7, quorum: 2, voteTimeoutMinutes: 15 };

export const LIMITS = { messagesPerIncident: 20, hopsPerIncident: 5 } as const;
