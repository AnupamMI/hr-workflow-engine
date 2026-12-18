// Builds the demo's starting state from the seed files in src/data.
import { companies, departments } from "@/data/companies";
import { defaultConfig, workflows } from "@/data/defaultConfig";
import { employees, leaveBalances } from "@/data/employees";
import { holidays } from "@/data/holidays";
import { leavePolicy } from "@/data/leavePolicy";
import { DEFAULT_TEMPLATES } from "@/data/documentTemplates";
import { initialPolicyBook } from "@/lib/policy/versions";
import { emptyWorkforce, seedAttendanceInto } from "@/lib/workforce/attendance";
import { emptyCompliance, seedComplianceInto } from "@/lib/compliance/calendar";
import { emptyAgentOS } from "@/lib/agents/board";
import { salaryBands } from "@/data/salaryBands";
import { defaultFrustrationKeywords, defaultSensitiveTopics } from "@/data/bot";
import { policyFaqs } from "@/data/policy";
import { accessGroupsFor } from "./connectors";
import { addDays, addWorkingDays, dateOf, nextWorkingDay } from "./dates";
import { recordLeave, submitDocument, submitLeave } from "./engine";
import { clone } from "./internal";
import type { Actor, AppState, EngineContext, Employee, ISODateTime } from "./types";

export const SCHEMA_VERSION = 6;

export function employeeActor(e: Pick<Employee, "id" | "name">): Actor {
  return { type: "employee", id: e.id, name: e.name };
}

/** Seed data only — no requests or history. */
export function createBaseState(now: ISODateTime): AppState {
  const emps = clone(employees);
  return {
    schemaVersion: SCHEMA_VERSION,
    seededAt: now,
    seq: 0,
    companies: clone(companies),
    departments: clone(departments),
    employees: emps,
    balances: clone(leaveBalances),
    holidays: clone(holidays),
    policy: clone(leavePolicy),
    salaryBands: clone(salaryBands),
    workflows: clone(workflows),
    config: clone(defaultConfig),
    requests: [],
    audit: [],
    integrations: [],
    tasks: [],
    courses: [],
    documents: [],
    templates: clone(DEFAULT_TEMPLATES),
    agentos: emptyAgentOS(),
    policyBook: initialPolicyBook(defaultConfig, now),
    workforce: emptyWorkforce(),
    compliance: emptyCompliance(),
    itAccounts: emps.map((e, i) => ({
      employeeId: e.id,
      username: e.email.split("@")[0],
      active: true,
      laptopId: `LAP-${2001 + i}`,
      accessGroups: accessGroupsFor(e),
    })),
    payroll: emps.map((e) => ({ employeeId: e.id, bandId: e.bandId, salary: e.salary, active: true })),
    dismissedSuggestions: [],
    hrAvailability: {},
    bot: {
      confidenceThreshold: 0.55,
      faqs: clone(policyFaqs),
      sensitiveTopics: clone(defaultSensitiveTopics),
      frustrationKeywords: [...defaultFrustrationKeywords],
    },
    conversations: [],
    notifications: [],
    clockOffsetMs: 0,
  };
}

/**
 * Seed data plus a little history relative to `now`, created by running real events through the engine
 * (so the audit and integration logs are consistent):
 *  - Arjun (e03) and Vikram (e05) are off ~10 working days from now → Kavya (e04) applying then hits a team clash.
 *  - One sick leave, one salary certificate, one auto-reject (Manish, low balance), and one long leave waiting for HR.
 */
export function createSeedState(now: ISODateTime): AppState {
  let state = createBaseState(now);
  const today = dateOf(now);
  const h = state.holidays;
  const at = (daysAgo: number, time = "09:15:00") => `${addDays(today, -daysAgo)}T${time}.000Z`;
  const ctxFor = (id: string, daysAgo: number, time?: string): EngineContext => {
    const e = state.employees.find((x) => x.id === id)!;
    return { now: at(daysAgo, time), actor: employeeActor(e) };
  };

  const clashStart = addWorkingDays(today, 10, h);
  state = submitLeave(state, { employeeId: "e03", leaveType: "annual", startDate: clashStart, endDate: addWorkingDays(clashStart, 2, h), reason: "Family visit" }, ctxFor("e03", 6)).state;
  state = submitLeave(state, { employeeId: "e05", leaveType: "casual", startDate: clashStart, endDate: clashStart, reason: "Personal work" }, ctxFor("e05", 5, "11:40:00")).state;

  const sickStart = nextWorkingDay(addDays(today, -4), h);
  state = submitLeave(state, { employeeId: "e14", leaveType: "sick", startDate: sickStart, endDate: sickStart, reason: "Fever" }, ctxFor("e14", 4, "08:05:00")).state;

  state = submitDocument(state, { employeeId: "e08", documentType: "salary_certificate", purpose: "Home loan application" }, ctxFor("e08", 3, "14:20:00")).state;

  // HR (Shalini for Stellaro, Deepak for Snapdeal and Unicommerce) has recorded the older approved leave.
  // Vikram's casual day (e05) is still waiting to be recorded, so HR has a task on day one.
  const hrCtx = (id: string, daysAgo: number, time: string): EngineContext => ({ now: at(daysAgo, time), actor: { type: "hr", id, name: state.employees.find((x) => x.id === id)!.name } });
  for (const [employeeId, daysAgo] of [["e03", 5], ["e14", 3]] as const) {
    const r = state.requests.find((x) => x.employeeId === employeeId && x.status === "approved");
    if (r) state = recordLeave(state, { requestId: r.id }, hrCtx(r.assignee?.id ?? "e27", daysAgo, "11:30:00"));
  }

  const longStart = addWorkingDays(today, 20, h);
  state = submitLeave(state, { employeeId: "e19", leaveType: "annual", startDate: longStart, endDate: addWorkingDays(longStart, 5, h), reason: "Trip home" }, ctxFor("e19", 2, "10:30:00")).state;

  state = submitLeave(state, { employeeId: "e23", leaveType: "annual", startDate: longStart, endDate: addWorkingDays(longStart, 5, h), reason: "Wedding in the family" }, ctxFor("e23", 1, "16:45:00")).state;

  seedAttendanceInto(state, now);
  seedComplianceInto(state, now);
  state.seededAt = now;
  return state;
}
