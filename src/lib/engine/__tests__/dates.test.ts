import { describe, expect, it } from "vitest";
import { addWorkingDays, diffDays, humanDate, isValidISODate, nextWorkingDay, rangesOverlap, workingDaysBetween } from "../dates";
import { base } from "./helpers";

const h = base().holidays;

describe("dates", () => {
  it("counts working days excluding weekends and holidays", () => {
    expect(workingDaysBetween("2026-12-21", "2026-12-25", h)).toBe(4); // Mon–Fri, 25th is Christmas
    expect(workingDaysBetween("2026-12-24", "2026-12-28", h)).toBe(2); // Thu, (Fri hol, Sat, Sun), Mon
    expect(workingDaysBetween("2026-12-19", "2026-12-20", h)).toBe(0); // weekend
    expect(workingDaysBetween("2026-12-22", "2026-12-21", h)).toBe(0);
  });

  it("adds working days and finds the next working day", () => {
    expect(nextWorkingDay("2026-12-19", h)).toBe("2026-12-21");
    expect(addWorkingDays("2026-12-23", 3, h)).toBe("2026-12-28");
    expect(addWorkingDays("2026-12-21", 1, h)).toBe("2026-12-21");
  });

  it("handles calendar maths and validation", () => {
    expect(diffDays("2026-12-17", "2027-01-04")).toBe(18);
    expect(rangesOverlap("2026-12-21", "2026-12-22", "2026-12-22", "2026-12-30")).toBe(true);
    expect(rangesOverlap("2026-12-21", "2026-12-22", "2026-12-23", "2026-12-30")).toBe(false);
    expect(isValidISODate("2026-02-30")).toBe(false);
    expect(isValidISODate("2026-02-28")).toBe(true);
    expect(humanDate("2026-12-17")).toBe("17 Dec 2026");
  });
});
