// One source for the workflow diagram and the state table: the "How it works" page renders these, and a test
// checks the README carries the same diagram.

export const WORKFLOW_MERMAID = `flowchart TD
    A([Employee submits leave]) --> S[Submitted]
    S --> R{Rules check<br/>automatic}
    R -- needs a person --> P[Pending Approval<br/>owner: manager]
    R -- all rules pass --> AP[Approved]
    R -- a hard rule fails --> RJ[Rejected]
    P -- approves --> AP
    P -- rejects with comment --> RJ
    P -. overdue: reminders,<br/>then escalate .-> P
    AP --> H[HR records it<br/>update balance + notify<br/>owner: HR partner]
    H --> C[Completed]`;

export interface StateRow {
  status: string;
  meaning: string;
  owner: string;
  next: string;
}

export const STATE_TABLE: StateRow[] = [
  { status: "Submitted", meaning: "The employee sent the request; the rules check runs straight away.", owner: "System (automatic)", next: "Approved, Rejected or Pending Approval" },
  { status: "Pending Approval", meaning: "A rule needs a person (e.g. longer than the auto-approve limit, short notice, team clash).", owner: "Employee's manager (HR if the manager is away; escalates up the chain when overdue)", next: "Approved, or Rejected (comment required)" },
  { status: "Approved", meaning: "Approved by the rules or the manager. Not final yet: HR must record it.", owner: "HR partner of the employee's company", next: "Completed" },
  { status: "Rejected", meaning: "Final. Rejected by a hard rule (e.g. not enough balance) or by the approver, with a comment.", owner: "—", next: "—" },
  { status: "Completed", meaning: "Final. HR recorded it: balance deducted, payroll/attendance updated, employee and manager notified.", owner: "—", next: "—" },
];

export const REMINDER_RULES: string[] = [
  "Each person-step (manager approval, HR record) gets a due date when it starts: 24 h by default, 4 h for urgent cases. Admin can change both.",
  "“Simulate time passing” moves the demo clock forward 12 hours. Every step that is past its due date then gets an overdue reminder in the owner's bell (and Admin's), plus an entry in the timeline and activity log.",
  "Reminders repeat on every clock move until the step is done; they stop as soon as it is approved, rejected or recorded.",
  "If a step stays overdue for a further full SLA period, it escalates to the next person in the chain (manager → their manager → HR partner → HR backup), who gets a fresh due date.",
];

export const SIMULATED: string[] = [
  "Every connected system (HRMS, payroll, attendance, email, IT) is simulated in the browser; the calls and their results are logged but nothing leaves your machine.",
  "Notifications are in-app only (the bell); no emails or messages are sent.",
  "Data lives in your browser's localStorage. “Reset demo data” starts over.",
  "The clock is a demo clock: “Simulate time passing” moves it forward without waiting.",
  "“Simulate events” generates random, realistic requests and decisions; people are from a made-up seed of 30 employees across three companies.",
];
