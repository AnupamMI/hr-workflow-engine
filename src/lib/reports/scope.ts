// Who may export what, whose rows they get, and which values are masked. Used by every way data leaves the app:
// page downloads, scheduled (SIMULATED) emails, the Google Sheets feed and the MCP server.
import type { AppState } from "@/lib/engine/types";
import type { Role } from "@/lib/store/store";
import type { Cell, Channel, Scope, Sensitivity, SourceId, Viewer } from "./types";

/** Employee = own data, manager = own + direct reports, HR/Admin = everyone. Missing role = not allowed. */
export const ACCESS: Record<SourceId, Partial<Record<Role, Scope>>> = {
  employees: { employee: "self", manager: "team", hr: "all", admin: "all" },
  requests: { employee: "self", manager: "team", hr: "all", admin: "all" },
  attendance: { employee: "self", manager: "team", hr: "all", admin: "all" },
  leave_balances: { employee: "self", manager: "team", hr: "all", admin: "all" },
  payroll: { employee: "self", hr: "all", admin: "all" },
  hiring: { hr: "all", admin: "all" },
  audit: { admin: "all" },
  headcount: { manager: "team", hr: "all", admin: "all" },
  attendance_exceptions: { manager: "team", hr: "all", admin: "all" },
  leave_liability: { hr: "all", admin: "all" },
  hiring_funnel: { hr: "all", admin: "all" },
};

export function scopeFor(source: SourceId, role: Role): Scope | null {
  return ACCESS[source][role] ?? null;
}

export function canExport(source: SourceId, role: Role): boolean {
  return scopeFor(source, role) !== null;
}

export const SCOPE_LABEL: Record<Scope, string> = { self: "Your own data", team: "You and your direct reports", all: "Everyone" };

/** Employee ids in scope, or null for everyone. */
export function peopleInScope(state: AppState, viewer: Viewer, scope: Scope): Set<string> | null {
  if (scope === "all") return null;
  if (scope === "self") return new Set([viewer.id]);
  return new Set([viewer.id, ...state.employees.filter((e) => e.managerId === viewer.id).map((e) => e.id)]);
}

/** Sheets and MCP take data out of the app: no names, salaries or contact details go there. */
export function isExternal(channel: Channel): boolean {
  return channel === "sheets" || channel === "mcp";
}

/**
 * Whether a sensitive value may be shown as it is. Names: inside the app only. Salary and contact: in a download,
 * to HR, or to the person it belongs to. Scheduled emails always mask them (the attachment travels).
 */
export function reveals(kind: Sensitivity, viewer: Viewer, channel: Channel, owner?: string): boolean {
  if (isExternal(channel)) return false;
  if (kind === "name") return true;
  if (channel !== "download") return false;
  return viewer.role === "hr" || (owner !== undefined && owner === viewer.id && viewer.role !== "admin");
}

/** "Kavya Sharma" → "K.S." */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => `${w[0]!.toUpperCase()}.`)
    .join("");
}

/** "kavya.sharma@x.example" → "k•••@x.example" */
export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  return at > 0 ? `${email[0]}•••${email.slice(at)}` : "•••";
}

export const MASKED = "masked";

export function maskValue(kind: Sensitivity, value: Cell): Cell {
  if (value === null || value === "") return value;
  if (kind === "name") return initials(String(value));
  if (kind === "contact") return maskEmail(String(value));
  return MASKED;
}
