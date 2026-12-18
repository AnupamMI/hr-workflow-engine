// SYNTHETIC workforce data for the demo: sites with geofences, shifts, budgets. Coordinates are rough city points,
// not real AceVector buildings. Nothing here is real company data.

export interface Site {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** Check-ins within this distance count as on site. */
  radiusM: number;
  kind: "office" | "warehouse";
}

export const SITES: Site[] = [
  { id: "del-office", name: "New Delhi office", lat: 28.6315, lng: 77.2167, radiusM: 200, kind: "office" },
  { id: "mum-office", name: "Mumbai office", lat: 19.0596, lng: 72.8295, radiusM: 200, kind: "office" },
  { id: "ggn-office", name: "Gurugram office", lat: 28.4595, lng: 77.0266, radiusM: 200, kind: "office" },
  { id: "ggn-wh1", name: "Gurugram WH-1", lat: 28.4089, lng: 76.9636, radiusM: 400, kind: "warehouse" },
  { id: "blr-office", name: "Bengaluru office", lat: 12.9716, lng: 77.5946, radiusM: 200, kind: "office" },
  { id: "blr-wh2", name: "Bengaluru WH-2", lat: 13.0358, lng: 77.5970, radiusM: 400, kind: "warehouse" },
  { id: "jai-office", name: "Jaipur hub", lat: 26.9124, lng: 75.7873, radiusM: 200, kind: "office" },
];

export const SITE_BY_LOCATION: Record<string, string> = {
  "New Delhi": "del-office",
  Mumbai: "mum-office",
  Gurugram: "ggn-office",
  Bengaluru: "blr-office",
  Jaipur: "jai-office",
};

export interface Shift {
  id: string;
  name: string;
  /** IST, "HH:MM". */
  start: string;
  end: string;
  hours: number;
}

export const SHIFTS: Shift[] = [
  { id: "general", name: "General", start: "09:30", end: "18:30", hours: 9 },
  { id: "morning", name: "Morning", start: "06:00", end: "14:00", hours: 8 },
  { id: "evening", name: "Evening", start: "14:00", end: "22:00", hours: 8 },
  { id: "night", name: "Night", start: "22:00", end: "06:00", hours: 8 },
];

/** Minutes after the shift start that still count as on time (visible rule). */
export const LATE_GRACE_MIN = 15;
/** Late this many times in the period → flagged before payroll. */
export const LATE_FLAG_COUNT = 3;

/** Who works where on a normal day (demo assumption). Everyone else: general shift at their city office; "Remote" = no geofence. */
export const SHIFT_ASSIGNMENTS: Record<string, { siteId: string; shiftId: string }> = {
  e18: { siteId: "ggn-wh1", shiftId: "morning" },
  e20: { siteId: "ggn-wh1", shiftId: "night" },
};

/**
 * Deterministic 10-day history so the demo has something to look at. Pattern per employee:
 * offset in minutes from the shift start for each of the last 10 working days (oldest first); null = no check-in;
 * "far" = checked in 1.2 km from the site. Everyone not listed is on time every day.
 */
export const ATTENDANCE_PATTERNS: Record<string, Array<number | null | "far">> = {
  e09: [5, 22, 0, 31, -10, 0, 40, 3, 0, -5], // late 3 times → flagged
  e17: [0, -5, 2, null, 0, 0, 4, -3, 0, 1], // one day missing, no leave → possible loss of pay
  e18: [0, 0, -8, 3, "far", 0, 2, 0, -4, 0], // one check-in outside the geofence
  e10: [0, 18, 0, 0, 0, 0, 0, 0, 0, 0], // late once: not flagged
};

/** Weekly working-hours cap, overtime included (Factories Act, 1948 s.51: 48 h/week). */
export const WEEKLY_HOURS_CAP = 48;
/** Contracted hours a week; hours above this are overtime. */
export const CONTRACT_WEEKLY_HOURS = 40;
/** Minimum rest between the end of one shift and the start of the next (demo policy). */
export const MIN_REST_HOURS = 11;

/**
 * SYNTHETIC pool of people who have said they can cover warehouse shifts during a sale (demo assumption):
 * their skills, hours already worked in the sale week, and when their last shift ends.
 */
export const STAFF_POOL: Array<{ employeeId: string; skills: string[]; hoursThisWeek: number; lastShiftEnd: string }> = [
  { employeeId: "e14", skills: ["picking"], hoursThisWeek: 32, lastShiftEnd: "2026-12-25T13:00:00.000Z" },
  { employeeId: "e17", skills: ["picking"], hoursThisWeek: 40, lastShiftEnd: "2026-12-25T13:00:00.000Z" },
  { employeeId: "e18", skills: ["picking", "packing"], hoursThisWeek: 32, lastShiftEnd: "2026-12-25T08:30:00.000Z" },
  { employeeId: "e19", skills: ["packing"], hoursThisWeek: 46, lastShiftEnd: "2026-12-25T13:00:00.000Z" },
  { employeeId: "e20", skills: ["picking", "inventory"], hoursThisWeek: 24, lastShiftEnd: "2026-12-26T00:30:00.000Z" },
  { employeeId: "e15", skills: ["inventory"], hoursThisWeek: 30, lastShiftEnd: "2026-12-25T13:00:00.000Z" },
  { employeeId: "e16", skills: ["picking"], hoursThisWeek: 45, lastShiftEnd: "2026-12-25T13:00:00.000Z" },
];
/** Skill a picker shift needs. */
export const PICKER_SKILL = "picking";

/** SYNTHETIC annual headcount budgets per department (INR). Customer Success is deliberately tight for the demo. */
export const HEADCOUNT_BUDGETS: Record<string, number> = {
  "sd-eng": 16_000_000,
  "sd-cat": 8_000_000,
  "uc-prod": 18_000_000,
  "uc-cs": 6_275_000,
  "st-fin": 13_500_000,
  "st-hr": 8_500_000,
};
/** Overtime is paid at twice the ordinary rate (Factories Act, 1948 s.59). */
export const OT_MULTIPLIER = 2;
/** Hourly rate = annual salary ÷ 12 ÷ 26 working days ÷ 8 hours (common Indian payroll basis; demo assumption). */
export const PAY_DAYS_PER_MONTH = 26;
/** Loss of pay for a day = monthly salary ÷ 30 (calendar-day basis; demo assumption). */
export const LOP_DIVISOR = 30;

export const EXPENSE_CATEGORIES = ["travel", "meals", "internet", "supplies", "other"] as const;
/** Reimbursements up to this amount… */
export const EXPENSE_AUTO_LIMIT = 2_000;
/** …and spent within this many days are approved by the rules. Anything else: manager, then Finance. */
export const EXPENSE_AUTO_MAX_AGE_DAYS = 30;
/** Older than this can't be claimed. */
export const EXPENSE_MAX_AGE_DAYS = 180;
export const EXPENSE_MAX_AMOUNT = 100_000;
/** Net pay changing by more than this share of the base month is flagged in payroll pre-flight. */
export const PAY_CHANGE_FLAG = 0.1;
