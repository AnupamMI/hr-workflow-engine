// AgentOS documentation content, shared by /how-it-works and /about (the README mirrors it).
// Every feature carries a status: Built (in this demo, tested), Designed (specified, not built), Roadmap (later).

/** The 18 agents in four groups, for the top-level architecture diagram (a test checks it matches the roster). */
export const AGENT_GROUPS: Array<{ id: string; name: string; what: string; agents: string[] }> = [
  { id: "GC", name: "Core", what: "route · run · rule", agents: ["Chief", "Workflow", "Policy"] },
  { id: "GP", name: "People", what: "employee-facing", agents: ["Helpdesk", "Pulse", "Meetings", "Org", "Performance"] },
  { id: "GT", name: "Talent", what: "hire → onboard → grow", agents: ["Recruiter", "Scheduler", "Interviewer", "Identity check", "Verifier", "Onboarding", "Learning"] },
  { id: "GS", name: "System", what: "watch · report · feeds", agents: ["Auditor", "Analyst", "Ops liaison"] },
];

const groupNode = (g: (typeof AGENT_GROUPS)[number]) => `    ${g.id}["${g.name} · ${g.agents.length}<br/>${g.agents.join(" · ")}"]`;

/** Top of the README and /how-it-works: core → agents → Agent Office, with connectors and the API at the side. */
export const OVERVIEW_MERMAID = `flowchart LR
  API["REST API<br/>x-api-key · Idempotency-Key"]
  subgraph CORE["Core"]
    direction TB
    WF["Workflow engine<br/>statuses · SLAs · tasks"]
    POL["Policy as software<br/>versions · golden tests · rollback"]
    BOARD[("Event board<br/>hash-chained")]
  end
  subgraph AGENTS["18 agents · rule tables · least privilege"]
    direction TB
${AGENT_GROUPS.map(groupNode).join("\n")}
  end
  OFFICE["Agent Office<br/>feed · votes · review cards · replay"]
  CONN["Connectors · SIMULATED<br/>HR system · payroll · IT · learning · email · calls"]
  API --> WF
  WF -- checks --> POL
  WF -- events --> BOARD
  BOARD --> AGENTS
  AGENTS -- "permitted tools" --> WF
  AGENTS --> OFFICE
  WF <-.-> CONN`;

/** How one incident moves from an event to the audit log. */
export const INCIDENT_MERMAID = `flowchart TD
  EV(["Event on the board<br/>engine · API · SIMULATED feed"]) --> CH["Chief routes it<br/>by event type"]
  CH --> AG["Agents decide<br/>from their rule tables"]
  AG --> RZ{"Red zone?<br/>termination · pay change<br/>harassment · legal"}
  RZ -- "yes: no vote" --> CARD
  RZ -- no --> NV{"2+ agents involved<br/>or a risk tag?"}
  NV -- no --> ACT
  NV -- yes --> V["Vote<br/>each agent: risk 0–1 + reason<br/>fixed weights"]
  V --> T{"Tally"}
  T -- "weighted risk below threshold (0.7)" --> SET["Agents settle"]
  T -- "risk ≥ threshold<br/>or spread ≥ 0.6<br/>or fewer than 2 votes" --> CARD["Review card<br/>+ escalation call · SIMULATED"]
  CARD --> HUM["A person decides"]
  SET --> ACT["Actions<br/>through permitted tools only"]
  HUM --> ACT
  ACT --> LOG[("Audit log<br/>+ hash-chained board")]`;

/** Hiring: what the agents produce, and who decides. */
export const HIRING_MERMAID = `flowchart LR
  EVD["Evidence<br/>interview answers<br/>(voice or text)"] --> RUB["Rubric<br/>0–4 per point<br/>with the quoted sentence"]
  RUB --> VER["Verify<br/>claimed skills vs evidence<br/>mismatches flagged"]
  VER --> REP["Report<br/>scores · evidence · flags"]
  REP --> HR(["HR sign-off<br/>a person decides"])`;

export const LAYERS = [
  {
    name: "1 · Experience",
    what: "Pages for each role (Employee, Manager, HR, Admin), the Help bot with voice, the Agent Office, and the REST API. They read state and call engine commands; they never change data directly.",
  },
  {
    name: "2 · Agents",
    what: "18 rule-based agents on a hash-chained event board. Each listens to event types, acts only through tools its role allows, and votes on risky incidents. They recommend and route; they never override a rule or a person.",
  },
  {
    name: "3 · Engine",
    what: "Deterministic workflow engine: versioned policy rules, golden scenarios, statuses, SLAs, tasks, attendance, staffing and finance checks, and an append-only audit log. Every command is (state, input, who, when) → new state.",
  },
];

export const ARCH_MERMAID = `flowchart TB
  subgraph X["1 · Experience"]
    UI["Role pages<br/>Employee · Manager · HR · Admin"]
    BOT["Help bot + voice<br/>(browser speech)"]
    OFF["Agent Office<br/>scenarios · votes · replay"]
    API["REST API<br/>zod · x-api-key · Idempotency-Key"]
  end
  subgraph A["2 · Agents"]
    BOARD[("Event board<br/>hash-chained")]
    AG["18 agents<br/>rule tables, least privilege"]
    VOTE["Consensus<br/>weighted risk vs 0.7"]
    RAIL["Safety rails<br/>caps · loops · red zones"]
  end
  subgraph E["3 · Engine"]
    RULES["Policy rules<br/>versions · golden · overrides"]
    WF["Workflow<br/>statuses · SLAs · tasks"]
    WFM["Attendance · staffing · finance"]
    AUD[("Audit log<br/>metadata only")]
  end
  LLM["Optional LLM<br/>phrasing only, masked"]
  UI --> WF
  BOT --> WF
  API --> WF
  OFF --> BOARD
  WF --> RULES
  WF --> WFM
  WF --> AUD
  WF -- events --> BOARD
  BOARD --> AG
  AG --> VOTE
  AG -- tools --> WF
  RAIL -.guards.- AG
  VOTE -- "≥ threshold" --> UI
  AG -.-> LLM`;

export const ER_CORE_MERMAID = `erDiagram
  COMPANY ||--o{ DEPARTMENT : has
  COMPANY ||--o{ EMPLOYEE : employs
  DEPARTMENT ||--o{ EMPLOYEE : "works in"
  EMPLOYEE ||--o{ EMPLOYEE : manages
  EMPLOYEE ||--o{ HR_REQUEST : submits
  EMPLOYEE ||--o{ POLICY_EXCEPTION : "may have"
  EMPLOYEE ||--o{ POLICY_ACK : acknowledges
  HR_REQUEST ||--o{ TASK : creates
  HR_REQUEST ||--o| ISSUED_DOCUMENT : issues
  HR_REQUEST }o--|| POLICY_VERSION : "checked under"
  HR_REQUEST ||--o{ AUDIT_ENTRY : "logged in"
  COMPANY ||--o{ COMPANY_OVERRIDE : sets
  POLICY_VERSION ||--o{ COMPANY_OVERRIDE : includes
  POLICY_VERSION ||--o{ POLICY_CLAUSE : includes
  POLICY_VERSION ||--o{ PROCESS_SPEC : includes
  POLICY_CLAUSE ||--o{ GAP_QUESTION : answers
  HR_REQUEST {
    string id
    string type
    string status
    string policyVersion
  }
  POLICY_VERSION {
    string id
    json rules
    json overrides
    json clauses
    json processes
  }
  GAP_QUESTION {
    string text "masked, who asked is not stored"
    string resolvedBy
  }`;

export const ER_AGENTS_MERMAID = `erDiagram
  HR_REQUEST ||--o{ AGENT_EVENT : raises
  INCIDENT ||--|{ AGENT_EVENT : groups
  INCIDENT ||--o{ AGENT_MESSAGE : threads
  INCIDENT ||--o{ ACTION_RECORD : "tool calls"
  INCIDENT ||--o{ BALLOT : "may open"
  BALLOT ||--o{ VOTE : collects
  INCIDENT ||--o{ ARTIFACT : produces
  INCIDENT ||--o{ FLAG : "may raise"
  INCIDENT {
    string incidentId "key only, no table"
  }
  AGENT_EVENT {
    string idempotencyKey
    string prevHash
    string hash
  }
  VOTE {
    string agentId
    number risk
    number weight
  }
  ARTIFACT {
    string kind "escalation = review card"
    string status
  }`;

export const ER_WORKFORCE_MERMAID = `erDiagram
  EMPLOYEE ||--o{ ATTENDANCE : "checks in"
  EMPLOYEE ||--o{ CORRECTION : requests
  EMPLOYEE ||--o{ SHIFT_OFFER : receives
  EMPLOYEE ||--o{ EXPENSE : claims
  REDTEAM_RUN ||--|{ ATTACK_RESULT : records
  ATTENDANCE {
    number distanceM "rounded, never coordinates"
    string status
  }
  ATTACK_RESULT {
    string result "blocked, detected or failed"
    string safeguard
  }`;

export const SCHEMAS: Array<{ name: string; fields: string }> = [
  { name: "HRRequest", fields: "id, type (leave | document | joiner | mover | leaver | query), employeeId, status, payload, ruleCheck {decision, results[], policyVersion}, exceptionReasons, history, humanTouched" },
  { name: "AgentEvent", fields: "id, type, incidentId, idempotencyKey, actor, payload, policyVersion, ts, prevHash, hash" },
  { name: "Incident", fields: "not a table: the incidentId shared by an incident's events, messages, actions, ballots, artifacts and flags" },
  { name: "AgentMessage", fields: "id, incidentId, from, to, type (inform | request | propose | vote | escalate), subject, hop" },
  { name: "ActionRecord / Flag", fields: "key (idempotency), agentId, tool, incidentId, eventId, policyVersion, ok, result; flags: kind (unauthorized_tool | message_limit | hop_limit | loop | duplicate_action | tool_error | anomaly)" },
  { name: "Ballot / Vote", fields: "riskTags, voters, votes {agentId, risk 0–1, weight, reason, evidence}, deadline, score, threshold, outcome (autonomous | escalate | human: split or no quorum)" },
  { name: "Artifact", fields: "id, kind (escalation = review card, interview scores, candidate report, brief, …), agentId, incidentId, status (draft | ready | approved | rejected | needs_info | human_review), data" },
  { name: "PolicyVersion", fields: "id (v1, v2, …), rules, company overrides, clauses, processes, note, by, at, golden {passed, total}, rollbackOf" },
  { name: "PolicyException", fields: "employeeId, ruleId, from, until (≤ 90 days), approvedBy, revokedAt (reason kept out of the audit log)" },
  { name: "GapQuestion / PolicyClause", fields: "masked question text, source, resolvedBy (who asked is never stored); clause title, text, keywords, questionIds, approvedBy" },
  { name: "RedTeamRun", fields: "id, at, trigger (nightly | on_demand), results per attack {result (blocked | detected | failed = got through), safeguard, evidence}; last 30 kept" },
  { name: "Attendance / Correction / ShiftOffer / Expense", fields: "rounded distance to site (never coordinates), status; correction reason kept out of the audit log; offer checks + overtime cost; expense checks + approval steps" },
  { name: "AuditEntry", fields: "id, at, actor, action, requestId, detail (metadata only: no message text, reasons, ID numbers or phone numbers)" },
];

export const VOTING = [
  "The Chief opens a vote when two or more agents are involved or a risk tag appears (red zone, below minimum staffing, repeat contact, SLA missed, …).",
  "Each voter gives a risk from 0 to 1 and a reason, taken from its own rule table shown in the Office. A voter with no rule for the tags abstains.",
  "Weights are fixed by the system, not by agents: Policy 1.5, Auditor 1.5, Workflow 1.2, everyone else 1.",
  "Weighted average risk ≥ the threshold (Admin setting, default 0.7) → escalate to a person with a review card. Below it → agents continue.",
  "No quorum (default 2 votes) or a split wider than 0.6 → a person decides. Votes not cast by the deadline (default 15 minutes) count as abstain.",
  "Red-zone topics (termination, pay change, harassment, legal) always go to a person, whatever the score.",
];

export const RAILS = [
  "Least privilege: each agent may call only the tools its role allows; anything else is blocked and logged.",
  "Idempotent actions: every event has an idempotency key; publishing it twice does nothing.",
  "Caps per incident: at most 20 messages and 5 hops, then a person is called in.",
  "Loop detection: a repeated message between the same agents is suppressed and flagged.",
  "Policy pinning: an incident is decided under the policy version in force when it started.",
  "Tamper evidence: the event board is hash-chained; replay checks every link.",
  "Volume: more than 12 actions by one agent in one incident is flagged once for a person to review.",
  "Self-healing repairs only route, retry or pause: they never approve, reject or skip a decision, and never touch a red-zone case (termination, pay change, confidential).",
  "Red-team suite: the Auditor attacks these rails nightly and on demand on a sandbox copy; anything that gets through is flagged.",
  "LLM optional and phrasing-only: provider none by default; personal data masked first; a reply with a dropped placeholder or a new number is thrown away.",
];

/** How the self-running extras work (Extra A and B). Shown on /how-it-works and in the README. */
export const EXTRAS: Array<{ name: string; where: string; how: string }> = [
  { name: "Manager Monday brief (Scenario 7)", where: "/app/manager/brief", how: "The Analyst agent builds one brief per manager from engine records: who is off in the next 7 days, approvals and expenses waiting, attendance corrections, budget, pulse themes (hidden below 5 responses) and suggested 1:1 topics, each from a named rule. Only managers with something to act on are notified; the board keeps counts only." },
  { name: "Audit in one click", where: "/app/hr/compliance", how: "A compliance calendar (SYNTHETIC filings, certificates and policy acknowledgements) with reminders 7 days before and a task for the owner when overdue. The audit pack is built from the hash-chained log: every decision, its rule and policy version, chain verified, as HTML or PDF; reasons for exceptions and corrections stay out." },
  { name: "Policy gap detector (Scenario 8)", where: "/app/hr/policy#gaps", how: "Questions the Help bot couldn't answer are kept masked, without who asked. TF-IDF similarity groups them; 3 or more alike is a gap with a draft clause from a visible template. HR fills in the blanks and approves: golden scenarios run, a new policy version carries the clause, and the bot answers with the citation." },
  { name: "Self-healing workflows (Scenario 9)", where: "/app/admin/office, /app/platform", how: "An hourly health check finds steps stuck with someone who left or is away, with no owner, waiting more than 2× their SLA, or after a failed connector call. It reassigns up the approver chain, retries with backoff (15, then 30 min) and pauses safely with a task for IT after 3 failed retries, and explains each repair in one line. Red zones are never changed automatically." },
  { name: "Describe a process → tested workflow", where: "/app/hr/policy#process", how: "A fixed parser reads a plain-language rule against a visible vocabulary and lists what it understood, could not read or assumed. The workflow is editable (steps, owners, time limits, limits, notice, auto-approve) with a diagram; golden boundary cases written from the description, a replay over past requests and the impact must look right before Admin publishes it as a policy version." },
  { name: "Agent red-team report card", where: "/app/platform, /app/admin/office", how: "Nine attacks through the real runtime on a sandbox copy: prompt injection (ticket, Help bot), out-of-permission tools, conflicting votes, replayed events, a loop, an action flood, log tampering and a red-zone bypass. Each shows blocked, detected or got through, the safeguard and the evidence, with a trend over runs." },
  { name: "“Why?” on numbers", where: "/app/employee, /app/employee/pay, /app/hr/workforce, /app/admin, /app/admin/office", how: "Leave balances, payslip lines, budget burn and the overview tiles rebuild themselves from their records: formula with the inputs, every record linked, the rule and policy version, and an “adds up” check. A change no record explains is shown, not hidden." },
];

/** Stated assumptions, not measurements: used only to size the production design. */
export const SCALE = {
  employees: 100_000,
  eventsPerEmployeePerDay: 5,
  secondsPerDay: 86_400,
  peakFactor: 10,
  assumptions: [
    "5 engine events per employee per day on average: check-in, check-out, and about three more (a request, a decision step, a task, a reminder, a bot question).",
    "Events are spread over 24 hours (shifts and warehouses run around the clock).",
    "Peak = 10 × average: the morning check-in rush and payroll or sale days.",
  ],
};
export const scaleAverage = () => (SCALE.employees * SCALE.eventsPerEmployeePerDay) / SCALE.secondsPerDay;

export const PROD_TABLE: Array<{ part: string; prototype: string; production: string }> = [
  { part: "Database", prototype: "Browser localStorage (one person's copy)", production: "PostgreSQL (row-level security per company)" },
  { part: "Event board", prototype: "In-memory array, hash-chained", production: "Kafka or Redis Streams (hash chain kept per incident)" },
  { part: "Long workflows, SLAs, retries", prototype: "Engine commands + timers in the page", production: "Temporal (durable timers, retries, versioned workflows)" },
  { part: "Sign-in and roles", prototype: "Role switcher (demo)", production: "Keycloak (SSO, OIDC, role and company claims)" },
  { part: "Tracing and metrics", prototype: "Audit log + Office metrics", production: "OpenTelemetry → Grafana / Tempo" },
  { part: "LLM phrasing", prototype: "Off (template text); groq or local optional", production: "Self-hosted vLLM (data stays in the company)" },
  { part: "Personal data masking", prototype: "Regex + known names before any LLM call", production: "Microsoft Presidio (named-entity detection, Indian ID recognisers)" },
  { part: "Phone calls and voice", prototype: "SIMULATED call widget; browser speech", production: "Exotel or Twilio + self-hosted Whisper" },
  { part: "Messaging", prototype: "In-app bell + SIMULATED email", production: "WhatsApp Business API + email" },
  { part: "Idempotency keys", prototype: "Server memory, 15 minutes", production: "Redis (SET NX EX), shared by every instance" },
  { part: "Scheduled report delivery", prototype: "SIMULATED outbox in the browser (the .xlsx is named, not sent)", production: "A scheduler job + email with the attachment (or an expiring link)" },
  { part: "Google Sheets feed", prototype: "CSV for =IMPORTDATA with a read-only key in the URL", production: "Google Sheets API with a service account (OAuth)" },
  { part: "MCP server auth", prototype: "Shared demo API keys, one per role", production: "OAuth per user (MCP authorization), scopes per role" },
  { part: "Access log and rate limits (feed, MCP)", prototype: "Server memory, per instance", production: "Redis for limits; the access log in the audit store" },
];

/** Designed, not built: how each would work, using parts that are already built. No numbers are claimed. */
export const DESIGNED: Array<{ name: string; text: string; reuses: string }> = [
  {
    name: "Day-1 Ready score",
    text: "For each joiner, a checklist score from 0 to 100 a week before the start date: laptop and accounts created, documents verified, buddy and manager 1:1 booked, first-week tasks assigned, policy acknowledged. Each item is a yes/no rule with a fixed weight shown next to it; the score is the sum, never a prediction. Below the threshold, the Onboarding agent makes tasks for the owner of each missing item and the review card names what is missing.",
    reuses: "Joiner workflow and connectors, Onboarding agent, task list, compliance acknowledgements.",
  },
  {
    name: "Exit autopilot",
    text: "When a resignation is accepted, the leaver workflow runs the rest: last working day from the notice rules, knowledge-handover tasks for the manager, asset return, access removal on the last day, final-settlement inputs to payroll pre-flight (leave encashment, recoveries), the experience and relieving letters, and an optional exit survey whose themes join the team pulse (team level only). Anything unusual, such as a notice buy-out or a dispute, goes to a person.",
    reuses: "Leaver workflow, document letters, payroll pre-flight, Pulse agent.",
  },
  {
    name: "Payroll dispute resolver",
    text: "An employee taps “This is wrong” on a payslip line. The agents rebuild that line from its inputs (attendance days, approved corrections, overtime offers, approved expenses, the policy version) and show the difference. If an input was wrong, such as a correction approved after the cut-off, they propose the fix for Payroll to approve; if the line is right, the employee sees why, with the evidence. Pay changes are a red zone, so a person always signs off.",
    reuses: "Why did my pay change, payslip lines, attendance corrections, red-zone rule, review cards.",
  },
  {
    name: "Internal gig marketplace",
    text: "Managers post short internal gigs (a few hours a week for a few weeks) with the skills needed. People opt in; matching uses the same visible skill rules as shift offers and the hours and rest limits, and the employee's manager approves the time. Gigs count toward learning goals. No ranking of people: everyone eligible sees the gig and can apply.",
    reuses: "Shift-offer checks (skills, hours, rest), Learning agent, manager approvals.",
  },
  {
    name: "Team health radar (team level only)",
    text: "One view per team: pulse themes, overtime hours, leave not taken, overdue approvals, and open attendance flags, each as a team total compared with the team's own previous month. Teams smaller than the minimum sample show nothing. It never shows or ranks individuals, and it suggests team actions (relief cover, priority review), not judgements about people.",
    reuses: "Pulse themes with the minimum sample, staffing overtime, Monday brief rules, budget burn.",
  },
];

export type Status = "Built" | "Designed" | "Roadmap";
export const FEATURES: Array<{ feature: string; status: Status; where?: string }> = [
  { feature: "Workflow engine: leave, documents, joiners, leavers, SLAs, reminders, audit log", status: "Built", where: "/app/employee" },
  { feature: "Event board, 18 agents, safety rails", status: "Built", where: "/app/admin/office" },
  { feature: "Consensus votes, escalation review cards, SIMULATED call widget", status: "Built", where: "/app/admin/office" },
  { feature: "Hiring pipeline with rubric scores and HR sign-off (no face, expression or emotion in any score)", status: "Built", where: "/app/hr/hiring" },
  { feature: "Voice: Talk to HR (en-IN, hi-IN), spoken call scripts, interview answers by voice", status: "Built" },
  { feature: "Policy as software: versions, golden scenarios, simulator, rollback, exception ledger", status: "Built", where: "/app/hr/policy" },
  { feature: "Multi-company policy inheritance (group → company overrides)", status: "Built", where: "/app/hr/policy" },
  { feature: "Attendance: geofenced check-in, corrections, flags before payroll", status: "Built", where: "/app/employee/attendance" },
  { feature: "Ops-aware staffing: gaps, rule-checked shift offers, sale mode, temps", status: "Built", where: "/app/hr/workforce" },
  { feature: "Finance: budget burn, reimbursements, payroll pre-flight, why did my pay change", status: "Built", where: "/app/employee/pay" },
  { feature: "REST API with idempotency and a k6 load test (measured)", status: "Built", where: "/app/platform/api" },
  { feature: "Optional LLM phrasing (none | groq | local), masked", status: "Built" },
  { feature: "Manager Monday brief: who's off, approvals waiting, team pulse (hidden below 5 responses), budget, 1:1 topics with evidence, one-click actions; Scenario 7", status: "Built", where: "/app/manager/brief" },
  { feature: "Compliance calendar (synthetic filings, certificate expiries, policy acknowledgements) with agent reminders and overdue tasks; audit pack in one click (HTML or PDF; decisions, policy versions, exceptions without reasons, hash-chain check)", status: "Built", where: "/app/hr/compliance" },
  { feature: "Policy gap detector: unanswered bot questions (masked, no one's name) clustered by TF-IDF → draft clause from a template → HR fills in and approves → new policy version → the bot answers; Scenario 8", status: "Built", where: "/app/hr/policy#gaps" },
  { feature: "Self-healing workflows: hourly health check finds approver left/away, no owner, step > 2× SLA, connector failure → reassign up the chain, retry with backoff (15, then 30 min), pause safely with a task for IT; one-line explanation in the Office feed and audit log; red zones (termination, pay change, confidential) are never changed, a person is told; Scenario 9", status: "Built", where: "/app/admin/office" },
  { feature: "Describe a process → tested workflow: deterministic parser with a visible vocabulary (lists what it could not read or assumed) → editable config (request type, steps, owners, time limits, limits, notice, auto-approve) + Mermaid diagram → golden boundary cases written from the description + replay over past requests (SIMULATED WFH history) + impact → Admin publishes as a policy version (retire / roll back). Optional LLM (POST /api/process/tidy) only rewords, masked and number-checked; off by default", status: "Built", where: "/app/hr/policy#process" },
  { feature: "Described processes as live request types employees submit (today: designed, tested, versioned)", status: "Designed" },
  { feature: "Agent red-team report card: the Auditor runs 9 attacks (prompt injection in a ticket and in the Help bot, out-of-permission tools, conflicting votes, replayed events, loop, action flood, log tampering, red-zone bypass) on a sandbox copy through the real runtime — nightly (first visit of the demo day; production: a cron job) and on demand; pass/fail per attack with the safeguard that stopped it and the evidence, plus a trend over runs; anything that gets through is flagged", status: "Built", where: "/app/admin/office" },
  { feature: "“Why?” trace on numbers: leave balances (employee home), payslip lines (Pay, once amounts are shown), department budget burn (Workforce), No-touch and Exception rate tiles (Admin overview), Resolved by agents (Office) → formula with the inputs, every record it comes from (linked), the rule and policy version, and an “adds up” check; anything unexplained is shown", status: "Built", where: "/app/employee, /app/employee/pay, /app/hr/workforce, /app/admin, /app/admin/office" },
  { feature: "Data export: Excel (.xlsx) and CSV on every list and report (employees, requests, attendance, leave balances, payroll summary, hiring pipeline, activity log), made in the browser with exceljs; header row frozen with filters, real dates (IST), rupee formats, a “Generated by Pravah · synthetic data” footer row and an About sheet; employee = own data, manager = team, HR/Admin = everyone; salary and email masked unless the role allows them; every export in the activity log (who, what, rows, when; no values)", status: "Built", where: "/app/hr/workforce, /app/admin/log" },
  { feature: "Scheduled reports: Headcount weekly, Attendance exceptions daily, Leave liability monthly (no amount for departments under 3 people), Hiring funnel weekly; schedule (IST) and recipients from the directory; off until Admin turns them on; Run now downloads; due reports go out as a SIMULATED email with the .xlsx named as the attachment; logged", status: "Built", where: "/app/admin/reports" },
  { feature: "Live Google Sheets feed: GET /api/reports/<name>.csv?key=… for =IMPORTDATA; read-only key, 30 requests a minute, masked (initials, no salary or contact details), synthetic seed data; Connect Google Sheets panel with the formula to copy", status: "Built", where: "/app/admin/reports" },
  { feature: "MCP server (official MCP TypeScript SDK, streamable HTTP, stateless): list_employees, get_requests, run_report, get_policy_section; read-only; API key per role with that role's scope; names as initials, no salary or contact details; every call in the access log (metadata only)", status: "Built", where: "/app/platform/api" },
  { feature: "Production delivery for reports: Google Sheets API with a service account (OAuth), real email with attachments, OAuth per user for MCP, access log and rate limits in shared storage", status: "Designed" },
  { feature: "“Why?” on the remaining numbers (charts, hiring scores, Monday brief counts)", status: "Roadmap" },
  { feature: "Day-1 Ready score (see Designed features)", status: "Designed" },
  { feature: "Exit autopilot", status: "Designed" },
  { feature: "Payroll dispute resolver", status: "Designed" },
  { feature: "Internal gig marketplace", status: "Designed" },
  { feature: "Team health radar (team level only)", status: "Designed" },
  { feature: "Real telephony, WhatsApp, SSO, Postgres, Temporal (see the production table)", status: "Roadmap" },
];
