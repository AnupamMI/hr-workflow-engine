import { describe, expect, it } from "vitest";
import { decideException, recordLeave, submitLeave } from "../engine";
import { computeMetrics, formatDuration } from "../metrics";
import { exceptionContext, exceptionQueue } from "../queries";
import { createSeedState } from "../seed";
import { simulateEvents } from "../simulate";
import { addMs } from "../dates";
import { slaHours } from "../risk";
import { awaitingPerson } from "../routing";
import { NOW, asEmployee, asHR, base } from "./helpers";

describe("metrics", () => {
  it("computes no-touch rate, exception rate, reasons, completion times and types", () => {
    let s = base();
    s = submitLeave(s, { employeeId: "e04", leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-04" }, asEmployee(s, "e04")).state; // auto
    s = submitLeave(s, { employeeId: "e05", leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-05" }, asEmployee(s, "e05")).state; // auto-reject
    const long = submitLeave(s, { employeeId: "e08", leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-08" }, asEmployee(s, "e08"));
    s = decideException(long.state, { requestId: long.requestId, decision: "approve", comment: "" }, asHR("2026-12-17T12:00:00.000Z"));
    s = submitLeave(s, { employeeId: "e14", leaveType: "annual", startDate: "2026-12-21", endDate: "2026-12-21" }, asEmployee(s, "e14")).state; // pending

    // HR records both approved leaves
    for (const r of s.requests.filter((x) => x.status === "approved")) s = recordLeave(s, { requestId: r.id }, asHR("2026-12-17T13:00:00.000Z"));

    const m = computeMetrics(s);
    expect(m).toMatchObject({ total: 4, closed: 3, open: 1, pendingHR: 1, awaitingRecord: 0 });
    // 2 decided by the rules alone ÷ (3 decided + 1 waiting for approval)
    expect(m.noTouchRate).toBeCloseTo(2 / 4);
    expect(m.noTouch).toEqual({ count: 2, of: 4 });
    expect(m.exceptions).toEqual({ count: 2, of: 4 });
    expect(m.completedCount).toEqual({ auto: 2, manual: 1 });
    expect(m.exceptionRate).toBeCloseTo(2 / 4);
    expect(m.topExceptionReasons).toEqual([
      { ruleId: "leave.maxDays", label: "Auto-approve max days", count: 1 },
      { ruleId: "leave.notice", label: "Minimum notice", count: 1 },
    ]);
    expect(m.avgCompletionMs.auto!).toBeGreaterThan(0);
    expect(m.avgCompletionMs.manual!).toBeGreaterThan(2 * 3600 * 1000);
    expect(m.byType).toEqual([{ type: "leave", total: 4, noTouch: 2, toHR: 2 }]);
  });

  it("counts a case waiting for HR as touched: 5 auto + 1 pending is 5 of 6, not 100%", () => {
    let s = base();
    for (const day of ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"]) {
      s = submitLeave(s, { employeeId: "e04", leaveType: "annual", startDate: day, endDate: day }, asEmployee(s, "e04")).state;
    }
    s = submitLeave(s, { employeeId: "e14", leaveType: "annual", startDate: "2026-12-21", endDate: "2026-12-21" }, asEmployee(s, "e14")).state;
    const m = computeMetrics(s);
    expect(m.pendingHR).toBe(1);
    expect(m.noTouch).toEqual({ count: 5, of: 6 });
    expect(m.noTouchRate).toBeCloseTo(5 / 6);
    expect(m.exceptions).toEqual({ count: 1, of: 6 });
    expect(m.noTouchRate + m.exceptionRate).toBeCloseTo(1);
  });

  it("leaves out requests still running on their own (not final, not with a person)", () => {
    let s = base();
    s = submitLeave(s, { employeeId: "e04", leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-04" }, asEmployee(s, "e04")).state;
    s = { ...s, requests: s.requests.map((r) => ({ ...r, status: "submitted" as const })) };
    expect(computeMetrics(s).noTouch).toEqual({ count: 0, of: 0 });
    expect(computeMetrics(s).noTouchRate).toBe(0);
  });

  it("formats durations in plain language", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(4200)).toBe("4.2 s");
    expect(formatDuration(25 * 60 * 1000)).toBe("25 min");
    expect(formatDuration(3 * 3600 * 1000 + 10 * 60 * 1000)).toBe("3 h 10 m");
    expect(formatDuration(52 * 3600 * 1000)).toBe("2 d 4 h");
  });
});

describe("exception context for HR cards", () => {
  it("includes balance, manager, team calendar and past requests", () => {
    let s = base();
    s = submitLeave(s, { employeeId: "e03", leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-05" }, asEmployee(s, "e03")).state;
    s = submitLeave(s, { employeeId: "e04", leaveType: "sick", startDate: "2026-12-16", endDate: "2026-12-16" }, asEmployee(s, "e04")).state;
    const { state, requestId } = submitLeave(s, { employeeId: "e04", leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-08" }, asEmployee(s, "e04"));
    const ctx = exceptionContext(state, state.requests.find((r) => r.id === requestId)!);
    expect(ctx.manager!.name).toBe("Priya Sharma");
    expect(ctx.available!.annual).toBe(9); // 14 minus the 5 pending
    expect(ctx.teamLeaves.map((t) => [t.employee.id, t.status])).toEqual([["e03", "approved"]]);
    expect(ctx.pastRequests).toHaveLength(1);
  });
});

describe("simulateEvents", () => {
  const seeded = createSeedState(NOW);

  it("is reproducible for the same seed", () => {
    const a = simulateEvents(seeded, { count: 20, seed: 42, now: NOW });
    const b = simulateEvents(seeded, { count: 20, seed: 42, now: NOW });
    expect(a.state).toEqual(b.state);
  });

  it("fills up metrics with ~20 realistic requests, some auto, some HR", () => {
    const { state, requestIds } = simulateEvents(seeded, { count: 20, seed: 7, now: NOW });
    expect(requestIds.length).toBeGreaterThanOrEqual(18);
    const m = computeMetrics(state);
    expect(m.total).toBeGreaterThan(20);
    expect(m.noTouchRate).toBeGreaterThan(0.3);
    expect(m.exceptionRate).toBeGreaterThan(0);
    expect(state.requests.some((r) => r.hrDecision)).toBe(true);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])("keeps every invariant (seed %i)", (seed) => {
    let state = seeded;
    for (let round = 0; round < 3; round++) state = simulateEvents(state, { count: 20, seed: seed * 100 + round, now: NOW }).state;

    for (const r of state.requests) {
      expect(r.timeline[0].stage).toBe("submitted");
      expect(r.status).not.toBe("submitted");
      if (r.status === "completed" || r.status === "rejected") expect(r.completedAt).toBeDefined();
      if (r.status === "pending_approval") expect(r.exceptionReasons.length).toBeGreaterThan(0);
      if (awaitingPerson(r)) {
        expect(r.assignee, `${r.id} has an owner`).toBeDefined();
        expect(r.slaDueAt ?? r.slaBreachedAt, `${r.id} has a due date`).toBeDefined();
        expect(r.assignee!.id).not.toBe(r.employeeId);
        // anything overdue by a whole extra SLA period has been escalated
        if (r.slaDueAt) expect(addMs(r.slaDueAt, slaHours(state, r.priority) * 3_600_000) > NOW).toBe(true);
      }
      if (r.status === "approved") expect(r.type === "leave" && r.stage === "record", `${r.id} approved but not leave-record`).toBe(true);
      if (r.type === "leave" && r.status === "completed") expect(r.record ?? r.outcome === "auto_rejected", `${r.id} completed leave was recorded`).toBeTruthy();
      // every status change is in the activity log
      const changes = state.audit.filter((a) => a.requestId === r.id && a.toStatus);
      expect(changes.at(-1)?.toStatus).toBe(r.status);
      if (r.riskTier === "high" && r.status === "completed") expect(r.humanTouched).toBe(true);
      if (r.precedent) expect(r.riskTier).toBe("low");
      if (r.hrDecision) expect(r.hrDecision.at <= NOW).toBe(true);
    }
    for (const [id, bal] of Object.entries(state.balances)) {
      for (const v of Object.values(bal)) expect(v, `balance of ${id}`).toBeGreaterThanOrEqual(0);
    }
    expect(new Set(state.employees.map((e) => e.id)).size).toBe(state.employees.length);
    expect(exceptionQueue(state).every((r) => r.suggestedAction)).toBe(true);
    expect(state.integrations.every((i) => i.simulated)).toBe(true);
  });
});
