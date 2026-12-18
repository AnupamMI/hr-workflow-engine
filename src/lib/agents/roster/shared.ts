// Small helpers shared by the roster.
import type { AppState, Employee } from "@/lib/engine/types";
import type { AgentEvent } from "../types";

export const words = (text: string) => text.toLowerCase().match(/[a-z0-9₹']+/g) ?? [];

export function hasAny(text: string, keywords: string[]): string[] {
  const t = ` ${text.toLowerCase()} `;
  return keywords.filter((k) => t.includes(k.toLowerCase()));
}

export function str(e: AgentEvent, key: string): string {
  const v = e.payload[key];
  return typeof v === "string" ? v : "";
}

export function addDaysISO(iso: string, n: number): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The person who runs a department: someone in it whose manager is outside it (or nobody). */
export function departmentHead(state: AppState, departmentId: string): Employee | undefined {
  const inDept = state.employees.filter((e) => e.departmentId === departmentId && e.status !== "left");
  return inDept.find((e) => !e.managerId || !inDept.some((x) => x.id === e.managerId)) ?? inDept[0];
}

export function findEmployeeByName(state: AppState, name: string): Employee | undefined {
  const n = name.trim().toLowerCase();
  if (!n) return undefined;
  return state.employees.find((e) => e.name.toLowerCase() === n) ?? state.employees.find((e) => e.name.toLowerCase().split(" ")[0] === n);
}
