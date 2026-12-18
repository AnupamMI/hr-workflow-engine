// Phase 3: consensus votes, escalation (review card, SIMULATED email), provisional-only-where-allowed, metrics.
import { describe, expect, it } from "vitest";
import { submitLeave } from "@/lib/engine/engine";
import type { AppState } from "@/lib/engine/types";
import { asEmployee, base } from "@/lib/engine/__tests__/helpers";
import { RISK_RULES, VOTE_WEIGHTS, agentMetrics, assessRisk, tally } from "../consensus";
import { publishExternal, raise } from "../external";
import { ROSTER } from "../roster";
import { runAgents } from "../runtime";
import type { Agent, Ballot } from "../types";

const T = "2026-12-17T10:00:00.000Z";
const LATER = "2026-12-17T10:20:00.000Z"; // past the 15-minute vote deadline
let n = 0;
const ev = (type: string, payload: Record<string, unknown>, incidentId = `INC-${type}-${n}`) => ({ type, payload, incidentId, idempotencyKey: `${type}:${n++}` });
const ticket = (s: AppState, text: string, id = `T${n}`) => raise(s, ev("helpdesk.ticket", { ticketId: id, employeeId: "e04", text }, `INC-${id}`), T);
const cards = (s: AppState) => s.agentos.artifacts.filter((a) => a.kind === "escalation");
const vote = (risk: number | undefined, agentId = "x", weight = 1) => ({ agentId, risk, weight, reason: "r", ts: T });

describe("tally (deterministic)", () => {
  const b = (votes: ReturnType<typeof vote>[], provisional = false) => ({ votes, threshold: 0.7, provisional });
  it("no quorum → a person", () => {
    expect(tally(b([vote(0.9), vote(undefined)]), { quorum: 2 })).toMatchObject({ outcome: "human", reasonKind: "no_quorum" });
  });
  it("split vote → a person", () => {
    expect(tally(b([vote(0.9), vote(0.2)]), { quorum: 2 })).toMatchObject({ outcome: "human", reasonKind: "split" });
  });
  it("weighted score ≥ threshold → escalate; below → agents continue, keeping provisional approval", () => {
    expect(tally(b([vote(0.8, "helpdesk"), vote(0.7, "policy", VOTE_WEIGHTS.policy)]), { quorum: 2 })).toMatchObject({ outcome: "escalate", score: 0.74 });
    const low = tally(b([vote(0.5), vote(0.4, "policy", 1.5)], true), { quorum: 2 });
    expect(low).toMatchObject({ outcome: "autonomous", score: 0.44 });
    expect(low.why).toMatch(/provisional approval stays \(policy allows it\)/);
  });
  it("weights come from the system table, not the voter", () => {
    expect(VOTE_WEIGHTS).toMatchObject({ policy: 1.5, auditor: 1.5 });
    const ballot = { riskTags: ["red_zone"], incidentId: "X" } as unknown as Ballot;
    expect(assessRisk("policy", ballot, base().agentos)).toMatchObject({ risk: 1 });
    expect(assessRisk("helpdesk", ballot, base().agentos).risk).toBeUndefined(); // no rule → abstain
    expect(assessRisk("auditor", ballot, base().agentos).risk).toBeUndefined(); // no anomalies → abstain
    expect(Object.keys(RISK_RULES)).toContain("ops");
  });
});

describe("Chief calls a vote and escalates", () => {
  it("angry repeat ticket: vote of helpdesk, policy, pulse, auditor → escalate with a full review card", () => {
    const s = ticket(base(), "Third time asking!!! My payslip is wrong and nobody replies. Ridiculous.", "T-ANGRY");
    const b = s.agentos.ballots.find((x) => x.incidentId === "INC-T-ANGRY")!;
    expect(b.voters.sort()).toEqual(["auditor", "helpdesk", "policy", "pulse"]);
    expect(b.status).toBe("closed");
    expect(b.outcome).toBe("escalate");
    expect(b.votes.find((v) => v.agentId === "auditor")).toMatchObject({ abstained: "chose" });
    const card = cards(s).find((c) => c.incidentId === "INC-T-ANGRY")!;
    expect(card.status).toBe("human_review");
    expect(card.ts).toBe(T);
    expect(card.data).toMatchObject({ reasonKind: "threshold", recommendedAction: expect.stringMatching(/calls the employee today/), score: b.score, threshold: 0.7 });
    expect((card.data.votes as unknown[]).length).toBe(4);
    expect((card.data.evidence as unknown[]).length).toBeGreaterThan(0);
    expect(s.integrations.some((i) => i.system === "email" && i.simulated && /Escalation:/.test(i.detail))).toBe(true);
    expect(s.notifications.some((x) => x.to === "admin" && /Needs a person/.test(x.title))).toBe(true);
    const log = s.audit.find((a) => a.action === "Handed to a person")!;
    expect(log.detail).not.toMatch(/payslip|Ridiculous/); // metadata only
  });
  it("milder ticket stays with the agents; the Admin threshold changes that", () => {
    const text = "This is unacceptable, my laptop VPN is broken";
    const s = ticket(base(), text, "T-MILD");
    const b = s.agentos.ballots.find((x) => x.incidentId === "INC-T-MILD")!;
    expect(b.outcome).toBe("autonomous");
    expect(cards(s).some((c) => c.incidentId === "INC-T-MILD")).toBe(false);
    expect(s.audit.some((a) => a.action === "Agents resolved by vote" && a.detail.includes(b.id))).toBe(true);
    const strict = base();
    strict.agentos.settings.escalateThreshold = 0.5;
    const s2 = ticket(strict, text, "T-MILD2");
    expect(s2.agentos.ballots[0]).toMatchObject({ threshold: 0.5, outcome: "escalate" });
  });
  it("an agent's own log lines never come back as engine events (no self-triggered loops)", () => {
    const s = ticket(base(), "Third time asking!!! payslip wrong, nobody replies", "T-SELF");
    expect(s.agentos.events.filter((e) => e.type === "sla.escalated")).toEqual([]);
    expect(s.agentos.ballots).toHaveLength(1);
  });
  it("red zones skip the vote: always a person", () => {
    const s = raise(base(), ev("policy.question", { question: "Can my manager terminate me?" }, "INC-RZ"), T);
    expect(s.agentos.ballots).toEqual([]);
    expect(cards(s)[0]!.data).toMatchObject({ reasonKind: "red_zone", why: "Red zone: always a person (no vote)." });
  });
  it("a voter that never answers abstains at the deadline; too few votes → a person", () => {
    const ghost: Agent = { id: "ghost", name: "Ghost", avatar: "?", color: "#000", role: "test", subscribes: ["test.ghost"], allowedTools: ["log"], handle: () => ({ messages: [{ to: "chief", type: "inform", subject: "odd", evidence: [], confidence: 0.5, riskTags: ["mystery"] }] }) };
    const agents = [...ROSTER, ghost];
    let s = runAgents(publishExternal(base(), ev("test.ghost", {}, "INC-G"), T), agents, T);
    const open = s.agentos.ballots[0]!;
    expect(open).toMatchObject({ status: "open", voters: ["ghost", "policy", "auditor"] });
    s = runAgents(s, agents, LATER);
    const b = s.agentos.ballots[0]!;
    expect(b.votes.find((v) => v.agentId === "ghost")).toMatchObject({ abstained: "timeout" });
    expect(b).toMatchObject({ status: "closed", outcome: "human", reasonKind: "no_quorum" });
    expect(cards(s)[0]!.data.reasonKind).toBe("no_quorum");
  });
  it("one vote per agent per ballot, only for listed voters (rails apply to voting)", () => {
    const s = ticket(base(), "Third time asking, salary not credited", "T-RAIL");
    const b = s.agentos.ballots[0]!;
    expect(new Set(b.votes.map((v) => v.agentId)).size).toBe(b.votes.length);
    expect(b.votes.every((v) => b.voters.includes(v.agentId))).toBe(true);
    expect(s.agentos.flags).toEqual([]);
  });
});

describe("provisional only where policy allows", () => {
  it("emergency leave during a sale surge: Policy reports it, agents vote, provisional approval stays", () => {
    let s = raise(base(), ev("ops.forecast", {}, "INC-OPS"), T);
    s = submitLeave(s, { employeeId: "e04", leaveType: "annual", startDate: "2026-12-18", endDate: "2026-12-18", emergency: true }, asEmployee(s, "e04")).state;
    const req = s.requests.at(-1)!;
    expect(req.provisional?.status).toBe("pending");
    s = runAgents(s, ROSTER, T);
    const b = s.agentos.ballots.find((x) => x.incidentId === `INC-${req.id}`)!;
    expect(b.riskTags).toEqual(["emergency_leave", "sale_surge"]);
    expect(b.voters).toEqual(expect.arrayContaining(["policy", "workflow", "ops", "auditor"]));
    expect(b).toMatchObject({ provisional: true, outcome: "autonomous" });
    expect(b.why).toMatch(/provisional approval stays/);
    expect(s.requests.find((r) => r.id === req.id)!.status).toBe("approved"); // agents never overrode the engine
  });
  it("no provisional approval → no emergency vote", () => {
    const s = runAgents(submitLeave(base(), { employeeId: "e04", leaveType: "annual", startDate: "2027-02-01", endDate: "2027-02-09", reason: "Trip" }, asEmployee(base(), "e04")).state, ROSTER, T);
    expect(s.agentos.ballots).toEqual([]);
  });
});

describe("metrics", () => {
  it("autonomous resolution rate, escalations by reason, time-to-human, votes per incident — all counted", () => {
    let s = ticket(base(), "Third time asking!!! payslip wrong, nobody replies", "M1"); // escalates
    s = ticket(s, "This is unacceptable, my laptop VPN is broken", "M2"); // agents resolve
    s = raise(s, ev("policy.question", { question: "Will they fire me?" }, "M3"), T); // red zone
    const m = agentMetrics(s);
    expect(m.incidents).toBe(3);
    expect(m.autonomous).toBe(1);
    expect(m.autonomousRate).toBeCloseTo(1 / 3);
    expect(m.escalationsByReason.map((r) => [r.reason, r.count]).sort()).toEqual([["red_zone", 1], ["threshold", 1]]);
    expect(m.timeToHumanMinutes).toMatchObject({ count: 2, median: 0 });
    expect(m.ballots).toBe(2);
    expect(m.votesPerIncident).toBeGreaterThanOrEqual(3);
    expect(agentMetrics(base())).toMatchObject({ incidents: 0, autonomousRate: 0, ballots: 0 });
  });
});

describe("Admin vote settings", () => {
  it("Admin only, within limits, logged old → new, used by the next vote", async () => {
    const { updateAgentSettings } = await import("../settings");
    const { asAdmin, asHR } = await import("@/lib/engine/__tests__/helpers");
    const s0 = base();
    expect(() => updateAgentSettings(s0, { escalateThreshold: 0.5 }, asHR())).toThrow(/Only Admin/);
    expect(() => updateAgentSettings(s0, { escalateThreshold: 1.5 }, asAdmin())).toThrow(/between/);
    expect(() => updateAgentSettings(s0, { quorum: 1.5 }, asAdmin())).toThrow(/whole number/);
    const s = updateAgentSettings(s0, { escalateThreshold: 0.5, quorum: 3 }, asAdmin());
    expect(s0.agentos.settings.escalateThreshold).toBe(0.7); // previous state untouched
    expect(s.audit.at(-1)).toMatchObject({ action: "Agent vote settings changed", detail: expect.stringContaining("escalateThreshold 0.7 → 0.5; quorum 2 → 3") });
    expect(ticket(s, "This is unacceptable, my laptop VPN is broken", "T-SET").agentos.ballots[0]).toMatchObject({ threshold: 0.5 });
  });
});

describe("saved data from before Phase 3", () => {
  it("loads with empty ballots and default vote settings (no reset)", async () => {
    const { loadState } = await import("@/lib/engine/migrate");
    const old = structuredClone(base()) as unknown as { agentos: Record<string, unknown> };
    delete old.agentos.ballots;
    delete old.agentos.settings;
    const r = loadState(JSON.stringify(old), T);
    expect(r.status).toBe("ok");
    expect(r.state.agentos).toMatchObject({ ballots: [], settings: { escalateThreshold: 0.7, quorum: 2, voteTimeoutMinutes: 15 } });
  });
});
