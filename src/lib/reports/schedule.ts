// Scheduled reports (Admin → Reports) and the export log. Delivery is SIMULATED: an email is recorded in the
// outbox with the .xlsx named as its attachment; nothing is sent. Like every automation added after launch, a
// schedule starts OFF until Admin turns it on. The log keeps who, what, how many rows and when; never values.
import { audit, clone } from "@/lib/engine/internal";
import type { Actor, AppState, ISODateTime } from "@/lib/engine/types";
import { buildTable, exportSummary, fileName } from "./build";
import type { ReportId, Table, Viewer } from "./types";

export type Cadence = "daily" | "weekly" | "monthly";

export interface ReportSchedule {
  enabled: boolean;
  cadence: Cadence;
  /** India time, "HH:MM". */
  time: string;
  /** 1 = Monday … 7 = Sunday (weekly). */
  weekday: number;
  /** 1–28 (monthly). */
  monthDay: number;
  /** Employee ids from the synthetic directory; free-typed addresses are not accepted. */
  recipients: string[];
  /** When it was last turned on or changed; the next run is the first slot after this or the last run. */
  since?: ISODateTime;
  lastRunAt?: ISODateTime;
}

export interface OutboxEmail {
  id: string;
  at: ISODateTime;
  report: ReportId;
  to: string[];
  subject: string;
  attachment: string;
  rows: number;
  /** Scheduled slots that were due at once (after "Simulate time passing"); one email covers them. */
  slots: number;
  simulated: true;
}

export interface ReportsState {
  schedules: Record<ReportId, ReportSchedule>;
  outbox: OutboxEmail[];
}

export const REPORT_IDS: ReportId[] = ["headcount", "attendance_exceptions", "leave_liability", "hiring_funnel"];

/** The template names from the brief, with their default cadence. */
export const TEMPLATE_LABEL: Record<ReportId, string> = {
  headcount: "Headcount weekly",
  attendance_exceptions: "Attendance exceptions daily",
  leave_liability: "Leave liability monthly",
  hiring_funnel: "Hiring funnel weekly",
};

const DEFAULTS: Record<ReportId, Omit<ReportSchedule, "recipients">> = {
  headcount: { enabled: false, cadence: "weekly", time: "09:00", weekday: 1, monthDay: 1 },
  attendance_exceptions: { enabled: false, cadence: "daily", time: "10:00", weekday: 1, monthDay: 1 },
  leave_liability: { enabled: false, cadence: "monthly", time: "09:00", weekday: 1, monthDay: 1 },
  hiring_funnel: { enabled: false, cadence: "weekly", time: "09:30", weekday: 1, monthDay: 1 },
};

export const MAX_RECIPIENTS = 10;
const OUTBOX_LIMIT = 200;

/** Saved schedules, or the defaults (off, sent to the HR team). */
export function reportsState(s: AppState): ReportsState {
  const saved = s.reports;
  const hr = s.employees.filter((e) => e.isHR && e.status !== "left").map((e) => e.id);
  const schedules = {} as Record<ReportId, ReportSchedule>;
  for (const id of REPORT_IDS) schedules[id] = saved?.schedules?.[id] ?? { ...DEFAULTS[id], recipients: hr };
  return { schedules, outbox: saved?.outbox ?? [] };
}

/** Scheduled reports run with Admin's scope (everyone); salary and contact columns are masked in attachments. */
export const SCHEDULER: Viewer = { role: "admin", id: "admin", name: "Report scheduler" };
const SCHEDULER_ACTOR: Actor = { type: "system", id: "report-scheduler", name: "Report scheduler" };

// ------------------------------------------------------------------------------------------------- timing

const IST_MS = 330 * 60_000;

/** The first scheduled slot strictly after `after`, worked out in India time. */
export function nextRunAfter(sc: Pick<ReportSchedule, "cadence" | "time" | "weekday" | "monthDay">, after: ISODateTime): ISODateTime {
  const [hh, mm] = sc.time.split(":").map(Number) as [number, number];
  const afterMs = new Date(after).getTime();
  const local = new Date(afterMs + IST_MS);
  for (let i = 0; i < 62; i++) {
    const d = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + i, hh, mm));
    const at = d.getTime() - IST_MS;
    if (at <= afterMs) continue;
    const weekday = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
    if (sc.cadence === "weekly" && weekday !== sc.weekday) continue;
    if (sc.cadence === "monthly" && d.getUTCDate() !== sc.monthDay) continue;
    return new Date(at).toISOString();
  }
  throw new Error("No slot found");
}

export function nextRun(sc: ReportSchedule, now: ISODateTime): ISODateTime | null {
  if (!sc.enabled) return null;
  return nextRunAfter(sc, sc.lastRunAt ?? sc.since ?? now);
}

// ------------------------------------------------------------------------------------------------- commands

function withReports(s: AppState, r: ReportsState): AppState {
  return { ...s, reports: r };
}

export interface SchedulePatch {
  enabled?: boolean;
  cadence?: Cadence;
  time?: string;
  weekday?: number;
  monthDay?: number;
  recipients?: string[];
}

/** Change a schedule. Recipients must be current people in the directory. Logged without any report data. */
export function updateSchedule(prev: AppState, id: ReportId, patch: SchedulePatch, actor: Actor, now: ISODateTime): AppState {
  if (!REPORT_IDS.includes(id)) throw new Error(`Unknown report ${id}`);
  if (patch.time !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(patch.time)) throw new Error("Use a time like 09:00.");
  if (patch.weekday !== undefined && !(Number.isInteger(patch.weekday) && patch.weekday >= 1 && patch.weekday <= 7)) throw new Error("Pick a weekday.");
  if (patch.monthDay !== undefined && !(Number.isInteger(patch.monthDay) && patch.monthDay >= 1 && patch.monthDay <= 28)) throw new Error("Pick a day from 1 to 28.");
  if (patch.recipients) {
    const known = new Set(prev.employees.filter((e) => e.status !== "left").map((e) => e.id));
    if (patch.recipients.some((r) => !known.has(r))) throw new Error("Recipients must be people in the directory.");
    if (patch.recipients.length > MAX_RECIPIENTS) throw new Error(`At most ${MAX_RECIPIENTS} recipients.`);
  }
  const s = clone(prev);
  const r = reportsState(s);
  const before = r.schedules[id];
  const next: ReportSchedule = { ...before, ...patch };
  if (next.enabled && next.recipients.length === 0) throw new Error("Add at least one recipient first.");
  // Turning on, or changing the timing, starts counting from now (no burst of back-dated emails).
  if (patch.enabled || patch.cadence || patch.time || patch.weekday || patch.monthDay) next.since = now;
  r.schedules[id] = next;
  const what = patch.enabled === true ? "turned on" : patch.enabled === false ? "turned off" : "changed";
  audit(s, { at: now, actor, action: "Report schedule changed", detail: `${TEMPLATE_LABEL[id]} ${what} · ${describe(next)} · ${next.recipients.length} recipient${next.recipients.length === 1 ? "" : "s"}` });
  return withReports(s, r);
}

const DAYS = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function describe(sc: Pick<ReportSchedule, "cadence" | "time" | "weekday" | "monthDay">): string {
  if (sc.cadence === "daily") return `daily at ${sc.time} IST`;
  if (sc.cadence === "weekly") return `${DAYS[sc.weekday]}s at ${sc.time} IST`;
  return `day ${sc.monthDay} of each month at ${sc.time} IST`;
}

/**
 * Send every report that is due (SIMULATED email with the .xlsx named as the attachment). Several slots due at
 * once (after time was moved forward) are covered by one email. Returns how many emails went out.
 */
export function deliverDueReports(prev: AppState, now: ISODateTime): { state: AppState; sent: number } {
  const r0 = reportsState(prev);
  const due = REPORT_IDS.filter((id) => {
    const n = nextRun(r0.schedules[id], now);
    return n !== null && n <= now;
  });
  if (due.length === 0) return { state: prev, sent: 0 };
  const s = clone(prev);
  const r = reportsState(s);
  for (const id of due) {
    const sc = r.schedules[id];
    let slot = nextRun(sc, now)!;
    let slots = 0;
    let last = slot;
    while (slot <= now && slots < 400) {
      last = slot;
      slots++;
      slot = nextRunAfter(sc, slot);
    }
    sc.lastRunAt = last;
    const t = buildTable(s, id, SCHEDULER, { now, channel: "schedule" });
    const email: OutboxEmail = {
      id: `MAIL-${r.outbox.length + 1}-${id}`,
      at: now,
      report: id,
      to: [...sc.recipients],
      subject: `${t.title} report · ${now.slice(0, 10)}`,
      attachment: fileName(t, "xlsx"),
      rows: t.rows.length,
      slots,
      simulated: true,
    };
    r.outbox = [email, ...r.outbox].slice(0, OUTBOX_LIMIT);
    audit(s, {
      at: now,
      actor: SCHEDULER_ACTOR,
      action: "Report emailed (SIMULATED)",
      detail: `${exportSummary(t, "XLSX")} · to ${sc.recipients.join(", ")}${slots > 1 ? ` · covers ${slots} scheduled runs` : ""}`,
    });
  }
  return { state: withReports(s, r), sent: due.length };
}

/** Record a download in the activity log: who, what, format, row count, scope, masking. No values. */
export function logExport(prev: AppState, t: Table, format: "CSV" | "XLSX", actor: Actor, now: ISODateTime): AppState {
  const s = clone(prev);
  audit(s, { at: now, actor, action: "Exported data", detail: exportSummary(t, format) });
  return s;
}
