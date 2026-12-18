// Finance: headcount budget burn, budget checks for overtime and new joiners, reimbursements (small + recent = rules
// approve; otherwise manager then Finance), payroll pre-flight with month-on-month differences, "why did my pay change".
import {
  EXPENSE_AUTO_LIMIT,
  EXPENSE_AUTO_MAX_AGE_DAYS,
  EXPENSE_CATEGORIES,
  EXPENSE_MAX_AGE_DAYS,
  EXPENSE_MAX_AMOUNT,
  HEADCOUNT_BUDGETS,
  LOP_DIVISOR,
  OT_MULTIPLIER,
  PAY_CHANGE_FLAG,
  PAY_DAYS_PER_MONTH,
} from "@/data/workforce";
import { addDays, dateOf, diffDays } from "@/lib/engine/dates";
import { audit, getEmployee } from "@/lib/engine/internal";
import type { AppState, EngineContext, ISODate, ISODateTime, RuleResult } from "@/lib/engine/types";
import { attendanceAnomalies } from "./attendance";

// ------------------------------------------------------------------ budget

/** Exact rupees (Indian grouping), for money people act on. */
export const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export const hourlyRate = (annual: number) => annual / 12 / PAY_DAYS_PER_MONTH / 8;
export const overtimeCost = (annual: number, hours: number) => Math.round(hourlyRate(annual) * OT_MULTIPLIER * hours);

export interface BudgetBurn {
  departmentId: string;
  budget: number;
  payroll: number;
  joiners: number;
  overtime: number;
  committed: number;
  remaining: number;
  share: number;
}

export function budgetBurn(state: AppState, departmentId: string, excludeRequestId?: string): BudgetBurn {
  const budget = HEADCOUNT_BUDGETS[departmentId] ?? 0;
  const inDept = new Set(state.employees.filter((e) => e.departmentId === departmentId).map((e) => e.id));
  const payroll = state.payroll.filter((p) => p.active && inDept.has(p.employeeId)).reduce((a, p) => a + p.salary, 0);
  const onPayroll = new Set(state.employees.filter((e) => state.payroll.some((p) => p.active && p.employeeId === e.id)).map((e) => e.email));
  const joiners = state.requests
    .filter((r) => r.id !== excludeRequestId && r.payload.kind === "joiner" && r.payload.departmentId === departmentId && r.status !== "rejected" && !onPayroll.has(r.payload.email))
    .reduce((a, r) => a + (r.payload.kind === "joiner" ? r.payload.salary : 0), 0);
  const overtime = state.workforce.offers
    .filter((o) => o.status === "accepted" && getEmployee(state, o.employeeId)?.departmentId === departmentId)
    .reduce((a, o) => a + (o.otCost ?? 0), 0);
  const committed = payroll + joiners + overtime;
  return { departmentId, budget, payroll, joiners, overtime, committed, remaining: budget - committed, share: budget ? committed / budget : 0 };
}

export function budgetCheck(state: AppState, departmentId: string, extra: number, excludeRequestId?: string) {
  const b = budgetBurn(state, departmentId, excludeRequestId);
  return { ok: !b.budget || extra <= b.remaining, remaining: b.remaining, over: Math.max(0, extra - b.remaining), budget: b.budget };
}

/** Rule for a new joiner's salary against the department budget (used by the rules engine). */
export function joinerBudgetRule(state: AppState, departmentId: string, salary: number, excludeRequestId?: string): RuleResult | undefined {
  const c = budgetCheck(state, departmentId, salary, excludeRequestId);
  if (!c.budget) return undefined;
  return c.ok
    ? { ruleId: "joiner.budget", label: "Within headcount budget", outcome: "pass", message: `${inr(salary)} fits: ${inr(c.remaining)} left in the budget.` }
    : { ruleId: "joiner.budget", label: "Within headcount budget", outcome: "exception", message: `${inr(salary)} takes the department ${inr(c.over)} over its headcount budget: Finance decides.`, expected: `≤ ${inr(c.remaining)}`, actual: inr(salary) };
}

// ------------------------------------------------------------------ expenses

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export type ExpenseStatus = "approved" | "pending_manager" | "pending_finance" | "rejected";

export interface Expense {
  id: string;
  employeeId: string;
  amount: number;
  category: ExpenseCategory;
  spentOn: ISODate;
  note: string;
  /** File name only (SIMULATED upload): the file never leaves the browser. */
  receipt: string;
  submittedAt: ISODateTime;
  status: ExpenseStatus;
  checks: Array<{ rule: string; ok: boolean }>;
  steps: Array<{ by: string; role: string; decision: "approve" | "reject"; at: ISODateTime }>;
  /** When it was finally approved (paid with that month's payroll). */
  approvedAt?: ISODateTime;
}

export function expenseChecks(state: AppState, employeeId: string, input: { amount: number; spentOn: ISODate; category: string }, today: ISODate) {
  const age = diffDays(input.spentOn, today);
  const dup = state.workforce.expenses.some((x) => x.employeeId === employeeId && x.amount === input.amount && x.spentOn === input.spentOn && x.category === input.category && x.status !== "rejected");
  return [
    { rule: `Amount ≤ ${inr(EXPENSE_AUTO_LIMIT)}`, ok: input.amount <= EXPENSE_AUTO_LIMIT },
    { rule: `Spent within ${EXPENSE_AUTO_MAX_AGE_DAYS} days`, ok: age <= EXPENSE_AUTO_MAX_AGE_DAYS },
    { rule: "Not a possible duplicate", ok: !dup },
  ];
}

export function submitExpense(prev: AppState, input: { amount: number; category: ExpenseCategory; spentOn: ISODate; note: string; receipt: string }, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "employee") throw new Error("Employees claim their own expenses.");
  const today = dateOf(ctx.now);
  if (!Number.isInteger(input.amount) || input.amount <= 0 || input.amount > EXPENSE_MAX_AMOUNT) throw new Error(`Amount must be a whole number from ₹1 to ${inr(EXPENSE_MAX_AMOUNT)}.`);
  if (!EXPENSE_CATEGORIES.includes(input.category)) throw new Error("Choose a category.");
  if (input.spentOn > today) throw new Error("The date can't be in the future.");
  if (diffDays(input.spentOn, today) > EXPENSE_MAX_AGE_DAYS) throw new Error(`Expenses older than ${EXPENSE_MAX_AGE_DAYS} days can't be claimed.`);
  if (!input.receipt.trim()) throw new Error("Attach the receipt.");
  const checks = expenseChecks(prev, ctx.actor.id, input, today);
  const auto = checks.every((c) => c.ok);
  const state = structuredClone(prev);
  const x: Expense = {
    id: `EXP-${++state.workforce.seq}`,
    employeeId: ctx.actor.id,
    ...input,
    note: input.note.trim().slice(0, 200),
    submittedAt: ctx.now,
    status: auto ? "approved" : "pending_manager",
    checks,
    steps: auto ? [{ by: "Rules", role: "rules", decision: "approve", at: ctx.now }] : [],
    ...(auto ? { approvedAt: ctx.now } : {}),
  };
  state.workforce.expenses.push(x);
  audit(state, { at: ctx.now, actor: ctx.actor, action: auto ? "Expense approved by rules" : "Expense submitted", detail: `${x.id}: ${inr(x.amount)} ${x.category} (${x.spentOn})${auto ? "" : ` → manager: ${checks.filter((c) => !c.ok).map((c) => c.rule).join(", ")} not met`}` });
  return state;
}

export function decideExpense(prev: AppState, id: string, approve: boolean, ctx: EngineContext): AppState {
  const x = prev.workforce.expenses.find((e) => e.id === id);
  if (!x) throw new Error(`Unknown expense ${id}`);
  if (ctx.actor.id === x.employeeId) throw new Error("You can't approve your own expense.");
  const emp = getEmployee(prev, x.employeeId);
  let role: string;
  if (x.status === "pending_manager") {
    if (!(ctx.actor.type === "manager" && emp?.managerId === ctx.actor.id)) throw new Error("The employee's manager decides first.");
    role = "manager";
  } else if (x.status === "pending_finance") {
    if (ctx.actor.type !== "admin") throw new Error("Finance (Admin in this demo) decides now.");
    role = "finance";
  } else throw new Error("Already decided.");
  const state = structuredClone(prev);
  const y = state.workforce.expenses.find((e) => e.id === id)!;
  y.steps.push({ by: ctx.actor.name, role, decision: approve ? "approve" : "reject", at: ctx.now });
  y.status = !approve ? "rejected" : role === "manager" ? "pending_finance" : "approved";
  if (y.status === "approved") y.approvedAt = ctx.now;
  audit(state, { at: ctx.now, actor: ctx.actor, action: `Expense ${approve ? "approved" : "rejected"} (${role})`, detail: `${y.id}: ${inr(y.amount)}${y.status === "pending_finance" ? " → Finance" : ""}` });
  return state;
}

// ------------------------------------------------------------------ payroll pre-flight

export interface PayLine {
  kind: "base" | "lop" | "overtime" | "reimbursement";
  label: string;
  amount: number;
  why: string;
  /** How the amount is worked out, with the inputs filled in ("Why?" trace). */
  formula: string;
  /** The records it comes from. */
  refs: Array<{ label: string; href?: string; at?: string }>;
}

export interface Payslip {
  employeeId: string;
  month: string;
  lines: PayLine[];
  net: number;
}

const monthStart = (m: string) => `${m}-01`;
const monthEnd = (m: string) => addDays(`${nextMonth(m)}-01`, -1);
export const nextMonth = (m: string) => {
  const [y, mo] = m.split("-").map(Number) as [number, number];
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
};
export const prevMonth = (m: string) => {
  const [y, mo] = m.split("-").map(Number) as [number, number];
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`;
};

/** A month's pay as the rules see it today (demo: base, loss of pay, overtime, reimbursements; no tax). */
export function payslip(state: AppState, employeeId: string, month: string, today: ISODate): Payslip {
  const e = getEmployee(state, employeeId)!;
  const pr = state.payroll.find((p) => p.employeeId === employeeId);
  const annual = pr?.salary ?? e.salary;
  const monthly = annual / 12;
  const from = monthStart(month);
  const to = monthEnd(month);
  const days = diffDays(from, to) + 1;
  const workedFrom = e.joinDate > from ? e.joinDate : from;
  const workedTo = e.lastDay && e.lastDay < to ? e.lastDay : to;
  const share = workedTo < workedFrom ? 0 : (diffDays(workedFrom, workedTo) + 1) / days;
  const lines: PayLine[] = [
    {
      kind: "base",
      label: "Salary",
      amount: Math.round(monthly * share),
      why: share < 1 ? `${Math.round(share * days)} of ${days} days (joined or left this month)` : "Annual salary ÷ 12",
      formula: `${inr(annual)} ÷ 12${share < 1 ? ` × ${Math.round(share * days)}/${days} days` : ""} = ${inr(Math.round(monthly * share))}`,
      refs: [{ label: `Payroll record: annual salary ${inr(annual)}${pr ? "" : " (HRIS)"}` }, ...(share < 1 ? [{ label: `Worked ${workedFrom} → ${workedTo}` }] : [])],
    },
  ];
  const lastCounted = to < today ? to : addDays(today, -1);
  if (lastCounted >= from) {
    const missing = attendanceAnomalies(state, from, lastCounted).find((a) => a.employeeId === employeeId && a.kind === "missing");
    if (missing)
      lines.push({
        kind: "lop",
        label: `Loss of pay (${missing.lopDays} day${missing.lopDays > 1 ? "s" : ""})`,
        amount: -Math.round((monthly / LOP_DIVISOR) * missing.lopDays),
        why: `No check-in and no leave on ${missing.dates.join(", ")}. A correction approved before payroll removes this.`,
        formula: `${inr(Math.round(monthly))} ÷ ${LOP_DIVISOR} × ${missing.lopDays} day${missing.lopDays > 1 ? "s" : ""} = ${inr(Math.round((monthly / LOP_DIVISOR) * missing.lopDays))}`,
        refs: missing.dates.map((d) => ({ label: `${d}: no check-in, no approved leave, no approved correction`, href: "/attendance", at: d })),
      });
  }
  for (const o of state.workforce.offers.filter((x) => x.employeeId === employeeId && x.status === "accepted" && x.otHours > 0 && x.date >= from && x.date <= to)) {
    const ot = o.otCost ?? overtimeCost(annual, o.otHours);
    lines.push({
      kind: "overtime",
      label: `Overtime ${o.otHours} h (${o.date})`,
      amount: ot,
      why: `${o.warehouse} ${o.shiftId} shift, ${OT_MULTIPLIER}× the hourly rate`,
      formula: `${o.otHours} h × ${inr(Math.round(hourlyRate(annual)))}/h × ${OT_MULTIPLIER} = ${inr(ot)}${o.otCost !== undefined ? " (fixed when the offer was made)" : ""}`,
      refs: [{ label: `Shift offer ${o.id} accepted (${o.warehouse} ${o.shiftId}, ${o.date})`, href: "/workforce", at: o.date }],
    });
  }
  for (const x of state.workforce.expenses.filter((y) => y.employeeId === employeeId && y.status === "approved" && y.approvedAt && dateOf(y.approvedAt) >= from && dateOf(y.approvedAt) <= to)) {
    lines.push({
      kind: "reimbursement",
      label: `Reimbursement ${x.id}`,
      amount: x.amount,
      why: `${x.category}, spent ${x.spentOn}`,
      formula: `Approved claim ${x.id} = ${inr(x.amount)}`,
      refs: [{ label: `Expense ${x.id}: ${x.category}, spent ${x.spentOn}, approved ${dateOf(x.approvedAt!)}`, href: "/pay", at: x.approvedAt }],
    });
  }
  return { employeeId, month, lines, net: lines.reduce((a, l) => a + l.amount, 0) };
}

export interface PreflightRow {
  employeeId: string;
  now: Payslip;
  before: Payslip;
  change: number;
  flags: string[];
}

export function payrollPreflight(state: AppState, month: string, today: ISODate): PreflightRow[] {
  const open = attendanceAnomalies(state, monthStart(month), today < monthEnd(month) ? addDays(today, -1) : monthEnd(month));
  return state.employees
    .filter((e) => e.status !== "left" || (e.lastDay && e.lastDay >= monthStart(month)))
    .map((e) => {
      const now = payslip(state, e.id, month, today);
      const before = payslip(state, e.id, prevMonth(month), today);
      const base = Math.max(1, now.lines.find((l) => l.kind === "base")!.amount);
      const change = now.net - before.net;
      const flags: string[] = [];
      if (now.lines.some((l) => l.kind === "lop")) flags.push("Loss of pay");
      if (Math.abs(change) / base > PAY_CHANGE_FLAG) flags.push(`Net changes ${Math.round((change / base) * 100)}% vs last month`);
      if (e.joinDate >= monthStart(month)) flags.push("Joined this month (part month)");
      if (e.lastDay && e.lastDay <= monthEnd(month)) flags.push("Leaving this month (part month)");
      if (open.some((a) => a.employeeId === e.id && a.kind !== "missing")) flags.push("Open attendance flag");
      return { employeeId: e.id, now, before, change, flags };
    });
}

/** Plain-language differences between two months, for the employee. */
export function whyPayChanged(now: Payslip, before: Payslip): string[] {
  const out: string[] = [];
  const sum = (p: Payslip, k: PayLine["kind"]) => p.lines.filter((l) => l.kind === k).reduce((a, l) => a + l.amount, 0);
  const d = (k: PayLine["kind"]) => sum(now, k) - sum(before, k);
  if (d("base")) out.push(`Salary ${d("base") > 0 ? "up" : "down"} ${inr(Math.abs(d("base")))}: ${now.lines[0]!.why}.`);
  for (const l of now.lines.filter((x) => x.kind !== "base")) out.push(`${l.label}: ${l.amount < 0 ? "−" : "+"}${inr(Math.abs(l.amount))}. ${l.why}`);
  for (const l of before.lines.filter((x) => x.kind !== "base")) out.push(`Last month had ${l.label.toLowerCase()} (${l.amount < 0 ? "−" : "+"}${inr(Math.abs(l.amount))}); not this month.`);
  return out.length ? out : ["No change: same salary, no loss of pay, overtime or reimbursements."];
}
