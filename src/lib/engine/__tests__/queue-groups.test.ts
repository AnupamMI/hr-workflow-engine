// Queues are grouped Overdue / Due today / Later by the current step's due date; urgent first in each group.
import { describe, expect, it } from "vitest";
import { addMs } from "../dates";
import { submitLeave } from "../engine";
import { awaitingPerson } from "../routing";
import { groupQueue } from "../steps";
import type { AppState } from "../types";
import { NOW, asEmployee, base } from "./helpers";

const HOUR = 3_600_000;

/** A 7-working-day annual leave (too long for auto-approval), submitted `hoursAgo` before NOW. */
function longLeave(state: AppState, employeeId: string, hoursAgo: number, emergency = false) {
  const at = addMs(NOW, -hoursAgo * HOUR);
  const r = submitLeave(state, { employeeId, leaveType: "annual", startDate: "2027-02-01", endDate: "2027-02-09", reason: "Trip", emergency }, asEmployee(state, employeeId, at));
  return r;
}

describe("groupQueue", () => {
  it("splits by due date and keeps urgent on top within a group", () => {
    let s = base();
    const ids: Record<string, string> = {};
    for (const [name, emp, hoursAgo, urgent] of [
      ["overdue", "e04", 30, false], // due 24 h after submit → 6 h ago
      ["later", "e08", 0, false], // due tomorrow
      ["todayNormal", "e06", 20, false], // due in 4 h, same IST day (NOW is 15:30 IST)
      ["laterUrgent", "e07", 0, true], // urgent: approved provisionally; HR's review is due tomorrow
    ] as const) {
      const r = longLeave(s, emp, hoursAgo, urgent);
      s = r.state;
      ids[name] = r.requestId;
    }
    const waiting = s.requests.filter(awaitingPerson);
    expect(waiting).toHaveLength(4);

    const groups = groupQueue(s, waiting, NOW);
    expect(groups.map((g) => g.label)).toEqual(["Overdue", "Due today", "Later"]);
    expect(groups[0]!.requests.map((r) => r.id)).toEqual([ids.overdue]);
    expect(groups[1]!.requests.map((r) => r.id)).toEqual([ids.todayNormal]);
    // Both due at the same time tomorrow: the urgent one comes first.
    expect(groups[2]!.requests.map((r) => r.id)).toEqual([ids.laterUrgent, ids.later]);
  });

  it("puts a step that is overdue but has no due date left under Overdue, not Later", () => {
    const r = longLeave(base(), "e04", 30);
    const s = structuredClone(r.state);
    const q = s.requests.find((x) => x.id === r.requestId)!;
    // After escalation the step can lose its due date while still being reported overdue.
    q.slaDueAt = undefined;
    q.slaBreachedAt = addMs(NOW, -2 * HOUR);
    const groups = groupQueue(s, [q], NOW);
    expect(groups.map((g) => g.key)).toEqual(["overdue"]);
  });

  it("leaves out empty groups", () => {
    expect(groupQueue(base(), [], NOW)).toEqual([]);
  });
});
