// Thin adapter: turns what the workflow engine already writes (activity log, issued documents) into board events.
// The engine is not changed; this reads new entries since a cursor.
import type { AppState, AuditEntry } from "@/lib/engine/types";
import { publish } from "./board";
import type { AgentOSState, EventActor, EventType } from "./types";

/** Agents act as actor type "ai" with an id starting "agent:"; their entries are not echoed back as events. */
export const AGENT_ACTOR_PREFIX = "agent:";

export function incidentFor(requestId?: string): string {
  return requestId ? `INC-${requestId}` : "INC-general";
}

function actorOf(a: AuditEntry["actor"]): EventActor {
  const type: EventActor["type"] = a.type === "system" || a.type === "ai" ? "engine" : "human";
  return { type, id: a.id, name: a.name };
}

function classify(a: AuditEntry): EventType | null {
  if (a.toStatus) return a.fromStatus ? "request.status_changed" : "request.submitted";
  if (a.action === "Overdue reminder sent") return "task.overdue";
  if (/^Escalated|^Re-routed|SLA missed/.test(a.action)) return "sla.escalated";
  if (a.action === "Help bot handed over to a person") return "bot.escalated";
  if (/call placed/i.test(a.action)) return "call.placed";
  return null;
}

/** Publish events for engine activity since the last sync. Mutates `os` (a working copy). Returns events added. */
export function syncFromEngine(state: AppState, os: AgentOSState): number {
  const before = os.events.length;
  const audit = state.audit;
  for (let i = os.cursor.audit; i < audit.length; i++) {
    const a = audit[i]!;
    if (a.actor.id.startsWith(AGENT_ACTOR_PREFIX)) continue;
    const type = classify(a);
    if (!type) continue;
    const req = a.requestId ? state.requests.find((r) => r.id === a.requestId) : undefined;
    publish(os, {
      type,
      incidentId: incidentFor(a.requestId),
      idempotencyKey: `audit:${a.id}`,
      actor: actorOf(a.actor),
      ts: a.at,
      payload: {
        auditId: a.id,
        action: a.action,
        ...(a.requestId ? { requestId: a.requestId } : {}),
        ...(req ? { requestType: req.type, employeeId: req.employeeId, priority: req.priority, status: req.status } : {}),
        ...(a.fromStatus !== undefined ? { fromStatus: a.fromStatus } : {}),
        ...(a.toStatus ? { toStatus: a.toStatus } : {}),
        ...(a.system ? { system: a.system } : {}),
      },
    });
  }
  os.cursor.audit = audit.length;
  for (let i = os.cursor.documents; i < state.documents.length; i++) {
    const d = state.documents[i]!;
    publish(os, {
      type: "document.issued",
      incidentId: incidentFor(d.requestId),
      idempotencyKey: `doc:${d.id}`,
      actor: { type: "engine", id: "documents", name: "Documents" },
      ts: d.issuedAt,
      // Metadata only: never the letter text.
      payload: { documentId: d.id, documentType: d.documentType, refNo: d.refNo, employeeId: d.employeeId, requestId: d.requestId },
    });
  }
  os.cursor.documents = state.documents.length;
  return os.events.length - before;
}
