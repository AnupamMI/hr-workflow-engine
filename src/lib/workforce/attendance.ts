// Attendance: check in against a site geofence for your shift. Attendance only: no tracking, no CCTV. Location is
// read once at check-in and only the distance to the site is kept. An optional "same person" check (SIMULATED) is
// opt-in, and only its pass/fail result is stored.
import { ATTENDANCE_PATTERNS, LATE_FLAG_COUNT, LATE_GRACE_MIN, SHIFTS, SHIFT_ASSIGNMENTS, SITES, SITE_BY_LOCATION, type Shift, type Site } from "@/data/workforce";
import { addDays, dateOf, isWorkingDay } from "@/lib/engine/dates";
import { audit, getEmployee } from "@/lib/engine/internal";
import { isActiveLeave } from "@/lib/engine/rules";
import type { AppState, EngineContext, Employee, ISODate, ISODateTime } from "@/lib/engine/types";
import type { AttendanceRecord, Regularisation, RegularisationKind, WorkforceState } from "./types";

export const emptyWorkforce = (): WorkforceState => ({ attendance: [], regularisations: [], seq: 0, offers: [], temps: [], expenses: [] });

const IST_OFFSET_MIN = 330;

export function assignmentFor(e: Pick<Employee, "id" | "location">): { site?: Site; shift: Shift; remote: boolean } {
  const a = SHIFT_ASSIGNMENTS[e.id];
  const siteId = a?.siteId ?? SITE_BY_LOCATION[e.location];
  const shift = SHIFTS.find((s) => s.id === (a?.shiftId ?? "general"))!;
  return { site: SITES.find((s) => s.id === siteId), shift, remote: !siteId };
}

/** Shift start on a date, as a UTC timestamp. */
export function shiftStartUTC(date: ISODate, shift: Shift): ISODateTime {
  const [h, m] = shift.start.split(":").map(Number) as [number, number];
  const ms = Date.parse(`${date}T00:00:00.000Z`) + (h * 60 + m - IST_OFFSET_MIN) * 60_000;
  return new Date(ms).toISOString();
}

/** Great-circle distance in metres. */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** A point `metres` north of a site (for the SIMULATED location buttons and the demo history). */
export function pointNear(site: Site, metres: number): { lat: number; lng: number } {
  return { lat: site.lat + metres / ((6_371_000 * Math.PI) / 180), lng: site.lng };
}

const nextWfId = (state: AppState, prefix: string) => `${prefix}-${++state.workforce.seq}`;

export interface CheckInInput {
  employeeId: string;
  /** Read once from the device (or a SIMULATED point). Not stored. */
  position?: { lat: number; lng: number; accuracyM?: number };
  /** Opt-in only. Result of the SIMULATED liveness check; absent = not used. */
  selfie?: { consent: true; result: "passed" | "failed" };
}

export function checkIn(prev: AppState, input: CheckInInput, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "employee" || ctx.actor.id !== input.employeeId) throw new Error("You can only check yourself in.");
  const e = getEmployee(prev, input.employeeId);
  if (!e || e.status === "left") throw new Error("Unknown or former employee.");
  const date = dateOf(ctx.now);
  if (prev.workforce.attendance.some((r) => r.employeeId === e.id && r.date === date)) throw new Error("You have already checked in today.");
  const { site, shift, remote } = assignmentFor(e);
  const state = structuredClone(prev);
  const minutesLate = Math.round((Date.parse(ctx.now) - Date.parse(shiftStartUTC(date, shift))) / 60_000);
  let status: AttendanceRecord["status"];
  let dist: number | undefined;
  if (remote || !site) status = "remote";
  else {
    if (!input.position) throw new Error("Location is needed to check in at a site.");
    dist = Math.round(distanceM(site, input.position));
    const slack = Math.min(100, Math.max(0, input.position.accuracyM ?? 0));
    status = dist > site.radiusM + slack ? "outside" : minutesLate > LATE_GRACE_MIN ? "late" : "present";
  }
  const rec: AttendanceRecord = {
    id: nextWfId(state, "ATT"),
    employeeId: e.id,
    date,
    at: ctx.now,
    siteId: site?.id ?? "remote",
    shiftId: shift.id,
    status,
    source: "check_in",
    ...(dist !== undefined ? { distanceM: dist } : {}),
    ...(status === "late" ? { minutesLate } : {}),
    ...(input.selfie?.consent ? { selfie: input.selfie.result } : {}),
  };
  state.workforce.attendance.push(rec);
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Checked in", detail: `${rec.id}: ${date} · ${site?.name ?? "remote"} · ${status}${rec.selfie ? ` · same-person check ${rec.selfie} (SIMULATED, opt-in)` : ""}` });
  return state;
}

export function requestRegularisation(prev: AppState, input: { date: ISODate; kind: RegularisationKind; reason: string }, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "employee") throw new Error("Employees ask for their own corrections.");
  const reason = input.reason.trim();
  if (reason.length < 5) throw new Error("Say briefly what happened.");
  if (input.date > dateOf(ctx.now)) throw new Error("You can't correct a future day.");
  if (prev.workforce.regularisations.some((r) => r.employeeId === ctx.actor.id && r.date === input.date && r.kind === input.kind && r.status !== "rejected")) throw new Error("A correction for that day is already on file.");
  const state = structuredClone(prev);
  const reg: Regularisation = { id: nextWfId(state, "REG"), employeeId: ctx.actor.id, date: input.date, kind: input.kind, reason, status: "pending", requestedAt: ctx.now };
  state.workforce.regularisations.push(reg);
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Attendance correction requested", detail: `${reg.id}: ${reg.date} (${reg.kind})` });
  return state;
}

export function decideRegularisation(prev: AppState, id: string, approve: boolean, ctx: EngineContext): AppState {
  const reg = prev.workforce.regularisations.find((r) => r.id === id);
  if (!reg) throw new Error(`Unknown correction ${id}`);
  if (reg.status !== "pending") throw new Error("Already decided.");
  const emp = getEmployee(prev, reg.employeeId);
  const allowed = ctx.actor.type === "hr" || ctx.actor.type === "admin" || (ctx.actor.type === "manager" && emp?.managerId === ctx.actor.id);
  if (!allowed) throw new Error("Only the employee's manager or HR can decide.");
  const state = structuredClone(prev);
  const r = state.workforce.regularisations.find((x) => x.id === id)!;
  r.status = approve ? "approved" : "rejected";
  r.decidedBy = ctx.actor.name;
  r.decidedAt = ctx.now;
  audit(state, { at: ctx.now, actor: ctx.actor, action: approve ? "Attendance correction approved" : "Attendance correction rejected", detail: `${r.id}: ${r.date} (${r.kind})` });
  return state;
}

/** Days the person is on approved leave. */
export function onLeave(state: AppState, employeeId: string, date: ISODate): boolean {
  return state.requests.some(
    (r) => r.employeeId === employeeId && r.payload.kind === "leave" && isActiveLeave(r) && r.status !== "pending_approval" && r.status !== "submitted" && r.payload.startDate <= date && r.payload.endDate >= date,
  );
}

export type AnomalyKind = "missing" | "outside" | "late" | "identity";
export interface AttendanceAnomaly {
  employeeId: string;
  kind: AnomalyKind;
  dates: ISODate[];
  detail: string;
  /** Unpaid days if nobody corrects it (missing days only). */
  lopDays: number;
}

const corrected = (state: AppState, employeeId: string, date: ISODate, kind: RegularisationKind) =>
  state.workforce.regularisations.some((r) => r.employeeId === employeeId && r.date === date && r.kind === kind && r.status === "approved");

/** The first day attendance was recorded. Days before it are never counted as missing (nothing was tracked). */
export function trackedFrom(state: AppState): ISODate | undefined {
  let first: ISODate | undefined;
  for (const r of state.workforce.attendance) if (!first || r.date < first) first = r.date;
  return first;
}

/** Anything to sort out before payroll for working days in [from, to] (to is exclusive of today's open day). */
export function attendanceAnomalies(state: AppState, from: ISODate, to: ISODate): AttendanceAnomaly[] {
  const out: AttendanceAnomaly[] = [];
  const start = trackedFrom(state);
  for (const e of state.employees) {
    if (e.status === "left") continue;
    const { remote } = assignmentFor(e);
    const recs = state.workforce.attendance.filter((r) => r.employeeId === e.id && r.date >= from && r.date <= to);
    const missing: ISODate[] = [];
    if (!remote) {
      for (let d = start && start > from ? start : from; start && d <= to; d = addDays(d, 1)) {
        if (!isWorkingDay(d, state.holidays) || d < e.joinDate) continue;
        if (!recs.some((r) => r.date === d) && !onLeave(state, e.id, d) && !corrected(state, e.id, d, "missing")) missing.push(d);
      }
    }
    if (missing.length) out.push({ employeeId: e.id, kind: "missing", dates: missing, detail: `${missing.length} working day${missing.length > 1 ? "s" : ""} with no check-in and no leave`, lopDays: missing.length });
    const outside = recs.filter((r) => r.status === "outside" && !corrected(state, e.id, r.date, "outside")).map((r) => r.date);
    if (outside.length) out.push({ employeeId: e.id, kind: "outside", dates: outside, detail: `Checked in outside the site ${outside.length} time${outside.length > 1 ? "s" : ""}`, lopDays: 0 });
    const late = recs.filter((r) => r.status === "late" && !corrected(state, e.id, r.date, "late")).map((r) => r.date);
    if (late.length >= LATE_FLAG_COUNT) out.push({ employeeId: e.id, kind: "late", dates: late, detail: `Late ${late.length} times (flag at ${LATE_FLAG_COUNT})`, lopDays: 0 });
    const failed = recs.filter((r) => r.selfie === "failed").map((r) => r.date);
    if (failed.length) out.push({ employeeId: e.id, kind: "identity", dates: failed, detail: "Same-person check did not pass: a person confirms (never automatic)", lopDays: 0 });
  }
  return out;
}

/** The last `n` working days before `today` (oldest first). */
export function lastWorkingDays(today: ISODate, n: number, state: Pick<AppState, "holidays">): ISODate[] {
  const days: ISODate[] = [];
  for (let d = addDays(today, -1); days.length < n; d = addDays(d, -1)) if (isWorkingDay(d, state.holidays)) days.unshift(d);
  return days;
}

/** Demo history (deterministic, see ATTENDANCE_PATTERNS). Mutates `state.workforce`. */
export function seedAttendanceInto(state: AppState, now: ISODateTime): void {
  const days = lastWorkingDays(dateOf(now), 10, state);
  for (const e of state.employees) {
    if (e.status === "left") continue;
    const { site, shift, remote } = assignmentFor(e);
    const pattern = ATTENDANCE_PATTERNS[e.id];
    days.forEach((date, i) => {
      if (date < e.joinDate || onLeave(state, e.id, date)) return;
      const p = pattern && i < pattern.length ? pattern[i]! : 0; // null = no check-in that day
      if (p === null) return;
      const offset = p === "far" ? 4 : p;
      const at = new Date(Date.parse(shiftStartUTC(date, shift)) + offset * 60_000).toISOString();
      const dist = remote || !site ? undefined : p === "far" ? 1200 : 40;
      const status = remote ? "remote" : p === "far" ? "outside" : offset > LATE_GRACE_MIN ? "late" : "present";
      state.workforce.attendance.push({
        id: `ATT-${++state.workforce.seq}`,
        employeeId: e.id,
        date,
        at,
        siteId: site?.id ?? "remote",
        shiftId: shift.id,
        status,
        source: "history",
        ...(dist !== undefined ? { distanceM: dist } : {}),
        ...(status === "late" ? { minutesLate: offset } : {}),
      });
    });
  }
}
