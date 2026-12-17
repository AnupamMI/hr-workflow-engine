// Scripted scenarios for the Office. Each step is one outside event; the agents do the rest.
// Scenarios 1 and 3 show both outcomes: a vote the agents settle below the threshold, and one that crosses it.
import { addDays, dateOf, nextWorkingDay } from "@/lib/engine/dates";
import type { AppState, ISODateTime } from "@/lib/engine/types";
import { raise, type ExternalEvent } from "./external";
import { hiringIncident } from "./roster/hiring";
import { GAP_QUESTIONS } from "@/data/agentos/gaps";

type Payload = Record<string, unknown>;

export interface ScenarioStep {
  label: string;
  event: Omit<ExternalEvent, "idempotencyKey" | "payload"> & {
    /** Fixed, or built at run time (e.g. "tomorrow" from the demo clock; ids unique per run). */
    payload: Payload | ((now: ISODateTime, state: AppState, runId: string) => Payload);
  };
}

export interface Scenario {
  id: number;
  title: string;
  summary: string;
  steps: ScenarioStep[];
  /** What a person does at the end (the agents stop here). */
  humanStep?: string;
  /** Which outcomes the run shows, so the demo can point at them. */
  shows: Array<"agents resolve" | "escalates" | "human sign-off" | "tasks">;
}

const C = "CAND-01";
const nextWorkday = (now: ISODateTime, state: AppState) => nextWorkingDay(addDays(dateOf(now), 1), state.holidays);
const perRun = (id: string, runId: string) => (runId === "run" ? id : `${id}-${runId}`);
const emergencyLeave = (employeeId: string, kind: string) => (now: ISODateTime, state: AppState) => {
  const d = nextWorkday(now, state);
  return { employeeId, leaveType: "annual", startDate: d, endDate: d, emergency: true, emergencyKind: kind, reason: "Emergency" };
};

export const SCENARIOS: Scenario[] = [
  {
    id: 1,
    title: "Emergency leave during a sale surge",
    summary:
      "The SIMULATED forecast shows short shifts. Two people report emergencies for tomorrow; policy approves both provisionally. Tanvi's shift is fully staffed, so the agents settle it themselves. Ritu's shift is already below minimum staffing, so the vote crosses the threshold: review card and a call to HR, while Ritu's leave stays approved.",
    steps: [
      { label: "Sale forecast arrives (SIMULATED Uniware feed)", event: { type: "ops.forecast", incidentId: "INC-SALE", payload: {} } },
      { label: "Tanvi Bhatt (night shift, fully staffed) has a family emergency", event: { type: "workflow.leave_request", incidentId: "INC-LEAVE-e20", payload: emergencyLeave("e20", "family") } },
      { label: "Ritu Saxena (morning shift, 75% staffed) has a medical emergency", event: { type: "workflow.leave_request", incidentId: "INC-LEAVE-e18", payload: emergencyLeave("e18", "medical") } },
    ],
    humanStep: "HR takes the call (Acknowledge) and arranges cover for the morning shift.",
    shows: ["agents resolve", "escalates"],
  },
  {
    id: 2,
    title: "Hire → onboarding → learning",
    summary: "A new joiner starts the engine's joiner workflow, an onboarding checklist with owners and due dates, a first-week learning module, and a document check (SIMULATED reader) for HR to sign off.",
    steps: [
      {
        label: "Zoya Khan accepts the offer",
        event: {
          type: "employee.hired",
          incidentId: "INC-HIRE-ZOYA",
          payload: (now, state) => ({ name: "Zoya Khan", email: "zoya.khan@example.test", title: "Backend Engineer", jobFamily: "engineering", companyId: "unicommerce", departmentId: "uc-prod", managerId: "e13", bandId: "B2", salary: 1_400_000, startDate: addDays(nextWorkday(now, state), 14), location: "Gurugram" }),
        },
      },
      { label: "Zoya uploads her documents (SIMULATED reader)", event: { type: "onboarding.documents", incidentId: "INC-HIRE-ZOYA", payload: { joinerName: "Zoya Khan" } } },
    ],
    humanStep: "HR signs off the document check.",
    shows: ["tasks", "human sign-off"],
  },
  {
    id: 3,
    title: "Angry repeat ticket → policy + pulse → escalation",
    summary: "An annoyed IT ticket is routed and settled by the agents (vote below the threshold). Then a third-time payroll complaint pulls in Policy and Pulse; the weighted risk crosses the threshold: review card and a call to the HR partner.",
    steps: [
      { label: "Earlier: an annoyed IT ticket", event: { type: "helpdesk.ticket", incidentId: "INC-TCK-101", payload: (_n, _s, runId) => ({ ticketId: perRun("TCK-101", runId), employeeId: "e09", text: "This is unacceptable, my laptop VPN is broken." }) } },
      { label: "Kavya writes in for the third time about her payslip", event: { type: "helpdesk.ticket", incidentId: "INC-TCK-102", payload: (_n, _s, runId) => ({ ticketId: perRun("TCK-102", runId), employeeId: "e04", text: "Third time asking!!! My payslip is wrong and nobody replies. Ridiculous." }) } },
    ],
    humanStep: "The HR partner takes the call and owns the payslip issue to closure.",
    shows: ["agents resolve", "escalates"],
  },
  {
    id: 4,
    title: "Meeting transcript → tasks",
    summary: "The Meetings agent turns a transcript into a summary, decisions and action items. Owned actions become engine tasks; missing owners or dates are marked “Not specified”.",
    steps: [{ label: "Sale-readiness meeting ends", event: { type: "meeting.transcript", incidentId: "INC-MTG-1", payload: { transcriptId: "MTG-1" } } }],
    shows: ["tasks"],
  },
  {
    id: 5,
    title: "Skill gap → hiring + learning proposal",
    summary: "The Org agent checks skill coverage with a visible rule, finds the top 2 gaps, and proposes a hire to the Recruiter and an upskilling module to Learning.",
    steps: [{ label: "Quarterly org review", event: { type: "org.review", incidentId: "INC-ORG-Q4", payload: {} } }],
    shows: ["tasks"],
  },
  {
    id: 6,
    title: "Candidate interview → report → HR decision",
    summary:
      "Recruiter ranks 8 synthetic candidates, Scheduler books an interview, the candidate consents to a SIMULATED identity check, the Interviewer scores answers on a visible rubric, the Verifier checks claims, and the Chief writes a recommendation for HR.",
    steps: [
      { label: "Job opened: Backend Engineer", event: { type: "job.opened", incidentId: "INC-JOB-1", payload: { jobId: "JOB-1" } } },
      { label: "HR shortlists Rhea Kapoor", event: { type: "candidate.shortlisted", incidentId: hiringIncident(C), payload: { candidateId: C, jobId: "JOB-1" } } },
      { label: "Candidate consents to the identity check (SIMULATED)", event: { type: "identity.check", incidentId: hiringIncident(C), payload: { candidateId: C, consent: true, codesMatch: true } } },
      { label: "Interview completed (scripted answers)", event: { type: "interview.completed", incidentId: hiringIncident(C), payload: { candidateId: C, jobId: "JOB-1" } } },
    ],
    humanStep: "HR opens the candidate report and chooses Shortlist, Reject or Need more info.",
    shows: ["human sign-off"],
  },
  {
    id: 7,
    title: "Manager Monday brief",
    summary:
      "Kavya asks for a week off starting next working day: too long and too short notice, so it waits for Priya. On Monday morning the Analyst compiles a brief for every manager from fixed rules (who's off, approvals waiting, team pulse, budget, 1:1 topics with evidence) and delivers it. Only counts go on the board; each brief is shown only to its manager.",
    steps: [
      {
        label: "Kavya Iyer asks for 5 days off from the next working day",
        event: {
          type: "workflow.leave_request",
          incidentId: "INC-BRIEF-LEAVE",
          payload: (now, state) => {
            const d = nextWorkday(now, state);
            return { employeeId: "e04", leaveType: "annual", startDate: d, endDate: nextWorkingDay(addDays(d, 6), state.holidays), reason: "Family wedding" };
          },
        },
      },
      { label: "Monday 08:00: time for the weekly brief", event: { type: "brief.monday", incidentId: "INC-BRIEF", payload: {} } },
    ],
    humanStep: "Priya opens Monday brief (Manager menu), approves or rejects Kavya's leave, and adds a 1:1 topic in one click.",
    shows: ["agents resolve"],
  },
  {
    id: 8,
    title: "Policy gap detector",
    summary:
      "The bot couldn't answer 8 questions this week. Helpdesk stores them masked, without who asked. In the weekly review the Policy agent clusters them by TF-IDF similarity: 3+ alike is a gap (here: working from another city, paternity leave), each with a draft clause. HR fills in the blanks and approves: a new policy version, and the bot answers from then on.",
    steps: [
      { label: "This week: 8 questions the bot couldn't answer", event: { type: "bot.unanswered", incidentId: "INC-GAPS", payload: { questions: GAP_QUESTIONS } } },
      { label: "Weekly policy gap review", event: { type: "policy.gap_review", incidentId: "INC-GAPS", payload: {} } },
    ],
    humanStep: "HR opens Policy → Gaps, fills in the [brackets] of a draft clause and approves it; the Help bot answers it from the new version.",
    shows: ["human sign-off"],
  },
  {
    id: 9,
    title: "Broken workflow heals itself",
    summary:
      "Meera asks for a week off; it waits for her manager Siddharth. The SIMULATED HRIS feed then reports that Siddharth left 3 days ago, so the step is stuck with someone who can't act. The hourly health check finds it and reassigns it up the chain to Karan (manager's manager), notifies both, and explains the repair in one line. Red-zone cases (termination, pay change, confidential) are never changed automatically.",
    steps: [
      {
        label: "Meera Pillai asks for 5 days off (waits for Siddharth Joshi)",
        event: {
          type: "workflow.leave_request",
          incidentId: "INC-HEAL-LEAVE",
          payload: (now, state) => {
            const d = nextWorkday(now, state);
            return { employeeId: "e14", leaveType: "annual", startDate: d, endDate: nextWorkingDay(addDays(d, 6), state.holidays), reason: "Family visit" };
          },
        },
      },
      { label: "HRIS feed (SIMULATED): Siddharth Joshi left 3 days ago", event: { type: "hris.sync", incidentId: "INC-HEAL", payload: (now) => ({ left: [{ employeeId: "e13", lastDay: addDays(dateOf(now), -3) }] }) } },
      { label: "Hourly workflow health check", event: { type: "workflow.health_check", incidentId: "INC-HEAL", payload: {} } },
    ],
    humanStep: "Karan sees Meera's request in My approvals with the reason it moved to him, and decides.",
    shows: ["agents resolve"],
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
  const payload = typeof step.event.payload === "function" ? step.event.payload(now, state, runId) : step.event.payload;
  return raise(state, { ...step.event, payload, incidentId: runIncident(step.event.incidentId, runId), actor: { type: "external", id: `scenario-${scenario.id}`, name: `Scenario ${scenario.id}` }, idempotencyKey: `scn:${runId}:${scenario.id}:${index}` }, now);
}

export function runScenario(state: AppState, id: number, now: ISODateTime, runId = "run"): AppState {
  const sc = scenarioById(id);
  if (!sc) return state;
  return sc.steps.reduce((s, _step, i) => runScenarioStep(s, sc, i, now, runId), state);
}
