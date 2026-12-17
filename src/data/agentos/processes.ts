// Extra B2: "Describe a process → tested workflow". The parser's whole vocabulary is here, visible and editable:
// words it does not find in these lists are reported as "not understood", never guessed.
import type { JobFamily } from "@/lib/engine/types";

export type TriggerKind = "wfh" | "leave" | "document" | "expense" | "overtime" | "training" | "travel" | "equipment";
export type OwnerKind = "mentor" | "manager" | "senior_manager" | "hr" | "finance" | "it";
export type AudienceKind = "all" | "band" | "jobFamily" | "company" | "managers";
export type LimitPeriod = "request" | "week" | "month";

export const TRIGGERS: Array<{ id: TriggerKind; label: string; unit: "days" | "amount"; words: string[] }> = [
  { id: "wfh", label: "Work from home", unit: "days", words: ["wfh", "work from home", "working from home", "remote work", "remote day"] },
  { id: "leave", label: "Leave", unit: "days", words: ["leave", "time off", "day off", "days off", "vacation", "holiday"] },
  { id: "document", label: "Document / letter", unit: "days", words: ["letter", "certificate", "document"] },
  { id: "expense", label: "Expense claim", unit: "amount", words: ["expense", "expenses", "claim", "reimbursement"] },
  { id: "overtime", label: "Overtime", unit: "days", words: ["overtime", "extra shift", "extra hours"] },
  { id: "training", label: "Training / course", unit: "amount", words: ["training", "course", "certification", "conference"] },
  { id: "travel", label: "Business travel", unit: "amount", words: ["travel", "trip", "flight"] },
  { id: "equipment", label: "Equipment", unit: "amount", words: ["equipment", "laptop", "monitor", "hardware"] },
];

/** Who a phrase means. Order matters: longer phrases first. */
export const OWNERS: Array<{ id: OwnerKind; label: string; words: string[] }> = [
  { id: "senior_manager", label: "Manager's manager", words: ["manager's manager", "managers manager", "skip-level", "skip level", "senior manager"] },
  { id: "mentor", label: "Mentor", words: ["mentor", "buddy"] },
  { id: "manager", label: "Manager", words: ["line manager", "reporting manager", "team lead", "manager", "lead"] },
  { id: "finance", label: "Finance", words: ["finance", "accounts"] },
  { id: "hr", label: "HR", words: ["hr", "people team", "hrbp"] },
  { id: "it", label: "IT", words: ["it team", "it", "helpdesk"] },
];

export const AUDIENCES: Array<{ kind: AudienceKind; value?: string; label: string; words: string[] }> = [
  { kind: "band", value: "B1", label: "Band B1 · Associate (interns, trainees, associates)", words: ["interns", "intern", "trainees", "trainee", "associates", "freshers", "juniors"] },
  { kind: "managers", label: "People managers", words: ["managers", "people managers"] },
  { kind: "jobFamily", value: "engineering" satisfies JobFamily, label: "Engineering", words: ["engineers", "developers", "engineering"] },
  { kind: "jobFamily", value: "support" satisfies JobFamily, label: "Support", words: ["support staff", "support"] },
  { kind: "jobFamily", value: "sales" satisfies JobFamily, label: "Sales", words: ["sales"] },
  { kind: "jobFamily", value: "finance" satisfies JobFamily, label: "Finance", words: ["finance team"] },
  { kind: "company", value: "snapdeal", label: "Snapdeal", words: ["snapdeal"] },
  { kind: "company", value: "unicommerce", label: "Unicommerce", words: ["unicommerce"] },
  { kind: "company", value: "stellaro", label: "Stellaro", words: ["stellaro"] },
  { kind: "all", label: "Everyone", words: ["everyone", "all employees", "employees", "staff", "people"] },
];

/** Words that only count when nothing more specific is named ("claim training" is training, not an expense). */
export const GENERIC_TRIGGER_WORDS = ["claim", "document"];

export const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
export const DEFAULT_STEP_SLA_HOURS = 24;

export const PROCESS_EXAMPLES = [
  "Interns need mentor approval for WFH, max 2 days a week.",
  "Engineers can claim training up to ₹20,000 per request, auto-approve up to ₹5,000, then manager and finance approval within 48 hours.",
  "Support staff need manager approval for overtime, max 4 days a month, with 2 days notice.",
];

/** SIMULATED: mentor assignments (the HRIS has no mentor field). Anyone without one falls back to their manager. */
export const MENTORS: Record<string, string> = { e08: "e10", e09: "e10", e18: "e20", e30: "e29" };

/** SIMULATED past work-from-home requests, used only to replay a new WFH process. Decided under the old rule (manager says yes or no). */
export const WFH_HISTORY: Array<{ id: string; employeeId: string; weekOf: string; days: number; noticeDays: number; was: "approved" | "rejected" }> = [
  { id: "WFH-01", employeeId: "e08", weekOf: "2026-11-02", days: 1, noticeDays: 3, was: "approved" },
  { id: "WFH-02", employeeId: "e08", weekOf: "2026-11-16", days: 3, noticeDays: 1, was: "approved" },
  { id: "WFH-03", employeeId: "e09", weekOf: "2026-11-09", days: 2, noticeDays: 2, was: "approved" },
  { id: "WFH-04", employeeId: "e09", weekOf: "2026-11-30", days: 4, noticeDays: 0, was: "rejected" },
  { id: "WFH-05", employeeId: "e18", weekOf: "2026-11-09", days: 2, noticeDays: 5, was: "approved" },
  { id: "WFH-06", employeeId: "e19", weekOf: "2026-11-23", days: 1, noticeDays: 1, was: "approved" },
  { id: "WFH-07", employeeId: "e19", weekOf: "2026-12-07", days: 3, noticeDays: 2, was: "approved" },
  { id: "WFH-08", employeeId: "e30", weekOf: "2026-12-07", days: 2, noticeDays: 4, was: "approved" },
  { id: "WFH-09", employeeId: "e14", weekOf: "2026-11-16", days: 2, noticeDays: 2, was: "approved" },
  { id: "WFH-10", employeeId: "e04", weekOf: "2026-12-07", days: 3, noticeDays: 1, was: "approved" },
];
