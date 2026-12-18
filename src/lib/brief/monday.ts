// Manager Monday brief: one page per manager, built only from data the manager may already see, by fixed rules.
// Who's off in the next 7 days, approvals waiting (and overdue), team pulse themes (team level only), budget burn, and
// suggested 1:1 topics, each with the evidence that triggered it. No scores about people; nothing is predicted.
import { addDays, dateOf, diffDays, isWorkingDay, rangesOverlap } from "@/lib/engine/dates";
import { audit, getEmployee, nextId } from "@/lib/engine/internal";
import { availableBalances } from "@/lib/engine/queries";
import { isActiveLeave } from "@/lib/engine/rules";
import { nextTask } from "@/lib/engine/steps";
import type { AppState, EngineContext, ISODate, ISODateTime, LeavePayload } from "@/lib/engine/types";
import { PULSE_MIN_SAMPLE, PULSE_RESPONSES } from "@/data/agentos/pulse";
import { pulseThemes } from "@/lib/agents/roster/people";
import { attendanceAnomalies, lastWorkingDays } from "@/lib/workforce/attendance";
import { budgetBurn } from "@/lib/workforce/finance";

/** Visible thresholds for 1:1 topic rules. */
export const BRIEF_RULES = {
  lateTimes: 3,
  noLeaveDays: 90,
  noLeaveMinBalance: 8,
  anniversaryWindowDays: 7,
  lookbackWorkingDays: 10,
};

export interface Evidence {
  label: string;
  value: string;
}

export interface BriefTopic {
  employeeId: string;
  rule: "late" | "missing" | "no_leave" | "overtime" | "rejected" | "anniversary";
  topic: string;
  evidence: Evidence[];
}

export interface MondayBrief {
  managerId: string;
  weekOf: ISODate;
  team: string[];
  off: Array<{ employeeId: string; from: ISODate; to: ISODate; status: "approved" | "pending"; requestId: string }>;
  approvals: Array<{ requestId: string; employeeId: string; what: string; dueAt?: ISODateTime; overdue: boolean }>;
  expenses: Array<{ id: string; employeeId: string; amount: number }>;
  corrections: Array<{ id: string; employeeId: string; date: ISODate }>;
  /** Team-level only. Hidden entirely when the team has fewer responses than the minimum sample. */
  pulse: { departmentId: string; responses: number; minSample: number; themes: Array<{ label: string; count: number; positive: boolean; action: string }> };
  budget: { departmentId: string; share: number; remaining: number };
  topics: BriefTopic[];
}

/** The Monday of the week containing `d` (Saturday and Sunday look ahead to the next week). */
export function briefWeek(d: ISODate): ISODate {
  const dow = new Date(`${d}T00:00:00Z`).getUTCDay(); // 0 Sun … 6 Sat
  if (dow === 0) return addDays(d, 1);
  if (dow === 6) return addDays(d, 2);
  return addDays(d, 1 - dow);
}

export function managersWithTeams(state: AppState): string[] {
  return [...new Set(state.employees.filter((e) => e.status !== "left" && e.managerId).map((e) => e.managerId!))].filter((id) => getEmployee(state, id));
}

export function mondayBrief(state: AppState, managerId: string, now: ISODateTime): MondayBrief {
  const today = dateOf(now);
  const weekOf = briefWeek(today);
  const weekEnd = addDays(weekOf, 4);
  const mgr = getEmployee(state, managerId);
  if (!mgr) throw new Error(`Unknown manager ${managerId}`);
  const teamPeople = state.employees.filter((e) => e.managerId === managerId && e.status !== "left");
  const team = new Set(teamPeople.map((e) => e.id));

  const off = state.requests
    .filter((r) => isActiveLeave(r) && team.has(r.employeeId))
    .map((r) => ({ r, p: r.payload as LeavePayload }))
    .filter(({ p }) => rangesOverlap(today, addDays(today, 6), p.startDate, p.endDate)) // next 7 days, whatever the day
    .map(({ r, p }) => ({ employeeId: r.employeeId, from: p.startDate, to: p.endDate, status: r.status === "pending_approval" || r.status === "submitted" ? ("pending" as const) : ("approved" as const), requestId: r.id }))
    .sort((a, b) => a.from.localeCompare(b.from));

  const approvals = state.requests
    .filter((r) => r.status === "pending_approval" && r.assignee?.id === managerId)
    .map((r) => {
      const t = nextTask(state, r, now);
      return { requestId: r.id, employeeId: r.employeeId, what: r.type === "leave" ? `${(r.payload as LeavePayload).leaveType} leave` : r.type, dueAt: t?.dueAt, overdue: !!t?.overdue };
    })
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || (a.dueAt ?? "").localeCompare(b.dueAt ?? ""));

  const expenses = state.workforce.expenses.filter((x) => x.status === "pending_manager" && team.has(x.employeeId)).map((x) => ({ id: x.id, employeeId: x.employeeId, amount: x.amount }));
  const corrections = state.workforce.regularisations.filter((r) => r.status === "pending" && team.has(r.employeeId)).map((r) => ({ id: r.id, employeeId: r.employeeId, date: r.date }));

  // Pulse: the manager's department as a whole, as counts. Below the minimum sample nothing is shown, so a theme
  // can never point at one person.
  const p = pulseThemes();
  const responses = PULSE_RESPONSES.filter((r) => r.departmentId === mgr.departmentId).length;
  const pulse = {
    departmentId: mgr.departmentId,
    responses,
    minSample: PULSE_MIN_SAMPLE,
    themes:
      responses < PULSE_MIN_SAMPLE
        ? []
        : p.themes
            .map((t) => ({ t, d: t.departments.find((x) => x.departmentId === mgr.departmentId) }))
            .filter((x) => !!x.d && x.d.count > 0)
            .map(({ t, d }) => ({ label: t.label, count: d!.count, positive: t.positive, action: t.action })),
  };
  const b = budgetBurn(state, mgr.departmentId);

  // 1:1 topics, one rule each, with evidence.
  const topics: BriefTopic[] = [];
  const days = lastWorkingDays(today, BRIEF_RULES.lookbackWorkingDays, state);
  const from = days[0] ?? today;
  const anomalies = attendanceAnomalies(state, from, addDays(today, -1)).filter((a) => team.has(a.employeeId));
  for (const a of anomalies) {
    if (a.kind === "late" && a.dates.length >= BRIEF_RULES.lateTimes)
      topics.push({ employeeId: a.employeeId, rule: "late", topic: "Start times: is anything making mornings hard? (Ask, don't assume.)", evidence: [{ label: `Late ${a.dates.length} times in ${BRIEF_RULES.lookbackWorkingDays} working days`, value: a.dates.join(", ") }] });
    if (a.kind === "missing")
      topics.push({ employeeId: a.employeeId, rule: "missing", topic: "A day without check-in or leave: a correction before payroll avoids loss of pay.", evidence: [{ label: "Days", value: a.dates.join(", ") }] });
  }
  // Leave records only go back so far: "no leave" counts from the later of joining and the first record.
  const recordsFrom = state.requests.reduce<ISODate | undefined>((m, r) => (!m || dateOf(r.submittedAt) < m ? dateOf(r.submittedAt) : m), undefined) ?? today;
  for (const e of teamPeople) {
    const leaves = state.requests.filter((r) => r.employeeId === e.id && isActiveLeave(r)).map((r) => (r.payload as LeavePayload).endDate).filter((d) => d <= today).sort();
    const last = leaves.at(-1);
    const since = last ?? (e.joinDate > recordsFrom ? e.joinDate : recordsFrom);
    const bal = availableBalances(state, e.id).annual;
    if (diffDays(since, today) >= BRIEF_RULES.noLeaveDays && bal >= BRIEF_RULES.noLeaveMinBalance)
      topics.push({ employeeId: e.id, rule: "no_leave", topic: "Time off: plan a break?", evidence: [{ label: last ? "Last leave ended" : "No leave in the records since", value: since }, { label: "Annual leave available", value: `${bal} days` }] });
    const ot = state.workforce.offers.filter((o) => o.employeeId === e.id && o.status === "accepted" && o.otHours > 0 && o.date >= addDays(weekOf, -7) && o.date <= weekEnd);
    if (ot.length)
      topics.push({ employeeId: e.id, rule: "overtime", topic: "Workload: extra shifts with overtime. Sustainable?", evidence: ot.map((o) => ({ label: `${o.warehouse} ${o.shiftId}`, value: `${o.date}, ${o.otHours} h overtime` })) });
    const rejected = state.requests.filter((r) => r.employeeId === e.id && r.status === "rejected" && r.completedAt && diffDays(dateOf(r.completedAt), today) <= 14);
    for (const r of rejected) topics.push({ employeeId: e.id, rule: "rejected", topic: `Follow up on the ${r.type} request that was turned down.`, evidence: [{ label: r.id, value: `rejected ${dateOf(r.completedAt!)}` }] });
    const years = Number(weekOf.slice(0, 4)) - Number(e.joinDate.slice(0, 4));
    const anniv = `${weekOf.slice(0, 4)}${e.joinDate.slice(4)}`;
    if (years >= 1 && anniv >= weekOf && diffDays(weekOf, anniv) < BRIEF_RULES.anniversaryWindowDays)
      topics.push({ employeeId: e.id, rule: "anniversary", topic: `${years} year${years > 1 ? "s" : ""} at the company this week: say thank you.`, evidence: [{ label: "Joined", value: e.joinDate }] });
  }

  return {
    managerId,
    weekOf,
    team: [...team],
    off,
    approvals,
    expenses,
    corrections,
    pulse,
    budget: { departmentId: mgr.departmentId, share: b.share, remaining: b.remaining },
    topics,
  };
}

/** One-click: put a 1:1 topic on the manager's task list (due Friday of the brief week). Only the manager. */
export function addOneOnOneTopic(prev: AppState, topic: BriefTopic, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "manager") throw new Error("Only the manager adds 1:1 topics.");
  const emp = getEmployee(prev, topic.employeeId);
  if (!emp || emp.managerId !== ctx.actor.id) throw new Error("Only for your own team.");
  const weekOf = briefWeek(dateOf(ctx.now));
  let due = addDays(weekOf, 4);
  while (!isWorkingDay(due, prev.holidays) && due > weekOf) due = addDays(due, -1);
  const title = `1:1 with ${emp.name}: ${topic.topic}`;
  if (prev.tasks.some((t) => t.assignee === ctx.actor.id && t.title === title && t.status === "open")) throw new Error("Already on your list.");
  const state = structuredClone(prev);
  state.tasks.push({ id: nextId(state, "TASK"), requestId: "", assignee: ctx.actor.id, title, dueDate: due, status: "open", createdAt: ctx.now });
  // Metadata only: which rule, not the topic text.
  audit(state, { at: ctx.now, actor: ctx.actor, action: "1:1 topic added", detail: `${emp.id}: rule ${topic.rule}` });
  return state;
}
