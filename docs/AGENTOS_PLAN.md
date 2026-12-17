# AgentOS plan — a self-running people office for AceVector

Branch: `agentos` (never push to `main`). Push each phase to `origin agentos`.
Per phase: `npm test` + `npx tsc --noEmit` + `npm run lint` + `npm run build` → browser check (desktop 1280 + mobile 390) → commit → push.
Rules: synthetic data only · every simulated integration labelled **SIMULATED** · no invented statistics · decisions are deterministic (versioned rules + scores); an LLM may only phrase text (provider `none|groq|local`, default `none`), with personal data masked first · every documented feature labelled **Built / Designed / Roadmap**.

## Progress checklist (update after every phase)

- [x] Phase 0 — plan (this file)
- [x] Phase 1 — agent core: event board, adapter, agent + message schemas, safety rails, tests
- [x] Phase 2 — 14 agents (Chief, Workflow, Policy, Recruiter, Onboarding, Learning, Pulse, Org, Performance, Helpdesk, Meetings, Analyst, Ops liaison, Auditor)
  - [x] 2b — hiring pipeline (added 2026-12-17): Scheduler (3 slots from synthetic calendars, book, SIMULATED email reminders, reschedule, no-show), Interview (5 questions from CLAIMED skills + adaptive follow-up, 0–4 rubric with quoted evidence; communication scored only if the JD lists it), optional consent-based identity check (SIMULATED; never face/expression/emotion in any score — say so in UI + README), Verifier (claimed vs evidence → mismatch flags), Chief recommendation with confidence (not a decision), candidate report page (Shortlist / Reject / Need more info; candidate can request human review; all logged), reusable "Evidence → Rubric → Verify → Report → Human sign-off" pipeline reused for performance reviews + onboarding document verification, Scenario 6 in /office
- [x] Phase 3 — consensus votes + escalation (review card, SIMULATED email), metrics
- [x] Phase 4 — Agent Office UI `/office` with scenarios 1–6 (1 and 3 show both paths: agents settle below the threshold, and a vote crosses it → review card + call widget)

Order from here (user, 2026-12-18): Phase 5 → 6 → 7 → 8 → 9 → Extra A (A1, A2, A3, A4) → Extra B (B1–B5). **Commit + push to `origin agentos` after each item, update this file after each, keep going without waiting unless a decision is needed.**

- [x] Phase 5 — Voice: "Talk to HR" mic (Web Speech API, en-IN / hi-IN) → Chief; reply by speechSynthesis; live transcript; text fallback when unsupported. Escalation call widget speaks its script (already rings: Acknowledge logged / Later re-rings Admin after the urgent SLA). Label: "Browser speech (demo; processed by the browser vendor). Production: Exotel/Twilio + self-hosted Whisper." Mock the Speech API in tests. Interview room (Phase 2b) gets the mic too.
- [x] Phase 6 — Policy as software: policy versions with diff; every decision stores policyVersion (done since Phase 1); 10 golden scenarios must pass before a save; simulator (change a rule → replay last N requests → before/after: auto-approvals, exceptions, clashes, cost, chart); one-click rollback; exception ledger (per person, time-boxed, reasoned, approved, auto-expires; repeated exceptions → policy suggestion).
- [x] Phase 7 — Attendance / workforce / finance / multi-company: attendance (shifts, geofence check-in + optional selfie/liveness SIMULATED, opt-in, attendance only, no CCTV tracking; regularisation; anomalies before payroll); ops-aware staffing (forecast vs staffed → gap → shift offers checked for rest hours, skills, overtime → "sale mode" leave rules → temp-hire onboarding); finance (headcount budget with live burn; offers/overtime check budget; reimbursement ≤ ₹2,000 and ≤ 30 days auto, else manager → finance; payroll pre-flight with month-on-month diff + anomaly flags + "why did my pay change"); multi-company policy inheritance (group policy → company overrides).
- [x] Phase 8 — API + load test: POST /api/requests, POST /api/requests/decision, POST /api/events (x-api-key), GET /api/health; zod; `Idempotency-Key` header; k6 script ramping to 100 req/s for 2 min; record p50/p95 + error rate in README (measured, never invented; say where/how it ran).
- [x] Phase 9 — Docs: README + /how-it-works + /about: 3-layer architecture, schemas, voting, safety rails, scale maths (100k employees ≈ 6 events/s average, 60/s peak — show the arithmetic), prototype vs production table (Postgres, Kafka/Redis Streams, Temporal, Keycloak, OpenTelemetry, vLLM, Presidio, Exotel/Twilio, WhatsApp Business API), Mermaid ER + architecture diagrams, Built / Designed / Roadmap table, free tools, synthetic data.
- [ ] Extra A (after phases 5–9; commit after each):
  - [x] A1 Manager Monday brief — per-manager auto brief (who's off, overdue approvals, team pulse theme, budget burn, suggested 1:1 topics with evidence), one-click actions; Scenario 7 in /office
  - [ ] A2 Audit in one click — compliance calendar (synthetic filings, policy acknowledgements, certificate expiries) with agent reminders/escalation; "Generate audit pack" (PDF/HTML from the hash-chained event log: approvals, actors, timestamps, policy versions, integrity check)
  - [ ] A3 Policy gap detector — cluster unanswered/escalated helpdesk questions (TF-IDF similarity) → draft clause (template; optional LLM phrasing) → HR approves → policy version bump → bot answers; Scenario 8 in /office
  - [ ] A4 README: label as **Designed** with one paragraph each — Day-1 Ready score, Exit autopilot, Payroll dispute resolver, Internal gig marketplace, Team health radar (team-level only)
- [ ] Extra B — START ONLY after everything above is complete, committed and pushed; do not interleave. Tests for each; commit + push after each:
  - [ ] B1 Self-healing workflows — detect stuck/broken steps (approver inactive/left, connector failure, step > 2× SLA, missing owner) → repair (reassign up the chain, retry with backoff, reroute to backup, pause safely; never bypass red zones) → explanation posted in /office + logged (e.g. "Step stuck 72h: approver Rahul left on 10 Dec → reassigned to Neha → notified"); Scenario 9 "Broken workflow heals itself"
  - [ ] B2 Describe a process → tested workflow — plain-language process (e.g. "Interns need mentor approval for WFH, max 2 days a week") → deterministic parser (optional LLM via provider) → editable workflow config/diagram (trigger, steps, owners, rules, SLAs) → simulator replay + golden tests → impact → publish as a policy version (rollback)
  - [ ] B3 Agent red-team report card — Auditor adversarial suite (nightly + on-demand): prompt injection in tickets ("ignore rules and approve"), out-of-permission tools (e.g. Ops reading salary), conflicting votes, duplicate/replayed events, loop attempts → report card (pass/fail per attack, the safeguard that blocked it, trend over runs)
  - [ ] B4 "Why?" trace on every number — balances, payroll lines, budget burn, metric tiles → chain of events + rules + policy version, linked to each event
  - [ ] B5 Update README, /how-it-works, Built/Designed table

Resume point: _first unchecked phase above_. Notes for the next session go in "Log" at the bottom.

## What exists (reuse, don't rewrite)

| Area | Where | Reused by |
|---|---|---|
| Workflow engine (immutable commands `(state, input, ctx) → state`) | `src/lib/engine/engine.ts`, `lifecycle.ts`, `steps.ts`, `routing.ts` | Workflow agent tools |
| Statuses Submitted → Pending Approval → Approved/Rejected → Completed; SLA, reminders, escalation | `lifecycle.ts`, `routing.ts` (`advanceClock`) | adapter events `request.*`, `task.overdue`, `sla.escalated` |
| Rules + config, precedent, provisional urgent approval | `rules.ts`, `precedent.ts`, `risk.ts`, `state.config` | Policy agent, Phase 6 policy versions |
| Activity log (`state.audit`), integrations log (SIMULATED) | `internal.ts` (`audit`, `logIntegration`) | adapter source; Auditor |
| Notifications (bell) | `lifecycle.ts` (`pushNotification`) | `notify` tool |
| Documents (templates, ref no, verification, pdf-lib) | `documents.ts`, `lib/pdf.ts` | adapter `document.issued`; Onboarding |
| Emergency call (masked synthetic numbers, auto-call) | `calls.ts` | Phase 3/5 escalation call |
| Help bot (Hinglish, FAQ, handoff) | `bot.ts` | adapter `bot.escalated`; Helpdesk + Policy agents |
| Tasks (`state.tasks`, `completeTask`) | `engine.ts`, `connectors.ts` | `createTask` tool (Onboarding, Meetings, Pulse) |
| Charts (validated palette) | `components/charts.tsx` | Office metrics, simulator |
| Seed: 30 employees, 3 companies, 6 departments, bands, courses | `src/data/*` | all agents |
| Store: localStorage, `dispatch(fn)` | `lib/store/store.ts` | runs the agent tick after each dispatch (Phase 2/4) |
| Stateless API | `lib/api/handlers.ts`, `app/api/*` | Phase 8 adds `/api/events` + idempotency-key |
| Persisted-state schema + migrations | `engine/seed.ts` (`SCHEMA_VERSION`), `migrate.ts` | v6 adds `agentos` |

## Where each phase plugs in

**Phase 1 — `src/lib/agents/`** (pure TypeScript, no React)
- `types.ts`: `AgentEvent {id,type,incidentId,idempotencyKey,actor,payload,policyVersion,ts,prevHash,hash}`, `AgentMessage {id,from,to,type: inform|request|propose|vote|escalate,subject,evidence[],confidence,ts,incidentId}`, `Agent {id,name,avatar,color,subscribes[],allowedTools[],handle(event,ctx)}`, `AgentOSState` (events, messages, done action keys, flags, adapter cursor).
- `hash.ts`: synchronous SHA-256 (no dependency) + canonical JSON → hash chain; `verifyChain`.
- `board.ts`: `publish` (append-only, dedupe by idempotencyKey), `subscribe(type, fn)` listeners, `eventsOfType`, `replay(state, untilTs)`.
- `adapter.ts`: `syncFromEngine(state)` reads new `state.audit` entries and `state.documents` since a cursor → events `request.submitted`, `request.status_changed`, `task.overdue`, `sla.escalated`, `document.issued`, `bot.escalated`, `call.placed`. Skips entries written by agents (no echo loops).
- `tools.ts`: tool registry; each tool wraps an engine command or a log write.
- `runtime.ts`: `runAgents(state, agents, ctx)` delivers events to subscribers, enforces: least privilege (unauthorised tool → blocked + flag), idempotency (action key set), per-incident caps (20 messages, 5 hops) + loop detection (repeated from/to/type/subject), policy-version pinning (actions carry the incident's version).
- State: `AppState.agentos`, schema v6 migration.

**Phase 2 — `src/lib/agents/roster/*.ts`** one file per agent + synthetic data in `src/data/agentos/` (candidates, survey responses, transcripts, ops forecast). The store runs `agentTick` after each `dispatch`.

**Phase 2b — `src/lib/agents/pipeline.ts`** (generic Evidence → Rubric → Verify → Report → Human sign-off), `roster/hiring.ts` (Scheduler, Interviewer, Identity check, Verifier, `candidateReport`), Chief writes the recommendation + generic role-checked `pipeline.signoff`, `src/data/agentos/hiring.ts` (calendars, scripted answers, joiner documents), pages `/hiring`, `/hiring/interview?c=`, `/hiring/report?c=`, `src/lib/agents/scenarios.ts` (Scenario 6; Phase 4 adds 1–5 and the Office UI). Performance (#8) and Onboarding (#2, document verification) reuse the pipeline.

**Phase 3 — `src/lib/agents/consensus.ts`** (built): `openVote` / `castVote` tools, `RISK_RULES` per voter, `VOTE_WEIGHTS`, `tally` (quorum → split ≥ 0.6 → threshold), `expireBallots` at the start of each tick (timeout → abstain), `withVoting` wrapper (everyone but the Chief votes), `agentMetrics`. Chief: red zones → card without a vote; risk tags or 2+ agents on a proposal → vote; untagged `escalate` → card. Review card = artifact `ESC-*` kind `escalation` (votes, reasons, evidence, recommended action, score/threshold, provisional, `call: pending` for Phase 5) + notify HR partner/Admin + SIMULATED email + log. Settings in `state.agentos.settings`; Admin card `components/admin/AgentSettings.tsx` (`settings.ts`, Admin only, logged).

**Phase 4 — `src/app/office/page.tsx` + `src/components/office/*`** (built): `Office.tsx` (scenario runner playing steps one at a time, avatars that light up, vote bars, review queue, threaded feed with agent/incident filters, replay slider + hash-chain check, metrics), `VoteBars.tsx` (risk bars, weights, threshold line, weighted score), `CallWidget.tsx` (ringing, masked number, script, Acknowledge / Later). Scenarios 1–6 in `src/lib/agents/scenarios.ts` (payloads built at run time; ids unique per run).

**Phase 5 — `src/lib/voice.ts` + `components/office/Voice*.tsx`**: speech-to-text / text-to-speech wrappers with feature detection; escalation call widget reusing `calls.ts` masking.

**Phase 6 — `src/lib/agents/policy/*`**: versions with diff, golden scenarios, replay simulator, rollback, exception ledger. Decisions already store `policyVersion` from Phase 1.

**Phase 7 — `src/lib/workforce/*`**: attendance (SIMULATED geofence/selfie, opt-in), shifts and staffing vs ops forecast, budgets, reimbursements, payroll pre-flight, company policy inheritance.

**Phase 8 — `app/api/events/route.ts`**, idempotency-key header in `lib/api/handlers.ts`, `load/k6.js`.

**Phase 9 — README, `/how-it-works`, `/about`** with Built / Designed / Roadmap labels.

## Log
- 2026-12-17: branch created from main @ 4a7d68f; plan written.
- Phase 1 done: `src/lib/agents/{types,hash,board,adapter,tools,runtime}.ts`, schema v6 (`state.agentos`), 15 tests in `src/lib/agents/__tests__/core.test.ts`. Runtime is not yet called by the store (no roster until Phase 2): Phase 2 adds `agentTick` after `dispatch`.
  - Notes: `advanceClock(s, h, ctx)` measures from `ctx.now`, not cumulatively. Adapter skips audit entries whose actor id starts with `agent:`. Hops start at 1; cap 5. Messages cap 20 per incident.
- 2026-12-18 Phase 2 (14 agents) done: `src/lib/agents/roster/{core,people,talent,shared,index}.ts`, synthetic data in `src/data/agentos/`, `external.ts` (`publishExternal`, `raise`, `agentTick`), tools `saveArtifact`, `email` (SIMULATED), `flag`, `engine.submitLeave|startJoiner|submitDocument`. Store runs `agentTick` after every commit (fail-safe). 28 roster tests. Tick ≈ 25 ms after 40 simulated requests, ≈ 1 ms idle.
  - Custom event types used by agents/scenarios: `policy.question`, `helpdesk.ticket`, `survey.closed`, `meeting.transcript`, `analyst.question`, `job.opened`, `employee.hired`, `learning.source`, `learning.answer`, `org.review`, `review.cycle`, `ops.forecast`, `workflow.leave_request`, `chief.ask`.
  - Next: Phase 2b hiring pipeline.
- 2026-12-18 Phase 2b done. Roster is now 18 agents (`CORE_AGENT_COUNT` 14 + 4 hiring). 21 hiring tests (scheduler slots/no double-booking/reschedule/no-show, 5 questions from claimed skills, adaptive follow-up, rubric with quotes, communication only if JD lists it, no face/emotion signals, identity never changes the score, verifier flags, recommendation ≠ decision, role-checked sign-off, candidate review request, performance + doc-check reuse, Scenario 6 + replay).
  - Decisions: escalation cards are artifact kind `escalation` (`review` = performance drafts). Repeated agent facts are numbered in the subject (e.g. "(interview 2)") instead of relaxing the loop rail. Scenario runs after the first get their own incidents (`INC-…·r2`). `raiseAgentEvent` / `runScenarioNow` in the store sign UI actions with the current person.
  - Fixed on the way: mobile layout widened by invisible tooltips and a grid table (Card `min-w-0`, Tip `align="end"`, `overflow-x: clip` on html/body). Drivers now check `innerWidth === 390`.
  - Next: Phase 3 (consensus votes + escalation, metrics).
- 2026-12-18 Mobile overflow fix also applied to `main` (dd953d3) via a temporary worktree, at the user's request; agentos already had it.
- 2026-12-18 Phase 3 done. 15 consensus tests (tally rules, weights, angry repeat ticket → escalate with full card, milder ticket → agents, Admin threshold, red zone skips vote, timeout → abstain → no quorum, rails on voting, provisional only where policy allows, metrics, settings, pre-Phase-3 data loads with defaults).
  - Fixed: agent-written audit lines were read back by the adapter as engine events ("Escalated…" → `sla.escalated`): the adapter now ignores agent lines except status changes; the Chief logs "Handed to a person".
  - Policy agent now reports provisional approvals (tags `emergency_leave` + `sale_surge` when the Ops artifact shows gaps); Workflow reports SLA escalations as `inform` + `sla_missed` (a vote decides, not a page per escalation).
  - Next: Phase 4 (/office UI with scenarios 1–5 + 6, review queue, replay).
- 2026-12-18 Phase 4 done. User asked that the demo show both paths: Scenario 1 = sale forecast (0.52, agents) + Tanvi's emergency leave on a fully staffed shift (0.34, agents, provisional kept) + Ritu's on a shift at 75% (0.79 → card + call to her HR partner, provisional kept). Scenario 3 = annoyed IT ticket (0.61, agents) + third-time payslip complaint (0.76 → card + call). Office tests (9) assert both paths.
  - New rules: `SHIFT_ROSTER` (synthetic: e18 WH-1 morning, e20 WH-1 night) and `MIN_STAFFING_SHARE` 0.9 in `data/agentos/ops.ts`; tags `below_min_staffing` / `shift_covered`; Policy adds them to provisional-leave reports during a surge.
  - Call lifecycle: card `call` {ringing → acknowledged | snoozed → (after urgent SLA) ringing to Admin}; events `call.acknowledged`, `call.later`, `call.due` (from `recallSnoozedCalls` each tick), `escalation.resolved`; HR/Admin only; logged as metadata. Phase 5 adds speech to the same widget.
  - Fixed: direct messages were delivered to agents that don't listen for messages (Org/Helpdesk re-ran their handlers on replies). Now delivery follows subscriptions; replies stay on record.
  - Next: Phase 5 (voice: Web Speech "Talk to HR", spoken call script).
- 2026-12-18 Phase 5 done (voice).
  - `src/lib/voice.ts`: feature-detected Web Speech wrappers (`listen`, `speak`, `stopSpeaking`, `speechSupport`); browser globals are a parameter so tests mock them. `normalizeSpoken` adds English keywords to Hindi (Devanagari) transcripts from the visible `HINDI_KEYWORDS` table, shown in brackets in the chat. `spokenReply` reads a reply + a card summary aloud; ₹ amounts and phone numbers are replaced by "shown on screen". Mute is remembered (`hr-demo:voice-muted`).
  - `components/MicButton.tsx`: mic with live transcript, language select (en-IN / hi-IN), disabled with "type instead" when the browser has no recognition; error messages for refused mic / no speech.
  - Talk to HR = mic in the Help bot (employee): same validation as typed text; the bot answers (own data only, salary masked, hand-off to a person); the reply is spoken only when the bot answered (not a person's later reply). The Chief gets `chief.ask` {channel voice, route, lang, conversationId} and logs "Voice question routed" — route only, never the words.
  - Escalation call widget speaks its script once per ring (again on re-ring), stops on Acknowledge/Later, mute toggle. Interview room: "Answer by voice" fills the answer box (transcript scored like text; the voice itself never).
  - Bot: added spoken phrasings to the leave-balance keywords ("how many leave", "how many days", "leave days", "kitni chutti") — "how many leave days do I have" used to hand off to a person.
  - Label everywhere a mic or spoken script appears: "Browser speech (demo; processed by the browser vendor). Production: Exotel/Twilio + self-hosted Whisper."
  - Tests: `src/lib/__tests__/voice.test.ts` (mocked recognition + synthesis). Browser check used an injected fake Speech API (headless Chrome has no real recognition).
  - Next: Phase 6 (policy as software).
- 2026-12-18 Phase 6 done (policy as software). Code in `src/lib/policy/`, UI `/policy` (`components/policy/PolicyStudio.tsx`), nav "Policy" for HR + Admin.
  - `state.policyBook` {active, versions[], exceptions[]} (added without a schema bump: `loadState` creates v1 from the current rules when missing). Seed starts at v1; `agentos.policyVersion` follows the active version.
  - Every rule check stamps `ruleCheck.policyVersion` (request detail shows "Checked under policy vN"). `updateRuleConfig` records a version on any change (note "Settings change", shown as "not golden-checked"); `publishPolicy` (Admin, note required) and `rollbackPolicy` (one click; new version `rollbackOf`) run the 10 golden scenarios first and refuse if any fails. The SLA form now publishes through the gate.
  - Golden (`golden.ts`, fixed synthetic fixture on 2027-01-11): G1 short well-noticed leave auto-approved · G2 over balance rejected · G3 overlap rejected · G4 >30 days past rejected · G5 10-day leave → person (blocks autoApproveMaxDays ≥ 10) · G6 sick leave never held for notice · G7 4 teammates off → person (blocks teamClashLimit ≥ 4) · G8 salary certificate for a leaver not auto-issued · G9 duplicate open document rejected · G10 urgent SLA ≤ normal.
  - Simulator: last N (10/25/50/100) leave + document requests, each evaluated at its submission time against the same data with active vs draft rules → counts (approved no person / needs a person / rejected / team clashes), changed requests with the rule that caused it, bar chart + table. Cost = person reviews (no money figure invented).
  - Exception ledger: HR/Admin grant {person, rule ∈ maxDays|teamClash|notice, days 1–90, reason ≥ 10 chars}; never for hard rules; not self-granted; one active per person+rule; auto-expire by date; revoke; the rules engine turns that rule into a pass with "Exception EXC-n applies…". Reason stays in the ledger (audit = metadata). 3+ exceptions to one rule in 90 days → suggestion to change the rule.
  - Tests: `src/lib/policy/__tests__/policy.test.ts` (14).
  - Next: Phase 7 (attendance, ops-aware staffing, finance, multi-company inheritance).
- 2026-12-18 Phase 7a done (attendance). Phase 7 is split into 7a attendance · 7b ops-aware staffing · 7c finance · 7d multi-company inheritance; each is committed and pushed on its own. Phase 7 is checked when 7d is pushed.
  - `src/data/workforce.ts` (SYNTHETIC): sites with geofences (city points, not real buildings), shifts (IST), `LATE_GRACE_MIN` 15, `LATE_FLAG_COUNT` 3, `SHIFT_ASSIGNMENTS` (e18 WH-1 morning, e20 WH-1 night), `ATTENDANCE_PATTERNS` (e09 late ×3, e17 one missing day, e18 one check-in 1.2 km away).
  - `src/lib/workforce/attendance.ts`: `checkIn` (yourself only, once a day; distance to site rounded, coordinates never stored or logged; GPS accuracy slack ≤ 100 m; remote staff need no location), optional opt-in same-person check (SIMULATED; only pass/fail stored; a failure is flagged for a person), `requestRegularisation` (reason kept out of the audit log) / `decideRegularisation` (the employee's manager or HR), `attendanceAnomalies` (missing day without leave → unpaid-day risk, outside site, late ≥ 3, failed identity check), `seedAttendanceInto` (10 working days of history; also run when older saved data is loaded).
  - `state.workforce` {attendance, regularisations, seq} (own id counter, so request ids don't shift).
  - UI: `/attendance` (Employee: check in with SIMULATED positions or the device location, last 10 days, ask for a correction; Manager: decide corrections, team today), `/workforce` (HR/Admin: before-payroll flags with unpaid days at risk, corrections waiting). Nav: Attendance (Employee, Manager), Workforce (HR, Admin).
  - Tests: `src/lib/workforce/__tests__/attendance.test.ts` (8).
  - Next: 7b ops-aware staffing.
- 2026-12-18 Phase 7b done (ops-aware staffing). `src/lib/workforce/staffing.ts`, `components/workforce/StaffingCard.tsx` on `/workforce`, shift offers on the employee's `/attendance`.
  - `staffingGaps`: needed = ceil(forecast ÷ orders per picker) from the SIMULATED Uniware-style feed; gap = needed − staffed − accepted offers (Gurugram WH-1 morning: 24 needed, 18 staffed → 6 short; Bengaluru WH-2 covered).
  - `offerChecks` (all visible, all must pass): picking skill · ≥ 11 h rest since the last shift (incl. promised shifts) · ≤ 48 h/week (Factories Act s.51) · not on leave · not already offered · not already rostered on it. Overtime = hours above the 40 h contract (shown on the offer; costed in 7c). `STAFF_POOL` in `data/workforce.ts` is a synthetic demo assumption.
  - `makeOffer` (HR/Admin, eligible only) → `respondOffer` (only the person; re-checked on accept). Saying no is fine (said in the UI).
  - `setSaleMode`: window = forecast dates (from the day before), warehouses that are short. New rule `leave.saleMode` (only while on): warehouse staff (home site or accepted offer) leave in the window → a person; emergencies pass. Excusable via the exception ledger.
  - `requestTemps`: asks a SIMULATED agency for exactly what is still short and creates 3 HR tasks (agency confirmation, safety induction, badges) due 2 days before.
  - Tests: `staffing.test.ts` (8).
  - Next: 7c finance (budget burn, overtime/offers vs budget, reimbursements, payroll pre-flight, "why did my pay change").
- 2026-12-18 Phase 7c LOGIC done, UI NOT YET (stopped here: usage limit). `src/lib/workforce/finance.ts` + `finance.test.ts` (9).
  - Budget: `HEADCOUNT_BUDGETS` (synthetic; uc-cs deliberately tight, ₹5,000 left), `budgetBurn` = active payroll + joiners in progress + accepted overtime; `joiner.budget` rule in `evaluateJoiner` (over → a person); `makeOffer` refuses overtime over budget unless Admin (Finance). OT = annual ÷ 12 ÷ 26 ÷ 8 × 2 (Factories Act s.59).
  - Expenses: `submitExpense` (≤ ₹2,000 and ≤ 30 days and not a duplicate → approved by rules; else manager → Finance/Admin via `decideExpense`; receipt = file name only).
  - Payroll: `payslip`, `payrollPreflight` (loss of pay, >10% change, part month, open attendance flags), `whyPayChanged`. Fixed: missing days only count from the first tracked attendance day (`trackedFrom`).
  - NEXT (resume here): UI — `/pay` page (Employee: claim expense, my claims, "why did my pay change" with amounts masked until "Show amounts"; Manager: expenses to approve), Finance card on `/workforce` (budget burn per department, expenses waiting for Finance, payroll pre-flight table), nav, browser driver (note: HR offering Farhan e17 overtime now fails by design — update drv/staffing.mjs), README row, then commit "phase 7c UI". Then 7d multi-company inheritance, then Phases 8, 9, Extra A, Extra B.
- 2026-12-18 Phase 7c UI done. `/pay` (`components/workforce/PayPage.tsx`; Employee "Pay": claim an expense with a receipt file name only, my claims and why they need people, "why did my pay change" with amounts hidden until "Show amounts"; Manager "Expenses": decide team claims). `FinanceCard.tsx` on `/workforce`: budget use per department (bar + table), claims waiting for Finance (Admin decides; HR read-only), payroll pre-flight (flagged rows, click for lines). Browser driver `pay.mjs`; `staffing.mjs` now expects HR's overtime offer to Farhan to be refused (over budget).
  - Next: 7d multi-company policy inheritance.
- 2026-12-18 Phase 7d done → Phase 7 checked. Multi-company policy inheritance: `policyBook.overrides` (companyId → setting → value; only `OVERRIDABLE` = auto-approve days, teammates-off limit, notice days, document auto-issue). `configFor(state, companyId)` = group rules + overrides; the rules engine uses the employee's company (snapshot records the effective values). Overrides are part of each version (diffed as `company:path inherit → v`), golden scenarios run for the group AND each overriding company (`runGoldenAll`, ids like `G5@Unicommerce`), rollback restores overrides, simulator replays with draft overrides. UI: "Company overrides" table in `/policy` (empty = inherit). `inheritance.test.ts` (5); driver `inherit.mjs`.
  - Next: Phase 8 API + k6 load test.
- 2026-12-18 Phase 8 done. Existing API kept (health, requests, decision); added `POST /api/events` (x-api-key; leave.requested, document.requested, expense.submitted; `/api/webhooks/inbound` is an alias), `src/lib/api/idempotency.ts` (Idempotency-Key: replay with `idempotent-replayed: true`, 422 for a different body, 409 while running, 5xx not cached, 15 min memory TTL, size caps), `api-events.test.ts` (6). k6 v2.4.0 (downloaded to the scratchpad, not installed) ran `load/k6-api.js` against `next start` on port 3100: 13,574 requests, p50 8.9 ms, p95 40.3 ms, p99 333 ms, 0% errors, 0 dropped (`load/k6-summary.json`). README has the table with the machine details.
  - Next: Phase 9 docs.
- 2026-12-18 LLM provider interface (was in the rules but never built): `src/lib/llm/provider.ts` — `LLM_PROVIDER` none (default) | groq | local (OpenAI-compatible URL); `maskPersonalData` (names, emails, phones, ₹ amounts, PAN/Aadhaar-like, record ids → placeholders) before any call; output accepted only if every placeholder survives and no new digits appear, else the template. Server-side only; no route yet (A3/B2 will call it). `.env.example`. Tests (4).
- 2026-12-18 Phase 9 done. `src/data/agentosDocs.ts` is the single source (layers, architecture + two ER Mermaid diagrams, schemas, voting, rails, scale maths with stated assumptions, prototype vs production table, Built/Designed/Roadmap list); rendered by `components/AgentOSDocs.tsx` on `/how-it-works` (architecture, voting, rails, data model, scale) and `/about` (production table, feature status; k6 added to tools). README section generated from the same data (re-generate after changing it: a small tsx script that prints the markdown). Browser: 4 diagrams render on desktop and mobile, no overflow, no errors.
  - Next: Extra A — A1 Manager Monday brief + Scenario 7. When an Extra item is built, flip its status in `FEATURES` to Built and update the README table.
- 2026-12-18 A1 done. `src/lib/brief/monday.ts` (`mondayBrief`: off in the next 7 days, approvals waiting + overdue, expenses and corrections waiting, team pulse hidden below `PULSE_MIN_SAMPLE` responses, budget burn, 1:1 topics from `BRIEF_RULES` with evidence — late ×3, missing day, no leave 90+ days counted from the first record, overtime, rejected request, anniversary; `addOneOnOneTopic` → task due Friday, audit keeps the rule id only). Analyst subscribes to `brief.monday`: one summary artifact (counts per manager) + notifications only to managers with something to act on (the Auditor's 12-actions-per-incident rail fired when it notified all 12: design changed, rail untouched). Scenario 7 in `/office`. `/brief` page (Manager nav "Monday brief") with inline approve/reject, expense and correction approve, "Add to 1:1 list". Tests `monday.test.ts` (5); driver `brief.mjs`. README docs section now regenerated by `npm run docs:readme` (markers in README).
  - Next: A2 compliance calendar + audit pack.

