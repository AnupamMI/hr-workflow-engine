// Extra A1: Manager Monday brief — fixed rules, evidence on every topic, team-level pulse, one-click 1:1 topics.
import { describe, expect, it } from "vitest";
import { runScenario } from "@/lib/agents/scenarios";
import { NOW } from "@/lib/engine/__tests__/helpers";
import { createSeedState } from "@/lib/engine/seed";
import type { EngineContext } from "@/lib/engine/types";
import { addOneOnOneTopic, briefWeek, mondayBrief } from "../monday";

const asManager = (id: string, name = "Manager"): EngineContext => ({ now: NOW, actor: { type: "manager", id, name } });
const s0 = () => createSeedState(NOW);

describe("Monday brief", () => {
  it("week: weekdays map to their Monday, weekends to the next", () => {
    expect(briefWeek("2026-12-16")).toBe("2026-12-14"); // Wednesday
    expect(briefWeek("2026-12-19")).toBe("2026-12-21"); // Saturday
    expect(briefWeek("2026-12-20")).toBe("2026-12-21"); // Sunday
  });

  it("Scenario 7: Kavya's leave shows as off (pending) and waiting for Priya; Priya is notified; the board gets counts only", () => {
    const s = runScenario(s0(), 7, NOW);
    const b = mondayBrief(s, "e02", NOW);
    expect(b.off).toEqual([expect.objectContaining({ employeeId: "e04", status: "pending" })]);
    expect(b.approvals).toEqual([expect.objectContaining({ employeeId: "e04", what: "annual leave", overdue: false })]);
    expect(s.notifications.some((n) => n.to === "e02" && /Your Monday brief/.test(n.title))).toBe(true);
    const art = s.agentos.artifacts.find((a) => a.kind === "brief")!;
    expect(art.title).toMatch(/Monday briefs, week of 2026-12-14: \d+ of \d+ managers/);
    expect(JSON.stringify(art.data)).not.toMatch(/topic\W*:|Start times|Time off|Kavya/);
    // Managers with nothing to act on get no message
    expect(s.notifications.some((n) => n.to === "e01" && /Monday brief/.test(n.title))).toBe(false);
  });

  it("1:1 topics come from visible rules with evidence", () => {
    const b = mondayBrief(s0(), "e06", NOW);
    const late = b.topics.find((t) => t.rule === "late")!;
    expect(late.employeeId).toBe("e09");
    expect(late.evidence[0]!.label).toBe("Late 3 times in 10 working days");
    expect(late.evidence[0]!.value.split(", ")).toHaveLength(3);
    const d = mondayBrief(s0(), "e16", NOW).topics.find((t) => t.rule === "missing")!;
    expect(d).toMatchObject({ employeeId: "e17" });
  });

  it("pulse is team-level and hidden below the minimum sample", () => {
    const big = mondayBrief(s0(), "e02", NOW).pulse;
    expect(big.responses).toBeGreaterThanOrEqual(big.minSample);
    expect(big.themes.length).toBeGreaterThan(0);
    const small = mondayBrief(s0(), "e16", NOW).pulse;
    expect(small.responses).toBeLessThan(small.minSample);
    expect(small.themes).toEqual([]);
  });

  it("adding a 1:1 topic: own team only, due by Friday, audit keeps the rule not the text, no duplicates", () => {
    const s = s0();
    const topic = mondayBrief(s, "e06", NOW).topics.find((t) => t.rule === "late")!;
    expect(() => addOneOnOneTopic(s, topic, asManager("e02"))).toThrow(/own team/);
    const s2 = addOneOnOneTopic(s, topic, asManager("e06", "Neha Gupta"));
    const t = s2.tasks.at(-1)!;
    expect(t).toMatchObject({ assignee: "e06", dueDate: "2026-12-18", status: "open" });
    expect(t.title).toMatch(/^1:1 with .+: Start times/);
    expect(s2.audit.at(-1)!.detail).toBe("e09: rule late");
    expect(() => addOneOnOneTopic(s2, topic, asManager("e06", "Neha Gupta"))).toThrow(/Already/);
  });
});
