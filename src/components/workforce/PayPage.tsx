"use client";
// Pay & expenses. Employee: claim an expense, see your claims, and why your pay changed (amounts hidden until you
// ask). Manager: expenses waiting for you. Finance (Admin) decides on /workforce.
import { ExportMenu } from "@/components/ExportMenu";
import { useState, type FormEvent } from "react";
import { WhyButton } from "../WhyTrace";
import { payLineTrace } from "@/lib/why/trace";
import { EXPENSE_AUTO_LIMIT, EXPENSE_AUTO_MAX_AGE_DAYS, EXPENSE_CATEGORIES } from "@/data/workforce";
import { addDays, dateOf } from "@/lib/engine/dates";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch } from "@/lib/store/store";
import { decideExpense, inr, payslip, prevMonth, submitExpense, whyPayChanged, type Expense, type ExpenseCategory } from "@/lib/workforce";
import { toast } from "../Toaster";
import { Badge, Button, Card, EmptyState, Field, PageHeader, SimulatedTag, inputClass } from "../ui";
import { SwitchPortal } from "@/components/portal/SwitchPortal";

export const EXPENSE_STATUS: Record<Expense["status"], { label: string; tone: "green" | "amber" | "red" }> = {
  approved: { label: "approved", tone: "green" },
  pending_manager: { label: "with your manager", tone: "amber" },
  pending_finance: { label: "with Finance", tone: "amber" },
  rejected: { label: "rejected", tone: "red" },
};

export function PayPage() {
  const { session } = useCurrent();
  if (session.role === "employee") return <EmployeePay />;
  if (session.role === "manager") return <ManagerExpenses />;
  return (
    <EmptyState>
      Pay &amp; expenses is for employees and managers. Finance decisions are under Workforce.{" "}
      <SwitchPortal portal="employee" to="/pay" />
    </EmptyState>
  );
}

function EmployeePay() {
  const { state, me, ctx } = useCurrent();
  const today = dateOf(ctx().now);
  const month = today.slice(0, 7);
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<ExpenseCategory>("travel");
  const [spentOn, setSpentOn] = useState(addDays(today, -1));
  const [note, setNote] = useState("");
  const [receipt, setReceipt] = useState("");
  const [show, setShow] = useState(false);
  const mine = state.workforce.expenses.filter((x) => x.employeeId === me.id).reverse();
  const now = payslip(state, me.id, month, today);
  const before = payslip(state, me.id, prevMonth(month), today);
  const why = whyPayChanged(now, before);
  const money = (n: number) => (show ? inr(n) : "₹•••••");

  const claim = (e: FormEvent) => {
    e.preventDefault();
    try {
      const next = dispatch((s) => submitExpense(s, { amount: Number(amount), category, spentOn, note, receipt }, ctx()));
      const x = next.workforce.expenses.at(-1)!;
      setAmount("");
      setNote("");
      setReceipt("");
      toast({ tone: "success", title: x.status === "approved" ? "Approved by the rules" : "Sent to your manager", body: x.status === "approved" ? "Paid with this month's salary." : "Then Finance decides." });
    } catch (err) {
      toast({ tone: "error", title: "Not submitted", body: (err as Error).message });
    }
  };

  return (
    <>
      <PageHeader
        title="Pay & expenses"
        subtitle={`Claims up to ${inr(EXPENSE_AUTO_LIMIT)} spent in the last ${EXPENSE_AUTO_MAX_AGE_DAYS} days are approved at once`}
        actions={<ExportMenu sources={["payroll"]} label="Export pay summary" />}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Claim an expense">
          <form onSubmit={claim} className="grid gap-3 sm:grid-cols-2" noValidate>
            <Field label="Amount (₹)" htmlFor="exp-amount">
              <input id="exp-amount" type="number" inputMode="numeric" min={1} className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="exp-amount" />
            </Field>
            <Field label="Category" htmlFor="exp-cat">
              <select id="exp-cat" className={inputClass} value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)}>
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Spent on" htmlFor="exp-date">
              <input id="exp-date" type="date" max={today} className={inputClass} value={spentOn} onChange={(e) => setSpentOn(e.target.value)} data-testid="exp-date" />
            </Field>
            <Field label="Receipt" htmlFor="exp-receipt" hint="Only the file name is kept in this demo; the file never leaves your browser.">
              <input id="exp-receipt" type="file" accept="image/*,.pdf" className="block w-full text-sm" onChange={(e) => setReceipt(e.target.files?.[0]?.name ?? "")} data-testid="exp-receipt" />
            </Field>
            <Field label="Note (optional)" htmlFor="exp-note">
              <input id="exp-note" className={inputClass} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <div className="flex items-end">
              <Button type="submit" data-testid="exp-submit">
                Submit claim
              </Button>
            </div>
          </form>
          {mine.length > 0 && (
            <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-200 text-sm" data-testid="my-claims">
              {mine.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="font-mono text-xs text-slate-500">{x.id}</span>
                  <span className="min-w-0 flex-1">
                    {inr(x.amount)} · {x.category} · {x.spentOn}
                    {x.checks.some((c) => !c.ok) && <span className="block text-xs text-slate-500">Needs people because: {x.checks.filter((c) => !c.ok).map((c) => c.rule).join(", ")} not met</span>}
                  </span>
                  <Badge tone={EXPENSE_STATUS[x.status].tone}>{EXPENSE_STATUS[x.status].label}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card
          title="Why did my pay change?"
          action={
            <Button size="sm" variant="secondary" onClick={() => setShow(!show)} data-testid="show-amounts">
              {show ? "Hide amounts" : "Show amounts"}
            </Button>
          }
        >
          <p className="mb-2 text-sm text-slate-700">
            {month} so far vs {prevMonth(month)}: <strong data-testid="net-now">{money(now.net)}</strong> vs {money(before.net)}
          </p>
          <ul className="space-y-1.5 text-sm text-slate-700" data-testid="why-pay">
            {why.map((w) => (
              <li key={w}>• {show ? w : w.replace(/[−+]?₹[\d,]+/g, "₹•••••")}</li>
            ))}
          </ul>
          {show ? (
            <ul className="mt-3 space-y-1 border-t border-slate-200 pt-2 text-sm" data-testid="pay-lines">
              {now.lines.map((l, i) => (
                <li key={`${l.kind}-${l.label}`} className="flex flex-wrap items-center gap-x-2">
                  <span className="text-slate-700">{l.label}</span>
                  <WhyButton trace={() => payLineTrace(state, me.id, month, today, i)} testId={`why-pay-${i}`} />
                  <span className="ml-auto tabular-nums text-slate-900">{inr(l.amount)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-xs text-slate-500">Show amounts to see each line of this month and why.</p>
          )}
          <p className="mt-3 text-xs text-slate-500">
            Demo payslip: salary, loss of pay, overtime and reimbursements only (no tax or deductions). Payroll connector is <SimulatedTag />
          </p>
        </Card>
      </div>
    </>
  );
}

function ManagerExpenses() {
  const { state, session, ctx } = useCurrent();
  const team = new Set(state.employees.filter((e) => e.managerId === session.managerId).map((e) => e.id));
  const waiting = state.workforce.expenses.filter((x) => x.status === "pending_manager" && team.has(x.employeeId));
  return (
    <>
      <PageHeader title="Expenses" subtitle="Claims from your team that the rules didn't approve on their own" />
      <Card title={`Waiting for you (${waiting.length})`}>
        <ExpenseDecisions list={waiting} decide={(id, ok) => dispatch((s) => decideExpense(s, id, ok, ctx()))} empty="Nothing waiting." />
      </Card>
    </>
  );
}

export function ExpenseDecisions({ list, decide, empty }: { list: Expense[]; decide: (id: string, ok: boolean) => void; empty: string }) {
  const { state } = useCurrent();
  const run = (id: string, ok: boolean) => {
    try {
      decide(id, ok);
      toast({ tone: "success", title: ok ? "Approved" : "Rejected" });
    } catch (err) {
      toast({ tone: "error", title: "Not saved", body: (err as Error).message });
    }
  };
  if (!list.length) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="space-y-2" data-testid="expense-decisions">
      {list.map((x) => (
        <li key={x.id} className="rounded-xl bg-white/60 p-2.5 text-sm ring-1 ring-slate-900/5">
          <p>
            <strong>{state.employees.find((e) => e.id === x.employeeId)?.name}</strong> · {inr(x.amount)} · {x.category} · spent {x.spentOn} · receipt {x.receipt}
          </p>
          <p className="text-xs text-slate-500">
            Rules not met: {x.checks.filter((c) => !c.ok).map((c) => c.rule).join(", ")}
            {x.steps.length > 0 && ` · ${x.steps.map((s) => `${s.role} ${s.decision}d by ${s.by}`).join(", ")}`}
          </p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" onClick={() => run(x.id, true)} data-testid={`exp-approve-${x.id}`}>
              Approve
            </Button>
            <Button size="sm" variant="secondary" onClick={() => run(x.id, false)}>
              Reject
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}
