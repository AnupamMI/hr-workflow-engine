// Phase 4: scenarios show both paths (agents settle it / the vote crosses the threshold) and the call lifecycle.
import { describe, expect, it } from "vitest";
import type { AppState } from "@/lib/engine/types";
import { base } from "@/lib/engine/__tests__/helpers";
import { raise } from "../external";
import { SCENARIOS, runScenario } from "../scenarios";
import type { Ballot } from "../types";

const T = "2026-12-17T10:00:00.000Z";
const cards = (s: AppState) => s.agentos.artifacts.filter((a) => a.kind === "escalation");
const byTag = (s: AppState, tag: string) => s.agentos.ballots.find((b) => b.riskTags.includes(tag))!;
let n = 0;
const human = (s: AppState, type: string, payload: Record<string, unknown>, at = T, who = { id: "e29", name: "Varun Thakur" }) =>
  raise(s, { type, payload, incidentId: "INC-CALL", idempotencyKey: `h:${n++}`, actor: { type: "human", ...who } }, at);

describe("Scenario 1 — emergency leave during a sale surge", () => {
  const s = runScenario(base(), 1, T);
  it("fully staffed shift: agents settle it below the threshold, provisional approval kept", () => {
    const b = byTag(s, "shift_covered");
    expect(b).toMatchObject({ outcome: "autonomous", provisional: true, threshold: 0.7 });
    expect(b.score).toBeLessThan(0.7);
    expect(b.why).toMatch(/provisional approval stays/);
  });
  it("short shift: the weighted vote crosses 0.7 → review card + ringing call to the HR partner", () => {
    const b = byTag(s, "below_min_staffing");
    expect(b.outcome).toBe("escalate");
    expect(b.score).toBeGreaterThanOrEqual(0.7);
    expect(b.votes.filter((v) => typeof v.risk === "number").map((v) => v.agentId).sort()).toEqual(["ops", "policy", "workflow"]);
    const card = cards(s).find((c) => c.data.ballotId === b.id)!;
    expect(card.status).toBe("human_review");
    expect(card.data).toMatchObject({ provisional: true, reasonKind: "threshold", recommendedAction: expect.stringMatching(/arranges cover/), call: { status: "ringing", to: "e29", attempts: 1 } });
    expect(String((card.data.call as { script: string }).script)).toMatch(/^AgentOS escalation\./);
    expect((card.data.evidence as Array<{ label: string }>).some((e) => /Shift: Gurugram WH-1 morning/.test(e.label))).toBe(true);
  });
  it("agents never override the engine: both leaves stay approved provisionally", () => {
    expect(s.requests.filter((r) => ["e18", "e20"].includes(r.employeeId)).map((r) => r.outcome)).toEqual(["provisional_approved", "provisional_approved"]);
  });
});

describe("Scenario 3 — angry repeat ticket", () => {
  const s = runScenario(base(), 3, T);
  it("annoyed first ticket: below threshold, agents handle it; third-time complaint crosses it", () => {
    const [mild, angry] = s.agentos.ballots as [Ballot, Ballot];
    expect(mild).toMatchObject({ outcome: "autonomous" });
    expect(mild.score).toBeLessThan(0.7);
    expect(angry).toMatchObject({ outcome: "escalate" });
    expect(angry.riskTags).toContain("repeat_contact");
    expect(angry.score).toBeGreaterThanOrEqual(0.7);
    expect(cards(s)).toHaveLength(1);
    expect(cards(s)[0]!.data.call).toMatchObject({ status: "ringing", to: "e27" }); // Kavya is at Snapdeal → Deepak
  });
});

describe("every scenario", () => {
  it("runs end-to-end, twice, with no anomaly flags", () => {
    for (const sc of SCENARIOS) {
      let s = runScenario(base(), sc.id, T);
      s = runScenario(s, sc.id, T, "r2");
      expect([sc.id, s.agentos.flags]).toEqual([sc.id, []]);
      expect(s.agentos.events.some((e) => e.actor.id === `scenario-${sc.id}`)).toBe(true);
    }
  });
  it("scenarios 1 and 3 each show both paths", () => {
    for (const id of [1, 3]) {
      const outcomes = runScenario(base(), id, T).agentos.ballots.map((b) => b.outcome);
      expect(outcomes).toContain("autonomous");
      expect(outcomes).toContain("escalate");
    }
  });
});

describe("escalation call", () => {
  const ringing = () => {
    const s = runScenario(base(), 3, T);
    return { s, id: cards(s)[0]!.id };
  };
  const call = (s: AppState, id: string) => s.agentos.artifacts.find((a) => a.id === id)!.data.call as Record<string, unknown>;
  it("Acknowledge is logged with who and when", () => {
    const { s, id } = ringing();
    const s2 = human(s, "call.acknowledged", { cardId: id, role: "hr" });
    expect(call(s2, id)).toMatchObject({ status: "acknowledged", ackBy: "Varun Thakur", ackAt: T });
    expect(s2.audit.at(-1)).toMatchObject({ action: "Escalation call acknowledged", detail: `${id} by Varun Thakur (hr).` });
  });
  it("Later snoozes for the urgent SLA, then re-rings to Admin", () => {
    const { s, id } = ringing();
    let s2 = human(s, "call.later", { cardId: id, role: "hr" });
    expect(call(s2, id)).toMatchObject({ status: "snoozed", snoozedUntil: "2026-12-17T14:00:00.000Z" });
    s2 = raise(s2, { type: "noop", payload: {}, incidentId: "INC-X", idempotencyKey: "tick1" }, "2026-12-17T13:00:00.000Z");
    expect(call(s2, id).status).toBe("snoozed");
    s2 = raise(s2, { type: "noop", payload: {}, incidentId: "INC-X", idempotencyKey: "tick2" }, "2026-12-17T14:05:00.000Z");
    expect(call(s2, id)).toMatchObject({ status: "ringing", to: "admin", attempts: 2 });
    expect(s2.notifications.some((x) => x.to === "admin" && /^Re-escalated/.test(x.title))).toBe(true);
  });
  it("only HR or Admin can answer; handling closes the card", () => {
    const { s, id } = ringing();
    const refused = human(s, "call.acknowledged", { cardId: id, role: "employee" }, T, { id: "e04", name: "Kavya" });
    expect(call(refused, id).status).toBe("ringing");
    expect(refused.audit.at(-1)!.action).toBe("Escalation action refused");
    const done = human(s, "escalation.resolved", { cardId: id, role: "admin" }, T, { id: "admin", name: "Admin" });
    expect(done.agentos.artifacts.find((a) => a.id === id)).toMatchObject({ status: "approved", data: { handledBy: "Admin", call: { status: "acknowledged" } } });
  });
});
