// Small helpers shared by engine modules. Functions here mutate the (already cloned) draft state.
import type {
  Actor,
  AppState,
  AuditEntry,
  Employee,
  EngineContext,
  HRRequest,
  IntegrationLogEntry,
  RuleId,
  SystemId,
  TimelineEntry,
  WorkflowDefinition,
  WorkflowId,
} from "./types";

export const SYSTEM_ACTOR: Actor = { type: "system", id: "engine", name: "Workflow engine" };
export const AI_ACTOR: Actor = { type: "ai", id: "ai-assist", name: "AI assist (demo)" };

export function clone<T>(value: T): T {
  return structuredClone(value);
}

export function nextId(state: AppState, prefix: string): string {
  state.seq += 1;
  return `${prefix}-${state.seq}`;
}

export function audit(
  state: AppState,
  entry: Omit<AuditEntry, "id">,
): AuditEntry {
  const full: AuditEntry = { id: nextId(state, "AUD"), ...entry };
  state.audit.push(full);
  return full;
}

export function logIntegration(
  state: AppState,
  entry: Omit<IntegrationLogEntry, "id" | "simulated">,
): IntegrationLogEntry {
  const full: IntegrationLogEntry = { id: nextId(state, "INT"), simulated: true, ...entry };
  state.integrations.push(full);
  return full;
}

export function addTimeline(req: HRRequest, stage: TimelineEntry["stage"], at: string, note: string): void {
  req.timeline.push({ stage, at, note });
}

export function getEmployee(state: AppState, id: string): Employee | undefined {
  return state.employees.find((e) => e.id === id);
}

export function requireEmployee(state: AppState, id: string): Employee {
  const e = getEmployee(state, id);
  if (!e) throw new Error(`Unknown employee: ${id}`);
  return e;
}

export function getRequest(state: AppState, id: string): HRRequest | undefined {
  return state.requests.find((r) => r.id === id);
}

export function requireRequest(state: AppState, id: string): HRRequest {
  const r = getRequest(state, id);
  if (!r) throw new Error(`Unknown request: ${id}`);
  return r;
}

export function getWorkflow(state: AppState, id: WorkflowId): WorkflowDefinition {
  const wf = state.workflows.find((w) => w.id === id);
  if (!wf) throw new Error(`Unknown workflow: ${id}`);
  return wf;
}

export function isStepEnabled(state: AppState, workflowId: WorkflowId, stepId: string): boolean {
  const wf = getWorkflow(state, workflowId);
  const step = wf.steps.find((s) => s.id === stepId);
  if (step?.locked) return true;
  return state.config.steps[workflowId]?.[stepId] !== false;
}

/** Deterministic pseudo-latency for a simulated system call (ms). */
export function simulatedLatency(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 150 + (Math.abs(h) % 900);
}

export const SYSTEM_LABELS: Record<SystemId, string> = {
  hris: "HR system",
  it: "IT / Identity",
  payroll: "Payroll",
  learning: "Learning platform",
  email: "Email / notifications",
  voice: "Voice calls (Exotel/Twilio-style)",
};

export const RULE_LABELS: Record<RuleId, string> = {
  "leave.validDates": "Valid dates",
  "leave.balance": "Leave balance",
  "leave.maxDays": "Auto-approve max days",
  "leave.teamClash": "Team clash limit",
  "leave.overlap": "No overlapping leave",
  "leave.notice": "Minimum notice",
  "leave.saleMode": "Sale-mode leave",
  "document.autoIssue": "Document auto-issue",
  "document.eligibility": "Document eligibility",
  "joiner.salaryBand": "Salary within band",
  "joiner.budget": "Within headcount budget",
  "mover.salaryBand": "Salary within band",
  "mover.managerValid": "Valid new manager",
  "leaver.noticeServed": "Notice period served",
  "ai.confidence": "AI confidence",
  "risk.humanRequired": "High risk: person must approve",
  "control.switchedOff": "Automation switched off",
  "bot.handoff": "Help bot handed over",
  "document.duplicate": "No duplicate open request",
  "connector.failed": "Connector failure (simulated)",
};

export function formatINR(amount: number): string {
  if (amount >= 100_000) return `₹${(amount / 100_000).toFixed(amount % 100_000 === 0 ? 0 : 1)}L`;
  return `₹${amount.toLocaleString("en-IN")}`;
}

export function ctxRandom(ctx: EngineContext): () => number {
  return ctx.random ?? Math.random;
}
