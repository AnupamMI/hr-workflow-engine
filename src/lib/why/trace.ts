// Extra B4: "Why?" on a number. Each trace rebuilds the number from the records it comes from (requests, attendance,
// offers, expenses, payroll, the agent board), names the rule and the policy version, links every record, and says
// whether the parts add up to the number on screen. Nothing is estimated: a part that can't be explained is shown.
import { HEADCOUNT_BUDGETS } from "@/data/workforce";
import { leaveBalances } from "@/data/employees";
import { agentMetrics } from "@/lib/agents/consensus";
import { availableBalances } from "@/lib/engine";
import { metricSets } from "@/lib/engine/metrics";
import type { AppState, HRRequest, LeavePayload, LeaveType } from "@/lib/engine/types";
import { activeVersion } from "@/lib/policy/versions";
import { budgetBurn, inr, payslip, type PayLine } from "@/lib/workforce/finance";

export interface TraceStep {
  kind: "start" | "change" | "rule" | "result" | "note";
  label: string;
  /** Signed for changes ("−3", "+2", "₹1,200"). */
  value?: string;
  at?: string;
  href?: string;
  policyVersion?: string;
}
export interface Trace {
  title: string;
  value: string;
  formula: string;
  steps: TraceStep[];
  /** The parts add up to the number shown. */
  reconciles: boolean;
}

const reqHref = (id: string) => `/requests?id=${id}`;
const signed = (n: number, unit = "") => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}${unit}`;
const days = (n: number) => `${n} day${Math.abs(n) === 1 ? "" : "s"}`;
const deducted = (r: HRRequest) => r.completedSteps.includes("deduct-balance");
/** Same test as the engine's pendingLeaveDays: waiting, or approved but not yet recorded. */
const isPendingLeave = (r: HRRequest) => r.status === "pending_approval" || r.status === "submitted" || r.status === "approved";

/** Available leave: opening balance → each recorded leave (and any reversal) → balance → minus pending → available. */
export function balanceTrace(state: AppState, employeeId: string, type: LeaveType): Trace {
  const leaves = state.requests
    .filter((r) => r.employeeId === employeeId && r.payload.kind === "leave" && r.payload.leaveType === type)
    .sort((a, b) => (a.completedAt ?? a.submittedAt).localeCompare(b.completedAt ?? b.submittedAt));
  const balance = state.balances[employeeId]?.[type] ?? 0;
  const available = availableBalances(state, employeeId)[type];
  const changes: TraceStep[] = [];
  let net = 0;
  for (const r of leaves.filter(deducted)) {
    const p = r.payload as LeavePayload;
    changes.push({ kind: "change", label: `${r.id}: ${p.startDate}${p.endDate !== p.startDate ? ` → ${p.endDate}` : ""} recorded (balance deducted)`, value: signed(-p.days), at: r.completedAt ?? r.submittedAt, href: reqHref(r.id), ...(r.ruleCheck?.policyVersion ? { policyVersion: r.ruleCheck.policyVersion } : {}) });
    net -= p.days;
    if (r.outcome === "hr_reversed") {
      changes.push({ kind: "change", label: `${r.id}: reversed by HR (days given back)`, value: signed(p.days), at: r.completedAt, href: reqHref(r.id) });
      net += p.days;
    }
  }
  const seeded = leaveBalances[employeeId]?.[type];
  const joiner = state.requests.find((r) => r.payload.kind === "joiner" && r.employeeId === employeeId);
  const opening = seeded ?? balance - net;
  const start: TraceStep =
    seeded !== undefined
      ? { kind: "start", label: "Opening balance this year (synthetic data)", value: days(seeded) }
      : { kind: "start", label: joiner ? `Pro-rated entitlement on joining (${joiner.id})` : "Opening balance (no record of how it was set)", value: days(opening), ...(joiner ? { href: reqHref(joiner.id) } : {}) };
  const gap = balance - (opening + net);
  const pending = leaves.filter(isPendingLeave);
  const pendingDays = pending.reduce((a, r) => a + (r.payload as LeavePayload).days, 0);
  const v = activeVersion(state);
  const steps: TraceStep[] = [
    start,
    ...changes,
    ...(gap ? [{ kind: "note" as const, label: "Change not explained by any request (shown, not hidden)", value: signed(gap) }] : []),
    { kind: "result", label: "Balance", value: days(balance) },
    ...pending.map((r): TraceStep => ({ kind: "change", label: `${r.id}: waiting (${r.status.replace(/_/g, " ")}), held back until decided`, value: signed(-(r.payload as LeavePayload).days), at: r.submittedAt, href: reqHref(r.id) })),
    { kind: "result", label: "Available", value: days(available) },
    { kind: "rule", label: `Policy: ${state.policy.annualEntitlement[type]} ${type} days a year; a balance is deducted when HR records the leave`, policyVersion: v.id },
  ];
  return {
    title: `${type[0]!.toUpperCase()}${type.slice(1)} leave available`,
    value: days(available),
    formula: `${opening} opening ${net > 0 ? "+" : "−"} ${Math.abs(net)} recorded${gap ? ` ${gap > 0 ? "+" : "−"} ${Math.abs(gap)} unexplained` : ""} = ${balance} balance; ${balance} − ${pendingDays} pending = ${available} available`,
    steps,
    reconciles: gap === 0 && balance - pendingDays === available,
  };
}

/** One payslip line, from the records payslip() used. */
export function payLineTrace(state: AppState, employeeId: string, month: string, today: string, index: number): Trace {
  const slip = payslip(state, employeeId, month, today);
  const line: PayLine = slip.lines[index]!;
  return {
    title: `${line.label} · ${month}`,
    value: inr(line.amount),
    formula: line.formula,
    steps: [
      ...line.refs.map((r): TraceStep => ({ kind: "change", label: r.label, ...(r.href ? { href: r.href } : {}), ...(r.at ? { at: r.at } : {}) })),
      { kind: "rule", label: line.why },
      { kind: "result", label: line.label, value: inr(line.amount) },
      { kind: "note", label: `Net pay ${inr(slip.net)} = ${slip.lines.map((l) => inr(l.amount)).join(" + ").replace(/\+ -/g, "− ")}` },
    ],
    reconciles: slip.lines.reduce((a, l) => a + l.amount, 0) === slip.net,
  };
}

/** Department budget burn: every salary, pending joiner and accepted overtime offer that makes up "committed". */
export function budgetTrace(state: AppState, departmentId: string): Trace {
  const b = budgetBurn(state, departmentId);
  const dept = state.departments.find((d) => d.id === departmentId)?.name ?? departmentId;
  const inDept = new Set(state.employees.filter((e) => e.departmentId === departmentId).map((e) => e.id));
  const payroll = state.payroll.filter((p) => p.active && inDept.has(p.employeeId));
  const onPayroll = new Set(state.employees.filter((e) => state.payroll.some((p) => p.active && p.employeeId === e.id)).map((e) => e.email));
  const joiners = state.requests.filter((r) => r.payload.kind === "joiner" && r.payload.departmentId === departmentId && r.status !== "rejected" && !onPayroll.has(r.payload.email));
  const offers = state.workforce.offers.filter((o) => o.status === "accepted" && inDept.has(o.employeeId));
  const name = (id: string) => state.employees.find((e) => e.id === id)?.name ?? id;
  const sum = payroll.reduce((a, p) => a + p.salary, 0) + joiners.reduce((a, r) => a + (r.payload.kind === "joiner" ? r.payload.salary : 0), 0) + offers.reduce((a, o) => a + (o.otCost ?? 0), 0);
  return {
    title: `Budget burn · ${dept}`,
    value: `${inr(b.committed)} of ${inr(b.budget)}`,
    formula: `${inr(b.payroll)} payroll + ${inr(b.joiners)} joiners not yet on payroll + ${inr(b.overtime)} overtime = ${inr(b.committed)} committed; ${inr(b.budget)} − ${inr(b.committed)} = ${inr(b.remaining)} left`,
    steps: [
      { kind: "start", label: `Headcount budget (SIMULATED, src/data/workforce.ts)`, value: inr(HEADCOUNT_BUDGETS[departmentId] ?? 0) },
      ...payroll.map((p): TraceStep => ({ kind: "change", label: `${name(p.employeeId)}: annual salary on payroll`, value: inr(p.salary) })),
      ...joiners.map((r): TraceStep => ({ kind: "change", label: `${r.id}: joiner ${r.payload.kind === "joiner" ? r.payload.name : ""} (${r.status.replace(/_/g, " ")})`, value: inr(r.payload.kind === "joiner" ? r.payload.salary : 0), href: reqHref(r.id) })),
      ...offers.map((o): TraceStep => ({ kind: "change", label: `Overtime offer ${o.id}: ${name(o.employeeId)}, ${o.otHours} h on ${o.date}`, value: inr(o.otCost ?? 0), href: "/workforce", at: o.date })),
      { kind: "result", label: "Committed", value: inr(b.committed) },
      { kind: "rule", label: "Joiners and overtime over the remaining budget need Finance (Admin) to approve (rule joiner.budget)", policyVersion: activeVersion(state).id },
    ],
    reconciles: sum === b.committed,
  };
}

/** Admin overview tiles. */
export function metricTrace(state: AppState, tile: "no_touch" | "exception" | "agents"): Trace {
  const m = metricSets(state);
  const row = (r: HRRequest, note: string): TraceStep => ({ kind: "change", label: `${r.id} · ${r.type} · ${note}`, href: reqHref(r.id), at: r.submittedAt });
  if (tile === "agents") {
    const a = agentMetrics(state);
    const os = state.agentos;
    const incidents = [...new Set([...os.messages.map((x) => x.incidentId), ...os.actions.map((x) => x.incidentId), ...os.ballots.map((x) => x.incidentId)].filter((i) => !i.startsWith("INC-REDTEAM")))];
    const escalated = new Set(os.artifacts.filter((x) => x.kind === "escalation").map((x) => x.incidentId));
    return {
      title: "Resolved by agents",
      value: `${a.autonomous} of ${a.incidents}`,
      formula: `${a.incidents} incidents with agent work − ${a.incidents - a.autonomous} with a review card for a person = ${a.autonomous}`,
      steps: [
        ...incidents.map((i): TraceStep => ({ kind: "change", label: `${i}: ${escalated.has(i) ? "sent to a person (review card)" : "resolved by agents"}`, href: "/office" })),
        { kind: "rule", label: "An incident counts as resolved by agents only if no review card was raised; red-team self-tests are not counted" },
      ],
      reconciles: incidents.length === a.incidents && incidents.filter((i) => !escalated.has(i)).length === a.autonomous,
    };
  }
  if (tile === "no_touch") {
    const touched = m.decidable.filter((r) => !m.noTouch.includes(r));
    return {
      title: "No-touch rate",
      value: m.decidable.length ? `${Math.round((m.noTouch.length / m.decidable.length) * 100)}%` : "0%",
      formula: `${m.noTouch.length} decided by the rules alone ÷ ${m.decidable.length} decided or waiting for a person`,
      steps: [
        ...m.noTouch.map((r) => row(r, `${r.status.replace(/_/g, " ")}, no person`)),
        ...touched.map((r) => row(r, r.status === "pending_approval" ? `waiting for ${r.assignee?.name ?? "a person"}` : "a person decided")),
        { kind: "rule", label: "Counted: approved, completed, rejected or waiting for approval (help-bot questions routed elsewhere are counted once)", policyVersion: activeVersion(state).id },
      ],
      reconciles: m.noTouch.length + touched.length === m.decidable.length,
    };
  }
  return {
    title: "Exception rate",
    value: m.reqs.length ? `${Math.round((m.toHR.length / m.reqs.length) * 100)}%` : "0%",
    formula: `${m.toHR.length} needed a person ÷ ${m.reqs.length} requests`,
    steps: [
      ...m.toHR.map((r) => row(r, `rules: ${r.exceptionRuleIds.join(", ") || "a person stepped in"}`)),
      { kind: "rule", label: "Needed a person = waiting for approval now, or a person touched it", policyVersion: activeVersion(state).id },
    ],
    reconciles: true,
  };
}
