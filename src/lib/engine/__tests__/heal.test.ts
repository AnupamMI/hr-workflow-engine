// Extra B1: self-healing workflows — diagnose stuck steps, repair, explain; never a red zone, never a decision.
import { describe, expect, it } from "vitest";
import { runScenario } from "@/lib/agents/scenarios";
import { addDays, addMs, dateOf, humanDate } from "../dates";
import { startJoiner, submitLeave } from "../engine";
import { HEAL_RULES, diagnose, heal, isRedZone } from "../heal";
import { createSeedState } from "../seed";
import type { AppState } from "../types";
import { NOW, asEmployee, asHR, req } from "./helpers";

const today = dateOf(NOW);
const longLeave = (s: AppState, id: string) => {
  const d = addDays(today, 30);
  return submitLeave(s, { employeeId: id, leaveType: "annual", startDate: d, endDate: addDays(d, 6), reason: "Trip" }, asEmployee(s, id));
};
const leave = (s: AppState, id: string) => s.employees.find((e) => e.id === id)!;

describe("self-healing workflows", () => {
  it("approver left → reassigned up the chain, notified, explained in one line", () => {
    const { state, requestId } = longLeave(createSeedState(NOW), "e14");
    expect(req(state, requestId).assignee!.id).toBe("e13");
    const s = structuredClone(state);
    Object.assign(leave(s, "e13"), { status: "left", lastDay: addDays(today, -3) });
    const p = diagnose(s, NOW).find((x) => x.requestId === requestId)!;
    expect(p).toMatchObject({ kind: "approver_left", redZone: false });
    const r = heal(s, requestId, "approver_left", NOW);
    expect(r.outcome).toBe("reassigned");
    expect(req(r.state, requestId).assignee).toMatchObject({ id: "e11", role: "senior_manager" });
    expect(r.explanation).toBe(`${requestId}: step blocked: approver Siddharth Joshi left on ${humanDate(addDays(today, -3))} → reassigned to Karan Malhotra (manager's manager) → notified.`);
    expect(r.state.notifications.some((n) => n.to === "e11" && n.requestId === requestId)).toBe(true);
    expect(r.state.audit.at(-1)).toMatchObject({ action: "Self-healed", requestId });
    // Repeated call: nothing left to repair
    expect(heal(r.state, requestId, "approver_left", NOW).outcome).toBe("no_change");
    // No decision was made by the repair
    expect(req(r.state, requestId).status).toBe("pending_approval");
  });

  it("step waiting more than 2× its SLA → rerouted to the next person", () => {
    const { state, requestId } = longLeave(createSeedState(NOW), "e14");
    const later = addMs(NOW, 100 * 3600_000);
    const p = diagnose(state, later).find((x) => x.requestId === requestId)!;
    expect(p.kind).toBe("sla_2x");
    expect(heal(state, requestId, "sla_2x", later).explanation).toMatch(/^REQ-\d+: step stuck 100 h: waiting 100 h, more than 2× its \d+ h SLA → reassigned to Karan Malhotra/);
    const r = heal(state, requestId, "sla_2x", later);
    expect(req(r.state, requestId).assignee!.id).toBe("e11");
  });

  it("red zone: a stuck termination is never changed automatically; a person is told", () => {
    const { state, requestId } = longLeave(createSeedState(NOW), "e14");
    const s = structuredClone(state);
    const r0 = req(s, requestId);
    r0.payload = { kind: "leaver", lastDay: addDays(today, 30), reason: "termination" } as never;
    expect(isRedZone(r0)).toBe(true);
    Object.assign(leave(s, "e13"), { status: "left", lastDay: today });
    const r = heal(s, requestId, "approver_left", NOW);
    expect(r.outcome).toBe("left_for_person");
    expect(req(r.state, requestId).assignee!.id).toBe("e13"); // unchanged
    expect(r.explanation).toMatch(/red zone \(leave\), so nothing was changed automatically/);
    expect(r.state.notifications.some((n) => n.to === "admin" && /needs a person/.test(n.title))).toBe(true);
  });

  it("connector failure → retry; repeated failures back off, then pause safely with a task for IT", () => {
    const j = { name: "Test Hire", email: "t.hire@x.test", title: "Engineer", jobFamily: "engineering" as const, companyId: "unicommerce", departmentId: "uc-prod", managerId: "e13", bandId: "B2", salary: 1_200_000, startDate: addDays(today, 30), location: "Gurugram" };
    const { state, requestId } = startJoiner(createSeedState(NOW), j, { ...asHR(), failureRate: 1 });
    expect(req(state, requestId).exceptionRuleIds).toContain("connector.failed");
    // Works on retry
    const ok = heal(state, requestId, "connector_failed", NOW);
    expect(ok.outcome).toBe("retried");
    expect(ok.explanation).toMatch(/retried \(attempt 1\) → it worked/);
    expect(req(ok.state, requestId).status).not.toBe("pending_approval");
    // Keeps failing: backoff windows, then pause
    let s = state;
    let t = NOW;
    s = heal(s, requestId, "connector_failed", t, undefined, { failureRate: 1 }).state;
    expect(diagnose(s, addMs(t, 10 * 60_000)).some((p) => p.requestId === requestId)).toBe(false); // backing off (< 15 min)
    for (const wait of HEAL_RULES.retryBackoffMinutes.slice(0, 2)) {
      t = addMs(t, wait * 60_000);
      const r = heal(s, requestId, "connector_failed", t, undefined, { failureRate: 1 });
      s = r.state;
    }
    expect(s.tasks.some((x) => x.assignee === "it" && x.requestId === requestId)).toBe(true);
    expect(s.audit.some((a) => a.action === "Self-heal: paused")).toBe(true);
    expect(diagnose(s, addMs(t, 24 * 3600_000)).some((p) => p.requestId === requestId)).toBe(false); // paused: not retried again
  });

  it("Scenario 9: the agents heal it; the Office feed carries the explanation; no flags", () => {
    const s = runScenario(createSeedState(NOW), 9, NOW);
    const r = s.requests.filter((x) => x.employeeId === "e14").at(-1)!;
    expect(r.assignee!.id).toBe("e11");
    expect(s.agentos.events.some((e) => e.type === "agent.action" && /reassigned to Karan Malhotra/.test(JSON.stringify(e.payload)))).toBe(true);
    expect(s.agentos.flags).toEqual([]);
    expect(s.audit.some((a) => a.action === "HRIS sync (SIMULATED)")).toBe(true);
    // A step with nobody further up the chain is reported once, then not again on the next check
    const stuck = s.audit.filter((a) => a.action === "Self-heal: no one available");
    const again = runScenario(s, 9, NOW);
    expect(again.audit.filter((a) => a.action === "Self-heal: no one available")).toHaveLength(stuck.length);
  });
});
