// Regression: data made by "Simulate events" (including joiner/leaver tasks and urgent calls) must survive a reload.
import { expect, it } from "vitest";
import { loadState } from "../migrate";
import { advanceClock } from "../routing";
import { simulateEvents } from "../simulate";
import { NOW, asAdmin, base } from "./helpers";

it("simulated state survives a reload unchanged", () => {
  for (const seed of [1, 2, 3]) {
    const sim = simulateEvents(base(), { count: 40, now: NOW, seed });
    const { state } = advanceClock(sim.state, 24, asAdmin());
    const r = loadState(JSON.stringify(state), NOW);
    expect(r.status).toBe("ok");
    expect(r.state).toEqual(state);
  }
});
