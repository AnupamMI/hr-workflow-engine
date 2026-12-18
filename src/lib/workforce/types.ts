// Workforce: attendance (geofenced check-in, optional opt-in liveness, corrections), staffing, finance.
import type { ISODate, ISODateTime } from "@/lib/engine/types";

export type AttendanceStatus = "present" | "late" | "outside" | "remote";

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  date: ISODate;
  at: ISODateTime;
  siteId: string;
  shiftId: string;
  /** Distance to the site in metres (rounded). The coordinates themselves are never stored. */
  distanceM?: number;
  status: AttendanceStatus;
  minutesLate?: number;
  /** Optional, opt-in "same person" check (SIMULATED). Only the result is kept; never an image. */
  selfie?: "passed" | "failed";
  source: "check_in" | "history";
}

export type RegularisationKind = "missing" | "outside" | "late";

export interface Regularisation {
  id: string;
  employeeId: string;
  date: ISODate;
  kind: RegularisationKind;
  /** Shown to the employee and their approver only; not written to the audit log. */
  reason: string;
  status: "pending" | "approved" | "rejected";
  requestedAt: ISODateTime;
  decidedBy?: string;
  decidedAt?: ISODateTime;
}

export interface WorkforceState {
  attendance: AttendanceRecord[];
  regularisations: Regularisation[];
  /** Id counter for workforce records (kept apart from request ids). */
  seq: number;
  offers: import("./staffing").ShiftOffer[];
  temps: import("./staffing").TempRequest[];
  /** On while a sale is short-staffed: warehouse leave in the window needs a person. */
  saleMode?: import("./staffing").SaleMode;
  expenses: import("./finance").Expense[];
}
