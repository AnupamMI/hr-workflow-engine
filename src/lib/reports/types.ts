// Shared shapes for exports, scheduled reports, the Google Sheets feed and the MCP server. One table model, one
// set of scoping and masking rules (scope.ts), so every way out of the app applies the same limits.
import type { Role } from "@/lib/store/store";

/** Lists and reports you can export from a page (each matches what the page shows). */
export type DatasetId = "employees" | "requests" | "attendance" | "leave_balances" | "payroll" | "hiring" | "audit";
/** Report templates: scheduled from Admin → Reports, fed to Google Sheets and offered to MCP clients. */
export type ReportId = "headcount" | "attendance_exceptions" | "leave_liability" | "hiring_funnel";
export type SourceId = DatasetId | ReportId;

/** How a column is formatted: dates and times become real Excel dates; inr is a rupee amount. */
export type ColumnKind = "text" | "int" | "decimal" | "inr" | "date" | "datetime" | "percent";

/**
 * Columns that hold personal data. name: shown inside the app, initials outside it (Sheets, MCP).
 * salary and contact (email): shown only to HR and to the person themselves, in a download; masked everywhere else.
 */
export type Sensitivity = "name" | "salary" | "contact";

export interface Column {
  key: string;
  header: string;
  kind: ColumnKind;
  sensitive?: Sensitivity;
  /** Width hint in characters for the spreadsheet. */
  width?: number;
}

export type Cell = string | number | boolean | null;

/** One row before masking, and whose data it is (for "your own salary is shown to you"). */
export interface SourceRow {
  cells: Record<string, Cell>;
  owner?: string;
}

/** Who is asking. id is the employee id for employee/manager/HR; "admin" or a key label otherwise. */
export interface Viewer {
  role: Role;
  id: string;
  /** Display name for the export's About sheet and the log. */
  name: string;
}

/**
 * Where the data is going. download: a file from a page. schedule: a SIMULATED email attachment.
 * sheets and mcp leave the app, so names become initials and salary/contact are always masked.
 */
export type Channel = "download" | "schedule" | "sheets" | "mcp";

export type Scope = "self" | "team" | "all";

/** A finished, masked table: everything a CSV or XLSX writer needs, and nothing it shouldn't have. */
export interface Table {
  source: SourceId;
  title: string;
  columns: Column[];
  rows: Cell[][];
  scope: Scope;
  scopeLabel: string;
  /** Headers of columns where at least one value was masked. */
  masked: string[];
  /** On-screen filters that were applied, in words. */
  filters: string[];
  notes: string[];
  generatedAt: string;
  generatedFor: string;
  channel: Channel;
}

export class ReportAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReportAccessError";
  }
}
