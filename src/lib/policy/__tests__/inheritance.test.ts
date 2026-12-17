// Phase 7d: multi-company policy inheritance — group rules, company overrides, versioned and golden-checked.
import { describe, expect, it } from "vitest";
import { addDays, addWorkingDays, dateOf } from "@/lib/engine/dates";
import { submitLeave } from "@/lib/engine/engine";
import { NOW, asAdmin, asEmployee, base, req } from "@/lib/engine/__tests__/helpers";
import { createSeedState } from "@/lib/engine/seed";
import { loadState } from "@/lib/engine/migrate";
import type { AppState } from "@/lib/engine/types";
import { activeVersion, configFor, publishPolicy, rollbackPolicy, rulesOf, simulatePolicy } from "..";

const today = dateOf(NOW);
const rules = (s: AppState) => rulesOf(s.config);
// 5 working days, 4 weeks ahead
const longish = (s: AppState, id: string) => {
  const d = addWorkingDays(addDays(today, 28), 1, s.holidays);
  return submitLeave(s, { employeeId: id, leaveType: "annual", startDate: d, endDate: addWorkingDays(d, 5, s.holidays), reason: "x" }, asEmployee(s, id));
};

describe("company overrides", () => {
  it("a company inherits the group rules until it overrides one", () => {
    const s = base();
    expect(configFor(s, "unicommerce")).toBe(s.config);
    const p = publishPolicy(s, rules(s), "Unicommerce: up to 5 days auto", asAdmin(), { unicommerce: { "leave.autoApproveMaxDays": 5 } });
    expect(configFor(p, "unicommerce").leave.autoApproveMaxDays).toBe(5);
    expect(configFor(p, "snapdeal").leave.autoApproveMaxDays).toBe(3);
    // The rules engine uses the employee's company
    const uc = longish(p, "e14"); // Unicommerce
    const sd = longish(p, "e04"); // Snapdeal
    expect(req(uc.state, uc.requestId).ruleCheck!.results.find((r) => r.ruleId === "leave.maxDays")!.outcome).toBe("pass");
    expect(req(sd.state, sd.requestId).ruleCheck!.results.find((r) => r.ruleId === "leave.maxDays")!.outcome).toBe("exception");
    expect(req(uc.state, uc.requestId).ruleCheck!.configSnapshot.autoApproveMaxDays).toBe(5);
  });

  it("overrides are versioned, golden-checked per company, and roll back", () => {
    const s = base();
    expect(() => publishPolicy(s, rules(s), "Stellaro: two weeks auto", asAdmin(), { stellaro: { "leave.autoApproveMaxDays": 10 } })).toThrow(/G5@Stellaro/);
    expect(() => publishPolicy(s, rules(s), "Not allowed per company", asAdmin(), { stellaro: { "sla.urgentHours": 2 } })).toThrow(/Only leave limits/);
    let p = publishPolicy(s, rules(s), "Unicommerce shorter notice", asAdmin(), { unicommerce: { "leave.minNoticeDays": 3 } });
    expect(activeVersion(p)).toMatchObject({ id: "v2", overrides: { unicommerce: { "leave.minNoticeDays": 3 } } });
    expect(p.audit.at(-1)!.detail).toBe("v2: unicommerce:leave.minNoticeDays inherit → 3 · golden 20/20"); // group + Unicommerce
    expect(() => publishPolicy(p, rules(p), "same again", asAdmin(), { unicommerce: { "leave.minNoticeDays": 3 } })).toThrow(/Nothing changed/);
    p = rollbackPolicy(p, "v1", asAdmin());
    expect(activeVersion(p)).toMatchObject({ id: "v3", rollbackOf: "v1" });
    expect(p.policyBook.overrides).toEqual({});
    expect(configFor(p, "unicommerce").leave.minNoticeDays).toBe(7);
  });

  it("group changes still reach every company that doesn't override them", () => {
    const s = publishPolicy(base(), rules(base()), "UC notice", asAdmin(), { unicommerce: { "leave.minNoticeDays": 3 } });
    const g = { ...rules(s), leave: { ...rules(s).leave, teamClashLimit: 2 } };
    const p = publishPolicy(s, g, "Group: 2 teammates", asAdmin());
    expect(configFor(p, "unicommerce").leave).toMatchObject({ teamClashLimit: 2, minNoticeDays: 3 });
    expect(configFor(p, "snapdeal").leave).toMatchObject({ teamClashLimit: 2, minNoticeDays: 7 });
  });

  it("the simulator replays with draft overrides", () => {
    const s = createSeedState(NOW);
    const sim = simulatePolicy(s, rules(s), 50, { stellaro: { "leave.autoApproveMaxDays": 6 } });
    expect(sim.changes.length).toBeGreaterThan(0);
    for (const c of sim.changes) expect(s.employees.find((e) => e.name === c.who)!.companyId).toBe("stellaro");
  });

  it("older saved data without overrides loads and inherits everything", () => {
    const r = loadState(JSON.stringify(createSeedState(NOW)), NOW);
    expect(configFor(r.state, "stellaro")).toBe(r.state.config);
  });
});
