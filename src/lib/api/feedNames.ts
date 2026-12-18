import type { ReportId } from "@/lib/reports/types";

/** URL names of the reports the Google Sheets feed serves (/api/reports/<name>.csv). Plain data: safe in pages. */
export const FEED_NAMES: Record<string, ReportId> = {
  headcount: "headcount",
  "attendance-exceptions": "attendance_exceptions",
  "leave-liability": "leave_liability",
  "hiring-funnel": "hiring_funnel",
};
