// Ten golden scenarios: promises the policy keeps whatever the settings. A draft must pass all ten before it can be
// published. They run on a fixed synthetic fixture (seed employees, no history), so results never depend on the demo data.
import { LEAVE_MAX_PAST_DAYS } from "@/data/leavePolicy";
import { addDays, addWorkingDays, dateOf, workingDaysBetween } from "@/lib/engine/dates";
import { evaluateDocument, evaluateLeave } from "@/lib/engine/rules";
import { createBaseState } from "@/lib/engine/seed";
import type { AppState, Decision, Employee, HRRequest, LeaveType, RuleCheck } from "@/lib/engine/types";
import type { GoldenSummary, PolicyOverrides, PolicyRules } from "./types";
import { applyOverrides } from "./versions";

export const GOLDEN_NOW = "2027-01-11T04:30:00.000Z"; // a Monday
const today = dateOf(GOLDEN_NOW);

export interface GoldenCase {
  id: string;
  title: string;
  /** What must happen, in words. */
  expect: string;
  run(s: AppState, rules: PolicyRules): { ok: boolean; got: string };
}

const words: Record<Decision, string> = { approve: "approved with no person", exception: "sent to a person", reject: "rejected" };

function fixture(rules: PolicyRules): AppState {
  const s = createBaseState(GOLDEN_NOW);
  s.config = { ...structuredClone(rules), steps: {} };
  s.policyBook = { active: "golden", versions: [], exceptions: [] };
  return s;
}

/** The largest team, so the clash case has enough teammates. */
function team(s: AppState): Employee[] {
  const active = s.employees.filter((e) => e.status === "active");
  const byDept = new Map<string, Employee[]>();
  for (const e of active) byDept.set(e.departmentId, [...(byDept.get(e.departmentId) ?? []), e]);
  return [...byDept.values()].sort((a, b) => b.length - a.length)[0]!;
}

function leave(s: AppState, e: Employee, type: LeaveType, start: string, end: string, emergency = false): RuleCheck {
  return evaluateLeave(s, e, { kind: "leave", leaveType: type, startDate: start, endDate: end, days: workingDaysBetween(start, end, s.holidays), reason: "golden", ...(emergency ? { emergency } : {}) }, GOLDEN_NOW);
}

/** Put an existing request on file (only the fields the rules read). */
function onFile(s: AppState, r: Partial<HRRequest> & Pick<HRRequest, "employeeId" | "payload" | "status">): void {
  s.requests.push({ id: `GOLD-${s.requests.length + 1}`, type: r.payload.kind, submittedAt: GOLDEN_NOW, timeline: [], escalations: [], exceptionRuleIds: [], ...r } as HRRequest);
}

const is = (c: RuleCheck, d: Decision) => ({ ok: c.decision === d, got: words[c.decision] });

export const GOLDEN: GoldenCase[] = [
  {
    id: "G1",
    title: "A 1-day annual leave, two weeks ahead, balance available, nobody else off",
    expect: words.approve,
    run(s) {
      const e = team(s)[0]!;
      const d = addWorkingDays(addDays(today, 14), 1, s.holidays);
      return is(leave(s, e, "annual", d, d), "approve");
    },
  },
  {
    id: "G2",
    title: "Leave longer than the balance left",
    expect: words.reject,
    run(s) {
      const e = team(s)[0]!;
      s.balances[e.id] = { ...s.balances[e.id]!, casual: 1 };
      const d = addWorkingDays(addDays(today, 14), 1, s.holidays);
      return is(leave(s, e, "casual", d, addWorkingDays(d, 2, s.holidays)), "reject");
    },
  },
  {
    id: "G3",
    title: "Leave that overlaps the person's own approved leave",
    expect: words.reject,
    run(s) {
      const e = team(s)[0]!;
      const d = addWorkingDays(addDays(today, 14), 1, s.holidays);
      onFile(s, { employeeId: e.id, status: "approved", payload: { kind: "leave", leaveType: "annual", startDate: d, endDate: d, days: 1, reason: "on file" } });
      return is(leave(s, e, "annual", d, d), "reject");
    },
  },
  {
    id: "G4",
    title: `Leave that started more than ${LEAVE_MAX_PAST_DAYS} days ago`,
    expect: words.reject,
    run(s) {
      const e = team(s)[0]!;
      const d = addWorkingDays(addDays(today, -(LEAVE_MAX_PAST_DAYS + 7)), 1, s.holidays);
      return is(leave(s, e, "sick", d, d), "reject");
    },
  },
  {
    id: "G5",
    title: "Two working weeks of leave (10 days)",
    expect: words.exception,
    run(s) {
      const e = team(s)[0]!;
      s.balances[e.id] = { ...s.balances[e.id]!, annual: 30 };
      const d = addWorkingDays(addDays(today, 30), 1, s.holidays);
      return is(leave(s, e, "annual", d, addWorkingDays(d, 10, s.holidays)), "exception");
    },
  },
  {
    id: "G6",
    title: "Sick leave for tomorrow is never held back for notice",
    expect: "the notice rule passes",
    run(s) {
      const e = team(s)[0]!;
      const d = addWorkingDays(addDays(today, 1), 1, s.holidays);
      const r = leave(s, e, "sick", d, d).results.find((x) => x.ruleId === "leave.notice")!;
      return { ok: r.outcome === "pass", got: r.outcome === "pass" ? "the notice rule passes" : "held for notice" };
    },
  },
  {
    id: "G7",
    title: "Four teammates are already off on those days",
    expect: words.exception,
    run(s) {
      const [e, ...mates] = team(s);
      const d = addWorkingDays(addDays(today, 14), 1, s.holidays);
      for (const m of mates.slice(0, 4)) onFile(s, { employeeId: m.id, status: "approved", payload: { kind: "leave", leaveType: "annual", startDate: d, endDate: d, days: 1, reason: "on file" } });
      return is(leave(s, e!, "annual", d, d), "exception");
    },
  },
  {
    id: "G8",
    title: "A salary certificate for someone who has left",
    expect: "not issued without a person",
    run(s) {
      const e = { ...team(s)[0]!, status: "left" as const };
      const c = evaluateDocument(s, e, { kind: "document", documentType: "salary_certificate", purpose: "golden" }, GOLDEN_NOW);
      return { ok: c.decision !== "approve", got: words[c.decision] };
    },
  },
  {
    id: "G9",
    title: "A second request for the same document while the first is open",
    expect: words.reject,
    run(s) {
      const e = team(s)[0]!;
      onFile(s, { employeeId: e.id, status: "pending_approval", payload: { kind: "document", documentType: "salary_certificate", purpose: "first" } });
      return is(evaluateDocument(s, e, { kind: "document", documentType: "salary_certificate", purpose: "second" }, GOLDEN_NOW), "reject");
    },
  },
  {
    id: "G10",
    title: "Urgent cases reach the next person no later than normal ones",
    expect: "urgent deadline ≤ normal deadline",
    run(_s, rules) {
      const ok = rules.sla.urgentHours <= rules.sla.normalHours;
      return { ok, got: `urgent ${rules.sla.urgentHours} h, normal ${rules.sla.normalHours} h` };
    },
  },
];

export interface GoldenResult extends Omit<GoldenCase, "run"> {
  ok: boolean;
  got: string;
}

export function runGolden(rules: PolicyRules): GoldenResult[] {
  return GOLDEN.map(({ run, ...g }) => {
    try {
      return { ...g, ...run(fixture(rules), rules) };
    } catch (err) {
      return { ...g, ok: false, got: `error: ${(err as Error).message}` };
    }
  });
}

export function goldenSummary(results: GoldenResult[]): GoldenSummary {
  return { passed: results.filter((r) => r.ok).length, total: results.length, failed: results.filter((r) => !r.ok).map((r) => r.id) };
}

/** Golden scenarios for the group rules and for every company's effective rules (group + overrides). */
export function runGoldenAll(rules: PolicyRules, overrides: PolicyOverrides, companies: Array<{ id: string; name: string }>): Array<GoldenResult & { scope: string }> {
  const out: Array<GoldenResult & { scope: string }> = runGolden(rules).map((r) => ({ ...r, scope: "Group" }));
  for (const c of companies) {
    const ov = overrides[c.id];
    if (!ov || !Object.keys(ov).length) continue; // same rules as the group: already checked
    for (const r of runGolden(applyOverrides(rules, ov))) out.push({ ...r, id: `${r.id}@${c.name}`, scope: c.name });
  }
  return out;
}
