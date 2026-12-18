// Ops-aware staffing: forecast vs staffed → gap → shift offers checked against visible rules (skill, rest hours,
// weekly hours cap, leave) → "sale mode" leave rules → temps for what is still missing. Forecast is SIMULATED.
import { OPS_FORECAST, SHIFT_ROSTER, type OpsForecastRow } from "@/data/agentos/ops";
import { CONTRACT_WEEKLY_HOURS, MIN_REST_HOURS, PICKER_SKILL, SHIFTS, SITES, STAFF_POOL, WEEKLY_HOURS_CAP } from "@/data/workforce";
import { addDays } from "@/lib/engine/dates";
import { audit, getEmployee, nextId } from "@/lib/engine/internal";
import { budgetCheck, inr, overtimeCost } from "./finance";
import type { AppState, EngineContext, ISODate, ISODateTime, RuleResult } from "@/lib/engine/types";
import { assignmentFor, onLeave, shiftStartUTC } from "./attendance";
import { isAutomationOn, queueForPerson } from "@/lib/controls/switches";

export interface ShiftOffer {
  id: string;
  employeeId: string;
  warehouse: string;
  date: ISODate;
  shiftId: string;
  hours: number;
  /** Hours of this shift above the contracted week (paid as overtime). */
  otHours: number;
  /** Overtime cost (INR) at the overtime rate; counted against the department budget once accepted. */
  otCost?: number;
  status: "offered" | "accepted" | "declined";
  by: string;
  at: ISODateTime;
  respondedAt?: ISODateTime;
}

export interface SaleMode {
  from: ISODate;
  to: ISODate;
  warehouses: string[];
  by: string;
  at: ISODateTime;
}

export interface TempRequest {
  id: string;
  warehouse: string;
  date: ISODate;
  shiftId: string;
  count: number;
  at: ISODateTime;
  by: string;
  taskIds: string[];
}

const shiftOf = (id: string) => SHIFTS.find((s) => s.id === id)!;
const isHR = (ctx: EngineContext) => ctx.actor.type === "hr" || ctx.actor.type === "admin";

/** Each forecast row with what is needed, staffed, covered by accepted offers, and the gap left. */
export function staffingGaps(state: AppState, rows: OpsForecastRow[] = OPS_FORECAST) {
  return rows.map((r) => {
    const needed = Math.ceil(r.forecastOrders / r.ordersPerPicker);
    const accepted = state.workforce.offers.filter((o) => o.status === "accepted" && o.warehouse === r.warehouse && o.date === r.date && o.shiftId === r.shift).length;
    return { ...r, needed, accepted, gap: Math.max(0, needed - r.staffed - accepted) };
  });
}

export interface OfferCheck {
  rule: string;
  ok: boolean;
  detail: string;
}

/** Why someone can or can't take a shift. All rules visible; all must pass. */
export function offerChecks(state: AppState, employeeId: string, date: ISODate, shiftId: string, warehouse?: string): { eligible: boolean; checks: OfferCheck[]; otHours: number } {
  const p = STAFF_POOL.find((x) => x.employeeId === employeeId);
  const shift = shiftOf(shiftId);
  const start = shiftStartUTC(date, shift);
  if (!p) return { eligible: false, checks: [{ rule: "In the sale pool", ok: false, detail: "Not in the pool of people who can cover shifts." }], otHours: 0 };
  // Hours already promised this week (accepted or open offers) count too.
  const promised = state.workforce.offers.filter((o) => o.employeeId === employeeId && o.status !== "declined").reduce((a, o) => a + o.hours, 0);
  const weekHours = p.hoursThisWeek + promised + shift.hours;
  const lastEnd = state.workforce.offers
    .filter((o) => o.employeeId === employeeId && o.status !== "declined")
    .map((o) => new Date(Date.parse(shiftStartUTC(o.date, shiftOf(o.shiftId))) + shiftOf(o.shiftId).hours * 3_600_000).toISOString())
    .concat(p.lastShiftEnd)
    .filter((t) => t <= start)
    .sort()
    .at(-1)!;
  const rest = (Date.parse(start) - Date.parse(lastEnd)) / 3_600_000;
  const overlapping = state.workforce.offers.some((o) => o.employeeId === employeeId && o.status !== "declined" && o.date === date && o.shiftId === shiftId);
  const checks: OfferCheck[] = [
    { rule: "Skill", ok: p.skills.includes(PICKER_SKILL), detail: p.skills.includes(PICKER_SKILL) ? `Has ${PICKER_SKILL}` : `Needs ${PICKER_SKILL} (has ${p.skills.join(", ") || "none"})` },
    { rule: "Rest", ok: rest >= MIN_REST_HOURS, detail: `${Math.round(rest)} h since the last shift (min ${MIN_REST_HOURS} h)` },
    { rule: "Weekly hours", ok: weekHours <= WEEKLY_HOURS_CAP, detail: `${weekHours} h this week with this shift (cap ${WEEKLY_HOURS_CAP} h)` },
    { rule: "Not on leave", ok: !onLeave(state, employeeId, date), detail: onLeave(state, employeeId, date) ? "On approved leave that day" : "Available" },
    { rule: "Not already offered", ok: !overlapping, detail: overlapping ? "Already has this shift" : "Free" },
    ...(warehouse && SHIFT_ROSTER[employeeId]?.warehouse === warehouse && SHIFT_ROSTER[employeeId]?.shift === shiftId
      ? [{ rule: "Not rostered", ok: false, detail: "Already rostered on this shift (counted in staffed)" }]
      : []),
  ];
  const otHours = Math.max(0, Math.min(shift.hours, weekHours - Math.max(CONTRACT_WEEKLY_HOURS, p.hoursThisWeek + promised)));
  return { eligible: checks.every((c) => c.ok), checks, otHours };
}

export function makeOffer(prev: AppState, input: { employeeId: string; warehouse: string; date: ISODate; shiftId: string }, ctx: EngineContext): AppState {
  if (!isHR(ctx)) throw new Error("Only HR or Admin can offer shifts.");
  if (!isAutomationOn(prev, "shift_offers")) throw new Error("Shift offers are switched off (Admin → Settings). Arrange cover by hand from the HR queue.");
  const { eligible, checks, otHours } = offerChecks(prev, input.employeeId, input.date, input.shiftId, input.warehouse);
  if (!eligible) throw new Error(`Can't offer: ${checks.filter((c) => !c.ok).map((c) => c.detail).join("; ")}.`);
  const emp = getEmployee(prev, input.employeeId)!;
  const otCost = otHours ? overtimeCost(prev.payroll.find((p) => p.employeeId === emp.id)?.salary ?? emp.salary, otHours) : 0;
  if (otCost) {
    const b = budgetCheck(prev, emp.departmentId, otCost);
    if (!b.ok && ctx.actor.type !== "admin") throw new Error(`Overtime (${inr(otCost)}) would take the department ${inr(b.over)} over its budget: Finance (Admin) must make this offer.`);
  }
  const state = structuredClone(prev);
  const offer: ShiftOffer = { id: `OFF-${++state.workforce.seq}`, ...input, hours: shiftOf(input.shiftId).hours, otHours, ...(otCost ? { otCost } : {}), status: "offered", by: ctx.actor.name, at: ctx.now };
  state.workforce.offers.push(offer);
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Shift offered", detail: `${offer.id}: ${getEmployee(state, input.employeeId)?.name} · ${input.warehouse} ${input.shiftId} ${input.date}${otHours ? ` · ${otHours} h overtime` : ""}` });
  return state;
}

export function respondOffer(prev: AppState, offerId: string, accept: boolean, ctx: EngineContext): AppState {
  const o = prev.workforce.offers.find((x) => x.id === offerId);
  if (!o) throw new Error(`Unknown offer ${offerId}`);
  if (ctx.actor.type !== "employee" || ctx.actor.id !== o.employeeId) throw new Error("Only the person offered can answer.");
  if (o.status !== "offered") throw new Error("Already answered.");
  if (accept && !offerChecks({ ...prev, workforce: { ...prev.workforce, offers: prev.workforce.offers.filter((x) => x.id !== offerId) } }, o.employeeId, o.date, o.shiftId).eligible) throw new Error("This shift no longer fits the rules (rest or weekly hours).");
  const state = structuredClone(prev);
  const x = state.workforce.offers.find((y) => y.id === offerId)!;
  x.status = accept ? "accepted" : "declined";
  x.respondedAt = ctx.now;
  audit(state, { at: ctx.now, actor: ctx.actor, action: accept ? "Shift offer accepted" : "Shift offer declined", detail: x.id });
  return state;
}

/** Turn sale-mode leave rules on for the forecast window and the warehouses that are short (or off). */
export function setSaleMode(prev: AppState, on: boolean, ctx: EngineContext): AppState {
  if (!isHR(ctx)) throw new Error("Only HR or Admin can change sale mode.");
  const state = structuredClone(prev);
  if (!on) {
    if (!state.workforce.saleMode) return prev;
    delete state.workforce.saleMode;
    audit(state, { at: ctx.now, actor: ctx.actor, action: "Sale mode off", detail: "Normal leave rules apply." });
    return state;
  }
  const gaps = staffingGaps(prev).filter((g) => g.gap > 0);
  if (!gaps.length) throw new Error("No warehouse is short: sale mode isn't needed.");
  const dates = gaps.map((g) => g.date).sort();
  state.workforce.saleMode = { from: addDays(dates[0]!, -1), to: dates.at(-1)!, warehouses: [...new Set(gaps.map((g) => g.warehouse))], by: ctx.actor.name, at: ctx.now };
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Sale mode on", detail: `${state.workforce.saleMode.warehouses.join(", ")} · ${state.workforce.saleMode.from} → ${state.workforce.saleMode.to}: warehouse leave needs a person; emergencies are still approved provisionally.` });
  return state;
}

/** The sale-mode leave rule (only while sale mode is on). Used by the rules engine. */
export function saleModeRule(state: AppState, employeeId: string, start: ISODate, end: ISODate, emergency: boolean): RuleResult | undefined {
  const sm = state.workforce?.saleMode;
  if (!sm || end < sm.from || start > sm.to) return undefined;
  const e = getEmployee(state, employeeId);
  if (!e) return undefined;
  const home = assignmentFor(e).site;
  const offered = state.workforce.offers.some((o) => o.employeeId === employeeId && o.status === "accepted" && sm.warehouses.includes(o.warehouse));
  const atWarehouse = (home && sm.warehouses.includes(home.name)) || offered;
  if (!atWarehouse) return undefined;
  const label = "Sale-mode leave";
  if (emergency) return { ruleId: "leave.saleMode", label, outcome: "pass", message: `Sale mode (${sm.from} → ${sm.to}): emergencies are still allowed.` };
  return { ruleId: "leave.saleMode", label, outcome: "exception", message: `Sale mode (${sm.from} → ${sm.to}) at ${sm.warehouses.join(", ")}: warehouse leave in the sale window needs a person.`, expected: "outside the sale window", actual: `${start} → ${end}` };
}

/** What is still short after offers: ask an agency for temps (SIMULATED) and give HR the onboarding tasks. */
export function requestTemps(prev: AppState, input: { warehouse: string; date: ISODate; shiftId: string }, ctx: EngineContext): AppState {
  if (!isHR(ctx)) throw new Error("Only HR or Admin can request temps.");
  const row = staffingGaps(prev).find((g) => g.warehouse === input.warehouse && g.date === input.date && g.shift === input.shiftId);
  if (!row) throw new Error("Unknown shift.");
  const already = prev.workforce.temps.filter((t) => t.warehouse === input.warehouse && t.date === input.date && t.shiftId === input.shiftId).reduce((a, t) => a + t.count, 0);
  const count = row.gap - already;
  if (count <= 0) throw new Error("Nothing left to cover on that shift.");
  const state = structuredClone(prev);
  const due = addDays(input.date, -2);
  const shiftName = shiftOf(input.shiftId).name.toLowerCase();
  const titles = [
    `Agency: confirm ${count} temp pickers for ${input.warehouse}, ${shiftName} ${input.date} (SIMULATED agency)`,
    `Day-1 safety induction for ${count} temps at ${input.warehouse}`,
    `Temporary access badges for ${count} temps (${input.warehouse}, ${shiftName})`,
  ];
  const taskIds = titles.map((title) => {
    const id = nextId(state, "TASK");
    state.tasks.push({ id, requestId: "", assignee: ctx.actor.type === "hr" ? ctx.actor.id : "hr", title, dueDate: due, status: "open", createdAt: ctx.now });
    return id;
  });
  const t: TempRequest = { id: `TMP-${++state.workforce.seq}`, ...input, count, at: ctx.now, by: ctx.actor.name, taskIds };
  state.workforce.temps.push(t);
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Temps requested", detail: `${t.id}: ${count} for ${input.warehouse} ${input.shiftId} ${input.date} (SIMULATED agency) · tasks ${taskIds.join(", ")}` });
  return state;
}

export const warehouseSites = () => SITES.filter((s) => s.kind === "warehouse");

/** With shift offers switched off, each open staffing gap becomes a card in the HR queue. Mutates `state`; returns how many were added. */
export function routeGapsToPeople(state: AppState, now: ISODateTime): number {
  let n = 0;
  for (const g of staffingGaps(state)) {
    if (!g.gap) continue;
    if (queueForPerson(state, { key: `gap-${g.warehouse}-${g.date}-${g.shift}`, title: `Arrange cover by hand: ${g.warehouse} ${g.shift} shift on ${g.date} (${g.gap} short)`, why: "Shift offers are switched off.", queue: "hr", link: "/workforce" }, now)) n++;
  }
  return n;
}
