// AgentOS documentation content, shared by /how-it-works and /about (the README mirrors it).
// Every feature carries a status: Built (in this demo, tested), Designed (specified, not built), Roadmap (later).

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
  COMPANY ||--o{ POLICY_OVERRIDE : sets
  DEPARTMENT ||--o{ EMPLOYEE : employs
  EMPLOYEE ||--o{ EMPLOYEE : manages
  EMPLOYEE ||--o{ HR_REQUEST : submits
  EMPLOYEE ||--o{ POLICY_EXCEPTION : "may have"
  HR_REQUEST ||--o{ TASK : "next step"
  HR_REQUEST }o--|| POLICY_VERSION : "checked under"
  POLICY_VERSION ||--o{ POLICY_OVERRIDE : includes
  HR_REQUEST ||--o{ AUDIT_ENTRY : "logged in"
  HR_REQUEST {
    string id
    string status
    string policyVersion
  }
  POLICY_VERSION {
    string id
    json rules
    json overrides
  }`;

export const ER_AGENTS_MERMAID = `erDiagram
  HR_REQUEST ||--o{ AGENT_EVENT : raises
  AGENT_EVENT }o--|| INCIDENT : "belongs to"
  INCIDENT ||--o{ BALLOT : "may open"
  BALLOT ||--o{ VOTE : collects
  INCIDENT ||--o{ ESCALATION_CARD : "may need"
  EMPLOYEE ||--o{ ATTENDANCE : "checks in"
  EMPLOYEE ||--o{ SHIFT_OFFER : receives
  EMPLOYEE ||--o{ EXPENSE : claims
  AGENT_EVENT {
    string idempotencyKey
    string prevHash
    string hash
  }
  VOTE {
    string agentId
    number risk
    number weight
  }`;

export const SCHEMAS: Array<{ name: string; fields: string }> = [
  { name: "HRRequest", fields: "id, type (leave | document | joiner | leaver | …), employeeId, status, payload, ruleCheck {decision, results[], policyVersion}, exceptionReasons, history, humanTouched" },
  { name: "AgentEvent", fields: "id, type, incidentId, idempotencyKey, actor, payload, policyVersion, ts, prevHash, hash" },
  { name: "AgentMessage", fields: "id, incidentId, from, to, type (inform | request | propose | vote | escalate), subject, hop" },
  { name: "Ballot / Vote", fields: "riskTags, voters, votes {agentId, risk 0–1, weight, reason, evidence}, deadline, outcome (continue | escalate | person: split or no quorum)" },
  { name: "PolicyVersion", fields: "id (v1, v2, …), rules, company overrides, note, by, at, golden {passed, total}, rollbackOf" },
  { name: "PolicyException", fields: "employeeId, ruleId, from, until (≤ 90 days), approvedBy, revokedAt (reason kept out of the audit log)" },
  { name: "Attendance / ShiftOffer / Expense", fields: "rounded distance to site (never coordinates), status; offer checks + overtime cost; expense checks + approval steps" },
  { name: "AuditEntry", fields: "id, at, actor, action, detail (metadata only: no message text, reasons, ID numbers or phone numbers)" },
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
  "LLM optional and phrasing-only: provider none by default; personal data masked first; a reply with a dropped placeholder or a new number is thrown away.",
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
];

export type Status = "Built" | "Designed" | "Roadmap";
export const FEATURES: Array<{ feature: string; status: Status; where?: string }> = [
  { feature: "Workflow engine: leave, documents, joiners, leavers, SLAs, reminders, audit log", status: "Built", where: "/" },
  { feature: "Event board, 18 agents, safety rails", status: "Built", where: "/office" },
  { feature: "Consensus votes, escalation review cards, SIMULATED call widget", status: "Built", where: "/office" },
  { feature: "Hiring pipeline with rubric scores and HR sign-off (no face, expression or emotion in any score)", status: "Built", where: "/hiring" },
  { feature: "Voice: Talk to HR (en-IN, hi-IN), spoken call scripts, interview answers by voice", status: "Built" },
  { feature: "Policy as software: versions, golden scenarios, simulator, rollback, exception ledger", status: "Built", where: "/policy" },
  { feature: "Multi-company policy inheritance (group → company overrides)", status: "Built", where: "/policy" },
  { feature: "Attendance: geofenced check-in, corrections, flags before payroll", status: "Built", where: "/attendance" },
  { feature: "Ops-aware staffing: gaps, rule-checked shift offers, sale mode, temps", status: "Built", where: "/workforce" },
  { feature: "Finance: budget burn, reimbursements, payroll pre-flight, why did my pay change", status: "Built", where: "/pay" },
  { feature: "REST API with idempotency and a k6 load test (measured)", status: "Built", where: "/api-docs" },
  { feature: "Optional LLM phrasing (none | groq | local), masked", status: "Built" },
  { feature: "Manager Monday brief: who's off, approvals waiting, team pulse (hidden below 5 responses), budget, 1:1 topics with evidence, one-click actions; Scenario 7", status: "Built", where: "/brief" },
  { feature: "Compliance calendar (synthetic filings, certificate expiries, policy acknowledgements) with agent reminders and overdue tasks; audit pack in one click (HTML or PDF; decisions, policy versions, exceptions without reasons, hash-chain check)", status: "Built", where: "/compliance" },
  { feature: "Policy gap detector: unanswered bot questions (masked, no one's name) clustered by TF-IDF → draft clause from a template → HR fills in and approves → new policy version → the bot answers; Scenario 8", status: "Built", where: "/policy#gaps" },
  { feature: "Self-healing workflows (never bypass red zones)", status: "Designed" },
  { feature: "Describe a process → tested workflow", status: "Designed" },
  { feature: "Agent red-team report card", status: "Designed" },
  { feature: "“Why?” trace on every number", status: "Designed" },
  { feature: "Real telephony, WhatsApp, SSO, Postgres, Temporal (see the production table)", status: "Roadmap" },
];
