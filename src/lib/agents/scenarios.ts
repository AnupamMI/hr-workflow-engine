// Scripted scenarios for the Office. Each step is one outside event; the agents do the rest.
// Phase 4 adds scenarios 1–5 and the UI; Scenario 6 (hiring) ships with Phase 2b.
import type { AppState, ISODateTime } from "@/lib/engine/types";
import { raise, type ExternalEvent } from "./external";
import { hiringIncident } from "./roster/hiring";

export interface ScenarioStep {
  label: string;
  event: Omit<ExternalEvent, "idempotencyKey">;
}

export interface Scenario {
  id: number;
  title: string;
  summary: string;
  steps: ScenarioStep[];
  /** What a person does at the end (the agents stop here). */
  humanStep?: string;
}

const C = "CAND-01";

export const SCENARIOS: Scenario[] = [
  {
    id: 6,
    title: "Candidate interview → report → HR decision",
    summary: "Recruiter ranks 8 synthetic candidates, Scheduler books an interview, the candidate consents to a SIMULATED identity check, the Interviewer scores answers on a visible rubric, the Verifier checks claims, and the Chief writes a recommendation for HR.",
    steps: [
      { label: "Job opened: Backend Engineer", event: { type: "job.opened", incidentId: "INC-JOB-1", payload: { jobId: "JOB-1" } } },
      { label: "HR shortlists Rhea Kapoor", event: { type: "candidate.shortlisted", incidentId: hiringIncident(C), payload: { candidateId: C, jobId: "JOB-1" } } },
      { label: "Candidate consents to the identity check (SIMULATED)", event: { type: "identity.check", incidentId: hiringIncident(C), payload: { candidateId: C, consent: true, codesMatch: true } } },
      { label: "Interview completed (scripted answers)", event: { type: "interview.completed", incidentId: hiringIncident(C), payload: { candidateId: C, jobId: "JOB-1" } } },
    ],
    humanStep: "HR opens the candidate report and chooses Shortlist, Reject or Need more info.",
  },
];

export function scenarioById(id: number): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id);
}

/** A run's incident: the scenario's own incident id, plus the run id so each run is its own case. */
export const runIncident = (incidentId: string, runId: string) => (runId === "run" ? incidentId : `${incidentId}·${runId}`);

/** Run one step. The run id keeps repeated runs from being de-duplicated as replays. */
export function runScenarioStep(state: AppState, scenario: Scenario, index: number, now: ISODateTime, runId: string): AppState {
  const step = scenario.steps[index];
  if (!step) return state;
  return raise(state, { ...step.event, incidentId: runIncident(step.event.incidentId, runId), actor: { type: "external", id: `scenario-${scenario.id}`, name: `Scenario ${scenario.id}` }, idempotencyKey: `scn:${runId}:${scenario.id}:${index}` }, now);
}

export function runScenario(state: AppState, id: number, now: ISODateTime, runId = "run"): AppState {
  const sc = scenarioById(id);
  if (!sc) return state;
  return sc.steps.reduce((s, _step, i) => runScenarioStep(s, sc, i, now, runId), state);
}
