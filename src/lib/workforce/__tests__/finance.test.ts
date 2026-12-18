// Phase 7c: finance — budget burn and checks, reimbursements, payroll pre-flight, "why did my pay change".
import { describe, expect, it } from "vitest";
import { addDays, dateOf } from "@/lib/engine/dates";
import { startJoiner } from "@/lib/engine/engine";
import { NOW, asAdmin, asEmployee, asHR, req } from "@/lib/engine/__tests__/helpers";
import { createSeedState } from "@/lib/engine/seed";
import type { AppState, EngineContext } from "@/lib/engine/types";
import { budgetBurn, decideExpense, decideRegularisation, lastWorkingDays, makeOffer, overtimeCost, payrollPreflight, payslip, requestRegularisation, respondOffer, submitExpense, whyPayChanged } from "..";

const today = dateOf(NOW);
const month = today.slice(0, 7);
const asManager = (id: string, name = "Manager"): EngineContext => ({ now: NOW, actor: { type: "manager", id, name } });
const s0 = () => createSeedState(NOW);

describe("headcount budget", () => {
  it("burn = active payroll + joiners in progress + accepted overtime", () => {
    const b = budgetBurn(s0(), "uc-cs");
    expect(b).toMatchObject({ budget: 6_275_000, payroll: 6_270_000, joiners: 0, overtime: 0, remaining: 5_000 });
  });

  it("overtime that breaks the budget needs Finance (Admin); within budget HR can offer", () => {
    const s = s0();
    const cost = overtimeCost(1_600_000, 8);
    expect(cost).toBe(10_256); // 16,00,000 ÷ 12 ÷ 26 ÷ 8 × 2 × 8
    const input = { employeeId: "e17", warehouse: "Gurugram WH-1", date: "2026-12-26", shiftId: "morning" };
    expect(() => makeOffer(s, input, asHR())).toThrow(/₹5,256 over its budget: Finance \(Admin\)/);
    let a = makeOffer(s, input, asAdmin());
    expect(a.workforce.offers[0]).toMatchObject({ otHours: 8, otCost: 10_256 });
    a = respondOffer(a, a.workforce.offers[0]!.id, true, asEmployee(a, "e17"));
    expect(budgetBurn(a, "uc-cs")).toMatchObject({ overtime: 10_256, remaining: -5_256 });
  });

  it("a new joiner over the department budget goes to a person; within budget it passes", () => {
    const j = (salary: number, departmentId = "uc-cs") => ({ name: "Test Hire", email: `t${salary}@x.test`, title: "Specialist", jobFamily: "support" as const, companyId: "unicommerce", departmentId, managerId: "e17", bandId: "B1", salary, startDate: addDays(today, 30), location: "Gurugram" });
    const over = startJoiner(s0(), j(600_000), asHR());
    const rule = req(over.state, over.requestId).ruleCheck!.results.find((r) => r.ruleId === "joiner.budget")!;
    expect(rule.outcome).toBe("exception");
    expect(rule.message).toMatch(/₹5,95,000 over its headcount budget/);
    const ok = startJoiner(s0(), j(600_000, "uc-prod"), asHR());
    expect(req(ok.state, ok.requestId).ruleCheck!.results.find((r) => r.ruleId === "joiner.budget")!.outcome).toBe("pass");
    // The new hire is committed (in progress or on payroll): the next one sees less room
    expect(budgetBurn(ok.state, "uc-prod").committed - budgetBurn(s0(), "uc-prod").committed).toBe(600_000);
  });
});

describe("reimbursements", () => {
  const claim = (s: AppState, amount: number, spentOn = addDays(today, -3), id = "e04") => submitExpense(s, { amount, category: "travel", spentOn, note: "Cab to client", receipt: "cab.pdf" }, asEmployee(s, id));
  it("≤ ₹2,000 and ≤ 30 days old: approved by the rules", () => {
    const s = claim(s0(), 1_250);
    expect(s.workforce.expenses[0]).toMatchObject({ status: "approved", steps: [{ by: "Rules" }] });
  });

  it("otherwise manager, then Finance (Admin); nobody approves their own; order is enforced", () => {
    let s = claim(s0(), 3_400);
    const x = s.workforce.expenses[0]!;
    expect(x.status).toBe("pending_manager");
    expect(x.checks.filter((c) => !c.ok).map((c) => c.rule)).toEqual(["Amount ≤ ₹2,000"]);
    expect(() => decideExpense(s, x.id, true, asAdmin())).toThrow(/manager decides first/);
    expect(() => decideExpense(s, x.id, true, asManager("e13"))).toThrow(/manager decides first/);
    s = decideExpense(s, x.id, true, asManager("e02", "Priya Sharma"));
    expect(s.workforce.expenses[0]!.status).toBe("pending_finance");
    expect(() => decideExpense(s, x.id, true, asHR())).toThrow(/Finance/);
    s = decideExpense(s, x.id, true, asAdmin());
    expect(s.workforce.expenses[0]).toMatchObject({ status: "approved", steps: [{ role: "manager" }, { role: "finance" }] });
    const old = claim(s0(), 500, addDays(today, -45));
    expect(old.workforce.expenses[0]!.checks.find((c) => !c.ok)!.rule).toBe("Spent within 30 days");
    expect(() => claim(s0(), 500, addDays(today, -200))).toThrow(/older than 180/);
    expect(() => claim(s0(), 0)).toThrow(/whole number/);
    expect(() => submitExpense(s0(), { amount: 100, category: "travel", spentOn: today, note: "", receipt: "" }, asEmployee(s0(), "e04"))).toThrow(/receipt/);
  });

  it("a possible duplicate goes to the manager even if small", () => {
    const s = claim(claim(s0(), 800), 800);
    expect(s.workforce.expenses[1]).toMatchObject({ status: "pending_manager" });
  });
});

describe("payroll pre-flight", () => {
  it("flags loss of pay from an uncorrected missing day, and the correction removes it", () => {
    let s = s0();
    const row = payrollPreflight(s, month, today).find((r) => r.employeeId === "e17")!;
    const lop = row.now.lines.find((l) => l.kind === "lop")!;
    expect(lop.amount).toBe(-Math.round(1_600_000 / 12 / 30));
    expect(row.flags).toContain("Loss of pay");
    const day = lastWorkingDays(today, 10, s)[3]!;
    s = requestRegularisation(s, { date: day, kind: "missing", reason: "Client visit all day" }, asEmployee(s, "e17"));
    s = decideRegularisation(s, s.workforce.regularisations[0]!.id, true, asHR());
    expect(payrollPreflight(s, month, today).find((r) => r.employeeId === "e17")!.flags).not.toContain("Loss of pay");
  });

  it("explains a pay change in plain words; overtime and reimbursements show up", () => {
    let s = makeOffer(s0(), { employeeId: "e17", warehouse: "Gurugram WH-1", date: "2026-12-26", shiftId: "morning" }, asAdmin());
    s = respondOffer(s, s.workforce.offers[0]!.id, true, asEmployee(s, "e17"));
    s = submitExpense(s, { amount: 1_500, category: "meals", spentOn: addDays(today, -2), note: "", receipt: "bill.jpg" }, asEmployee(s, "e17"));
    const now = payslip(s, "e17", month, today);
    expect(now.lines.map((l) => l.kind)).toEqual(["base", "lop", "overtime", "reimbursement"]);
    const why = whyPayChanged(now, payslip(s, "e17", "2026-11", today));
    expect(why.join(" ")).toMatch(/Loss of pay \(1 day\): −₹4,444\. No check-in and no leave/);
    expect(why.join(" ")).toMatch(/Overtime 8 h \(2026-12-26\): \+₹10,256/);
    expect(why.join(" ")).toMatch(/Reimbursement EXP-\d+: \+₹1,500/);
    expect(whyPayChanged(payslip(s0(), "e04", month, today), payslip(s0(), "e04", "2026-11", today))).toEqual(["No change: same salary, no loss of pay, overtime or reimbursements."]);
  });

  it("part months for joiners are prorated and flagged", () => {
    const s = s0();
    s.employees.find((e) => e.id === "e30")!.joinDate = `${month}-16`;
    const row = payrollPreflight(s, month, today).find((r) => r.employeeId === "e30")!;
    expect(row.flags).toContain("Joined this month (part month)");
    expect(row.now.lines[0]!.amount).toBe(Math.round((560_000 / 12) * (16 / 31)));
  });
});
