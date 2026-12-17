// Date helpers. All maths is done in UTC on ISO date strings so results never depend on the host timezone.
import type { Holiday, ISODate, ISODateTime } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;

export function parseDate(iso: ISODate): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatDate(d: Date): ISODate {
  return d.toISOString().slice(0, 10);
}

export function isValidISODate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  return formatDate(parseDate(iso)) === iso;
}

/** All HR dates (today, notice days, last days) are counted in India time. */
export const TIME_ZONE = "Asia/Kolkata";
/** India Standard Time is UTC+05:30 all year (no daylight saving), so a fixed offset is exact. */
const IST_OFFSET_MS = 330 * 60 * 1000;

/** Calendar date of a timestamp in India (Asia/Kolkata), e.g. 2026-12-17T19:30Z → "2026-12-18". */
export function dateOf(ts: ISODateTime): ISODate {
  return new Date(new Date(ts).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(iso: ISODate, n: number): ISODate {
  return formatDate(new Date(parseDate(iso).getTime() + n * DAY_MS));
}

export function addMs(ts: ISODateTime, ms: number): ISODateTime {
  return new Date(new Date(ts).getTime() + ms).toISOString();
}

export function diffMs(from: ISODateTime, to: ISODateTime): number {
  return new Date(to).getTime() - new Date(from).getTime();
}

/** Whole calendar days from `from` to `to` (negative if `to` is earlier). */
export function diffDays(from: ISODate, to: ISODate): number {
  return Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / DAY_MS);
}

export function isWeekend(iso: ISODate): boolean {
  const day = parseDate(iso).getUTCDay();
  return day === 0 || day === 6;
}

export function isHoliday(iso: ISODate, holidays: Holiday[]): boolean {
  return holidays.some((h) => h.date === iso);
}

export function isWorkingDay(iso: ISODate, holidays: Holiday[]): boolean {
  return !isWeekend(iso) && !isHoliday(iso, holidays);
}

/** Working days in [start, end] inclusive, excluding weekends and holidays. 0 if end < start. */
export function workingDaysBetween(start: ISODate, end: ISODate, holidays: Holiday[]): number {
  if (end < start) return 0;
  let count = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (isWorkingDay(d, holidays)) count++;
  }
  return count;
}

/** The first working day on or after `iso`. */
export function nextWorkingDay(iso: ISODate, holidays: Holiday[]): ISODate {
  let d = iso;
  while (!isWorkingDay(d, holidays)) d = addDays(d, 1);
  return d;
}

/** End date of a leave of `days` working days starting on `start` (start itself counts if it is a working day). */
export function addWorkingDays(start: ISODate, days: number, holidays: Holiday[]): ISODate {
  let d = nextWorkingDay(start, holidays);
  let remaining = Math.max(1, days) - 1;
  while (remaining > 0) {
    d = addDays(d, 1);
    if (isWorkingDay(d, holidays)) remaining--;
  }
  return d;
}

/** True when [aStart, aEnd] and [bStart, bEnd] share at least one day. */
export function rangesOverlap(aStart: ISODate, aEnd: ISODate, bStart: ISODate, bEnd: ISODate): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "17 Dec 2026" */
export function humanDate(iso: ISODate): string {
  const d = parseDate(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
