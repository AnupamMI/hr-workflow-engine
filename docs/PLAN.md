# No-touch HR Workflow Engine — Build plan

> Rules automate, AI assists, humans decide.

Constraints: Next.js 16 App Router + TypeScript + Tailwind v4. Deploys to Vercel with **no database and no API keys**.
All state lives in the browser (localStorage), seeded from `src/data`. Every external system is a **simulated** connector.

## Architecture

```
src/
  data/            synthetic seed data (companies, departments, employees, holidays, policy, bands, workflows.json)
  lib/engine/      pure TypeScript workflow engine — no React, no browser APIs, unit tested
    types.ts         domain + state types
    dates.ts         UTC date maths (working days, holidays, overlap)
    rules.ts         rule evaluation (leave, documents, joiner/mover bands)
    connectors.ts    simulated IT / Payroll / Learning / Email connectors → integrations log
    engine.ts        event handlers: leave.requested, document.requested, employee.joined/moved/left,
                     HR decisions, task completion, admin config changes
    learning.ts      "learning from exceptions" rule suggestions (never auto-applied)
    ai.ts            mock AI assist: keyword classifier + date extraction + confidence
    metrics.ts       no-touch rate, exception rate/reasons, completion times, requests by type
    simulate.ts      seeded random event generator ("Simulate events")
    queries.ts       read helpers (team calendar, employee context, queue)
    seed.ts          createSeedState(now)
  lib/store/       (phase 2) localStorage persistence + React context, role switcher
  app/             (phases 2–5) role-based pages
```

Engine design:
- **State in, state out.** Every command is `fn(state, input, ctx) => newState` (state is cloned, never mutated).
  `ctx` carries `now` and the acting user, so tests and the simulator control time.
- **Workflows are JSON** (`src/data/workflows.json`): trigger event, rule ids, ordered steps (system + action),
  each step toggleable by Admin unless `locked`.
- **Rules return structured results** (`ruleId`, label, passed, expected, actual, message) so the HR card can show
  the exact rule that failed and why.
- **Request lifecycle / timeline**: Submitted → Rules checked → Auto-completed | Sent to HR → (HR decision) →
  Actions executed → Completed (or Rejected).
- **Every step writes an audit entry** (who/what/when/rule/system). Every connector call writes an integrations
  log entry (system, operation, status, duration, `simulated: true`).
- A connector failure (optional simulated failure rate) sends the request to the exception queue; HR can retry.

Leave rules (defaults, editable by Admin): reject if available balance < days; auto-approve if
days ≤ 3 AND team clash ≤ 1 AND notice ≥ 7 days (sick leave is notice-exempt); otherwise → HR with reasons.

Learning from exceptions: if HR approves ≥ 3 requests blocked by the same rule (at the same rule setting, ≥ 75 %
approval), Admin sees a suggestion with a concrete new value. Accept applies it (audited); Ignore hides it.

## Phases

1. **Data + engine + unit tests** — seed data, engine modules above, Vitest suite. `npm test` + `npm run build`.
2. **Employee UI** — app shell (header, role switcher, Reset demo data, Simulate events), localStorage store,
   employee dashboard (balances, my requests, my tasks), apply leave, request document, AI assist query box,
   request detail with status timeline.
3. **HR UI** — exception queue cards (failed rule, balance, team calendar, past requests, suggested action,
   approve/reject + comment), Joiner / Mover / Leaver forms, all requests with filters.
4. **Admin UI** — no-code rule editor + workflow step toggles, audit log, integrations log, metrics with simple
   charts, rule suggestions (accept / ignore).
5. **How it works + polish** — diagram (Event → Rules → Actions → Exceptions → Audit), 4-step guided demo script,
   mobile polish, README (architecture, run, deploy).

Each phase ends with `npm test` and `npm run build`, fixing any errors.
