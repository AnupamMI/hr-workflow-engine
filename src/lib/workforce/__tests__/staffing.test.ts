// Phase 7b: ops-aware staffing — gaps, shift offers with visible rules, sale-mode leave, temps.
import { describe, expect, it } from "vitest";
import { submitLeave } from "@/lib/engine/engine";
import { NOW, asAdmin, asEmployee, asHR, req } from "@/lib/engine/__tests__/helpers";
import { createSeedState } from "@/lib/engine/seed";
import type { AppState } from "@/lib/engine/types";
import { grantException } from "@/lib/policy";
import { makeOffer, offerChecks, requestTemps, respondOffer, setSaleMode, staffingGaps } from "..";

const D = "2026-12-26";
const WH = "Gurugram WH-1";
const s0 = () => createSeedState(NOW);
const gap = (s: AppState, shift = "morning") => staffingGaps(s).find((g) => g.warehouse === WH && g.shift === shift)!;
const offer = (s: AppState, employeeId: string, shiftId = "morning") => makeOffer(s, { employeeId, warehouse: WH, date: D, shiftId }, asHR());

describe("staffing gaps and shift offers", () => {
  it("gap = ceil(forecast / orders per picker) − staffed − accepted offers", () => {
    const g = gap(s0());
    expect(g).toMatchObject({ needed: 24, staffed: 18, accepted: 0, gap: 6 });
  });

  it("checks skill, rest hours, weekly cap and leave, and says why", () => {
    const s = s0();
    const why = (id: string, shift = "morning") => offerChecks(s, id, D, shift).checks.filter((c) => !c.ok).map((c) => c.rule);
    expect(offerChecks(s, "e14", D, "morning")).toMatchObject({ eligible: true, otHours: 0 });
    expect(why("e15")).toEqual(["Skill"]);
    expect(why("e19")).toEqual(["Skill", "Weekly hours"]); // 46 + 8 > 48
    expect(why("e16")).toEqual(["Weekly hours"]);
    expect(why("e20")).toEqual(["Rest"]); // night shift ended at 06:00 IST, morning starts 06:00
    expect(why("e20", "night")).toEqual([]);
    expect(why("e09")).toEqual(["In the sale pool"]);
    // Ritu is already on the sale roster for that shift (counted in "staffed")
    expect(offerChecks(s, "e18", D, "morning", WH).checks.filter((c) => !c.ok).map((c) => c.rule)).toEqual(["Not rostered"]);
    // 40 h already worked → this shift is all overtime
    expect(offerChecks(s, "e17", D, "morning").otHours).toBe(8);
  });

  it("an accepted offer closes part of the gap; promised hours count towards the next check", () => {
    let s = offer(s0(), "e14");
    expect(() => offer(s, "e15")).toThrow(/Can't offer: Needs picking/);
    expect(() => offer(s, "e14")).toThrow(/Already has this shift/);
    s = respondOffer(s, s.workforce.offers[0]!.id, true, asEmployee(s, "e14"));
    expect(gap(s)).toMatchObject({ accepted: 1, gap: 5 });
    // e14: 32 + 8 promised + 8 evening = 48 h OK, but only 0 h rest between morning (ends 14:00) and evening (starts 14:00)
    expect(offerChecks(s, "e14", D, "evening").checks.find((c) => c.rule === "Rest")!.ok).toBe(false);
    expect(() => respondOffer(s, s.workforce.offers[0]!.id, false, asEmployee(s, "e14"))).toThrow(/Already answered/);
    expect(() => makeOffer(s0(), { employeeId: "e14", warehouse: WH, date: D, shiftId: "morning" }, asEmployee(s0(), "e04"))).toThrow(/Only HR/);
  });

  it("only the person offered can answer", () => {
    const s = offer(s0(), "e14");
    expect(() => respondOffer(s, s.workforce.offers[0]!.id, true, asEmployee(s, "e17"))).toThrow(/Only the person offered/);
  });
});

describe("sale mode", () => {
  const leave = (s: AppState, id: string, emergency = false) =>
    // The sale is on a Saturday: take the working days around it (24 → 28 Dec).
    submitLeave(s, { employeeId: id, leaveType: emergency ? "sick" : "casual", startDate: "2026-12-24", endDate: "2026-12-28", reason: "x", ...(emergency ? { emergency: true } : {}) }, asEmployee(s, id));
  it("is off by default: leave rules are unchanged", () => {
    const r = leave(s0(), "e18");
    expect(req(r.state, r.requestId).ruleCheck!.results.some((x) => x.ruleId === "leave.saleMode")).toBe(false);
  });

  it("when on, warehouse leave in the window needs a person; emergencies pass; office staff are unaffected", () => {
    const s = setSaleMode(s0(), true, asHR());
    expect(s.workforce.saleMode).toMatchObject({ from: "2026-12-25", to: D, warehouses: ["Gurugram WH-1"] }); // Bengaluru WH-2 is fully staffed
    const w = leave(s, "e18");
    const rule = req(w.state, w.requestId).ruleCheck!.results.find((x) => x.ruleId === "leave.saleMode")!;
    expect(rule.outcome).toBe("exception");
    expect(req(w.state, w.requestId).ruleCheck!.decision).toBe("exception");
    const em = leave(s, "e20", true);
    expect(req(em.state, em.requestId).ruleCheck!.results.find((x) => x.ruleId === "leave.saleMode")!.outcome).toBe("pass");
    const office = leave(s, "e04");
    expect(req(office.state, office.requestId).ruleCheck!.results.some((x) => x.ruleId === "leave.saleMode")).toBe(false);
    expect(setSaleMode(s, false, asAdmin()).workforce.saleMode).toBeUndefined();
  });

  it("covers people who accepted a warehouse shift, and the ledger can excuse a named person", () => {
    let s = offer(s0(), "e14");
    s = respondOffer(s, s.workforce.offers[0]!.id, true, asEmployee(s, "e14"));
    s = setSaleMode(s, true, asHR());
    const r = leave(s, "e14");
    expect(req(r.state, r.requestId).ruleCheck!.results.find((x) => x.ruleId === "leave.saleMode")!.outcome).toBe("exception");
    const ex = grantException(s, { employeeId: "e18", ruleId: "leave.saleMode", reason: "Exam on the sale day", days: 30 }, asHR());
    const e18 = leave(ex, "e18");
    expect(req(e18.state, e18.requestId).ruleCheck!.results.find((x) => x.ruleId === "leave.saleMode")!).toMatchObject({ outcome: "pass", exceptionId: expect.any(String) });
  });
});

describe("temps", () => {
  it("asks for exactly what is still short (SIMULATED agency) and gives HR three tasks", () => {
    let s = offer(s0(), "e14");
    s = respondOffer(s, s.workforce.offers[0]!.id, true, asEmployee(s, "e14"));
    s = requestTemps(s, { warehouse: WH, date: D, shiftId: "morning" }, asHR());
    const t = s.workforce.temps[0]!;
    expect(t.count).toBe(5);
    expect(t.taskIds).toHaveLength(3);
    expect(s.tasks.filter((x) => t.taskIds.includes(x.id)).map((x) => x.title)[0]).toMatch(/SIMULATED agency/);
    expect(s.tasks.find((x) => x.id === t.taskIds[0])).toMatchObject({ assignee: "e27", dueDate: "2026-12-24" });
    expect(() => requestTemps(s, { warehouse: WH, date: D, shiftId: "morning" }, asHR())).toThrow(/Nothing left/);
    expect(() => requestTemps(s, { warehouse: WH, date: D, shiftId: "night" }, asHR())).toThrow(/Nothing left/); // night is fully staffed
  });
});
