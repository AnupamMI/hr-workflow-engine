// Domain + state types for the HR workflow engine. Pure data: everything here is JSON-serialisable.

/** ISO calendar date, e.g. "2026-12-17". */
export type ISODate = string;
/** ISO timestamp, e.g. "2026-12-17T09:30:00.000Z". */
export type ISODateTime = string;

export interface Company {
  id: string;
  name: string;
  city: string;
}

export interface Department {
  id: string;
  companyId: string;
  name: string;
}

export type EmployeeStatus = "active" | "notice" | "left";

export interface Employee {
  id: string;
  name: string;
  email: string;
  title: string;
  /** Job family used for role-based course assignment. */
  jobFamily: JobFamily;
  companyId: string;
  departmentId: string;
  managerId: string | null;
  bandId: string;
  /** Annual CTC in INR. */
  salary: number;
  joinDate: ISODate;
  lastDay?: ISODate;
  location: string;
  status: EmployeeStatus;
  /** True for people who can act in the HR role. */
  isHR?: boolean;
}

export type JobFamily = "engineering" | "product" | "operations" | "sales" | "finance" | "hr" | "support";

export type LeaveType = "annual" | "sick" | "casual";

export type LeaveBalances = Record<LeaveType, number>;

export interface Holiday {
  date: ISODate;
  name: string;
}

export interface LeavePolicy {
  annualEntitlement: LeaveBalances;
  /** Leave types that do not need advance notice (e.g. sick leave). */
  noticeExempt: LeaveType[];
  countWeekends: boolean;
  description: string[];
}

export interface SalaryBand {
  id: string;
  name: string;
  min: number;
  max: number;
}

// ---------------------------------------------------------------- workflows

export type EventType =
  | "leave.requested"
  | "document.requested"
  | "employee.joined"
  | "employee.moved"
  | "employee.left"
  | "query.submitted";

export type WorkflowId = "leave" | "document" | "joiner" | "mover" | "leaver" | "query";

export type SystemId = "hris" | "it" | "payroll" | "learning" | "email";

export interface WorkflowStep {
  id: string;
  name: string;
  system: SystemId;
  /** Connector operation name. */
  action: string;
  /** Locked steps are core to the workflow and cannot be disabled in the rule editor. */
  locked?: boolean;
}

export interface WorkflowDefinition {
  id: WorkflowId;
  name: string;
  trigger: EventType;
  description: string;
  rules: RuleId[];
  steps: WorkflowStep[];
}

// -------------------------------------------------------------------- rules

export type RuleId =
  | "leave.validDates"
  | "leave.balance"
  | "leave.maxDays"
  | "leave.teamClash"
  | "leave.notice"
  | "document.autoIssue"
  | "document.eligibility"
  | "joiner.salaryBand"
  | "mover.salaryBand"
  | "mover.managerValid"
  | "leaver.noticeServed"
  | "ai.confidence"
  | "connector.failed";

export interface RuleConfig {
  leave: {
    autoApproveMaxDays: number;
    teamClashLimit: number;
    minNoticeDays: number;
  };
  documents: {
    autoIssue: boolean;
  };
  ai: {
    confidenceThreshold: number;
  };
  learning: {
    overrideThreshold: number;
  };
  /** workflowId -> stepId -> enabled. Missing means enabled. */
  steps: Record<string, Record<string, boolean>>;
}

/** What a failing rule does to the request. */
export type RuleOutcome = "pass" | "reject" | "exception";

export interface RuleResult {
  ruleId: RuleId;
  label: string;
  outcome: RuleOutcome;
  /** Plain-language explanation, e.g. "Needs 7 days' notice, request gives 3". */
  message: string;
  expected?: string;
  actual?: string;
  /** Raw numbers for learning suggestions. */
  value?: number;
  threshold?: number;
}

export type Decision = "approve" | "reject" | "exception";

export interface RuleCheck {
  decision: Decision;
  results: RuleResult[];
  /** Config values at evaluation time, so learning only counts overrides of the current setting. */
  configSnapshot: RuleConfig["leave"] & { autoIssue: boolean };
  checkedAt: ISODateTime;
}

// ----------------------------------------------------------------- requests

export type RequestType = "leave" | "document" | "joiner" | "mover" | "leaver" | "query";

export type RequestStatus = "in_progress" | "pending_hr" | "completed" | "rejected";

export type Outcome =
  | "auto_approved"
  | "auto_rejected"
  | "auto_completed"
  | "hr_approved"
  | "hr_rejected";

export type TimelineStage =
  | "submitted"
  | "rules_checked"
  | "auto_completed"
  | "sent_to_hr"
  | "hr_decided"
  | "actions_executed"
  | "completed"
  | "rejected";

export interface TimelineEntry {
  stage: TimelineStage;
  at: ISODateTime;
  note: string;
}

export type DocumentType = "experience_letter" | "salary_certificate";

export interface LeavePayload {
  kind: "leave";
  leaveType: LeaveType;
  startDate: ISODate;
  endDate: ISODate;
  days: number;
  reason: string;
}

export interface DocumentPayload {
  kind: "document";
  documentType: DocumentType;
  purpose: string;
}

export interface JoinerPayload {
  kind: "joiner";
  name: string;
  email: string;
  title: string;
  jobFamily: JobFamily;
  companyId: string;
  departmentId: string;
  managerId: string;
  bandId: string;
  salary: number;
  startDate: ISODate;
  location: string;
}

export interface MoverPayload {
  kind: "mover";
  moveType: "transfer" | "promotion";
  newTitle?: string;
  newDepartmentId?: string;
  newManagerId?: string;
  newBandId?: string;
  newSalary?: number;
  newJobFamily?: JobFamily;
  effectiveDate: ISODate;
  /** Snapshot of the old values, filled by the engine. */
  previous?: {
    title: string;
    departmentId: string;
    managerId: string | null;
    bandId: string;
    salary: number;
    jobFamily: JobFamily;
  };
}

export interface LeaverPayload {
  kind: "leaver";
  lastDay: ISODate;
  reason: "resignation" | "termination" | "retirement" | "contract_end";
}

export interface QueryPayload {
  kind: "query";
  text: string;
  classification: AIClassification;
}

export type RequestPayload =
  | LeavePayload
  | DocumentPayload
  | JoinerPayload
  | MoverPayload
  | LeaverPayload
  | QueryPayload;

export interface SuggestedAction {
  action: "approve" | "reject" | "review";
  reason: string;
}

export interface HRDecision {
  decision: "approve" | "reject";
  comment: string;
  by: string;
  at: ISODateTime;
}

export interface HRRequest {
  id: string;
  type: RequestType;
  event: EventType;
  employeeId: string;
  /** Who submitted (employee id or "hr"/"system"). */
  submittedBy: string;
  submittedAt: ISODateTime;
  completedAt?: ISODateTime;
  status: RequestStatus;
  outcome?: Outcome;
  payload: RequestPayload;
  ruleCheck?: RuleCheck;
  /** Plain-language reasons the request went to HR (empty if none). */
  exceptionReasons: string[];
  /** Rule ids that sent it to HR. */
  exceptionRuleIds: RuleId[];
  suggestedAction?: SuggestedAction;
  hrDecision?: HRDecision;
  /** True when any human decision was needed after submission. */
  humanTouched: boolean;
  timeline: TimelineEntry[];
  /** Step ids already executed successfully (for retry after connector failure). */
  completedSteps: string[];
  /** Origin request when created from an AI-classified query. */
  sourceRequestId?: string;
}

// ------------------------------------------------------------------- logs

export type ActorType = "employee" | "hr" | "admin" | "system" | "ai";

export interface Actor {
  type: ActorType;
  id: string;
  name: string;
}

export interface AuditEntry {
  id: string;
  at: ISODateTime;
  actor: Actor;
  action: string;
  detail: string;
  requestId?: string;
  ruleId?: RuleId;
  system?: SystemId;
}

export interface IntegrationLogEntry {
  id: string;
  at: ISODateTime;
  system: SystemId;
  operation: string;
  requestId: string;
  employeeId: string;
  status: "success" | "failed" | "skipped";
  durationMs: number;
  detail: string;
  simulated: true;
}

export interface Task {
  id: string;
  requestId: string;
  /** Employee id, or a team queue such as "it", "payroll", "hr". */
  assignee: string;
  title: string;
  dueDate: ISODate;
  status: "open" | "done";
  createdAt: ISODateTime;
  doneAt?: ISODateTime;
}

export interface CourseAssignment {
  employeeId: string;
  courseId: string;
  courseName: string;
  requestId: string;
  assignedAt: ISODateTime;
}

export interface IssuedDocument {
  id: string;
  employeeId: string;
  requestId: string;
  documentType: DocumentType;
  issuedAt: ISODateTime;
}

export interface ITAccount {
  employeeId: string;
  username: string;
  active: boolean;
  laptopId: string | null;
  accessGroups: string[];
}

export interface PayrollRecord {
  employeeId: string;
  bandId: string;
  salary: number;
  active: boolean;
}

// -------------------------------------------------------------- learning

export interface RuleSuggestion {
  /** Stable key: rule + current value + proposed value. */
  id: string;
  ruleId: RuleId;
  configPath: "leave.autoApproveMaxDays" | "leave.teamClashLimit" | "leave.minNoticeDays" | "documents.autoIssue";
  currentValue: number | boolean;
  proposedValue: number | boolean;
  overrideCount: number;
  requestIds: string[];
  message: string;
}

// -------------------------------------------------------------------- AI

export interface AIClassification {
  workflow: WorkflowId | "unknown";
  confidence: number;
  leaveType?: LeaveType;
  documentType?: DocumentType;
  startDate?: ISODate;
  endDate?: ISODate;
  matchedKeywords: string[];
  explanation: string;
}

// ----------------------------------------------------------------- state

export interface AppState {
  schemaVersion: number;
  seededAt: ISODateTime;
  seq: number;
  companies: Company[];
  departments: Department[];
  employees: Employee[];
  balances: Record<string, LeaveBalances>;
  holidays: Holiday[];
  policy: LeavePolicy;
  salaryBands: SalaryBand[];
  workflows: WorkflowDefinition[];
  config: RuleConfig;
  requests: HRRequest[];
  audit: AuditEntry[];
  integrations: IntegrationLogEntry[];
  tasks: Task[];
  courses: CourseAssignment[];
  documents: IssuedDocument[];
  itAccounts: ITAccount[];
  payroll: PayrollRecord[];
  dismissedSuggestions: string[];
}

/** Execution context passed to every engine command. */
export interface EngineContext {
  now: ISODateTime;
  actor: Actor;
  /** 0..1 chance that a connector call fails (simulator only). Default 0. */
  failureRate?: number;
  /** Random source in [0,1). Defaults to Math.random. */
  random?: () => number;
}
