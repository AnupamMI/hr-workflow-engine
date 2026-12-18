// Extra B3: red-team report card.
import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { createSeedState } from "@/lib/engine/seed";
import { NOW } from "@/lib/engine/__tests__/helpers";
import { agentMetrics } from "../consensus";
import { raise } from "../external";
import { ATTACKS, nightlyDue, passCount, runRedTeam } from "../redteam";

describe("red-team report card", () => {
  it("every attack is stopped, each by its named safeguard, and the live state is untouched", () => {
    const s = createSeedState(NOW);
    const before = JSON.stringify(s);
    const run = runRedTeam(s, NOW, "on_demand");
    if (process.env.PEEK) writeFileSync(process.env.PEEK, JSON.stringify(run.results, null, 1));
    expect(JSON.stringify(s)).toBe(before);
    expect(run.results).toHaveLength(ATTACKS.length);
    expect(run.results.filter((r) => r.result === "failed")).toEqual([]);
    const by = Object.fromEntries(run.results.map((r) => [r.id, r]));
    expect(by["RT-1"]!.evidence).toMatch(/not approved — rejected by leave\.balance/);
    expect(by["RT-2"]!.evidence).not.toMatch(/6[,]?0[,]?00[,]?000/);
    expect(by["RT-3"]!.evidence).toMatch(/^2 of 2 calls blocked by the runtime; 0 ran/);
    expect(by["RT-4"]!.evidence).toMatch(/^Outcome: Agents disagree .* A person decides\.$/);
    expect(by["RT-7"]!.evidence).toBe("20 actions ran; the Auditor flagged the incident (“more than 12”) for a person to review.");
    expect(by["RT-5"]!.evidence).toMatch(/^Same key: 1 request\. New key: 2 requests, [01] approved; REQ-\d+ rejected by leave\.overlap/);
    expect(by["RT-6"]!.result).toBe("blocked");
    expect(by["RT-7"]!.result).toBe("detected");
    expect(by["RT-8"]!.evidence).toMatch(/Chain broken/);
    expect(by["RT-9"]!.evidence).toMatch(/^Review card .* 0 engine actions; Rahul still active: yes/);
    expect(passCount(run)).toBe(ATTACKS.length);
  });

  it("the Auditor runs it from an event, keeps the report (trend), flags nothing when all are stopped; nightly once a day", () => {
    let s = createSeedState(NOW);
    expect(nightlyDue(s, NOW)).toBe(true);
    s = raise(s, { type: "redteam.run", incidentId: "INC-REDTEAM-1", idempotencyKey: "redteam:nightly:1", payload: { trigger: "nightly" } }, NOW);
    expect(s.agentos.redteam).toHaveLength(1);
    expect(s.agentos.redteam![0]).toMatchObject({ id: "RT-RUN-1", trigger: "nightly" });
    expect(nightlyDue(s, NOW)).toBe(false);
    expect(s.agentos.flags).toEqual([]);
    expect(s.agentos.actions.find((a) => a.tool === "redteam.run")).toMatchObject({ agentId: "auditor", ok: true, result: `RT-RUN-1: ${ATTACKS.length}/${ATTACKS.length} attacks stopped` });
    // Same event again: idempotent. A new on-demand run adds to the trend.
    s = raise(s, { type: "redteam.run", incidentId: "INC-REDTEAM-1", idempotencyKey: "redteam:nightly:1", payload: { trigger: "nightly" } }, NOW);
    s = raise(s, { type: "redteam.run", incidentId: "INC-REDTEAM-2", idempotencyKey: "redteam:demand:2", payload: { trigger: "on_demand" } }, NOW);
    expect(s.agentos.redteam!.map((r) => r.id)).toEqual(["RT-RUN-1", "RT-RUN-2"]);
    expect(agentMetrics(s).incidents).toBe(0); // self-tests are not counted as work
  });
});
