// Compliance calendar: filings per company, certificate expiries, policy acknowledgements. Deterministic from state
// and today's date; HR marks items done, employees acknowledge the active policy version.
import { ACK_WITHIN_DAYS, CERTIFICATES, DUE_SOON_DAYS, FILINGS, NOT_ACKNOWLEDGED } from "@/data/compliance";
import { addDays, dateOf, diffDays } from "@/lib/engine/dates";
import { audit, getEmployee } from "@/lib/engine/internal";
import type { AppState, EngineContext, ISODate, ISODateTime } from "@/lib/engine/types";
import { activeVersion } from "@/lib/policy/versions";

export interface Certificate {
  id: string;
  employeeId: string;
  name: string;
  expires: ISODate;
}

export interface ComplianceState {
  /** itemId → when and by whom it was done. */
  done: Array<{ itemId: string; at: ISODateTime; by: string }>;
  acks: Array<{ employeeId: string; version: string; at: ISODateTime }>;
  certificates: Certificate[];
}

export type ItemStatus = "done" | "overdue" | "due_soon" | "upcoming";
export interface ComplianceItem {
  id: string;
  kind: "filing" | "certificate" | "acknowledgement";
  title: string;
  companyId?: string;
  employeeId?: string;
  due: ISODate;
  owner: string;
  status: ItemStatus;
  why: string;
  detail?: string;
}

export const emptyCompliance = (): ComplianceState => ({ done: [], acks: [], certificates: [] });

const monthKey = (d: ISODate) => d.slice(0, 7);
const addMonths = (m: string, n: number) => {
  const [y, mo] = m.split("-").map(Number) as [number, number];
  const t = y * 12 + (mo - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
};

function status(due: ISODate, today: ISODate, done: boolean): ItemStatus {
  if (done) return "done";
  if (due < today) return "overdue";
  return diffDays(today, due) <= DUE_SOON_DAYS ? "due_soon" : "upcoming";
}

/** Items due in [today − 45 days, today + 60 days], plus anything still overdue. */
export function complianceCalendar(state: AppState, now: ISODateTime): ComplianceItem[] {
  const today = dateOf(now);
  const from = addDays(today, -45);
  const to = addDays(today, 60);
  const c = state.compliance ?? emptyCompliance();
  const isDone = (id: string) => c.done.some((d) => d.itemId === id);
  const items: ComplianceItem[] = [];
  for (const co of state.companies) {
    for (const f of FILINGS) {
      const dues: ISODate[] = [];
      if (f.every === "monthly") for (let i = -2; i <= 2; i++) dues.push(`${addMonths(monthKey(today), i)}-${String(f.day).padStart(2, "0")}`);
      else for (const y of [Number(today.slice(0, 4)), Number(today.slice(0, 4)) + 1]) dues.push(`${y}-${String(f.month).padStart(2, "0")}-${String(f.day).padStart(2, "0")}`);
      for (const due of dues) {
        const id = `F:${f.id}:${co.id}:${due}`;
        const st = status(due, today, isDone(id));
        if ((due < from && st !== "overdue") || due > to) continue;
        items.push({ id, kind: "filing", title: `${f.name} · ${co.name}`, companyId: co.id, due, owner: co.hrPartnerId, status: st, why: f.why });
      }
    }
  }
  for (const cert of c.certificates) {
    const e = getEmployee(state, cert.employeeId);
    if (!e || e.status === "left") continue;
    const st = status(cert.expires, today, isDone(cert.id));
    if (cert.expires > to && st !== "overdue") continue;
    items.push({ id: cert.id, kind: "certificate", title: `${cert.name} · ${e.name}`, employeeId: e.id, companyId: e.companyId, due: cert.expires, owner: e.managerId ?? e.id, status: st, why: "A role requirement: renew before it expires." });
  }
  const v = activeVersion(state);
  const ackDue = addDays(dateOf(v.at), ACK_WITHIN_DAYS);
  for (const co of state.companies) {
    const people = state.employees.filter((e) => e.companyId === co.id && e.status !== "left");
    const missing = people.filter((e) => !c.acks.some((a) => a.employeeId === e.id && a.version === v.id));
    items.push({
      id: `A:${v.id}:${co.id}`,
      kind: "acknowledgement",
      title: `Policy ${v.id} acknowledged · ${co.name}`,
      companyId: co.id,
      due: ackDue,
      owner: co.hrPartnerId,
      status: status(ackDue, today, missing.length === 0),
      why: "Everyone confirms they have read the current policy version.",
      detail: `${people.length - missing.length} of ${people.length}`,
    });
  }
  return items.sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title));
}

export function missingAcknowledgements(state: AppState): string[] {
  const v = activeVersion(state);
  const acks = state.compliance?.acks ?? [];
  return state.employees.filter((e) => e.status !== "left" && !acks.some((a) => a.employeeId === e.id && a.version === v.id)).map((e) => e.id);
}

export function markComplianceDone(prev: AppState, itemId: string, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "hr" && ctx.actor.type !== "admin") throw new Error("HR or Admin marks compliance items done.");
  const item = complianceCalendar(prev, ctx.now).find((i) => i.id === itemId);
  if (!item) throw new Error(`Unknown item ${itemId}`);
  if (item.kind === "acknowledgement") throw new Error("Acknowledgements are done by each employee.");
  if (item.status === "done") throw new Error("Already done.");
  const state = structuredClone(prev);
  state.compliance.done.push({ itemId, at: ctx.now, by: ctx.actor.name });
  audit(state, { at: ctx.now, actor: ctx.actor, action: item.kind === "certificate" ? "Certificate renewed" : "Filing marked done", detail: `${item.title} (due ${item.due}${item.status === "overdue" ? ", late" : ""})` });
  return state;
}

export function acknowledgePolicy(prev: AppState, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "employee") throw new Error("Employees acknowledge the policy for themselves.");
  const v = activeVersion(prev);
  if (prev.compliance.acks.some((a) => a.employeeId === ctx.actor.id && a.version === v.id)) throw new Error("Already acknowledged.");
  const state = structuredClone(prev);
  state.compliance.acks.push({ employeeId: ctx.actor.id, version: v.id, at: ctx.now });
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Policy acknowledged", detail: `Policy ${v.id}` });
  return state;
}

/** SYNTHETIC history relative to `now`: past filings done except one, certificates, most people acknowledged. */
export function seedComplianceInto(state: AppState, now: ISODateTime): void {
  const today = dateOf(now);
  state.compliance = emptyCompliance();
  state.compliance.certificates = CERTIFICATES.map((c, i) => ({ id: `CERT-${i + 1}`, employeeId: c.employeeId, name: c.name, expires: addDays(today, c.expiresInDays) }));
  const v = activeVersion(state);
  for (const e of state.employees) if (!NOT_ACKNOWLEDGED.includes(e.id)) state.compliance.acks.push({ employeeId: e.id, version: v.id, at: v.at });
  const past = complianceCalendar(state, now).filter((i) => i.kind === "filing" && i.status === "overdue");
  // Leave the most recent Stellaro ESI payment open, so the calendar has one real overdue filing.
  const keepOpen = past.filter((i) => i.id.startsWith("F:esi:stellaro:")).at(-1)?.id;
  for (const i of past) if (i.id !== keepOpen) state.compliance.done.push({ itemId: i.id, at: `${i.due}T10:00:00.000Z`, by: "Payroll (synthetic history)" });
}
