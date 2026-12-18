# Deck assets

Everything here is generated from the app; regenerate rather than edit. Synthetic data only.

| Folder / file | What |
|---|---|
| `screenshots/` | 9 desktop shots at 1920×1080 and 2 phone shots (390×844 CSS px at 3×, so 1170×2532), dark theme, fresh demo data, production build (no dev indicator) |
| `diagrams/` | Architecture, incident flow, request lifecycle, hiring pipeline, ER core: SVG (transparent background, plain SVG text, no embedded HTML) and PNG (2×, on #0A0A0B) |
| `facts.md` | Exact current numbers, generated from the code (tests, agents, routes, Built/Designed/Roadmap, k6, scale, voting, red team, stack, safety rails) |
| `tools/` | The three generators |

## Screenshots

| File | Shows |
|---|---|
| `01-landing-hero` | Landing hero |
| `02-landing-capability-open` | "What it runs" with the Agent Office tile expanded |
| `03-office-scenario1-vote` | Agent Office during Scenario 1: SIMULATED escalation call ringing, review card (weighted risk 0.79 ≥ 0.70), agents lit on the canvas, votes in this run |
| `04-hiring-candidate-report` | Candidate report for Rhea Kapoor after Scenario 6, waiting for HR sign-off |
| `05-policy-simulator` | Policy simulator: draft "auto-approve leave up to 3 → 1 days" replayed over past requests, before → after |
| `06-why-leave-balance` | "Why?" dialog on the annual leave balance |
| `07-employee-home` | Employee home |
| `08-admin-overview` | Admin overview with the charts under "More" open |
| `09-platform-red-team` | Platform console, red-team report card (9 attacks) |
| `10-phone-landing` | Landing on a phone |
| `11-phone-call-now` | Urgent leave on a phone: "Call now" with the masked synthetic number |

## Regenerate

```bash
npm run build && npx next start -p 3300                               # production server, in another terminal
node docs/deck/tools/shots.mjs http://localhost:3300 docs/deck/screenshots
npx tsx docs/deck/tools/diagrams.mts docs/deck/diagrams
npx tsx docs/deck/tools/facts.mts docs/deck/facts.md                 # runs the test suite and the red-team suite
```

`shots.mjs` takes an optional third argument to retake one shot, e.g. `03-`. The diagram exporter moves one edge label in the request lifecycle (Mermaid draws it on top of another); nodes, edges and text are unchanged.
