// Extra B4: "Why?" traces rebuild each number from its records and must add up.
import { describe, expect, it } from "vitest";
import { addDays, dateOf } from "@/lib/engine/dates";
import { recordLeave, submitLeave } from "@/lib/engine/engine";
import { createSeedState } from "@/lib/engine/seed";
import { NOW, asEmployee, asHR } from "@/lib/engine/__tests__/helpers";
import { raise } from "@/lib/agents/external";
import { runScenario } from "@/lib/agents/scenarios";
import { computeMetrics } from "@/lib/engine/metrics";
import { budgetTrace, balanceTrace, metricTrace, payLineTrace } from "../trace";
import { payslip, inr } from "@/lib/workforce/finance";

describe("Why? traces", () => {
  it("leave balance: opening → each recorded leave (linked, with policy version) → pending → available, adds up", () => {
    let s = createSeedState(NOW);
    const start = addDays(dateOf(NOW), 21);
    const a = submitLeave(s, { employeeId: "e04", leaveType: "annual", startDate: start, endDate: start, reason: "Errand" }, asEmployee(s, "e04"));
    s = a.state;
    if (s.requests.find((r) => r.id === a.requestId)!.status === "approved") s = recordLeave(s, { requestId: a.requestId }, asHR());
    const b = submitLeave(s, { employeeId: "e04", leaveType: "annual", startDate: addDays(start, 14), endDate: addDays(start, 20), reason: "Trip" }, asEmployee(s, "e04"));
    s = b.state;
    const t = balanceTrace(s, "e04", "annual");
    expect(t.reconciles).toBe(true);
    expect(t.steps[0]).toMatchObject({ kind: "start", value: "14 days" });
    const rec = t.steps.find((x) => x.href === `/requests?id=${a.requestId}`)!;
    expect(rec).toMatchObject({ kind: "change", value: "−1", policyVersion: "v1" });
    expect(t.steps.some((x) => x.href === `/requests?id=${b.requestId}` && /waiting/.test(x.label))).toBe(true);
    expect(t.formula).toMatch(/^14 opening − 1 recorded = 13 balance; 13 − \d+ pending = \d+ available$/);
    expect(t.steps.at(-1)).toMatchObject({ kind: "rule", policyVersion: "v1" });
  });

  it("an unexplained change is shown, not hidden", () => {
    const s = createSeedState(NOW);
    s.balances.e04!.annual += 2;
    const t = balanceTrace(s, "e04", "annual");
    expect(t.reconciles).toBe(false);
    expect(t.steps.find((x) => x.kind === "note")).toMatchObject({ value: "+2" });
  });

  it("payslip lines carry their formula and records; the lines add up to net", () => {
    const s = createSeedState(NOW);
    const month = NOW.slice(0, 7);
    const slip = payslip(s, "e14", month, dateOf(NOW));
    const t = payLineTrace(s, "e14", month, dateOf(NOW), 0);
    expect(t.formula).toBe(`${inr(1_300_000)} ÷ 12 = ${inr(Math.round(1_300_000 / 12))}`);
    expect(t.reconciles).toBe(true);
    expect(t.value).toBe(inr(slip.lines[0]!.amount));
  });

  it("budget burn lists every salary, joiner and overtime offer that makes up committed", () => {
    const s = createSeedState(NOW);
    const t = budgetTrace(s, "uc-cs");
    expect(t.reconciles).toBe(true);
    expect(t.steps.filter((x) => /annual salary on payroll/.test(x.label)).length).toBe(s.employees.filter((e) => e.departmentId === "uc-cs" && e.status !== "left").length);
    expect(t.steps[0]!.label).toMatch(/SIMULATED/);
  });

  it("metric tiles list the requests (and incidents) behind them", () => {
    let s = createSeedState(NOW);
    s = runScenario(s, 1, NOW);
    const m = computeMetrics(s);
    const nt = metricTrace(s, "no_touch");
    expect(nt.reconciles).toBe(true);
    expect(nt.steps.filter((x) => x.kind === "change")).toHaveLength(m.noTouch.of);
    expect(nt.value).toBe(`${Math.round(m.noTouchRate * 100)}%`);
    const ag = metricTrace(s, "agents");
    expect(ag.reconciles).toBe(true);
    s = raise(s, { type: "redteam.run", incidentId: "INC-REDTEAM-X", idempotencyKey: "rt-x", payload: {} }, NOW);
    expect(metricTrace(s, "agents").steps.some((x) => /REDTEAM/.test(x.label))).toBe(false);
  });
});
