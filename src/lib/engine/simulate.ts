// "Simulate events": generates realistic requests spread over the past week, runs them through the engine,
// and lets a simulated HR person resolve most of the resulting exceptions. Seeded, so results are reproducible.
import { addDays, addMs, addWorkingDays, dateOf, diffMs, humanDate, nextWorkingDay } from "./dates";
import { escalateOverdue } from "./routing";
import {
  decideException,
  recordLeave,
  reviewProvisional,
  startJoiner,
  startLeaver,
  startMover,
  submitDocument,
  submitLeave,
  submitQuery,
  type CommandResult,
} from "./engine";
import { employeeActor } from "./seed";
import type { Actor, AppState, Employee, EngineContext, ISODateTime, JobFamily, LeaveType, RuleId } from "./types";

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HOUR = 3600 * 1000;
const SYSTEM: Actor = { type: "system", id: "simulator", name: "Simulator" };

const FIRST = ["Aarav", "Diya", "Kabir", "Isha", "Reyansh", "Anika", "Vivaan", "Saanvi", "Arnav", "Myra", "Yash", "Zoya", "Dhruv", "Tara", "Neel", "Kiara"];
const LAST = ["Bose", "Chatterjee", "Dutta", "Grewal", "Hegde", "Jain", "Kohli", "Lal", "Mishra", "Naidu", "Oberoi", "Patil", "Rastogi", "Sethi", "Tiwari", "Wadhwa"];

const FAMILY_BY_DEPT: Record<string, JobFamily[]> = {
  "sd-eng": ["engineering"],
  "sd-cat": ["sales"],
  "uc-prod": ["engineering", "product"],
  "uc-cs": ["support", "operations"],
  "st-fin": ["finance"],
  "st-hr": ["hr"],
};

const TITLE_BY_FAMILY: Record<JobFamily, string[]> = {
  engineering: ["Software Engineer", "Senior Software Engineer", "QA Engineer"],
  product: ["Associate Product Manager", "Product Analyst"],
  operations: ["Operations Executive", "Onboarding Specialist"],
  sales: ["Sales Executive", "Category Associate"],
  finance: ["Accountant", "Financial Analyst"],
  hr: ["HR Executive", "People Associate"],
  support: ["Support Specialist", "Customer Success Associate"],
};

/** Simulated HR: how likely they are to approve, by the first rule that sent a case to them. */
const APPROVE_ODDS: Partial<Record<RuleId, number>> = {
  "leave.notice": 0.9,
  "leave.maxDays": 0.65,
  "leave.teamClash": 0.35,
  "document.autoIssue": 0.9,
  "document.eligibility": 0.8,
  "joiner.salaryBand": 0.5,
  "mover.salaryBand": 0.5,
  "mover.managerValid": 0.4,
  "leaver.noticeServed": 0.7,
  "ai.confidence": 0.85,
  "connector.failed": 1,
};

const HR_COMMENTS = {
  approve: ["Discussed with manager — fine.", "Approved, cover arranged.", "OK as a one-off.", "Manager confirmed.", ""],
  reject: ["Team is short-staffed that week, please pick other dates.", "Needs comp committee sign-off first.", "Please talk to your manager first."],
};

export interface SimulateOptions {
  count?: number;
  seed?: number;
  now: ISODateTime;
  /** Chance that a connector call fails (sends the request to HR for a retry). */
  failureRate?: number;
  /** Chance that simulated HR resolves an exception (if enough time has passed). */
  hrResolveRate?: number;
  /** Spread events over this many days before `now`. */
  days?: number;
}

export interface SimulateResult {
  state: AppState;
  requestIds: string[];
}

export function simulateEvents(initial: AppState, opts: SimulateOptions): SimulateResult {
  const { count = 20, seed = Date.now() % 2 ** 31, now, failureRate = 0.05, hrResolveRate = 0.7, days = 7 } = opts;
  const rng = mulberry32(seed);
  const int = (min: number, max: number) => min + Math.floor(rng() * (max - min + 1));
  const pick = <T,>(xs: T[]): T => xs[Math.floor(rng() * xs.length)];
  const chance = (p: number) => rng() < p;

  // Event times: business hours on the past `days` days, ascending, never in the future.
  const times = Array.from({ length: count }, () => {
    const day = addDays(dateOf(now), -int(0, days - 1));
    const t = `${day}T${String(int(3, 12)).padStart(2, "0")}:${String(int(0, 59)).padStart(2, "0")}:00.000Z`;
    return t > now ? addMs(now, -int(1, 120) * 60 * 1000) : t;
  }).sort();

  let state = initial;
  const requestIds: string[] = [];
  const hrActor = (id: string): Actor => {
    const e = state.employees.find((x) => x.id === id)!;
    return { type: "hr", id: e.id, name: e.name };
  };

  const active = () => state.employees.filter((e) => e.status === "active");
  const deptHead = (deptId: string): Employee | undefined => {
    const inDept = state.employees.filter((e) => e.departmentId === deptId && e.status === "active");
    return inDept.find((e) => !e.managerId || !inDept.some((x) => x.id === e.managerId));
  };

  for (const at of times) {
    const ctxFor = (actor: Actor): EngineContext => ({ now: at, actor, failureRate, random: rng });
    const today = dateOf(at);
    const h = state.holidays;
    const roll = rng();
    let res: CommandResult | undefined;

    try {
      if (roll < 0.5) {
        const e = pick(active());
        const leaveType: LeaveType = pick(["annual", "annual", "annual", "sick", "sick", "casual"]);
        const emergency = leaveType !== "sick" && chance(0.1);
        let start: string;
        if (leaveType === "sick") start = nextWorkingDay(addDays(today, -int(0, 1)), h);
        else if (emergency) start = nextWorkingDay(today, h);
        else start = nextWorkingDay(addDays(today, chance(0.6) ? int(8, 30) : int(1, 6)), h);
        const len = leaveType === "sick" ? int(1, chance(0.3) ? 5 : 2) : chance(0.7) ? int(1, 3) : int(4, 7);
        const reason = emergency ? pick(["Family emergency", "Medical emergency at home", "Urgent travel"]) : pick(["Family function", "Travel", "Rest", "Personal work", "Wedding", ""]);
        res = submitLeave(state, { employeeId: e.id, leaveType, startDate: start, endDate: addWorkingDays(start, len, h), reason, emergency }, ctxFor(employeeActor(e)));
      } else if (roll < 0.65) {
        const e = pick(active());
        res = submitDocument(state, { employeeId: e.id, documentType: chance(0.8) ? "salary_certificate" : "experience_letter", purpose: pick(["Visa application", "Home loan", "Rental agreement", "Higher studies"]) }, ctxFor(employeeActor(e)));
      } else if (roll < 0.75) {
        const e = pick(active());
        const date = humanDate(nextWorkingDay(addDays(today, int(2, 20)), h)).replace(/ \d{4}$/, "");
        const text = pick([
          `I need leave on ${date} for a family function`,
          "Can I get my salary certificate for a visa application?",
          "Not feeling well today, taking sick leave",
          "I'd like to discuss a transfer to the Bengaluru office",
          "What is my notice period if I resign? Thinking about my last day.",
          "Need a letter please",
          "Who do I talk to about my payslip?",
          `Planning a vacation from ${date} for 3 days`,
        ]);
        res = submitQuery(state, { employeeId: e.id, text }, ctxFor(employeeActor(e)));
      } else if (roll < 0.85) {
        const dept = pick(state.departments);
        const manager = deptHead(dept.id);
        if (!manager) continue;
        const family = pick(FAMILY_BY_DEPT[dept.id] ?? ["operations"]);
        const band = pick(state.salaryBands.slice(0, 3));
        const inBand = chance(0.8);
        const salary = inBand
          ? Math.round((band.min + rng() * (band.max - band.min)) / 10_000) * 10_000
          : Math.round((band.max * (1.1 + rng() * 0.2)) / 10_000) * 10_000;
        const name = `${pick(FIRST)} ${pick(LAST)}`;
        const company = state.companies.find((c) => c.id === dept.companyId)!;
        res = startJoiner(state, {
          name, email: `${name.toLowerCase().replace(" ", ".")}@${company.id}.example`, title: pick(TITLE_BY_FAMILY[family]),
          jobFamily: family, companyId: dept.companyId, departmentId: dept.id, managerId: manager.id, bandId: band.id,
          salary, startDate: nextWorkingDay(addDays(today, int(7, 30)), h), location: company.city,
        }, ctxFor(hrActor("e26")));
      } else if (roll < 0.95) {
        const e = pick(active().filter((x) => x.managerId));
        if (chance(0.5)) {
          const idx = state.salaryBands.findIndex((b) => b.id === e.bandId);
          const band = state.salaryBands[Math.min(idx + 1, state.salaryBands.length - 1)];
          const salary = chance(0.8) ? Math.round((band.min * (1.05 + rng() * 0.2)) / 10_000) * 10_000 : Math.round((band.max * 1.15) / 10_000) * 10_000;
          res = startMover(state, { employeeId: e.id, moveType: "promotion", newTitle: `Senior ${e.title.replace(/^Senior /, "")}`, newBandId: band.id, newSalary: salary, effectiveDate: addDays(today, int(7, 21)) }, ctxFor(hrActor("e26")));
        } else {
          const sameCompany = chance(0.85);
          const depts = state.departments.filter((d) => d.id !== e.departmentId && (d.companyId === e.companyId) === sameCompany);
          const dept = pick(depts.length ? depts : state.departments.filter((d) => d.id !== e.departmentId));
          const head = deptHead(dept.id);
          if (!head || head.id === e.id) continue;
          res = startMover(state, { employeeId: e.id, moveType: "transfer", newDepartmentId: dept.id, newManagerId: head.id, effectiveDate: addDays(today, int(7, 21)) }, ctxFor(hrActor("e26")));
        }
      } else {
        const candidates = active().filter((x) => x.managerId && !state.employees.some((r) => r.managerId === x.id && r.status !== "left"));
        if (!candidates.length) continue;
        const e = pick(candidates);
        res = startLeaver(state, { employeeId: e.id, lastDay: addDays(today, chance(0.5) ? int(30, 45) : int(10, 25)), reason: chance(0.85) ? "resignation" : "contract_end" }, ctxFor(hrActor("e26")));
      }
    } catch {
      continue; // an invalid random combination — skip it, like a form that failed validation
    }
    if (!res) continue;
    state = res.state;
    requestIds.push(res.requestId);
  }

  // Simulated people work through their queues: managers decide approvals and HR records approved leave,
  // 1–30 hours after the step started, if that is in the past. Before each action, anything very overdue by then
  // escalates, so whoever holds the step acts on it.
  type Job = { id: string; at: ISODateTime; rule?: RuleId; kind: "decide" | "record" | "review" };
  const jobFor = (r: AppState["requests"][number], from: ISODateTime): Job | undefined => {
    const kind: Job["kind"] | undefined =
      r.status === "pending_approval" ? "decide" : r.status === "approved" && r.stage === "record" ? "record" : r.status === "completed" && r.provisional?.status === "pending" ? "review" : undefined;
    if (!kind) return undefined;
    const at = addMs(from, int(1, 30) * HOUR);
    if (diffMs(at, now) <= 0 || !chance(hrResolveRate)) return undefined;
    return { id: r.id, at, rule: r.exceptionRuleIds[0], kind };
  };
  const queue: Job[] = state.requests
    .filter((r) => requestIds.includes(r.id))
    .map((r) => jobFor(r, r.submittedAt))
    .filter((j): j is Job => !!j);

  while (queue.length) {
    queue.sort((a, b) => a.at.localeCompare(b.at));
    const p = queue.shift()!;
    state = escalateOverdue(state, { now: p.at, actor: SYSTEM }, { remind: false }).state;
    const req = state.requests.find((r) => r.id === p.id)!;
    const assignee = req.assignee ? state.employees.find((e) => e.id === req.assignee!.id) : undefined;
    const actor: Actor = assignee && assignee.id !== req.employeeId
      ? { type: assignee.isHR ? "hr" : "manager", id: assignee.id, name: assignee.name }
      : hrActor(req.employeeId === "e27" ? "e26" : "e27");
    const ctx: EngineContext = { now: p.at, actor, failureRate: 0, random: rng };
    try {
      if (p.kind === "review") {
        const confirm = chance(0.85);
        state = reviewProvisional(state, { requestId: p.id, decision: confirm ? "confirm" : "reverse", comment: confirm ? "" : "Not an emergency — please apply normally." }, ctx);
        continue;
      }
      if (p.kind === "record") {
        state = recordLeave(state, { requestId: p.id }, actor.type === "hr" ? ctx : { ...ctx, actor: hrActor(req.employeeId === "e27" ? "e26" : "e27") });
        continue;
      }
      const decision = chance((p.rule && APPROVE_ODDS[p.rule]) || 0.6) ? "approve" : "reject";
      try {
        state = decideException(state, { requestId: p.id, decision, comment: pick(HR_COMMENTS[decision]) || "Not this time." }, ctx);
      } catch {
        // e.g. balance no longer covers it — decline instead.
        state = decideException(state, { requestId: p.id, decision: "reject", comment: "Balance no longer covers this." }, ctx);
      }
      const after = state.requests.find((r) => r.id === p.id)!;
      const next = jobFor(after, p.at);
      if (next) queue.push(next);
    } catch {
      // the step moved on in the meantime (e.g. escalated to someone who can't act) — leave it open
    }
  }

  // Whatever is very late by now moves up the chain (no reminder spam for simulated history).
  state = escalateOverdue(state, { now, actor: SYSTEM }, { remind: false }).state;
  return { state, requestIds };
}
