# No-touch HR Workflow Engine

A demo of an HR workflow engine where **rules automate, AI assists and people decide**. Leave requests run through an
explicit lifecycle with an owner and a due date for every step, manager approvals, HR completion, in-app
notifications, overdue reminders and a full activity log.

Everything runs in the browser: no database, no API keys, no external services.

## Setup

Requirements: Node.js 20+ and npm.

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # unit tests (Vitest)
npm run build && npm start   # production build
```

Data is kept in your browser's localStorage. Use **Reset demo data** in the header to start again.

## Roles

Switch roles in the header (on a phone, open the menu). Each role has its own notification bell.

| Role | What they do | Default person |
|---|---|---|
| Employee | Apply for leave, request documents, track their requests | Kavya Iyer (manager: Priya Sharma) |
| Manager | **My approvals**: approve, or reject with a mandatory comment | Priya Sharma |
| HR | **My tasks**: record approved leave (update balance + notify); can act on anyone's behalf | Deepak Sinha (HR partner, Snapdeal) |
| Admin | Metrics, the global **Activity log**, rule settings | — |

## Workflow

```mermaid
flowchart TD
    A([Employee submits a query]) --> S[Submitted]
    S --> R{Auto check}
    R -- needs a person --> P[Pending Approval<br/>owner: manager]
    R -- all rules pass --> AP[Approved]
    R -- a hard rule fails --> RJ[Rejected]
    P -- approves --> AP
    P -- rejects with comment --> RJ
    P -. overdue: reminders,<br/>then escalate .-> P
    AP --> H[HR records it<br/>update balance + notify<br/>owner: HR partner]
    H --> C[Completed]
```

Leave workflow steps. Each step shows its **owner** and **due date**. The current step is highlighted as
**"Next task: &lt;owner&gt;, due &lt;date&gt;"**.

1. **Submitted.** Owner: the employee.
2. **Auto check.** Owner: the system; it runs immediately. It checks balance, notice period, length, team clash, overlap and holidays.
3. **Manager approval** (Pending Approval). Owner: the employee's manager; due within the SLA. This step is skipped when the rules approve the request on their own.
4. **HR records it.** Owner: the HR partner of the employee's company; due within the SLA. HR updates the leave balance and notifies the employee and the manager. The request is then Completed.

## Statuses

The status is shown on every request (lists, detail page, timeline and activity log):
**Submitted → Pending Approval → Approved / Rejected → Completed**

| Status | Meaning | Who acts | Can move to |
|---|---|---|---|
| **Submitted** | The employee sent the request; the rules check runs straight away. | System (automatic) | Approved, Rejected or Pending Approval |
| **Pending Approval** | A rule needs a person (e.g. longer than the auto-approve limit, short notice, team clash). | Employee's manager (HR if the manager is away; escalates up the chain when overdue) | Approved, or Rejected (comment required) |
| **Approved** | Approved by the rules or the manager. Not final yet: HR must record it. | HR partner of the employee's company | Completed |
| **Rejected** | Final. Rejected by a hard rule (e.g. not enough balance) or by the approver, with a comment. | — | — |
| **Completed** | Final. HR recorded it: balance deducted, payroll/attendance updated, employee and manager notified. | — | — |

Allowed transitions are enforced in `src/lib/engine/lifecycle.ts`; any other move throws an error. Rejected and
Completed are final. The one exception: HR can reverse an urgent *provisional* approval.

Approval rules:
- Only the owner of the step, or HR acting on their behalf, can decide.
- Nobody can decide their own request.
- A rejection must include a comment (checked in the form and again in the engine).

## Notifications and reminders

Every role has a bell with an unread count. A notification is created when:
- **a step changes**: the employee hears about every status change they did not make themselves;
- **a task is assigned**: the new owner of a step is told what to do and by when;
- **a step becomes overdue**: see the reminder rules below.

Reminder logic:
- Each person-step gets a due date when it starts: **24 h** by default, **4 h** for urgent cases. Admin can change both under **Overview → Step SLA**.
- **Simulate time passing** moves the demo clock forward 12 hours. Every step that is past its due date then gets an **overdue reminder**. The reminder goes to the owner's bell and to Admin's, and is also added to the timeline and the activity log.
- **Reminders repeat** on every clock move until the step is done. They stop as soon as the step is approved, rejected or recorded.
- If a step stays overdue for a further full SLA period, it **escalates** to the next person in the chain (manager → their manager → HR partner → HR backup). The new owner gets a fresh due date and a task notification.

## Emergency calls

- **Employee:** the leave form has an **Urgent / emergency** switch (medical, family emergency, accident). The help bot reacts to words like "emergency", "urgent", "hospital" and "accident", in English or Hinglish ("emergency hai", "hospital mein hoon"); it creates the urgent request straight away.
- **Call now:** a big red **Call now** button (a `tel:` link) calls the approver: the manager, or HR if the manager is away. There is also an HR emergency line.
  - Numbers are synthetic (`+91-90000-0xxxx`) and stay masked (`+91-9XXXX-X0012`) until tapped.
- **Urgent requests:**
  - They get a **4 h** SLA.
  - They are approved provisionally when the rules allow, so the employee is not blocked.
  - In queues they go to the top with a red **URGENT** badge and a **Call employee** button.
- **Auto-call (simulated voice connector, Exotel/Twilio-style):** if an urgent step is still waiting 30 minutes after it started (use **Simulate time passing**), the system calls the owner. If the owner doesn't answer, it calls the next person in the chain. In the demo the owner never answers, so you can see the chain.
- **Logging:** every call (who, whom, when, outcome) goes to the activity log and the integrations log, with the number masked. Full numbers are never stored.

## Activity log

- Each request has an **Activity log**: who, action, from-status → to-status, time and comment.
- Admin has a **global Activity log** (`/admin/log`) with search and a "status changes only" filter.

## How to demo

**Approval** (about 30 seconds):
1. As **Employee** (Kavya), press **✓ Try: approval** on the dashboard or the leave form. This submits a leave longer than the auto-approve limit, and Priya (her manager) approves it.
2. On the request page, the status is **Approved** and the highlight reads *Next task: Deepak Sinha, due …*.
3. Switch to **HR** → My tasks → **Finish**. The status becomes **Completed**, the balance drops, and Kavya's bell shows each change.

**Rejection:**
1. As **Employee**, press **✕ Try: rejection**. Priya rejects it with a comment.
2. The status path is Submitted → Pending Approval → **Rejected**. The comment appears on the request and in the activity log.

**By hand:**
1. Apply for leave for 5 working days, more than the 3-day limit. The status becomes **Pending Approval** with Priya as the owner.
2. Switch to **Manager** → My approvals. Approve it, or press Reject… and add the required comment.
3. Before deciding, press **Simulate time passing** two or three times. Overdue reminders appear in Priya's bell (switch to Manager to see them) and in Admin's.

## What is simulated

- Every connected system (HRMS, payroll, attendance, email, IT) is simulated in the browser; the calls and their results are logged but nothing leaves your machine.
- Notifications are in-app only (the bell); no emails or messages are sent.
- Data lives in your browser's localStorage. "Reset demo data" starts over.
- The clock is a demo clock: "Simulate time passing" moves it forward without waiting.
- "Simulate events" generates random, realistic requests and decisions; people are from a made-up seed of 30 employees across three companies.

## One-click documents

Employee → **Documents**: one click fills a letter from the employee's record, shows it, and offers **Download PDF**. The PDF is made in the browser with pdf-lib; nothing is uploaded.

| Letter | Rule |
|---|---|
| Salary certificate, Offer letter (copy), No objection certificate | Issued at once for current employees |
| Experience letter, Relieving letter | HR approves first; generated automatically on approval |

- Every letter is a **SAMPLE**: a watermark, a fictional issuer (**Acme Ventures Pvt. Ltd.**, never a real company's letterhead), "Authorised signatory (sample)", and masked CTC (`₹12,XX,XXX`).
- Each letter gets a reference number (`ACV/HR/2026/0012`) and a verification code that anyone can check on **/verify**.
- Issued letters are listed under **My documents** and can be opened from the request page. The activity log records the reference number only, never the letter text.
- Admin → **Templates**: edit the text with `{{placeholders}}` (`name`, `employeeId`, `role`, `department`, `company`, `city`, `joinedOn`, `lastDay`, `ctcMasked`, `purpose`, `date`, `refNo`) and a live preview; unknown placeholders are flagged. Letters already issued keep their text.

## Stateless API

A small REST API over the same engine. The server keeps no HR data (only Idempotency-Key replies, in memory for 15 minutes): each call starts from the seeded demo data, or from the `state` you send back from an earlier call. Nothing is logged. The **API** page (`/api-docs`, Admin menu) has Try-it buttons.

| Endpoint | What it does | Codes |
|---|---|---|
| `GET /api/health` | Is the API up? | 200 |
| `POST /api/requests` | Submit a leave (`type: "leave"`) or document (`type: "document"`) request; the rules decide at once | 201, 400, 409, 422 |
| `POST /api/requests/decision` | The step owner approves or rejects (`comment` required to reject); send the `state` from the earlier call | 200, 400, 404, 409, 422 |
| `POST /api/events` | Another system pushes `leave.requested`, `document.requested` or `expense.submitted`; needs header `x-api-key` | 202, 400, 401, 409, 422 |
| `POST /api/webhooks/inbound` | Earlier name of `/api/events`, kept for old callers | 202, 400, 401 |

The event key is a demo value (`demo-webhook-key`); set `HR_DEMO_WEBHOOK_KEY` to change it. Input is checked with zod: a wrong body returns 400 with one entry per wrong field.

**Idempotency-Key** (optional header on any POST): a retry with the same key and body returns the first response (header `idempotent-replayed: true`) instead of creating a second request. The same key with a different body returns 422; a retry while the first call is still running returns 409. Server errors are not cached, so they can be retried. Prototype: keys live in the server's memory for 15 minutes (size-capped, never logged). Production: Redis shared by every instance.

### Load test (k6)

`load/k6-api.js` ramps from 5 to 100 requests/second over 30 s, then holds 100 requests/second for 2 minutes. The mix is 60% leave requests, 20% document events, 10% expense events and 10% health checks. Every POST has its own Idempotency-Key, and no call sends `state`, so the server builds the synthetic demo data on every call (the heaviest path).

```bash
npm run build && npm run start      # production server
k6 run load/k6-api.js               # BASE=http://host:port to point elsewhere
```

Measured on 2026-12-18 on one laptop: AMD Ryzen 5 5600H, 16 GB RAM, Windows 11, Node 24.17, `next start` (one process), k6 v2.4.0 on the same machine. Raw numbers are in `load/k6-summary.json`.

| Requests (150 s incl. ramp) | p50 | p95 | p99 | max | Error rate | Dropped |
|---|---|---|---|---|---|---|
| 13,574 | 8.9 ms | 40.3 ms | 333 ms | 443 ms | 0% | 0 |

The ramp and the hold together average 90.5 requests/second. This is one run on one machine, with the client and server on the same laptop: it shows the engine is not the bottleneck at 100 requests/second; it is not a production capacity figure.

```bash
curl -X POST localhost:3000/api/requests -H "content-type: application/json" \
  -d '{"type":"leave","employeeId":"e04","leaveType":"annual","startDate":"2027-01-18","endDate":"2027-01-26"}'
```

## AgentOS (branch `agentos`)

A layer of 18 rule-based agents runs on top of the workflow engine. They read engine events from a hash-chained event board and act only through permission-checked tools. Decisions are deterministic: versioned rules and visible scores. Plan and progress: [`docs/AGENTOS_PLAN.md`](docs/AGENTOS_PLAN.md).

| Feature | Status |
|---|---|
| Event board, safety rails (idempotency, 20 messages / 5 hops per incident, loop detection, policy pinning, blocked tools) | Built |
| 14 agents: Chief, Workflow, Policy, Recruiter, Onboarding, Learning, Pulse, Org, Performance, Helpdesk, Meetings, Analyst, Ops liaison (SIMULATED feed), Auditor | Built |
| Hiring pipeline: Scheduler, Interviewer, Identity check (SIMULATED), Verifier → candidate report → HR sign-off (`/hiring`) | Built |
| Consensus votes (risk 0–1, fixed weights, quorum, timeout → abstain) and escalation review cards with SIMULATED email; Admin threshold (default 0.7) and metrics | Built |
| Agent Office (`/office`): 9 scenarios played step by step, vote bars against the threshold, review queue, escalation call widget (SIMULATED; Acknowledge / Later), threaded feed with filters, incident replay with hash-chain check. Scenarios 1 and 3 each show a vote the agents settle below the threshold and one that crosses it | Built |
| Voice: "Talk to HR" mic in the Help bot (en-IN / hi-IN, live transcript, spoken reply, text fallback), escalation call widget reads its script aloud, interview answers by voice. Browser speech (demo; processed by the browser vendor). Production: Exotel/Twilio + self-hosted Whisper. Spoken replies never read salary figures or phone numbers; the agent board logs the route of a spoken question, never its words | Built |
| Policy as software (`/policy`): numbered versions with diffs; every decision records its policy version; 10 golden scenarios must pass before a change is published; simulator replays the last N requests with active vs draft rules (before/after chart, changed requests and why); one-click rollback (kept as a new version); exception ledger (named person, one rule, time-boxed, reasoned, approved, auto-expires; repeated exceptions suggest a rule change) | Built |
| Attendance (`/attendance`, `/workforce`): geofenced check-in for your shift (SIMULATED positions; only the distance to the site is kept), optional opt-in same-person check (SIMULATED, attendance only, pass/fail only, never a picture; no CCTV, no tracking), corrections decided by the manager, flags before payroll (missing day without leave, outside site, repeated lateness) | Built |
| Ops-aware staffing (`/workforce`): forecast (SIMULATED feed) vs staffed → gap → shift offers checked for skill, ≥ 11 h rest, ≤ 48 h/week, leave and roster; the employee accepts or declines; "sale mode" leave rule for short warehouses (emergencies still pass); temps from a SIMULATED agency with onboarding tasks | Built |
| Finance (`/pay`, `/workforce`): headcount budget burn per department (SYNTHETIC budgets); new hires and overtime over budget go to Finance; reimbursements ≤ ₹2,000 and ≤ 30 days old approved by rules, otherwise manager then Finance (receipt file name only); payroll pre-flight with month-on-month differences and flags; "why did my pay change" with amounts hidden until asked | Built |
| Multi-company policy inheritance (`/policy`): every company inherits the AceVector group rules; a company may override four leave/document settings; overrides are versioned with the group rules, golden-checked per company, and roll back together | Built |
| API: `/api/requests`, `/api/requests/decision`, `/api/events` (x-api-key), `/api/health`; zod validation; Idempotency-Key; k6 load test with measured results | Built |
| Manager Monday brief (`/brief`, Scenario 7): who's off, approvals and expenses waiting, corrections, budget, pulse themes (hidden below 5 responses), 1:1 topics from named rules | Built |
| Audit in one click (`/compliance`): compliance calendar (SYNTHETIC filings, certificates, policy acknowledgements) + audit pack (HTML/PDF) from the hash-chained log | Built |
| Policy gap detector (`/policy`, Scenario 8): unanswered questions (masked) clustered by TF-IDF → draft clause → HR approves → new policy version → the bot answers | Built |
| Self-healing workflows (`/office`, Scenario 9): approver left/away, no owner, > 2× SLA, connector failure → reassign, retry with backoff, pause safely; one-line explanation; never a red zone | Built |
| Describe a process → tested workflow (`/policy`): deterministic parser → editable workflow + diagram → golden cases, replay, impact → Admin publishes a policy version (optional LLM only rewords) | Built |
| Agent red-team report card (`/office`): 9 attacks on a sandbox copy, nightly and on demand; safeguard and evidence per attack; trend over runs | Built |
| “Why?” on numbers (`/`, `/pay`, `/workforce`, `/office`): formula, linked records, rule and policy version, “adds up” check | Built |

**Hiring fairness.** Face, expression, emotion, voice tone and accent are never used in any score. Scores come only from what the candidate says or writes, checked against a rubric that is shown on screen (0–4, with the quoted sentence for each point). Communication is scored only when the job description lists it. The optional identity check needs consent, is SIMULATED (it compares one-time codes, not faces), and is never part of a score. The agents recommend; HR decides, and the candidate can ask for a human review.

The same **Evidence → Rubric → Verify → Report → Human sign-off** pipeline is reused for performance reviews (the manager signs off; no rating is proposed) and joiner document checks (HR signs off; ID numbers are kept as the last 4 digits).

<!-- agentos-docs:start (generated by scripts/gen-agentos-readme.ts from src/data/agentosDocs.ts) -->

### Architecture: three layers

- **1 · Experience.** Pages for each role (Employee, Manager, HR, Admin), the Help bot with voice, the Agent Office, and the REST API. They read state and call engine commands; they never change data directly.
- **2 · Agents.** 18 rule-based agents on a hash-chained event board. Each listens to event types, acts only through tools its role allows, and votes on risky incidents. They recommend and route; they never override a rule or a person.
- **3 · Engine.** Deterministic workflow engine: versioned policy rules, golden scenarios, statuses, SLAs, tasks, attendance, staffing and finance checks, and an append-only audit log. Every command is (state, input, who, when) → new state.

```mermaid
flowchart TB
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
  AG -.-> LLM
```

### Voting

- The Chief opens a vote when two or more agents are involved or a risk tag appears (red zone, below minimum staffing, repeat contact, SLA missed, …).
- Each voter gives a risk from 0 to 1 and a reason, taken from its own rule table shown in the Office. A voter with no rule for the tags abstains.
- Weights are fixed by the system, not by agents: Policy 1.5, Auditor 1.5, Workflow 1.2, everyone else 1.
- Weighted average risk ≥ the threshold (Admin setting, default 0.7) → escalate to a person with a review card. Below it → agents continue.
- No quorum (default 2 votes) or a split wider than 0.6 → a person decides. Votes not cast by the deadline (default 15 minutes) count as abstain.
- Red-zone topics (termination, pay change, harassment, legal) always go to a person, whatever the score.

### Safety rails

- Least privilege: each agent may call only the tools its role allows; anything else is blocked and logged.
- Idempotent actions: every event has an idempotency key; publishing it twice does nothing.
- Caps per incident: at most 20 messages and 5 hops, then a person is called in.
- Loop detection: a repeated message between the same agents is suppressed and flagged.
- Policy pinning: an incident is decided under the policy version in force when it started.
- Tamper evidence: the event board is hash-chained; replay checks every link.
- Volume: more than 12 actions by one agent in one incident is flagged once for a person to review.
- Self-healing repairs only route, retry or pause: they never approve, reject or skip a decision, and never touch a red-zone case (termination, pay change, confidential).
- Red-team suite: the Auditor attacks these rails nightly and on demand on a sandbox copy; anything that gets through is flagged.
- LLM optional and phrasing-only: provider none by default; personal data masked first; a reply with a dropped placeholder or a new number is thrown away.

### Self-running extras: how they work

- **Manager Monday brief (Scenario 7)** (`/brief`). The Analyst agent builds one brief per manager from engine records: who is off in the next 7 days, approvals and expenses waiting, attendance corrections, budget, pulse themes (hidden below 5 responses) and suggested 1:1 topics, each from a named rule. Only managers with something to act on are notified; the board keeps counts only.
- **Audit in one click** (`/compliance`). A compliance calendar (SYNTHETIC filings, certificates and policy acknowledgements) with reminders 7 days before and a task for the owner when overdue. The audit pack is built from the hash-chained log: every decision, its rule and policy version, chain verified, as HTML or PDF; reasons for exceptions and corrections stay out.
- **Policy gap detector (Scenario 8)** (`/policy#gaps`). Questions the Help bot couldn't answer are kept masked, without who asked. TF-IDF similarity groups them; 3 or more alike is a gap with a draft clause from a visible template. HR fills in the blanks and approves: golden scenarios run, a new policy version carries the clause, and the bot answers with the citation.
- **Self-healing workflows (Scenario 9)** (`/office`). An hourly health check finds steps stuck with someone who left or is away, with no owner, waiting more than 2× their SLA, or after a failed connector call. It reassigns up the approver chain, retries with backoff (15, then 30 min) and pauses safely with a task for IT after 3 failed retries, and explains each repair in one line. Red zones are never changed automatically.
- **Describe a process → tested workflow** (`/policy#process`). A fixed parser reads a plain-language rule against a visible vocabulary and lists what it understood, could not read or assumed. The workflow is editable (steps, owners, time limits, limits, notice, auto-approve) with a diagram; golden boundary cases written from the description, a replay over past requests and the impact must look right before Admin publishes it as a policy version.
- **Agent red-team report card** (`/office`). Nine attacks through the real runtime on a sandbox copy: prompt injection (ticket, Help bot), out-of-permission tools, conflicting votes, replayed events, a loop, an action flood, log tampering and a red-zone bypass. Each shows blocked, detected or got through, the safeguard and the evidence, with a trend over runs.
- **“Why?” on numbers** (`/, /pay, /workforce, /office`). Leave balances, payslip lines, budget burn and the overview tiles rebuild themselves from their records: formula with the inputs, every record linked, the rule and policy version, and an “adds up” check. A change no record explains is shown, not hidden.

### Data model

```mermaid
erDiagram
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
  }
```

```mermaid
erDiagram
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
  }
```

| Record | Main fields |
|---|---|
| `HRRequest` | id, type (leave | document | joiner | leaver | …), employeeId, status, payload, ruleCheck {decision, results[], policyVersion}, exceptionReasons, history, humanTouched |
| `AgentEvent` | id, type, incidentId, idempotencyKey, actor, payload, policyVersion, ts, prevHash, hash |
| `AgentMessage` | id, incidentId, from, to, type (inform | request | propose | vote | escalate), subject, hop |
| `Ballot / Vote` | riskTags, voters, votes {agentId, risk 0–1, weight, reason, evidence}, deadline, outcome (continue | escalate | person: split or no quorum) |
| `PolicyVersion` | id (v1, v2, …), rules, company overrides, note, by, at, golden {passed, total}, rollbackOf |
| `PolicyException` | employeeId, ruleId, from, until (≤ 90 days), approvedBy, revokedAt (reason kept out of the audit log) |
| `Attendance / ShiftOffer / Expense` | rounded distance to site (never coordinates), status; offer checks + overtime cost; expense checks + approval steps |
| `AuditEntry` | id, at, actor, action, detail (metadata only: no message text, reasons, ID numbers or phone numbers) |

### Scale maths (assumptions, not measurements)

```
1,00,000 employees × 5 events/day = 5,00,000 events/day
5,00,000 ÷ 86,400 s       = 5.8 events/s ≈ 6 events/s average
peak = 10 × 5.8             = 58 events/s ≈ 60 events/s peak
```

- 5 engine events per employee per day on average: check-in, check-out, and about three more (a request, a decision step, a task, a reminder, a bot question).
- Events are spread over 24 hours (shifts and warehouses run around the clock).
- Peak = 10 × average: the morning check-in rush and payroll or sale days.

For comparison, measured: the demo API on one laptop process held 100 requests/second for 2 minutes with p95 40 ms and 0% errors (see *Load test* above). Production adds headroom by running several instances behind a queue (below).

### Prototype vs production

| Part | This demo | Production design |
|---|---|---|
| Database | Browser localStorage (one person's copy) | PostgreSQL (row-level security per company) |
| Event board | In-memory array, hash-chained | Kafka or Redis Streams (hash chain kept per incident) |
| Long workflows, SLAs, retries | Engine commands + timers in the page | Temporal (durable timers, retries, versioned workflows) |
| Sign-in and roles | Role switcher (demo) | Keycloak (SSO, OIDC, role and company claims) |
| Tracing and metrics | Audit log + Office metrics | OpenTelemetry → Grafana / Tempo |
| LLM phrasing | Off (template text); groq or local optional | Self-hosted vLLM (data stays in the company) |
| Personal data masking | Regex + known names before any LLM call | Microsoft Presidio (named-entity detection, Indian ID recognisers) |
| Phone calls and voice | SIMULATED call widget; browser speech | Exotel or Twilio + self-hosted Whisper |
| Messaging | In-app bell + SIMULATED email | WhatsApp Business API + email |
| Idempotency keys | Server memory, 15 minutes | Redis (SET NX EX), shared by every instance |

### Designed features (not built)

**Day-1 Ready score.** For each joiner, a checklist score from 0 to 100 a week before the start date: laptop and accounts created, documents verified, buddy and manager 1:1 booked, first-week tasks assigned, policy acknowledged. Each item is a yes/no rule with a fixed weight shown next to it; the score is the sum, never a prediction. Below the threshold, the Onboarding agent makes tasks for the owner of each missing item and the review card names what is missing. *Reuses: Joiner workflow and connectors, Onboarding agent, task list, compliance acknowledgements.*

**Exit autopilot.** When a resignation is accepted, the leaver workflow runs the rest: last working day from the notice rules, knowledge-handover tasks for the manager, asset return, access removal on the last day, final-settlement inputs to payroll pre-flight (leave encashment, recoveries), the experience and relieving letters, and an optional exit survey whose themes join the team pulse (team level only). Anything unusual, such as a notice buy-out or a dispute, goes to a person. *Reuses: Leaver workflow, document letters, payroll pre-flight, Pulse agent.*

**Payroll dispute resolver.** An employee taps “This is wrong” on a payslip line. The agents rebuild that line from its inputs (attendance days, approved corrections, overtime offers, approved expenses, the policy version) and show the difference. If an input was wrong, such as a correction approved after the cut-off, they propose the fix for Payroll to approve; if the line is right, the employee sees why, with the evidence. Pay changes are a red zone, so a person always signs off. *Reuses: Why did my pay change, payslip lines, attendance corrections, red-zone rule, review cards.*

**Internal gig marketplace.** Managers post short internal gigs (a few hours a week for a few weeks) with the skills needed. People opt in; matching uses the same visible skill rules as shift offers and the hours and rest limits, and the employee's manager approves the time. Gigs count toward learning goals. No ranking of people: everyone eligible sees the gig and can apply. *Reuses: Shift-offer checks (skills, hours, rest), Learning agent, manager approvals.*

**Team health radar (team level only).** One view per team: pulse themes, overtime hours, leave not taken, overdue approvals, and open attendance flags, each as a team total compared with the team's own previous month. Teams smaller than the minimum sample show nothing. It never shows or ranks individuals, and it suggests team actions (relief cover, priority review), not judgements about people. *Reuses: Pulse themes with the minimum sample, staffing overtime, Monday brief rules, budget burn.*

### Built / Designed / Roadmap

Built = in this demo and tested. Designed = specified, not built yet. Roadmap = later.

| Feature | Status |
|---|---|
| Workflow engine: leave, documents, joiners, leavers, SLAs, reminders, audit log (`/`) | Built |
| Event board, 18 agents, safety rails (`/office`) | Built |
| Consensus votes, escalation review cards, SIMULATED call widget (`/office`) | Built |
| Hiring pipeline with rubric scores and HR sign-off (no face, expression or emotion in any score) (`/hiring`) | Built |
| Voice: Talk to HR (en-IN, hi-IN), spoken call scripts, interview answers by voice | Built |
| Policy as software: versions, golden scenarios, simulator, rollback, exception ledger (`/policy`) | Built |
| Multi-company policy inheritance (group → company overrides) (`/policy`) | Built |
| Attendance: geofenced check-in, corrections, flags before payroll (`/attendance`) | Built |
| Ops-aware staffing: gaps, rule-checked shift offers, sale mode, temps (`/workforce`) | Built |
| Finance: budget burn, reimbursements, payroll pre-flight, why did my pay change (`/pay`) | Built |
| REST API with idempotency and a k6 load test (measured) (`/api-docs`) | Built |
| Optional LLM phrasing (none | groq | local), masked | Built |
| Manager Monday brief: who's off, approvals waiting, team pulse (hidden below 5 responses), budget, 1:1 topics with evidence, one-click actions; Scenario 7 (`/brief`) | Built |
| Compliance calendar (synthetic filings, certificate expiries, policy acknowledgements) with agent reminders and overdue tasks; audit pack in one click (HTML or PDF; decisions, policy versions, exceptions without reasons, hash-chain check) (`/compliance`) | Built |
| Policy gap detector: unanswered bot questions (masked, no one's name) clustered by TF-IDF → draft clause from a template → HR fills in and approves → new policy version → the bot answers; Scenario 8 (`/policy#gaps`) | Built |
| Self-healing workflows: hourly health check finds approver left/away, no owner, step > 2× SLA, connector failure → reassign up the chain, retry with backoff (15, then 30 min), pause safely with a task for IT; one-line explanation in the Office feed and audit log; red zones (termination, pay change, confidential) are never changed, a person is told; Scenario 9 (`/office`) | Built |
| Describe a process → tested workflow: deterministic parser with a visible vocabulary (lists what it could not read or assumed) → editable config (request type, steps, owners, time limits, limits, notice, auto-approve) + Mermaid diagram → golden boundary cases written from the description + replay over past requests (SIMULATED WFH history) + impact → Admin publishes as a policy version (retire / roll back). Optional LLM (POST /api/process/tidy) only rewords, masked and number-checked; off by default (`/policy#process`) | Built |
| Described processes as live request types employees submit (today: designed, tested, versioned) | Designed |
| Agent red-team report card: the Auditor runs 9 attacks (prompt injection in a ticket and in the Help bot, out-of-permission tools, conflicting votes, replayed events, loop, action flood, log tampering, red-zone bypass) on a sandbox copy through the real runtime — nightly (first visit of the demo day; production: a cron job) and on demand; pass/fail per attack with the safeguard that stopped it and the evidence, plus a trend over runs; anything that gets through is flagged (`/office`) | Built |
| “Why?” trace on numbers: leave balances (employee home), payslip lines (Pay, once amounts are shown), department budget burn (Workforce), No-touch and Exception rate tiles (Admin overview), Resolved by agents (Office) → formula with the inputs, every record it comes from (linked), the rule and policy version, and an “adds up” check; anything unexplained is shown (`/, /pay, /workforce, /office`) | Built |
| “Why?” on the remaining numbers (charts, hiring scores, Monday brief counts) | Roadmap |
| Day-1 Ready score (see Designed features) | Designed |
| Exit autopilot | Designed |
| Payroll dispute resolver | Designed |
| Internal gig marketplace | Designed |
| Team health radar (team level only) | Designed |
| Real telephony, WhatsApp, SSO, Postgres, Temporal (see the production table) | Roadmap |

<!-- agentos-docs:end -->

## About: tools, cost and data

**Cost: ₹0.** Every library the app uses is free and open source. There is no database, no paid API, no required API key and no hosting bill. (The optional LLM phrasing can use a Groq key or a local model; it is off by default.)

| Tool | Used for | Licence |
|---|---|---|
| Next.js 16 | App framework (App Router, static pages, API routes) | MIT |
| React 19 | User interface | MIT |
| TypeScript | Typed engine and UI | Apache-2.0 |
| Tailwind CSS 4 | Styling, frosted-glass look | MIT |
| Motion (framer-motion) | Animations | MIT |
| Zod 4 | Form, saved-data and API validation | MIT |
| Mermaid | Workflow, architecture and data-model diagrams | MIT |
| pdf-lib | Sample letters as PDF, made in the browser | MIT |
| Geist font | Typeface | SIL OFL 1.1 |
| Vitest, ESLint | Tests and code checks (dev only) | MIT |
| k6 | API load test (dev only; not shipped) | AGPL-3.0 |
| Playwright (playwright-core) | Browser checks during development (not shipped) | Apache-2.0 |
| Claude Code | AI coding assistant (Anthropic) used to write and test the code | Commercial tool |

- **Synthetic data:** 30 made-up employees. All salaries, phone numbers and requests are fake; the three company names are only labels, and no real company data is used. The data stays in your browser.
- **Help bot:** rule-based keyword matching over a small dummy FAQ, labelled "AI assist — demo". No language model or external AI service is called. Voice uses the browser's own speech service (processed by the browser vendor).
- **What is simulated:** see the section above. The app also has an **About** page (`/about`).
- **References:**
  - Official brief #7 (statuses, step owners and due dates, manager approvals, notifications, reminders, activity log).
  - Design inspirations: the frosted-glass ("glassmorphism") style, spring-based motion, and the horizontal status stepper common in workflow and ticketing tools.
  - WCAG 2.2 AA contrast targets.

## Code map

- `src/lib/engine/`: the pure workflow engine and its tests in `__tests__/`.
  - `engine.ts`: commands (submit, decide, record).
  - `lifecycle.ts`: statuses, transitions and notifications.
  - `steps.ts`: steps with owners and due dates.
  - `routing.ts`: approvers, SLA, reminders and escalation.
  - `rules.ts`: the rules.
  - `demo.ts`: the one-click demos.
- `src/components/workflow.tsx`: status stepper, steps card, next-task banner, approve/reject/record panel and activity log.
- `src/app/`: pages, including `/how-it-works` (the same diagram and state table as this README) and `/admin/log`.
