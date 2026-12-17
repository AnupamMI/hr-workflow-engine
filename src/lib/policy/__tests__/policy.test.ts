// Phase 6: policy as software — versions, golden scenarios, simulator, rollback, exception ledger.
import { describe, expect, it } from "vitest";
import { addDays, addWorkingDays, dateOf } from "@/lib/engine/dates";
import { submitLeave, updateRuleConfig } from "@/lib/engine/engine";
import { NOW, asAdmin, asEmployee, asHR, base, req } from "@/lib/engine/__tests__/helpers";
import { createSeedState } from "@/lib/engine/seed";
import { loadState } from "@/lib/engine/migrate";
import type { AppState } from "@/lib/engine/types";
import {
  GOLDEN,
  activeVersion,
  diffRules,
  grantException,
  policySuggestions,
  publishPolicy,
  revokeException,
  rollbackPolicy,
  rulesOf,
  runGolden,
  setPath,
  simulatePolicy,
} from "..";

const today = dateOf(NOW);
const rules = (s: AppState) => rulesOf(s.config);
const failing = (r: ReturnType<typeof rules>) => runGolden(r).filter((g) => !g.ok).map((g) => g.id);

describe("golden scenarios", () => {
  it("are ten, and the shipped rules pass all of them", () => {
    expect(GOLDEN).toHaveLength(10);
    expect(failing(rules(base()))).toEqual([]);
  });

  it("catch drafts that break a promise", () => {
    const r = rules(base());
    expect(failing(setPath(r, "leave.autoApproveMaxDays", 10))).toEqual(["G5"]); // two weeks would go through unseen
    expect(failing(setPath(r, "leave.teamClashLimit", 4))).toEqual(["G7"]);
    expect(failing(setPath(r, "leave.minNoticeDays", 30))).toEqual(["G1"]);
    expect(failing(setPath(r, "sla.urgentHours", 30))).toEqual(["G10"]);
    expect(failing(setPath(r, "leave.autoApproveMaxDays", 9))).toEqual([]);
  });
});

describe("versions", () => {
  it("start at v1, and every decision records the version it was made under", () => {
    const s = base();
    expect(s.policyBook.active).toBe("v1");
    expect(s.agentos.policyVersion).toBe("v1");
    const d = addWorkingDays(addDays(today, 14), 1, s.holidays);
    const r = submitLeave(s, { employeeId: "e09", leaveType: "casual", startDate: d, endDate: d, reason: "x" }, asEmployee(s, "e09"));
    expect(req(r.state, r.requestId).ruleCheck?.policyVersion).toBe("v1");
  });

  it("publish: Admin only, needs a note and a change, blocked by a failing golden scenario", () => {
    const s = base();
    const draft = setPath(rules(s), "leave.autoApproveMaxDays", 5);
    expect(() => publishPolicy(s, draft, "Longer auto-approve", asHR())).toThrow(/Only Admin/);
    expect(() => publishPolicy(s, draft, "", asAdmin())).toThrow(/Say why/);
    expect(() => publishPolicy(s, rules(s), "No change", asAdmin())).toThrow(/Nothing changed/);
    expect(() => publishPolicy(s, setPath(rules(s), "leave.autoApproveMaxDays", 12), "Two weeks", asAdmin())).toThrow(/Blocked: golden scenario G5 fails/);
    expect(s.policyBook.versions).toHaveLength(1);
  });

  it("publish makes a new version with its diff; new decisions use it, old ones keep theirs", () => {
    let s = base();
    const d = addWorkingDays(addDays(today, 14), 1, s.holidays);
    const before = submitLeave(s, { employeeId: "e09", leaveType: "casual", startDate: d, endDate: d, reason: "x" }, asEmployee(s, "e09"));
    s = publishPolicy(before.state, setPath(rules(s), "leave.minNoticeDays", 5), "Shorter notice for the sale", asAdmin());
    const v2 = activeVersion(s);
    expect(v2).toMatchObject({ id: "v2", by: "Admin", note: "Shorter notice for the sale", golden: { passed: 10, total: 10, failed: [] } });
    expect(diffRules(s.policyBook.versions[0]!.rules, v2.rules)).toEqual([{ path: "leave.minNoticeDays", label: "Minimum notice", from: 7, to: 5 }]);
    expect(s.config.leave.minNoticeDays).toBe(5);
    expect(s.agentos.policyVersion).toBe("v2");
    expect(s.audit.at(-1)).toMatchObject({ action: "Policy version published", detail: "v2: leave.minNoticeDays 7 → 5 · golden 10/10" });
    const after = submitLeave(s, { employeeId: "e10", leaveType: "casual", startDate: d, endDate: d, reason: "x" }, asEmployee(s, "e10"));
    expect(req(after.state, after.requestId).ruleCheck?.policyVersion).toBe("v2");
    expect(req(after.state, before.requestId).ruleCheck?.policyVersion).toBe("v1");
  });

  it("one-click rollback restores an earlier version as a new one (history is kept)", () => {
    let s = publishPolicy(base(), setPath(rules(base()), "documents.autoIssue", false), "HR reviews every letter", asAdmin());
    s = rollbackPolicy(s, "v1", asAdmin());
    expect(s.policyBook.versions.map((v) => v.id)).toEqual(["v1", "v2", "v3"]);
    expect(activeVersion(s)).toMatchObject({ id: "v3", rollbackOf: "v1" });
    expect(s.config.documents.autoIssue).toBe(true);
    expect(s.audit.at(-1)).toMatchObject({ action: "Policy rolled back", detail: "v3 (restores v1): documents.autoIssue off → on · golden 10/10" });
    expect(() => rollbackPolicy(s, "v1", asAdmin())).toThrow(/already match/);
    expect(() => rollbackPolicy(s, "v2", asHR())).toThrow(/Only Admin/);
  });

  it("engine-level setting changes are versioned too", () => {
    const s = updateRuleConfig(base(), { sla: { normalHours: 12 } }, asAdmin());
    expect(activeVersion(s)).toMatchObject({ id: "v2", note: "Settings change" });
    expect(activeVersion(s).golden).toBeUndefined(); // not checked: shown as such in the UI
  });

  it("older saved data gets a v1 from its current rules", () => {
    const s = createSeedState(NOW) as Partial<AppState>;
    delete s.policyBook;
    const r = loadState(JSON.stringify(s), NOW);
    expect(r.status).toBe("ok");
    expect(r.state.policyBook.versions[0]).toMatchObject({ id: "v1", rules: rulesOf(r.state.config) });
  });
});

describe("simulator", () => {
  it("replays the last N requests under a draft: same rules = no change", () => {
    const s = createSeedState(NOW);
    const sim = simulatePolicy(s, rules(s), 50);
    expect(sim.sample).toBeGreaterThan(0);
    expect(sim.changes).toEqual([]);
    expect(sim.after).toEqual(sim.before);
  });

  it("shows before/after and which requests change, with the rule that caused it", () => {
    const s = createSeedState(NOW);
    const sim = simulatePolicy(s, setPath(rules(s), "leave.autoApproveMaxDays", 9), 50);
    expect(sim.after.auto).toBeGreaterThanOrEqual(sim.before.auto);
    expect(sim.after.person).toBeLessThanOrEqual(sim.before.person);
    for (const c of sim.changes) expect(c.because).toContain("Auto-approve max days");
    const strict = simulatePolicy(s, setPath(rules(s), "documents.autoIssue", false), 50);
    expect(strict.changes.some((c) => c.what === "salary certificate" && c.before === "auto" && c.after === "person")).toBe(true);
    // Counts add up to the sample
    for (const c of [sim.before, sim.after]) expect(c.auto + c.person + c.rejected).toBe(sim.sample);
  });

  it("only looks at the last N", () => {
    const s = createSeedState(NOW);
    expect(simulatePolicy(s, rules(s), 2).sample).toBe(2);
  });
});

describe("exception ledger", () => {
  const shortNotice = (s: AppState, id: string) => {
    const d = addWorkingDays(addDays(today, 2), 1, s.holidays);
    return submitLeave(s, { employeeId: id, leaveType: "casual", startDate: d, endDate: d, reason: "x" }, asEmployee(s, id));
  };

  it("lets a named person skip a 'needs a person' rule until it expires, and says so", () => {
    const s = grantException(base(), { employeeId: "e09", ruleId: "leave.notice", reason: "Carer duties this month", days: 30 }, asHR());
    const ex = s.policyBook.exceptions[0]!;
    expect(ex).toMatchObject({ employeeId: "e09", from: today, until: addDays(today, 29), approvedBy: { id: "e27" } });
    const mine = shortNotice(s, "e09");
    const notice = req(mine.state, mine.requestId).ruleCheck!.results.find((r) => r.ruleId === "leave.notice")!;
    expect(notice).toMatchObject({ outcome: "pass", exceptionId: ex.id });
    expect(notice.message).toMatch(/Exception EXC-\d+ applies/);
    // Someone else still needs a person
    const other = shortNotice(s, "e10");
    expect(req(other.state, other.requestId).ruleCheck!.decision).toBe("exception");
    // After it ends, the rule applies again
    const later = submitLeave(s, { employeeId: "e09", leaveType: "casual", startDate: addWorkingDays(addDays(today, 32), 1, s.holidays), endDate: addWorkingDays(addDays(today, 32), 1, s.holidays), reason: "x" }, asEmployee(s, "e09", `${addDays(today, 31)}T05:00:00.000Z`));
    expect(req(later.state, later.requestId).ruleCheck!.results.find((r) => r.ruleId === "leave.notice")!.outcome).toBe("exception");
  });

  it("never overrides a hard rule, needs a reason and a limit, can't be self-granted, and logs metadata only", () => {
    expect(() => grantException(base(), { employeeId: "e09", ruleId: "leave.balance", reason: "Long enough reason", days: 5 }, asHR())).toThrow(/hard rule/);
    expect(() => grantException(base(), { employeeId: "e09", ruleId: "leave.notice", reason: "short", days: 5 }, asHR())).toThrow(/reason/);
    expect(() => grantException(base(), { employeeId: "e09", ruleId: "leave.notice", reason: "Long enough reason", days: 120 }, asHR())).toThrow(/1–90 days/);
    expect(() => grantException(base(), { employeeId: "e27", ruleId: "leave.notice", reason: "Long enough reason", days: 5 }, asHR())).toThrow(/yourself/);
    expect(() => grantException(base(), { employeeId: "e09", ruleId: "leave.notice", reason: "Long enough reason", days: 5 }, asEmployee(base(), "e10"))).toThrow(/Only HR or Admin/);
    const s = grantException(base(), { employeeId: "e09", ruleId: "leave.notice", reason: "Medical treatment schedule", days: 5 }, asHR());
    expect(JSON.stringify(s.audit)).not.toContain("Medical treatment");
    expect(() => grantException(s, { employeeId: "e09", ruleId: "leave.notice", reason: "Long enough reason", days: 5 }, asHR())).toThrow(/already has/);
    const r = revokeException(s, s.policyBook.exceptions[0]!.id, asAdmin());
    expect(r.policyBook.exceptions[0]!.revokedBy).toBe("Admin");
    const after = shortNotice(r, "e09");
    expect(req(after.state, after.requestId).ruleCheck!.decision).toBe("exception");
  });

  it("repeated exceptions to the same rule suggest changing the rule", () => {
    let s = base();
    for (const id of ["e09", "e10"]) s = grantException(s, { employeeId: id, ruleId: "leave.notice", reason: "Exam schedule this term", days: 10 }, asHR());
    expect(policySuggestions(s, today)).toEqual([]);
    s = grantException(s, { employeeId: "e11", ruleId: "leave.notice", reason: "Exam schedule this term", days: 10 }, asHR());
    expect(policySuggestions(s, today)).toEqual([expect.objectContaining({ ruleId: "leave.notice", count: 3 })]);
  });
});
