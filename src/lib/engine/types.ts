// Domain + state types for the HR workflow engine. Pure data: everything here is JSON-serialisable.

/** ISO calendar date, e.g. "2026-12-17". */
export type ISODate = string;
/** ISO timestamp, e.g. "2026-12-17T09:30:00.000Z". */
export type ISODateTime = string;

export interface Company {
  id: string;
  name: string;
  city: string;
  /** HR business partner who owns exceptions for this company. */
  hrPartnerId: string;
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

export type SystemId = "hris" | "it" | "payroll" | "learning" | "email" | "voice";

export interface WorkflowStep {
  id: string;
  name: string;
  system: SystemId;
  /** Connector operation name. */
  action: string;
  /** Locked steps are core to the workflow and cannot be disabled in the rule editor. */
  locked?: boolean;
}

/**
 * low: rules decide; precedent may auto-approve exceptions.
 * medium: rules decide; exceptions always go to a person.
 * high: a person must approve every request, even when all rules pass.
 */
export type RiskTier = "low" | "medium" | "high";

/** Conditions that raise a single request to a higher tier (e.g. a salary change is always high). */
export type RiskCondition = "salary_change" | "termination" | "disciplinary";

export interface RiskOverride {
  condition: RiskCondition;
  tier: RiskTier;
  label: string;
}

export interface WorkflowDefinition {
  id: WorkflowId;
  name: string;
  trigger: EventType;
  description: string;
  risk: RiskTier;
  riskOverrides?: RiskOverride[];
  rules: RuleId[];
  steps: WorkflowStep[];
}

// -------------------------------------------------------------------- rules

export type RuleId =
  | "leave.validDates"
  | "leave.balance"
  | "leave.overlap"
  | "leave.maxDays"
  | "leave.teamClash"
  | "leave.notice"
  | "leave.saleMode"
  | "document.autoIssue"
  | "document.eligibility"
  | "document.duplicate"
  | "joiner.salaryBand"
  | "joiner.budget"
  | "mover.salaryBand"
  | "mover.managerValid"
  | "leaver.noticeServed"
  | "ai.confidence"
  | "risk.humanRequired"
  | "control.switchedOff"
  | "bot.handoff"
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
  /** Hours an approver has before a case escalates to the next person. */
  sla: {
    normalHours: number;
    urgentHours: number;
  };
  /** Auto-approve low-risk exceptions that HR has consistently approved before. Never auto-rejects. */
  precedent: {
    enabled: boolean;
    minCases: number;
    minApprovalRate: number;
    /** Leave requests within this many days of each other count as similar. */
    daysTolerance: number;
  };
  /** Urgent sick/emergency leave that hits an exception is approved provisionally and reviewed by HR later. */
  provisional: {
    enabled: boolean;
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
  /** Set when a ledger exception turned this rule into a pass. */
  exceptionId?: string;
}

export type Decision = "approve" | "reject" | "exception";

export interface RuleCheck {
  decision: Decision;
  results: RuleResult[];
  /** Config values at evaluation time, so learning only counts overrides of the current setting. */
  configSnapshot: RuleConfig["leave"] & { autoIssue: boolean };
  checkedAt: ISODateTime;
  /** The policy version the decision was made under. */
  policyVersion?: string;
}

// ----------------------------------------------------------------- requests

export type RequestType = "leave" | "document" | "joiner" | "mover" | "leaver" | "query";

/** The official lifecycle: Submitted → Pending Approval → Approved / Rejected → Completed. */
export type RequestStatus = "submitted" | "pending_approval" | "approved" | "rejected" | "completed";

/** Which person-owned step a request is waiting on. */
export type StepStage = "approval" | "record";

export type Outcome =
  | "auto_approved"
  | "auto_rejected"
  | "auto_completed"
  | "precedent_approved"
  | "provisional_approved"
  | "hr_approved"
  | "hr_rejected"
  | "hr_reversed";

export type TimelineStage =
  | "submitted"
  | "rules_checked"
  | "auto_completed"
  | "sent_to_hr"
  | "escalated"
  | "precedent_approved"
  | "provisional_approved"
  | "hr_reviewed"
  | "reversed"
  | "hr_decided"
  | "actions_executed"
  | "completed"
  | "approved"
  | "recorded"
  | "reminder"
  | "called"
  | "rejected";

export interface TimelineEntry {
  stage: TimelineStage;
  at: ISODateTime;
  note: string;
  /** Set when this event changed the request's status. */
  status?: RequestStatus;
}

export type DocumentType = "experience_letter" | "salary_certificate" | "offer_letter" | "relieving_letter" | "noc";

export interface DocumentTemplate {
  title: string;
  /** Letter text with {{placeholders}}. */
  body: string;
  updatedAt?: ISODateTime;
  updatedBy?: string;
}

export interface LeavePayload {
  kind: "leave";
  leaveType: LeaveType;
  startDate: ISODate;
  endDate: ISODate;
  days: number;
  reason: string;
  /** Employee marked this as an emergency (urgent, may be approved provisionally). */
  emergency?: boolean;
  emergencyKind?: EmergencyKind;
}

export type EmergencyKind = "medical" | "family" | "accident";

/** A phone call about a request. Numbers are stored masked only. */
export interface CallRecord {
  at: ISODateTime;
  /** Who placed it: a person's name, or "System (auto-call)". */
  by: string;
  to: { id: string; name: string; role: string };
  /** Masked, e.g. +91-9XXXX-X0012. The full number is never stored. */
  phone: string;
  outcome: "connected" | "no_answer" | "simulated";
  auto: boolean;
  /** Which step it was about (stage + due time), so auto-calls happen once per step. */
  stepKey?: string;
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
  reason: "resignation" | "termination" | "disciplinary" | "retirement" | "contract_end";
}

export interface QueryPayload {
  kind: "query";
  /** Free text for "Ask HR" queries. Empty for help-bot tickets: their messages live in the conversation only. */
  text: string;
  classification: AIClassification;
  /** Set when the help bot handed a conversation to a person. */
  conversationId?: string;
  /** Only the employee and the assigned HR handler may see it; never routed to the employee's manager. */
  confidential?: boolean;
  handoff?: HandoffSummary;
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

export type Priority = "normal" | "urgent";

export type ApproverRole = "hr_partner" | "backup" | "hr_lead" | "manager" | "senior_manager";

export interface Approver {
  id: string;
  name: string;
  role: ApproverRole;
}

export interface Escalation {
  at: ISODateTime;
  from: Approver | null;
  to: Approver;
  reason: "sla_breach" | "approver_unavailable";
  note: string;
}

export interface PrecedentMatch {
  requestIds: string[];
  approved: number;
  total: number;
}

export interface ProvisionalReview {
  status: "pending" | "confirmed" | "reversed";
  reviewedBy?: string;
  reviewedAt?: ISODateTime;
  comment?: string;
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
  riskTier: RiskTier;
  /** Why the tier is higher than the workflow default, if it is. */
  riskReason?: string;
  priority: Priority;
  /** Who should act on it now (set while waiting for a person). */
  assignee?: Approver;
  /** When the current approver's time runs out. */
  slaDueAt?: ISODateTime;
  /** Set when the SLA ran out and there was nobody further up the chain. */
  slaBreachedAt?: ISODateTime;
  escalations: Escalation[];
  /** The person-owned step it is waiting on: manager approval, or HR recording the approved leave. */
  stage?: StepStage;
  /** HR recorded the approved leave (balance updated, people notified). */
  record?: { by: string; at: ISODateTime };
  /** Overdue reminders sent for the current step. */
  /** Phone calls about this request (masked numbers). */
  calls?: CallRecord[];
  reminders?: number;
  /** Set when auto-approved on the strength of similar past HR decisions. */
  precedent?: PrecedentMatch;
  /** Set when approved provisionally (urgent leave); HR reviews it afterwards. */
  provisional?: ProvisionalReview;
}

// ------------------------------------------------------------------- logs

export type ActorType = "employee" | "manager" | "hr" | "admin" | "system" | "ai";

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
  /** Status change, for the activity log. */
  fromStatus?: RequestStatus | null;
  toStatus?: RequestStatus;
  comment?: string;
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
  /** e.g. SNA/HR/2026/0012 */
  refNo: string;
  /** e.g. 7KQ3-PX9M; anyone can check it on the Verify page. */
  verificationCode: string;
  /** Title and filled text as issued; later template edits don't change it. CTC is masked. */
  title: string;
  body: string;
  companyId: string;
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
  /** Letter templates (Admin → Templates). */
  templates: Record<DocumentType, DocumentTemplate>;
  /** AgentOS: event board, agent messages, actions, flags (see src/lib/agents). */
  agentos: import("@/lib/agents/types").AgentOSState;
  /** Policy versions (with golden-checked diffs) and the per-person exception ledger. */
  policyBook: import("@/lib/policy/types").PolicyBook;
  /** Attendance, corrections, staffing offers, expenses (src/lib/workforce). */
  workforce: import("@/lib/workforce/types").WorkforceState;
  /** Compliance calendar: filings done, policy acknowledgements, certificates (src/lib/compliance). */
  compliance: import("@/lib/compliance/calendar").ComplianceState;
  /** Off switches per automation and per agent, with owners and a change log (src/lib/controls). Absent = launch defaults. */
  controls?: import("@/lib/controls/switches").ControlsState;
  /** Scheduled reports and their SIMULATED outbox (src/lib/reports). Absent = defaults, all off. */
  reports?: import("@/lib/reports/schedule").ReportsState;
  itAccounts: ITAccount[];
  payroll: PayrollRecord[];
  dismissedSuggestions: string[];
  /** HR staff marked as away, with who covers for them. */
  hrAvailability: Record<string, HRAvailability>;
  bot: BotConfig;
  conversations: Conversation[];
  /** In-app notifications (the bell). */
  notifications: AppNotification[];
  /** "Simulate time passing" moves the demo clock forward by this much. */
  clockOffsetMs: number;
}

export interface HRAvailability {
  onLeave: boolean;
  backupId: string | null;
  since?: ISODateTime;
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

// ---------------------------------------------------------------- help bot

export interface FaqEntry {
  /** Policy section id, cited in answers, e.g. "LV-2". */
  id: string;
  section: string;
  title: string;
  keywords: string[];
  /** May contain {placeholders} filled from live settings. */
  answer: string;
}

export interface SensitiveTopic {
  id: string;
  label: string;
  keywords: string[];
  /** Confidential topics go only to HR and the bot gives nothing but an acknowledgement. */
  confidential: boolean;
}

export interface BotConfig {
  /** Below this the bot hands over instead of guessing. */
  confidenceThreshold: number;
  faqs: FaqEntry[];
  sensitiveTopics: SensitiveTopic[];
  frustrationKeywords: string[];
}

export type BotIntent =
  | "greeting"
  | "thanks"
  | "leave_balance"
  | "apply_leave"
  | "request_status"
  | "get_document"
  | "holiday_list"
  | "policy_question"
  | "salary_info"
  | "talk_to_person"
  | "unknown";

export type ChipId =
  | "leave_balance"
  | "apply_leave"
  | "request_status"
  | "salary_certificate"
  | "holiday_list"
  | "policy_question"
  | "talk_to_person";

export type HandoffReason = "low_confidence" | "sensitive_topic" | "user_request" | "repeated_failure" | "frustration";

export interface HandoffSummary {
  intent: string;
  reason: string;
  topic?: string;
  details: string[];
  botTried: string[];
  messageCount: number;
  confidential: boolean;
}

export type ChatCard =
  | {
      kind: "confirm_leave";
      actionId: string;
      input: { employeeId: string; leaveType: LeaveType; startDate: ISODate; endDate: ISODate; reason?: string; emergency?: boolean };
      days: number;
      /** What the rules say would happen right now (not a promise). */
      verdict: Decision;
      verdictReasons: string[];
      status: "pending" | "confirmed" | "cancelled";
      requestId?: string;
    }
  | { kind: "confirm_document"; actionId: string; documentType: DocumentType; maskedSalary: string; status: "pending" | "confirmed" | "cancelled"; requestId?: string }
  | { kind: "balances"; available: LeaveBalances; pending: LeaveBalances }
  | { kind: "requests"; requestIds: string[] }
  | { kind: "holidays"; holidays: Holiday[] }
  | { kind: "policy"; faqId: string; section: string }
  | { kind: "handoff"; ticketId: string; confidential: boolean }
  | { kind: "emergency_call"; requestId?: string; toId: string; toName: string; toRole: string; phoneMasked: string };

export interface ChatMessage {
  id: string;
  at: ISODateTime;
  from: "employee" | "bot" | "handler";
  /** Handler's name for human replies. */
  author?: string;
  text: string;
  card?: ChatCard;
  chips?: ChipId[];
  /** Which intent the bot understood (employee messages only). */
  intent?: BotIntent;
  /** What the bot did, in a few words (bot messages only) — feeds the hand-off summary. */
  botAction?: string;
}

export interface Conversation {
  id: string;
  employeeId: string;
  startedAt: ISODateTime;
  updatedAt: ISODateTime;
  status: "bot" | "with_human" | "resolved";
  messages: ChatMessage[];
  /** Times the bot could not help (unknown policy, unclear input). Two → hand over. */
  failures: number;
  /** Slot-filling: the bot asked a follow-up question. */
  awaiting?: { kind: "leave_dates"; leaveType: LeaveType; emergency: boolean };
  handoff?: {
    ticketId: string;
    reason: HandoffReason;
    topic?: string;
    confidential: boolean;
    at: ISODateTime;
    summary: HandoffSummary;
  };
  firstHumanReplyAt?: ISODateTime;
  resolvedAt?: ISODateTime;
  resolvedBy?: "bot" | "human";
}

// ------------------------------------------------------------ notifications

export type NotificationKind = "status" | "task" | "overdue" | "escalated";

export interface AppNotification {
  id: string;
  at: ISODateTime;
  /** Employee id of the recipient, or "admin". */
  to: string;
  kind: NotificationKind;
  title: string;
  body: string;
  requestId?: string;
  /** In-app page to open (e.g. "/app/manager/performance"). */
  link?: string;
  read: boolean;
}
