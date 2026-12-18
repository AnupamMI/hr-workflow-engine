// Portal route map and the "who sees what" table. Rendered on /how-it-works and written into README.md by
// scripts/gen-agentos-readme.ts (a test keeps them in step). Backticks mark code in the README; the page shows
// them as code too.

export const ROUTE_MAP: Array<{ portal: string; route: string; what: string }> = [
  { portal: "Public", route: "`/`", what: "Landing page: hero, live workflow, six capabilities (open in place), portals, trust strip" },
  { portal: "Public", route: "`/how-it-works`, `/about`, `/verify`", what: "Diagrams and state table; tools, cost and data; check a document's code" },
  { portal: "Employee", route: "`/app/employee`", what: "Greeting, quick actions, Assistant (chat + mic), balances with “Why?”, my requests, team leave, holidays, documents" },
  { portal: "Employee", route: "`/app/employee/requests`, `/leave`, `/documents`, `/assistant`, `/learning`, `/attendance`, `/pay`", what: "My requests (and one request with `?id=`), apply for leave, one-click documents, Ask HR, my modules and quiz, check-in, payslip and expenses" },
  { portal: "Manager", route: "`/app/manager`", what: "Approvals inbox first, Monday brief counts, team calendar, decisions, team requests" },
  { portal: "Manager", route: "`/app/manager/brief`, `/requests`, `/performance`, `/attendance`, `/expenses`", what: "Monday brief, team requests, review cycle (edit and sign off drafts), attendance corrections, expense approvals" },
  { portal: "HR", route: "`/app/hr`", what: "Today: shortcuts, tasks grouped overdue / today / later, review cards escalated by agents" },
  { portal: "HR", route: "`/app/hr/reviews`, `/requests`, `/hiring` (+ `/hiring/interview`, `/hiring/report`), `/onboarding`, `/learning`, `/performance`, `/workforce`, `/compliance`, `/policy`", what: "Review cards with votes and reasons, all requests, hiring pipeline, joiner tracker, module assignments and completion, review cycle status, staffing and finance, compliance and audit pack, policy studio and gaps" },
  { portal: "Admin", route: "`/app/admin`", what: "Overview metrics with “Why?”" },
  { portal: "Admin", route: "`/app/admin/office`, `/policy`, `/requests`, `/workforce`, `/compliance`, `/templates`, `/assistant`, `/reports`, `/log`, `/settings`", what: "Full Agent Office, policy, requests, workforce, compliance, letter templates, Help bot answers, scheduled reports and the Google Sheets feed, Activity log, SLA and agent settings" },
  { portal: "Platform", route: "`/app/platform`", what: "Console: event board and hash-chain check, agent health, red-team, API health, load test, self-healing log, LLM provider" },
  { portal: "Platform", route: "`/app/platform/events`, `/app/platform/api`", what: "Event board feed and incident replay; API reference, demo key and Try-it" },
];

export const VISIBILITY_COLUMNS = ["Employee", "Manager", "HR", "Admin", "Platform"] as const;

export const VISIBILITY: Array<{ what: string; cells: [string, string, string, string, string] }> = [
  { what: "Requests", cells: ["Own", "Own + direct reports", "All", "All", "— (opens Admin)"] },
  { what: "Outcomes and “Why?”", cells: ["Yes", "Yes", "Yes", "Yes", "—"] },
  { what: "Agent names, votes, feed", cells: ["**Never**: shown as “Pravah (automatic)”", "**Never**: recommendations with reasons only", "Review cards with votes and reasons", "Full Agent Office", "Event board, agent health"] },
  { what: "Help chat text", cells: ["Own chats", "Only while a non-confidential chat is escalated to them; never confidential topics", "Only while they are the assigned handler (incl. escalations and backup)", "Never: topic labels and bot metrics only", "Never"] },
  { what: "Pay amounts", cells: ["Own payslip, hidden until asked", "—", "Payroll pre-flight and budgets", "Payroll pre-flight and budgets", "—"] },
  { what: "Team pulse themes", cells: ["—", "Team level, hidden below 5 responses", "—", "—", "—"] },
  { what: "Activity log", cells: ["Own requests", "Own + team's requests", "All requests", "All requests + global log", "Hash-chained event board"] },
  { what: "API keys, LLM provider", cells: ["—", "—", "—", "—", "Demo key; provider and model only, never secrets"] },
];

export const VISIBILITY_NOTES = [
  "Employees never see agent internals. In the Employee and Manager portals an agent's action reads as “Pravah (automatic)”, outcomes read “Approved automatically”, and every decision keeps its “Why?”.",
  "Help-chat text follows the current handler: when a chat is re-assigned, the previous handler loses access. Request lists show “Help chat · <topic>” (confidential ones: “Confidential help chat”), never the text. Tested in src/lib/engine/__tests__/bot.test.ts.",
  "The audit log stores metadata only: never chat text, exception or correction reasons, full phone numbers or coordinates.",
];
