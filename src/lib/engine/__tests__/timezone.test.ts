import { describe, expect, it } from "vitest";
import { dateOf } from "../dates";
import { startLeaver, submitLeave } from "../engine";
import { priorityFor } from "../risk";
import { asEmployee, asHR, base, req } from "./helpers";

/** 18 Dec 2026, 1:00 am in India = 17 Dec 2026, 19:30 UTC. */
const ONE_AM_IST = "2026-12-17T19:30:00.000Z";

describe("dates are counted in India time (Asia/Kolkata)", () => {
  it("maps timestamps to the India calendar date", () => {
    expect(dateOf(ONE_AM_IST)).toBe("2026-12-18");
    expect(dateOf("2026-12-17T18:29:59.999Z")).toBe("2026-12-17"); // 23:59:59 IST
    expect(dateOf("2026-12-17T18:30:00.000Z")).toBe("2026-12-18"); // midnight IST
    expect(dateOf("2026-12-31T20:00:00.000Z")).toBe("2027-01-01"); // New Year in India, not yet in UTC
  });

  it("counts notice from the India date for a request made at 1 am IST", () => {
    const s = base();
    const { state, requestId } = submitLeave(s, { employeeId: "e04", leaveType: "annual", startDate: "2026-12-24", endDate: "2026-12-24" }, asEmployee(s, "e04", ONE_AM_IST));
    // UTC would say 17 Dec → 7 days' notice (passes). In India it is already 18 Dec → 6 days.
    expect(req(state, requestId).exceptionReasons).toEqual(["Needs 7 days' notice, request gives 6."]);
  });

  it("treats sick leave starting 'tomorrow' in India as urgent at 1 am IST", () => {
    const sick = { kind: "leave" as const, leaveType: "sick" as const, startDate: "2026-12-19", endDate: "2026-12-19", days: 1, reason: "" };
    expect(priorityFor(sick, ONE_AM_IST)).toBe("urgent"); // 19 Dec is tomorrow in India
    expect(priorityFor(sick, "2026-12-17T10:00:00.000Z")).toBe("normal"); // 17 Dec afternoon: two days away
  });

  it("uses the India date for a leaver whose last day is today", () => {
    const { state } = startLeaver(base(), { employeeId: "e05", lastDay: "2026-12-18", reason: "contract_end" }, asHR(ONE_AM_IST));
    expect(state.employees.find((e) => e.id === "e05")!.status).toBe("left");
  });
});
