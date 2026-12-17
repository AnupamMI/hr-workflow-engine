// Emergency calls: urgent flag → 4 h SLA, auto-call escalation order, masked numbers everywhere in the logs.
import { describe, expect, it } from "vitest";
import { addMs } from "../dates";
import { HR_EMERGENCY_LINE, callTarget, detectEmergency, logCall, maskPhone, phoneFor } from "../calls";
import { sendChatMessage, startConversation } from "../bot";
import { submitLeave, updateRuleConfig } from "../engine";
import { advanceClock, queueFor, setHRAvailability } from "../routing";
import type { AppState } from "../types";
import { NOW, asAdmin, asEmployee, asHR, base, req } from "./helpers";

const H = 3_600_000;
/** Kavya (e04) has a family emergency tomorrow; provisional approval off, so it waits for her manager. */
function urgentPending(s: AppState = updateRuleConfig(base(), { provisional: { enabled: false } }, asAdmin())) {
  return submitLeave(s, { employeeId: "e04", leaveType: "annual", startDate: "2026-12-18", endDate: "2026-12-18", emergency: true, emergencyKind: "family" }, asEmployee(s, "e04"));
}

describe("synthetic, masked phone numbers", () => {
  it("masks all but the last 4 digits", () => {
    expect(phoneFor("e12")).toBe("+91-90000-00012");
    expect(maskPhone(phoneFor("e12"))).toBe("+91-9XXXX-X0012");
    expect(maskPhone(HR_EMERGENCY_LINE)).toBe("+91-9XXXX-X9999");
  });
});

describe("urgent requests", () => {
  it("the urgent flag sets a 4 h SLA and keeps the emergency kind", () => {
    const { state, requestId } = urgentPending();
    const r = req(state, requestId);
    expect(r).toMatchObject({ priority: "urgent", status: "pending_approval", payload: { emergency: true, emergencyKind: "family" } });
    expect(r.slaDueAt).toBe(addMs(r.timeline[1].at, 4 * H));
  });

  it("is approved provisionally when the rules allow, so the employee is not blocked", () => {
    const { state, requestId } = submitLeave(base(), { employeeId: "e04", leaveType: "annual", startDate: "2026-12-18", endDate: "2026-12-18", emergency: true }, asEmployee(base(), "e04"));
    expect(req(state, requestId)).toMatchObject({ status: "approved", outcome: "provisional_approved", priority: "urgent" });
  });

  it("jumps to the top of the approver's queue", () => {
    let s = submitLeave(base(), { employeeId: "e04", leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-08" }, asEmployee(base(), "e04")).state;
    s = updateRuleConfig(s, { provisional: { enabled: false } }, asAdmin());
    const urgent = urgentPending(s);
    expect(queueFor(urgent.state, "e02")[0]!.id).toBe(urgent.requestId);
  });
});

describe("who to call", () => {
  it("the manager, or HR when the manager is away", () => {
    expect(callTarget(base(), "e04", NOW)).toMatchObject({ id: "e02", role: "Manager", phoneMasked: "+91-9XXXX-X0002" });
    const s = base();
    s.hrAvailability.e02 = { onLeave: true, backupId: null };
    expect(callTarget(s, "e04", NOW)).toMatchObject({ id: "e27", role: "HR partner" });
    const both = setHRAvailability(s, { hrId: "e27", onLeave: true, backupId: "e29" }, asHR()).state;
    expect(callTarget(both, "e04", NOW)).toMatchObject({ id: "e29" });
  });
});

describe("auto-call escalation (simulated voice connector)", () => {
  it("not before 30 minutes", () => {
    const { state } = urgentPending();
    expect(advanceClock(state, 0.25, asAdmin()).calls).toBe(0);
  });

  it("calls the owner, then the next person in the chain when the owner doesn't answer — once per step", () => {
    const { state: s0, requestId } = urgentPending();
    const { state, calls } = advanceClock(s0, 1, asAdmin());
    expect(calls).toBe(2);
    const r = req(state, requestId);
    expect(r.calls!.map((c) => [c.to.id, c.outcome, c.auto])).toEqual([
      ["e02", "no_answer", true],
      ["e01", "connected", true],
    ]);
    expect(r.calls![0]!.at).toBe(addMs(r.timeline[1].at, 30 * 60_000));
    expect(state.notifications.some((n) => n.to === "e02" && n.title.startsWith("Missed call"))).toBe(true);
    expect(state.notifications.some((n) => n.to === "e01" && n.title.startsWith("Urgent call"))).toBe(true);
    expect(advanceClock(state, 1, asAdmin(addMs(NOW, H))).calls).toBe(0);
  });

  it("normal-priority steps are never auto-called", () => {
    const { state } = submitLeave(base(), { employeeId: "e04", leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-08" }, asEmployee(base(), "e04"));
    expect(advanceClock(state, 12, asAdmin()).calls).toBe(0);
  });
});

describe("logging never holds a full number", () => {
  it("auto-calls and manual calls go to the activity log and integrations log, masked", () => {
    const { state: s0, requestId } = urgentPending();
    let s = advanceClock(s0, 1, asAdmin()).state;
    s = logCall(s, { requestId, employeeId: "e04", toId: "e04", toName: "Kavya Iyer", toRole: "Employee", phone: phoneFor("e04") }, { now: addMs(NOW, 2 * H), actor: { type: "manager", id: "e02", name: "Priya Sharma" } });
    const audit = s.audit.filter((a) => a.system === "voice");
    const ints = s.integrations.filter((i) => i.system === "voice");
    expect(audit).toHaveLength(3);
    expect(ints.map((i) => i.operation)).toEqual(["autoCall", "autoCall", "clickToCall"]);
    expect(audit[2]!.detail).toBe("Priya Sharma → Kavya Iyer (Employee) on +91-9XXXX-X0004: call opened on the caller's phone (simulated).");
    const everything = JSON.stringify(s);
    for (const id of ["e01", "e02", "e04"]) expect(everything).not.toContain(phoneFor(id));
    expect(everything).not.toContain("90000-0000");
  });
});

describe("help bot emergencies (English + Hinglish)", () => {
  it("recognises emergency words", () => {
    for (const t of ["emergency hai", "hospital mein hoon", "accident ho gaya", "It's urgent", "papa ICU me hain"]) expect(detectEmergency(t)).toBeDefined();
    expect(detectEmergency("hospital mein hoon")).toBe("medical");
    expect(detectEmergency("accident ho gaya")).toBe("accident");
    expect(detectEmergency("how many leaves do I have")).toBeUndefined();
  });

  it("creates the urgent request straight away and shows the Call now card", () => {
    const s0 = base();
    const started = startConversation(s0, "e04", asEmployee(s0, "e04"));
    const s = sendChatMessage(started.state, { conversationId: started.conversationId, text: "hospital mein hoon, emergency hai" }, asEmployee(s0, "e04"));
    const conv = s.conversations.find((c) => c.id === started.conversationId)!;
    const card = conv.messages.at(-1)!.card!;
    expect(card).toMatchObject({ kind: "emergency_call", toName: "Priya Sharma", phoneMasked: "+91-9XXXX-X0002" });
    const r = req(s, (card as { requestId: string }).requestId);
    expect(r).toMatchObject({ priority: "urgent", payload: { leaveType: "sick", emergency: true, emergencyKind: "medical" } });
  });
});
