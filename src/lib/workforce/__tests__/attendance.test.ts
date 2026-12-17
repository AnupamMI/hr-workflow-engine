// Phase 7a: attendance — geofenced check-in, optional opt-in liveness (SIMULATED), corrections, anomalies.
import { describe, expect, it } from "vitest";
import { SITES } from "@/data/workforce";
import { dateOf } from "@/lib/engine/dates";
import { NOW, asAdmin, asEmployee, asHR } from "@/lib/engine/__tests__/helpers";
import { createSeedState } from "@/lib/engine/seed";
import type { AppState, EngineContext } from "@/lib/engine/types";
import { assignmentFor, attendanceAnomalies, checkIn, decideRegularisation, distanceM, lastWorkingDays, pointNear, requestRegularisation, shiftStartUTC } from "..";

const today = dateOf(NOW);
const at = (s: AppState, id: string, hhmmIST: string): EngineContext => {
  const [h, m] = hhmmIST.split(":").map(Number) as [number, number];
  return asEmployee(s, id, new Date(Date.parse(`${today}T00:00:00.000Z`) + (h * 60 + m - 330) * 60_000).toISOString());
};
const site = (id: string) => SITES.find((x) => x.id === id)!;
const asManager = (id: string, name = "Manager"): EngineContext => ({ now: NOW, actor: { type: "manager", id, name } });

describe("check-in", () => {
  it("is on time inside the geofence, late after the grace period, outside beyond it", () => {
    const s = createSeedState(NOW);
    const del = site("del-office");
    const ok = checkIn(s, { employeeId: "e04", position: pointNear(del, 50) }, at(s, "e04", "09:40"));
    expect(ok.workforce.attendance.at(-1)).toMatchObject({ employeeId: "e04", date: today, status: "present", distanceM: 50, siteId: "del-office", source: "check_in" });
    expect(checkIn(s, { employeeId: "e04", position: pointNear(del, 50) }, at(s, "e04", "09:50")).workforce.attendance.at(-1)).toMatchObject({ status: "late", minutesLate: 20 });
    expect(checkIn(s, { employeeId: "e04", position: pointNear(del, 1200) }, at(s, "e04", "09:30")).workforce.attendance.at(-1)).toMatchObject({ status: "outside", distanceM: 1200 });
    // GPS accuracy gives up to 100 m of slack, no more
    expect(checkIn(s, { employeeId: "e04", position: { ...pointNear(del, 260), accuracyM: 80 } }, at(s, "e04", "09:30")).workforce.attendance.at(-1)!.status).toBe("present");
    expect(checkIn(s, { employeeId: "e04", position: { ...pointNear(del, 400), accuracyM: 5000 } }, at(s, "e04", "09:30")).workforce.attendance.at(-1)!.status).toBe("outside");
  });

  it("keeps only the distance, never coordinates; only yourself, once a day; remote staff need no location", () => {
    const s = createSeedState(NOW);
    const p = pointNear(site("del-office"), 30);
    const next = checkIn(s, { employeeId: "e04", position: p }, at(s, "e04", "09:30"));
    expect(JSON.stringify(next.workforce)).not.toContain(String(p.lat));
    expect(JSON.stringify(next.audit.at(-1))).not.toContain(String(p.lat));
    expect(() => checkIn(next, { employeeId: "e04", position: p }, at(s, "e04", "10:00"))).toThrow(/already/);
    expect(() => checkIn(s, { employeeId: "e04", position: p }, at(s, "e09", "09:30"))).toThrow(/only check yourself/);
    expect(() => checkIn(s, { employeeId: "e04" }, at(s, "e04", "09:30"))).toThrow(/Location is needed/);
    expect(checkIn(s, { employeeId: "e05" }, at(s, "e05", "09:30")).workforce.attendance.at(-1)).toMatchObject({ status: "remote", siteId: "remote" });
  });

  it("uses the warehouse shift for warehouse staff", () => {
    const s = createSeedState(NOW);
    expect(assignmentFor(s.employees.find((e) => e.id === "e18")!)).toMatchObject({ site: { id: "ggn-wh1" }, shift: { id: "morning" } });
    const r = checkIn(s, { employeeId: "e18", position: pointNear(site("ggn-wh1"), 100) }, at(s, "e18", "06:10")).workforce.attendance.at(-1)!;
    expect(r).toMatchObject({ status: "present", shiftId: "morning" });
    expect(shiftStartUTC("2026-12-17", { id: "x", name: "x", start: "06:00", end: "14:00", hours: 8 })).toBe("2026-12-17T00:30:00.000Z");
  });

  it("the same-person check is opt-in and stores only pass/fail (SIMULATED)", () => {
    const s = createSeedState(NOW);
    const p = pointNear(site("del-office"), 30);
    expect(checkIn(s, { employeeId: "e04", position: p }, at(s, "e04", "09:30")).workforce.attendance.at(-1)!.selfie).toBeUndefined();
    const r = checkIn(s, { employeeId: "e04", position: p, selfie: { consent: true, result: "failed" } }, at(s, "e04", "09:30"));
    expect(r.workforce.attendance.at(-1)!.selfie).toBe("failed");
    // A failed check is never acted on automatically: it goes to a person.
    expect(attendanceAnomalies(r, today, today)).toContainEqual(expect.objectContaining({ employeeId: "e04", kind: "identity" }));
  });

  it("distance maths is right (1° latitude ≈ 111 km)", () => {
    expect(Math.round(distanceM({ lat: 12, lng: 77 }, { lat: 13, lng: 77 }) / 1000)).toBe(111);
  });
});

describe("anomalies before payroll and corrections", () => {
  it("the demo history flags repeated lateness, a missing day and an outside check-in, and nothing else", () => {
    const s = createSeedState(NOW);
    const days = lastWorkingDays(today, 10, s);
    const a = attendanceAnomalies(s, days[0]!, days.at(-1)!);
    expect(a.map((x) => `${x.employeeId}:${x.kind}`).sort()).toEqual(["e09:late", "e17:missing", "e18:outside"]);
    expect(a.find((x) => x.kind === "missing")).toMatchObject({ lopDays: 1, dates: [days[3]] });
  });

  it("approved leave is not a missing day", () => {
    const s = createSeedState(NOW);
    const days = lastWorkingDays(today, 10, s);
    // e14's seeded sick day has no check-in and is not flagged
    expect(attendanceAnomalies(s, days[0]!, days.at(-1)!).some((x) => x.employeeId === "e14")).toBe(false);
  });

  it("a correction approved by the manager clears the flag; the reason stays out of the log", () => {
    let s = createSeedState(NOW);
    const days = lastWorkingDays(today, 10, s);
    s = requestRegularisation(s, { date: days[3]!, kind: "missing", reason: "Client visit all day, forgot to check in" }, asEmployee(s, "e17"));
    const reg = s.workforce.regularisations.at(-1)!;
    expect(reg).toMatchObject({ employeeId: "e17", status: "pending" });
    expect(JSON.stringify(s.audit)).not.toContain("Client visit");
    expect(() => decideRegularisation(s, reg.id, true, asManager("e02"))).toThrow(/manager or HR/);
    s = decideRegularisation(s, reg.id, true, asManager("e16", "Divya Menon"));
    expect(attendanceAnomalies(s, days[0]!, days.at(-1)!).some((x) => x.employeeId === "e17")).toBe(false);
    expect(() => decideRegularisation(s, reg.id, false, asHR())).toThrow(/Already decided/);
    expect(() => requestRegularisation(s, { date: days[3]!, kind: "missing", reason: "again please" }, asEmployee(s, "e17"))).toThrow(/already on file/);
    expect(() => requestRegularisation(s, { date: days[3]!, kind: "missing", reason: "x" }, asAdmin())).toThrow(/Employees/);
  });
});
