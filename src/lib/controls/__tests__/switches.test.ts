// Off switches: defaults, owners and change log, and "off" always routes the work to a person.
import { describe, expect, it } from "vitest";
import { SAMPLE_JOINERS } from "@/data/agentos/joiners";
import { raise } from "@/lib/agents/external";
import { ROSTER } from "@/lib/agents/roster";
import { addDays, addMs, dateOf } from "@/lib/engine/dates";
import { submitDocument, submitLeave } from "@/lib/engine/engine";
import { diagnose, heal } from "@/lib/engine/heal";
import { createSeedState } from "@/lib/engine/seed";
import { NOW, asAdmin, asEmployee, asHR, base, req } from "@/lib/engine/__tests__/helpers";
import type { AppState } from "@/lib/engine/types";
import { makeOffer, staffingGaps } from "@/lib/workforce";
import { AUTOMATIONS, REQUIRED_AGENTS, isAgentOn, isAutomationOn, resolveManualCard, setAgentEnabled, setAutomation } from "../switches";

const off = (s: AppState, id: Parameters<typeof setAutomation>[1]) => setAutomation(s, id, false, asAdmin(), "Testing the manual path");
const manualCards = (s: AppState) => s.agentos.artifacts.filter((a) => a.kind === "manual" && a.status === "human_review");

describe("defaults and ownership", () => {
  it("launch automations start on; an unknown or newer automation is OFF until someone turns it on", () => {
    const s = base();
    for (const a of AUTOMATIONS) {
      expect(isAutomationOn(s, a.id)).toBe(a.launch);
      expect(a.owner).toBeTruthy();
      expect(a.whenOff).toBeTruthy();
    }
    expect(isAutomationOn(s, "auto_negotiate_salary")).toBe(false);
    expect(isAutomationOn({ controls: { automations: { auto_negotiate_salary: true }, agentsOff: [], log: [] } }, "auto_negotiate_salary")).toBe(true);
  });

  it("only Admin flips switches; every change is logged with who, when and the direction; reasons stay out of the audit log", () => {
    expect(() => setAutomation(base(), "auto_approve", false, asHR())).toThrow(/Only Admin/);
    const s = off(base(), "auto_approve");
    expect(isAutomationOn(s, "auto_approve")).toBe(false);
    expect(s.controls!.log).toEqual([{ at: NOW, by: "Admin", target: "automation:auto_approve", label: "Auto-approve", to: "off", reason: "Testing the manual path" }]);
    expect(s.audit.at(-1)).toMatchObject({ action: "Switch off: Auto-approve" });
    expect(JSON.stringify(s.audit)).not.toContain("Testing the manual path");
    // No-op when already off: no duplicate log entry
    expect(off(s, "auto_approve").controls!.log).toHaveLength(1);
    const back = setAutomation(s, "auto_approve", true, asAdmin());
    expect(back.controls!.log.map((c) => c.to)).toEqual(["off", "on"]);
  });

  it("Chief and Auditor cannot be switched off", () => {
    for (const id of REQUIRED_AGENTS) expect(() => setAgentEnabled(base(), id, id, false, asAdmin())).toThrow(/cannot be switched off/);
    expect(isAgentOn(base(), "chief")).toBe(true);
  });
});

describe("off routes the work to a person", () => {
  it("auto-approve off: a short leave that passes every rule waits for its approver instead", () => {
    const on = submitLeave(base(), { employeeId: "e04", leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-05" }, asEmployee(base(), "e04"));
    expect(req(on.state, on.requestId).outcome).toBe("auto_approved");
    const s = off(base(), "auto_approve");
    const { state, requestId } = submitLeave(s, { employeeId: "e04", leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-05" }, asEmployee(s, "e04"));
    const r = req(state, requestId);
    expect(r.status).toBe("pending_approval");
    expect(r.assignee?.id).toBe("e02");
    expect(r.exceptionRuleIds).toEqual(["control.switchedOff"]);
    expect(r.exceptionReasons[0]).toMatch(/Auto-approve is switched off \(owner: HR operations\)/);
  });

  it("auto-issued documents off: an eligible letter goes to HR to check instead of issuing", () => {
    const s = off(base(), "auto_issue_documents");
    const { state, requestId } = submitDocument(s, { employeeId: "e04", documentType: "salary_certificate", purpose: "Home loan" }, asEmployee(s, "e04"));
    expect(req(state, requestId).status).toBe("pending_approval");
    expect(state.documents.some((d) => d.requestId === requestId)).toBe(false);
  });

  it("provisional approval off: urgent leave waits in the approver's queue", () => {
    const s = off(base(), "provisional_approval");
    const { state, requestId } = submitLeave(s, { employeeId: "e04", leaveType: "annual", startDate: "2026-12-18", endDate: "2026-12-18", emergency: true }, asEmployee(s, "e04"));
    expect(req(state, requestId)).toMatchObject({ status: "pending_approval", priority: "urgent" });
    expect(req(state, requestId).outcome).not.toBe("provisional_approved");
  });

  it("self-healing reassign off: nothing is moved; a card asks a person to reassign it", () => {
    const today = dateOf(NOW);
    const d = addDays(today, 30);
    let s = createSeedState(NOW);
    s = submitLeave(s, { employeeId: "e14", leaveType: "annual", startDate: d, endDate: addDays(d, 6), reason: "Trip" }, asEmployee(s, "e14")).state;
    const id = s.requests.at(-1)!.id;
    s = off(s, "self_heal_reassign");
    const later = addMs(NOW, 100 * 3600_000);
    expect(diagnose(s, later).find((p) => p.requestId === id)?.kind).toBe("sla_2x");
    const r = heal(s, id, "sla_2x", later);
    expect(r.outcome).toBe("left_for_person");
    expect(req(r.state, id).assignee?.id).toBe("e13");
    expect(manualCards(r.state).map((c) => c.title)).toEqual([expect.stringContaining(`Reassign ${id}`)]);
    expect(r.state.notifications.some((n) => n.to === "admin" && n.requestId === id)).toBe(true);
  });

  it("shift offers off: offers are refused and each staffing gap becomes a card in the HR queue", () => {
    const s0 = createSeedState(NOW);
    const gaps = staffingGaps(s0).filter((g) => g.gap > 0).length;
    expect(gaps).toBeGreaterThan(0);
    const s = off(s0, "shift_offers");
    expect(manualCards(s)).toHaveLength(gaps);
    expect(manualCards(s)[0]!.data).toMatchObject({ queue: "hr", why: "Shift offers are switched off." });
    expect(() => makeOffer(s, { employeeId: "e17", warehouse: "Gurugram WH-1", date: "2026-12-26", shiftId: "morning" }, asAdmin())).toThrow(/switched off/);
    // A person handles a card
    const done = resolveManualCard(s, manualCards(s)[0]!.id, asHR());
    expect(manualCards(done)).toHaveLength(gaps - 1);
  });

  it("an agent switched off does nothing; its work becomes one card for a person", () => {
    const zoya = SAMPLE_JOINERS[0]!;
    const hired = (s: AppState) => raise(s, { type: "employee.hired", payload: { ...zoya, startDate: "2026-12-21" }, incidentId: "INC-HIRE-ZOYA", idempotencyKey: "hired:zoya" }, NOW);
    const on = hired(base());
    expect(on.agentos.artifacts.some((a) => a.agentId === "onboarding" && a.kind !== "manual")).toBe(true);

    const name = ROSTER.find((a) => a.id === "onboarding")!.name;
    const s = setAgentEnabled(base(), "onboarding", name, false, asAdmin(), "Vendor outage");
    expect(s.controls!.log.at(-1)).toMatchObject({ target: "agent:onboarding", to: "off" });
    const after = hired(s);
    expect(after.agentos.actions.some((a) => a.agentId === "onboarding")).toBe(false);
    expect(after.agentos.artifacts.filter((a) => a.agentId === "onboarding" && a.kind !== "manual")).toHaveLength(0);
    const cards = manualCards(after).filter((c) => c.agentId === "onboarding");
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ incidentId: "INC-HIRE-ZOYA", data: { queue: "hr" } });
  });
});

describe("README", () => {
  it("documents the control layers and every switch", async () => {
    const { readFileSync } = await import("node:fs");
    const md = readFileSync("README.md", "utf8");
    expect(md).toContain("## Control layers");
    for (const layer of ["Prompt (optional)", "Output contract", "Guards", "Control flow", "Action mediation", "Data constraints (production)", "Isolation and masking", "Policy as versioned data, plus off switches"]) expect(md).toContain(layer);
    for (const a of AUTOMATIONS) expect(md).toContain(`| ${a.label} | ${a.owner} |`);
  });
});
