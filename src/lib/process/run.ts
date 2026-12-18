// Extra B2: run a described process — who it covers, who approves, what it decides — plus golden cases, a replay over
// past requests and the impact, all before anything is published.
import { MENTORS, WFH_HISTORY, type OwnerKind } from "@/data/agentos/processes";
import { diffMs } from "@/lib/engine/dates";
import type { AppState, Employee, LeavePayload } from "@/lib/engine/types";
import type { GoldenSummary } from "@/lib/policy/types";
import { ownerLabel, showAmount, triggerLabel, unitOf, type ProcessSpec } from "./parse";

export type Outcome = "not_covered" | "exception_to_hr" | "auto_approved" | "needs_approval";
export const OUTCOME_LABELS: Record<Outcome, string> = {
  not_covered: "Not covered (normal policy)",
  exception_to_hr: "Exception → HR decides",
  auto_approved: "Auto-approved",
  needs_approval: "Needs approval",
};

export interface Person {
  id: string;
  name: string;
  /** Set when the named owner did not exist and someone else stands in. */
  note?: string;
}
export interface CaseInput {
  employeeId: string;
  /** Days, or ₹ for money triggers. */
  amount: number;
  /** Already used in the same week / month (same unit). */
  used?: number;
  noticeDays?: number;
}
export interface Evaluation {
  outcome: Outcome;
  reasons: string[];
  route: Array<{ owner: OwnerKind; person: Person; slaHours: number }>;
}

const emp = (s: AppState, id: string | null | undefined) => (id ? s.employees.find((e) => e.id === id) : undefined);
const hrPartner = (s: AppState, e: Employee): Person | undefined => {
  const id = s.companies.find((c) => c.id === e.companyId)?.hrPartnerId;
  const p = emp(s, id);
  return p ? { id: p.id, name: p.name } : undefined;
};

export function inAudience(state: AppState, spec: ProcessSpec, e: Employee): boolean {
  if (e.status === "left") return false;
  const a = spec.audience;
  if (a.kind === "all") return true;
  if (a.kind === "band") return e.bandId === a.value;
  if (a.kind === "jobFamily") return e.jobFamily === a.value;
  if (a.kind === "company") return e.companyId === a.value;
  return state.employees.some((x) => x.managerId === e.id && x.status !== "left");
}
export const audienceOf = (state: AppState, spec: ProcessSpec) => state.employees.filter((e) => inAudience(state, spec, e));

/** The real person behind an owner role for this employee. Missing people fall back visibly, never silently. */
export function resolveOwner(state: AppState, employeeId: string, owner: OwnerKind): Person {
  const e = emp(state, employeeId)!;
  const manager = emp(state, e.managerId);
  const mgr = manager && manager.status !== "left" ? { id: manager.id, name: manager.name } : undefined;
  const hr = hrPartner(state, e) ?? { id: "hr", name: "HR" };
  if (owner === "mentor") {
    const m = emp(state, MENTORS[e.id]);
    if (m && m.status !== "left") return { id: m.id, name: m.name };
    return mgr ? { ...mgr, note: `${e.name} has no mentor (SIMULATED list), so their manager` } : { ...hr, note: "no mentor or manager, so HR" };
  }
  if (owner === "manager") return mgr ?? { ...hr, note: "no manager, so HR" };
  if (owner === "senior_manager") {
    const sm = emp(state, manager?.managerId);
    return sm && sm.status !== "left" ? { id: sm.id, name: sm.name } : { ...hr, note: "no manager's manager, so HR" };
  }
  if (owner === "hr") return hr;
  if (owner === "finance") return { id: "admin", name: "Finance (Admin)" };
  return { id: "it", name: "IT" };
}

export function evaluate(state: AppState, spec: ProcessSpec, c: CaseInput): Evaluation {
  const e = emp(state, c.employeeId);
  if (!e || !inAudience(state, spec, e)) return { outcome: "not_covered", reasons: [`Not in ${spec.audience.label}: the normal policy applies.`], route: [] };
  const reasons: string[] = [];
  if (spec.noticeDays !== undefined && (c.noticeDays ?? 0) < spec.noticeDays) reasons.push(`Notice ${c.noticeDays ?? 0} d is less than ${spec.noticeDays} d.`);
  if (spec.limit) {
    const total = (spec.limit.per === "request" ? 0 : (c.used ?? 0)) + c.amount;
    if (total > spec.limit.max) reasons.push(`${showAmount(spec.trigger, total)}${spec.limit.per === "request" ? "" : ` this ${spec.limit.per}`} is over the limit of ${showAmount(spec.trigger, spec.limit.max)}.`);
  }
  // A broken rule is never auto-rejected: HR decides, with the reason in front of them.
  if (reasons.length) return { outcome: "exception_to_hr", reasons, route: [{ owner: "hr", person: resolveOwner(state, e.id, "hr"), slaHours: spec.steps[0]?.slaHours ?? 24 }] };
  if (spec.autoApproveUpTo !== undefined && c.amount <= spec.autoApproveUpTo) return { outcome: "auto_approved", reasons: [`${showAmount(spec.trigger, c.amount)} is within auto-approve (${showAmount(spec.trigger, spec.autoApproveUpTo)}).`], route: [] };
  return {
    outcome: "needs_approval",
    reasons: ["Within the rules; goes to the approvers in order."],
    route: spec.steps.map((s) => ({ owner: s.owner, person: resolveOwner(state, e.id, s.owner), slaHours: s.slaHours })),
  };
}

export interface GoldenCase {
  id: string;
  label: string;
  input: CaseInput;
  expect: Outcome;
  /** For needs_approval: the first approver's person id. */
  expectFirst?: string;
}
export interface GoldenCaseResult extends GoldenCase {
  got: Evaluation;
  ok: boolean;
}

/**
 * Boundary cases written from the spec itself (not by calling evaluate), so a mismatch means the runtime does not
 * do what the description says.
 */
export function goldenCases(state: AppState, spec: ProcessSpec): GoldenCase[] {
  const members = audienceOf(state, spec);
  const who = members[0];
  const outsider = state.employees.find((e) => e.status !== "left" && !inAudience(state, spec, e));
  const out: GoldenCase[] = [];
  if (!who) return out;
  const okNotice = spec.noticeDays ?? 0;
  const max = spec.limit?.max;
  const auto = spec.autoApproveUpTo;
  const small = Math.min(1, max ?? 1);
  const expectFor = (amount: number): Outcome => (auto !== undefined && amount <= auto ? "auto_approved" : "needs_approval");
  const first = (o: Outcome) => (o === "needs_approval" && spec.steps[0] ? { expectFirst: resolveOwner(state, who.id, spec.steps[0].owner).id } : {});
  const add = (id: string, label: string, input: Omit<CaseInput, "employeeId">, expect: Outcome) => out.push({ id, label, input: { employeeId: who.id, ...input }, expect, ...first(expect) });
  add("P1", `${who.name}: a small request (${showAmount(spec.trigger, small)})`, { amount: small, noticeDays: okNotice }, expectFor(small));
  if (max !== undefined) {
    add("P2", `${who.name}: exactly at the limit (${showAmount(spec.trigger, max)})`, { amount: max, noticeDays: okNotice }, expectFor(max));
    add("P3", `${who.name}: one over the limit`, { amount: max + 1, noticeDays: okNotice }, "exception_to_hr");
    if (spec.limit!.per !== "request") add("P4", `${who.name}: limit already used this ${spec.limit!.per}, asks for 1 more`, { amount: 1, used: max, noticeDays: okNotice }, "exception_to_hr");
  }
  if (spec.noticeDays) add("P5", `${who.name}: ${spec.noticeDays - 1} day${spec.noticeDays - 1 === 1 ? "" : "s"}' notice (needs ${spec.noticeDays})`, { amount: small, noticeDays: spec.noticeDays - 1 }, "exception_to_hr");
  if (auto !== undefined && (max === undefined || auto < max)) {
    add("P6", `${who.name}: exactly the auto-approve size`, { amount: auto, noticeDays: okNotice }, "auto_approved");
    add("P7", `${who.name}: just above auto-approve`, { amount: auto + 1, noticeDays: okNotice }, "needs_approval");
  }
  if (outsider && spec.audience.kind !== "all") out.push({ id: "P8", label: `${outsider.name}: not covered by this process`, input: { employeeId: outsider.id, amount: small, noticeDays: okNotice }, expect: "not_covered" });
  return out;
}

export function runProcessGolden(state: AppState, spec: ProcessSpec): GoldenCaseResult[] {
  return goldenCases(state, spec).map((g) => {
    const got = evaluate(state, spec, g.input);
    return { ...g, got, ok: got.outcome === g.expect && (g.expectFirst === undefined || got.route[0]?.person.id === g.expectFirst) };
  });
}
export const processGoldenSummary = (r: GoldenCaseResult[]): GoldenSummary => ({ passed: r.filter((x) => x.ok).length, total: r.length, failed: r.filter((x) => !x.ok).map((x) => x.id) });

export interface ReplayRow {
  id: string;
  employee: string;
  size: string;
  was: string;
  now: Outcome;
  changed: boolean;
}
const DAY = 86_400_000;

/** Past requests of the same kind, decided again under the new process. Only real (or labelled SIMULATED) data. */
export function replay(state: AppState, spec: ProcessSpec): { source: string; rows: ReplayRow[] } {
  const name = (id: string) => emp(state, id)?.name ?? id;
  const row = (id: string, employeeId: string, amount: number, was: string, wasApproved: boolean, extra: Partial<CaseInput> = {}): ReplayRow => {
    const now = evaluate(state, spec, { employeeId, amount, ...extra }).outcome;
    const nowApproved = now === "auto_approved" || now === "needs_approval";
    return { id, employee: name(employeeId), size: showAmount(spec.trigger, amount), was, now, changed: now !== "not_covered" && nowApproved !== wasApproved };
  };
  if (spec.trigger === "wfh") {
    return { source: "SIMULATED past work-from-home requests (10)", rows: WFH_HISTORY.map((h) => row(h.id, h.employeeId, h.days, h.was, h.was === "approved", { noticeDays: h.noticeDays })) };
  }
  if (spec.trigger === "leave") {
    const rows = state.requests
      .filter((r) => r.type === "leave")
      .map((r) => {
        const p = r.payload as LeavePayload;
        const notice = Math.max(0, Math.floor(diffMs(r.submittedAt, `${p.startDate}T00:00:00.000Z`) / DAY));
        const approved = ["completed", "approved"].includes(r.status);
        return row(r.id, r.employeeId, p.days, r.status.replace(/_/g, " "), approved, { noticeDays: notice });
      });
    return { source: `Leave requests in the data (${rows.length})`, rows };
  }
  if (spec.trigger === "expense") {
    const ex = state.workforce?.expenses ?? [];
    return { source: `Expense claims in the data (${ex.length})`, rows: ex.map((x) => row(x.id, x.employeeId, x.amount, x.status.replace(/_/g, " "), x.status === "approved")) };
  }
  return { source: `No past ${triggerLabel(spec.trigger).toLowerCase()} requests in the data, so no replay (golden cases only).`, rows: [] };
}

export interface Impact {
  people: number;
  byCompany: Array<{ company: string; n: number }>;
  approvers: Array<{ name: string; role: string; people: number }>;
  fallbacks: string[];
  replayed: number;
  changed: number;
}

export function impactOf(state: AppState, spec: ProcessSpec): Impact {
  const people = audienceOf(state, spec);
  const byCompany = state.companies.map((c) => ({ company: c.name, n: people.filter((p) => p.companyId === c.id).length })).filter((x) => x.n);
  const approvers = new Map<string, { name: string; role: string; people: number }>();
  const fallbacks: string[] = [];
  for (const p of people)
    for (const s of spec.steps) {
      const who = resolveOwner(state, p.id, s.owner);
      const key = `${who.id}|${s.owner}|${who.note ? 1 : 0}`;
      const a = approvers.get(key) ?? { name: who.name, role: who.note ? `standing in for ${ownerLabel(s.owner).toLowerCase()}` : ownerLabel(s.owner), people: 0 };
      a.people++;
      approvers.set(key, a);
      if (who.note) fallbacks.push(`${who.note}: ${who.name}.`);
    }
  const r = replay(state, spec);
  return { people: people.length, byCompany, approvers: [...approvers.values()].sort((a, b) => b.people - a.people), fallbacks: [...new Set(fallbacks)], replayed: r.rows.length, changed: r.rows.filter((x) => x.changed).length };
}

/** The workflow as a diagram (Mermaid). Labels only from the spec. */
export function processMermaid(spec: ProcessSpec): string {
  const q = (s: string) => `"${s.replace(/"/g, "'")}"`;
  const L = ["flowchart TD", `  A[${q(`${triggerLabel(spec.trigger)} request`)}] --> B{${q(`In ${spec.audience.label.split(" (")[0]}?`)}}`, `  B -- no --> N[${q("Normal policy")}]`];
  let prev = "B";
  let edge = "yes";
  if (spec.noticeDays !== undefined) {
    L.push(`  ${prev} -- ${edge} --> C{${q(`Notice ≥ ${spec.noticeDays} d?`)}}`, `  C -- no --> X[${q("Exception → HR decides")}]`);
    prev = "C";
    edge = "yes";
  }
  if (spec.limit) {
    L.push(`  ${prev} -- ${edge} --> D{${q(`Within ${showAmount(spec.trigger, spec.limit.max)} per ${spec.limit.per}?`)}}`, `  D -- no --> X[${q("Exception → HR decides")}]`);
    prev = "D";
    edge = "yes";
  }
  if (spec.autoApproveUpTo !== undefined) {
    L.push(`  ${prev} -- ${edge} --> E{${q(`≤ ${showAmount(spec.trigger, spec.autoApproveUpTo)}?`)}}`, `  E -- yes --> OK[${q("Auto-approved")}]`);
    prev = "E";
    edge = "no";
  }
  spec.steps.forEach((s, i) => {
    L.push(`  ${prev} -- ${edge} --> S${i}[${q(`${ownerLabel(s.owner)} approves (${s.slaHours} h)`)}]`);
    prev = `S${i}`;
    edge = "approved";
  });
  L.push(`  ${prev} -- ${edge} --> DONE[${q("Done")}]`);
  return L.join("\n");
}

export { unitOf };
