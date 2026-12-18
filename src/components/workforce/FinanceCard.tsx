"use client";
// HR / Admin: headcount budget burn, expenses waiting for Finance (Admin decides), payroll pre-flight.
import { useState } from "react";
import { WhyButton } from "../WhyTrace";
import { budgetTrace } from "@/lib/why/trace";
import { dateOf } from "@/lib/engine/dates";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch } from "@/lib/store/store";
import { budgetBurn, decideExpense, inr, payrollPreflight } from "@/lib/workforce";
import { SERIES, TableView } from "../charts";
import { Badge, Card, Tip } from "../ui";
import { ExpenseDecisions } from "./PayPage";

export function FinanceCard() {
  const { state, session, ctx } = useCurrent();
  const today = dateOf(ctx().now);
  const month = today.slice(0, 7);
  const depts = state.departments.map((d) => ({ name: d.name, ...budgetBurn(state, d.id) })).filter((b) => b.budget);
  const forFinance = state.workforce.expenses.filter((x) => x.status === "pending_finance");
  const rows = payrollPreflight(state, month, today);
  const flagged = rows.filter((r) => r.flags.length);
  const [open, setOpen] = useState<string | null>(null);
  const name = (id: string) => state.employees.find((e) => e.id === id)?.name ?? id;
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <Card title={<span className="flex items-center gap-1.5">Headcount budget <Tip>Committed = active payroll + joiners in progress + accepted overtime, against a SYNTHETIC annual budget. Hires and overtime that would go over need Finance (Admin).</Tip></span>}>
        <ul className="space-y-3" data-testid="budgets">
          {depts.map((b) => {
            const pct = Math.round(b.share * 100);
            const color = b.share > 1 ? SERIES.red : b.share > 0.95 ? SERIES.yellow : SERIES.green;
            return (
              <li key={b.departmentId} className="text-sm">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-700">
                    {b.name} <WhyButton trace={() => budgetTrace(state, b.departmentId)} testId={`why-budget-${b.departmentId}`} />
                  </span>
                  <span className="tabular-nums text-xs text-slate-600">
                    <strong className="text-slate-900">{pct}%</strong> · {b.remaining >= 0 ? `${inr(b.remaining)} left` : `${inr(-b.remaining)} over`}
                  </span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-slate-100" title={`${inr(b.committed)} of ${inr(b.budget)}`}>
                  <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, background: color }} />
                </div>
              </li>
            );
          })}
        </ul>
        <TableView caption="Headcount budget" columns={["Department", "Budget", "Payroll", "Joiners", "Overtime", "Left"]} rows={depts.map((b) => [b.name, inr(b.budget), inr(b.payroll), inr(b.joiners), inr(b.overtime), inr(b.remaining)])} />
      </Card>
      <Card title={`Expenses waiting for Finance (${forFinance.length})`}>
        {session.role === "admin" ? (
          <ExpenseDecisions list={forFinance} decide={(id, ok) => dispatch((s) => decideExpense(s, id, ok, ctx()))} empty="Nothing waiting." />
        ) : (
          <p className="text-sm text-slate-600">{forFinance.length ? `${forFinance.length} claim(s) approved by managers, waiting for Finance (Admin in this demo).` : "Nothing waiting."}</p>
        )}
      </Card>
      <Card
        className="lg:col-span-2"
        title={<span className="flex items-center gap-1.5">Payroll pre-flight · {month} <Tip>Each person&apos;s month so far vs last month: salary (part months prorated), loss of pay for uncorrected missing days, overtime, reimbursements. Flags: loss of pay, net change over 10%, part month, open attendance flags. A person checks every flag before payroll runs.</Tip></span>}
        action={<Badge tone={flagged.length ? "amber" : "green"}>{flagged.length} flagged · {rows.length - flagged.length} clean</Badge>}
      >
        {flagged.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm" data-testid="preflight">
              <thead className="text-xs text-slate-500">
                <tr>
                  <th className="py-1 pr-2 font-medium">Person</th>
                  <th className="py-1 pr-2 text-right font-medium">Last month</th>
                  <th className="py-1 pr-2 text-right font-medium">This month</th>
                  <th className="py-1 pr-2 text-right font-medium">Change</th>
                  <th className="py-1 font-medium">Flags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {flagged.map((r) => (
                  <tr key={r.employeeId} className="align-top">
                    <td className="py-1.5 pr-2">
                      <button type="button" className="text-left text-indigo-700 underline" onClick={() => setOpen(open === r.employeeId ? null : r.employeeId)} aria-expanded={open === r.employeeId}>
                        {name(r.employeeId)}
                      </button>
                      {open === r.employeeId && (
                        <ul className="mt-1 text-xs text-slate-600">
                          {r.now.lines.map((l) => (
                            <li key={l.label}>
                              {l.label}: {inr(l.amount)} — {l.why}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{inr(r.before.net)}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{inr(r.now.net)}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{r.change >= 0 ? "+" : "−"}{inr(Math.abs(r.change))}</td>
                    <td className="py-1.5">
                      <div className="flex flex-wrap gap-1">
                        {r.flags.map((f) => (
                          <Badge key={f} tone="amber">
                            {f}
                          </Badge>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-slate-500">Nothing flagged.</p>
        )}
      </Card>
    </div>
  );
}
