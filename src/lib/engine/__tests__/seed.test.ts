import { describe, expect, it } from "vitest";
import { addWorkingDays, dateOf } from "../dates";
import { submitLeave } from "../engine";
import { exceptionQueue } from "../queries";
import { createSeedState } from "../seed";
import { NOW, asEmployee, base, req } from "./helpers";

describe("seed data", () => {
  const s = base();

  it("has 3 companies, 6 departments and 30 employees (5 per department)", () => {
    expect(s.companies.map((c) => c.name)).toEqual(["Snapdeal", "Unicommerce", "Stellaro"]);
    expect(s.departments).toHaveLength(6);
    expect(s.employees).toHaveLength(30);
    for (const d of s.departments) expect(s.employees.filter((e) => e.departmentId === d.id)).toHaveLength(5);
  });

  it("has a valid manager hierarchy: one leader per company, managers exist, same company, no cycles", () => {
    const byId = new Map(s.employees.map((e) => [e.id, e]));
    expect(s.employees.filter((e) => !e.managerId).map((e) => e.companyId).sort()).toEqual(["snapdeal", "stellaro", "unicommerce"]);
    for (const e of s.employees) {
      if (e.managerId) {
        const m = byId.get(e.managerId);
        expect(m, `${e.id} manager`).toBeDefined();
        expect(m!.companyId).toBe(e.companyId);
      }
      const seen = new Set<string>();
      for (let cur: string | null = e.id; cur; cur = byId.get(cur)!.managerId) {
        expect(seen.has(cur), `cycle at ${e.id}`).toBe(false);
        seen.add(cur);
      }
    }
  });

  it("gives every employee balances, a salary inside their band and a unique email", () => {
    for (const e of s.employees) {
      expect(s.balances[e.id]).toBeDefined();
      const band = s.salaryBands.find((b) => b.id === e.bandId)!;
      expect(e.salary).toBeGreaterThanOrEqual(band.min);
      expect(e.salary).toBeLessThanOrEqual(band.max);
    }
    expect(new Set(s.employees.map((e) => e.email)).size).toBe(30);
  });

  it("loads the workflows from JSON with triggers for every event", () => {
    expect(s.workflows.map((w) => w.trigger).sort()).toEqual(
      ["document.requested", "employee.joined", "employee.left", "employee.moved", "leave.requested", "query.submitted"],
    );
  });
});

describe("createSeedState", () => {
  const s = createSeedState(NOW);

  it("creates history through the engine, with one exception waiting for HR", () => {
    expect(s.requests).toHaveLength(6);
    expect(exceptionQueue(s).map((r) => r.employeeId)).toEqual(["e23"]);
    expect(s.requests.find((r) => r.employeeId === "e19")!.outcome).toBe("auto_rejected");
    expect(s.audit.length).toBeGreaterThan(20);
    expect(s.integrations.length).toBeGreaterThan(5);
  });

  it("sets up a team clash for Kavya (e04) on the day Arjun and Vikram are off", () => {
    const clash = addWorkingDays(dateOf(NOW), 10, s.holidays);
    const { state, requestId } = submitLeave(s, { employeeId: "e04", leaveType: "annual", startDate: clash, endDate: clash }, asEmployee(s, "e04"));
    expect(req(state, requestId).exceptionRuleIds).toEqual(["leave.teamClash"]);
  });

  it("is deterministic for the same date", () => {
    expect(createSeedState(NOW)).toEqual(s);
  });
});
