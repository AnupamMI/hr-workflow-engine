// What each export and report contains. Columns follow what the page shows, plus ids. Rows are raw here; build.ts
// scopes and masks them. Free text people typed (leave reasons, help-chat messages, correction reasons) is never
// exported.
import { CANDIDATES, JOBS } from "@/data/agentos/recruiting";
import { SITES, SHIFTS } from "@/data/workforce";
import { candidateStage, rankCandidates } from "@/lib/agents/roster";
import { addDays, dateOf } from "@/lib/engine/dates";
import { availableBalances } from "@/lib/engine/queries";
import type { AppState, Employee, HRRequest } from "@/lib/engine/types";
import { DOCUMENT_LABELS, LEAVE_TYPE_LABELS, STATUS_LABELS, TYPE_LABELS } from "@/lib/format";
import type { Column, SourceId, SourceRow } from "./types";

export interface SourceContext {
  state: AppState;
  /** Employee ids in scope; null = everyone. */
  people: Set<string> | null;
  now: string;
  filter?: { status?: string; type?: string };
}

export interface SourceDef {
  id: SourceId;
  title: string;
  /** One line for menus and the Reports page. */
  blurb: string;
  columns: Column[];
  rows: (ctx: SourceContext) => SourceRow[];
  /** Extra lines for the About sheet (how a number is worked out). */
  notes?: (ctx: SourceContext) => string[];
}

const inScope = (ctx: SourceContext, id: string) => ctx.people === null || ctx.people.has(id);
const dept = (s: AppState, id: string) => s.departments.find((d) => d.id === id)?.name ?? id;
const company = (s: AppState, id: string) => s.companies.find((c) => c.id === id)?.name ?? id;
const person = (s: AppState, id: string | null | undefined) => (id ? (s.employees.find((e) => e.id === id)?.name ?? id) : null);
const yes = (b: boolean) => (b ? "Yes" : "No");
const EMPLOYEE_STATUS: Record<Employee["status"], string> = { active: "Active", notice: "On notice", left: "Left" };

/** What a request is about, without anything the person typed. */
export function requestAbout(s: AppState, r: HRRequest): string {
  const p = r.payload;
  switch (p.kind) {
    case "leave":
      return `${LEAVE_TYPE_LABELS[p.leaveType]} leave, ${p.startDate} to ${p.endDate}, ${p.days} day${p.days === 1 ? "" : "s"}`;
    case "document":
      return DOCUMENT_LABELS[p.documentType];
    case "joiner":
      return `Joiner: ${p.title}`;
    case "mover":
      return p.moveType === "promotion" ? "Promotion" : `Transfer${p.newDepartmentId ? ` to ${dept(s, p.newDepartmentId)}` : ""}`;
    case "leaver":
      return `Leaving, last day ${p.lastDay}`;
    case "query":
      return p.confidential ? "Confidential help chat" : "HR question";
  }
}

const SITE_NAME = new Map(SITES.map((x) => [x.id, x.name]));
const SHIFT_NAME = new Map(SHIFTS.map((x) => [x.id, x.name]));

// ------------------------------------------------------------------------------------------------- datasets

const employees: SourceDef = {
  id: "employees",
  title: "Employees",
  blurb: "People, roles, departments and managers",
  columns: [
    { key: "id", header: "Employee ID", kind: "text", width: 12 },
    { key: "name", header: "Name", kind: "text", sensitive: "name", width: 22 },
    { key: "email", header: "Email", kind: "text", sensitive: "contact", width: 30 },
    { key: "title", header: "Title", kind: "text", width: 26 },
    { key: "department", header: "Department", kind: "text", width: 18 },
    { key: "company", header: "Company", kind: "text", width: 22 },
    { key: "managerId", header: "Manager ID", kind: "text", width: 12 },
    { key: "manager", header: "Manager", kind: "text", sensitive: "name", width: 22 },
    { key: "location", header: "Location", kind: "text", width: 14 },
    { key: "band", header: "Band", kind: "text", width: 8 },
    { key: "joinDate", header: "Join date", kind: "date", width: 12 },
    { key: "status", header: "Status", kind: "text", width: 11 },
  ],
  rows: (ctx) =>
    ctx.state.employees
      .filter((e) => inScope(ctx, e.id))
      .map((e) => ({
        owner: e.id,
        cells: {
          id: e.id,
          name: e.name,
          email: e.email,
          title: e.title,
          department: dept(ctx.state, e.departmentId),
          company: company(ctx.state, e.companyId),
          managerId: e.managerId,
          manager: person(ctx.state, e.managerId),
          location: e.location,
          band: e.bandId,
          joinDate: e.joinDate,
          status: EMPLOYEE_STATUS[e.status],
        },
      })),
};

const requests: SourceDef = {
  id: "requests",
  title: "Requests",
  blurb: "Leave, documents and other requests with their status",
  columns: [
    { key: "id", header: "Request ID", kind: "text", width: 12 },
    { key: "type", header: "Type", kind: "text", width: 10 },
    { key: "about", header: "About", kind: "text", width: 40 },
    { key: "employeeId", header: "Employee ID", kind: "text", width: 12 },
    { key: "employee", header: "Employee", kind: "text", sensitive: "name", width: 22 },
    { key: "status", header: "Status", kind: "text", width: 16 },
    { key: "outcome", header: "Outcome", kind: "text", width: 18 },
    { key: "wentToHR", header: "Needed a person", kind: "text", width: 10 },
    { key: "risk", header: "Risk tier", kind: "text", width: 9 },
    { key: "submittedAt", header: "Submitted (IST)", kind: "datetime", width: 17 },
    { key: "completedAt", header: "Completed (IST)", kind: "datetime", width: 17 },
  ],
  rows: (ctx) =>
    ctx.state.requests
      .filter((r) => inScope(ctx, r.employeeId))
      .filter((r) => !ctx.filter?.status || r.status === ctx.filter.status)
      .filter((r) => !ctx.filter?.type || r.type === ctx.filter.type)
      .slice()
      .reverse()
      .map((r) => ({
        owner: r.employeeId,
        cells: {
          id: r.id,
          type: TYPE_LABELS[r.type],
          about: requestAbout(ctx.state, r),
          employeeId: r.employeeId,
          employee: person(ctx.state, r.employeeId),
          status: STATUS_LABELS[r.status],
          outcome: r.outcome ? r.outcome.replace(/_/g, " ") : null,
          wentToHR: yes(r.humanTouched),
          risk: r.riskTier,
          submittedAt: r.submittedAt,
          completedAt: r.completedAt ?? null,
        },
      })),
};

const ATTENDANCE_STATUS = { present: "Present", late: "Late", outside: "Outside the site", remote: "Remote" } as const;

const attendance: SourceDef = {
  id: "attendance",
  title: "Attendance",
  blurb: "Check-ins with status, lateness and site",
  columns: [
    { key: "id", header: "Record ID", kind: "text", width: 12 },
    { key: "date", header: "Date", kind: "date", width: 12 },
    { key: "employeeId", header: "Employee ID", kind: "text", width: 12 },
    { key: "employee", header: "Employee", kind: "text", sensitive: "name", width: 22 },
    { key: "status", header: "Status", kind: "text", width: 16 },
    { key: "minutesLate", header: "Minutes late", kind: "int", width: 10 },
    { key: "checkedInAt", header: "Checked in (IST)", kind: "datetime", width: 17 },
    { key: "site", header: "Site", kind: "text", width: 20 },
    { key: "shift", header: "Shift", kind: "text", width: 10 },
    { key: "distanceM", header: "Distance to site (m)", kind: "int", width: 12 },
    { key: "selfie", header: "Same-person check (SIMULATED, opt-in)", kind: "text", width: 14 },
  ],
  rows: (ctx) =>
    ctx.state.workforce.attendance
      .filter((a) => inScope(ctx, a.employeeId))
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date) || a.employeeId.localeCompare(b.employeeId))
      .map((a) => ({
        owner: a.employeeId,
        cells: {
          id: a.id,
          date: a.date,
          employeeId: a.employeeId,
          employee: person(ctx.state, a.employeeId),
          status: ATTENDANCE_STATUS[a.status],
          minutesLate: a.minutesLate ?? null,
          checkedInAt: a.at,
          site: SITE_NAME.get(a.siteId) ?? a.siteId,
          shift: SHIFT_NAME.get(a.shiftId) ?? a.shiftId,
          distanceM: a.distanceM ?? null,
          selfie: a.selfie ?? "not used",
        },
      })),
};

const leaveBalances: SourceDef = {
  id: "leave_balances",
  title: "Leave balances",
  blurb: "Days left per leave type (pending requests already taken off)",
  columns: [
    { key: "employeeId", header: "Employee ID", kind: "text", width: 12 },
    { key: "employee", header: "Employee", kind: "text", sensitive: "name", width: 22 },
    { key: "department", header: "Department", kind: "text", width: 18 },
    { key: "annual", header: "Annual (days)", kind: "decimal", width: 10 },
    { key: "sick", header: "Sick (days)", kind: "decimal", width: 10 },
    { key: "casual", header: "Casual (days)", kind: "decimal", width: 10 },
    { key: "total", header: "Total (days)", kind: "decimal", width: 10 },
  ],
  rows: (ctx) =>
    ctx.state.employees
      .filter((e) => e.status !== "left" && inScope(ctx, e.id))
      .map((e) => {
        const b = availableBalances(ctx.state, e.id);
        return {
          owner: e.id,
          cells: { employeeId: e.id, employee: e.name, department: dept(ctx.state, e.departmentId), annual: b.annual, sick: b.sick, casual: b.casual, total: b.annual + b.sick + b.casual },
        };
      }),
  notes: () => ["Available days: the balance minus leave that is approved or waiting for a decision."],
};

const payroll: SourceDef = {
  id: "payroll",
  title: "Payroll summary",
  blurb: "Band and pay per person (amounts masked unless your role allows)",
  columns: [
    { key: "employeeId", header: "Employee ID", kind: "text", width: 12 },
    { key: "employee", header: "Employee", kind: "text", sensitive: "name", width: 22 },
    { key: "department", header: "Department", kind: "text", width: 18 },
    { key: "band", header: "Band", kind: "text", width: 8 },
    { key: "bandRange", header: "Band range (annual)", kind: "text", width: 22 },
    { key: "annual", header: "Annual CTC", kind: "inr", sensitive: "salary", width: 14 },
    { key: "monthly", header: "Monthly gross", kind: "inr", sensitive: "salary", width: 14 },
    { key: "active", header: "On payroll", kind: "text", width: 10 },
  ],
  rows: (ctx) =>
    ctx.state.payroll
      .filter((p) => inScope(ctx, p.employeeId))
      .map((p) => {
        const e = ctx.state.employees.find((x) => x.id === p.employeeId);
        const band = ctx.state.salaryBands.find((b) => b.id === p.bandId);
        return {
          owner: p.employeeId,
          cells: {
            employeeId: p.employeeId,
            employee: e?.name ?? p.employeeId,
            department: e ? dept(ctx.state, e.departmentId) : null,
            band: p.bandId,
            bandRange: band ? `${inr(band.min)} – ${inr(band.max)}` : null,
            annual: p.salary,
            monthly: Math.round(p.salary / 12),
            active: yes(p.active),
          },
        };
      }),
  notes: () => ["Monthly gross = annual CTC ÷ 12, rounded. Synthetic amounts."],
};

const hiring: SourceDef = {
  id: "hiring",
  title: "Hiring pipeline",
  blurb: "Candidates, fit scores and pipeline stage",
  columns: [
    { key: "candidateId", header: "Candidate ID", kind: "text", width: 12 },
    { key: "name", header: "Candidate", kind: "text", sensitive: "name", width: 20 },
    { key: "job", header: "Job", kind: "text", width: 26 },
    { key: "score", header: "Fit score", kind: "decimal", width: 9 },
    { key: "matched", header: "Matched skills", kind: "text", width: 30 },
    { key: "missing", header: "Missing skills", kind: "text", width: 24 },
    { key: "stage", header: "Stage", kind: "text", width: 15 },
    { key: "done", header: "Stages done (of 5)", kind: "int", width: 9 },
  ],
  rows: (ctx) => {
    const { job, ranked } = rankCandidates(JOBS[0]!.id);
    return ranked.map((c) => {
      const st = candidateStage(ctx.state, c.candidateId);
      return {
        cells: { candidateId: c.candidateId, name: c.name, job: job.title, score: Number(c.score.toFixed(2)), matched: c.matched.join(", "), missing: c.missing.join(", "), stage: st.stage, done: st.done },
      };
    });
  },
  notes: () => ["Fit score uses the skills a candidate claims, with stated weights. Face, expression and emotion are never used in any score."],
};

const audit: SourceDef = {
  id: "audit",
  title: "Activity log",
  blurb: "Every action with who, when and status changes",
  columns: [
    { key: "id", header: "Entry ID", kind: "text", width: 11 },
    { key: "at", header: "When (IST)", kind: "datetime", width: 17 },
    { key: "actorType", header: "Actor type", kind: "text", width: 10 },
    { key: "actorId", header: "Actor ID", kind: "text", width: 11 },
    { key: "actor", header: "Actor", kind: "text", sensitive: "name", width: 20 },
    { key: "action", header: "Action", kind: "text", width: 26 },
    { key: "requestId", header: "Request ID", kind: "text", width: 11 },
    { key: "from", header: "From status", kind: "text", width: 14 },
    { key: "to", header: "To status", kind: "text", width: 14 },
    { key: "detail", header: "Detail", kind: "text", width: 50 },
  ],
  rows: (ctx) =>
    ctx.state.audit
      .slice()
      .reverse()
      .map((a) => ({
        cells: {
          id: a.id,
          at: a.at,
          actorType: a.actor.type,
          actorId: a.actor.id,
          actor: a.actor.name,
          action: a.action,
          requestId: a.requestId ?? null,
          from: a.fromStatus ? STATUS_LABELS[a.fromStatus] : null,
          to: a.toStatus ? STATUS_LABELS[a.toStatus] : null,
          detail: a.detail,
        },
      })),
};

// ------------------------------------------------------------------------------------------------- reports

const headcount: SourceDef = {
  id: "headcount",
  title: "Headcount",
  blurb: "People per department: active, on notice, left, joined in the last 30 days",
  columns: [
    { key: "department", header: "Department", kind: "text", width: 20 },
    { key: "company", header: "Company", kind: "text", width: 22 },
    { key: "active", header: "Active", kind: "int", width: 9 },
    { key: "notice", header: "On notice", kind: "int", width: 9 },
    { key: "left", header: "Left", kind: "int", width: 9 },
    { key: "joined30", header: "Joined (last 30 days)", kind: "int", width: 12 },
    { key: "total", header: "Total", kind: "int", width: 9 },
  ],
  rows: (ctx) => {
    const since = addDays(dateOf(ctx.now), -30);
    return ctx.state.departments
      .map((d) => {
        const people = ctx.state.employees.filter((e) => e.departmentId === d.id && inScope(ctx, e.id));
        const n = (st: Employee["status"]) => people.filter((e) => e.status === st).length;
        return {
          cells: { department: d.name, company: company(ctx.state, d.companyId), active: n("active"), notice: n("notice"), left: n("left"), joined30: people.filter((e) => e.joinDate >= since).length, total: people.length },
        };
      })
      .filter((r) => (r.cells.total as number) > 0);
  },
};

const attendanceExceptions: SourceDef = {
  id: "attendance_exceptions",
  title: "Attendance exceptions",
  blurb: "Late or outside-the-site check-ins on the latest working day",
  columns: [
    { key: "date", header: "Date", kind: "date", width: 12 },
    { key: "employeeId", header: "Employee ID", kind: "text", width: 12 },
    { key: "employee", header: "Employee", kind: "text", sensitive: "name", width: 22 },
    { key: "department", header: "Department", kind: "text", width: 18 },
    { key: "status", header: "Exception", kind: "text", width: 16 },
    { key: "minutesLate", header: "Minutes late", kind: "int", width: 10 },
    { key: "site", header: "Site", kind: "text", width: 20 },
    { key: "correction", header: "Correction asked", kind: "text", width: 12 },
  ],
  rows: (ctx) => {
    const today = dateOf(ctx.now);
    const day = latestAttendanceDay(ctx.state, today);
    if (!day) return [];
    const asked = new Set(ctx.state.workforce.regularisations.filter((r) => r.date === day).map((r) => r.employeeId));
    return ctx.state.workforce.attendance
      .filter((a) => a.date === day && (a.status === "late" || a.status === "outside") && inScope(ctx, a.employeeId))
      .map((a) => {
        const e = ctx.state.employees.find((x) => x.id === a.employeeId);
        return {
          owner: a.employeeId,
          cells: {
            date: a.date,
            employeeId: a.employeeId,
            employee: e?.name ?? a.employeeId,
            department: e ? dept(ctx.state, e.departmentId) : null,
            status: ATTENDANCE_STATUS[a.status],
            minutesLate: a.minutesLate ?? null,
            site: SITE_NAME.get(a.siteId) ?? a.siteId,
            correction: yes(asked.has(a.employeeId)),
          },
        };
      });
  },
  notes: (ctx) => {
    const day = latestAttendanceDay(ctx.state, dateOf(ctx.now));
    return [day ? `Covers ${day}, the latest day with check-ins.` : "No check-ins recorded yet."];
  },
};

function latestAttendanceDay(s: AppState, today: string): string | null {
  let best: string | null = null;
  for (const a of s.workforce.attendance) if (a.date <= today && (!best || a.date > best)) best = a.date;
  return best;
}

/** Departments smaller than this show no money figure, so no one's pay can be worked out from the total. */
export const MIN_GROUP = 3;
/** Working days a year used to turn annual CTC into a day rate. */
export const WORKING_DAYS_PER_YEAR = 260;

const leaveLiability: SourceDef = {
  id: "leave_liability",
  title: "Leave liability",
  blurb: "Annual leave days still owed per department, and their estimated cost",
  columns: [
    { key: "department", header: "Department", kind: "text", width: 20 },
    { key: "people", header: "People", kind: "int", width: 8 },
    { key: "annual", header: "Annual days left", kind: "decimal", width: 12 },
    { key: "sick", header: "Sick days left", kind: "decimal", width: 12 },
    { key: "casual", header: "Casual days left", kind: "decimal", width: 12 },
    { key: "cost", header: "Estimated annual-leave liability", kind: "inr", width: 18 },
  ],
  rows: (ctx) =>
    ctx.state.departments
      .map((d) => {
        const people = ctx.state.employees.filter((e) => e.departmentId === d.id && e.status !== "left" && inScope(ctx, e.id));
        let annual = 0,
          sick = 0,
          casual = 0,
          cost = 0;
        for (const e of people) {
          const b = availableBalances(ctx.state, e.id);
          annual += b.annual;
          sick += b.sick;
          casual += b.casual;
          cost += (e.salary / WORKING_DAYS_PER_YEAR) * b.annual;
        }
        return { cells: { department: d.name, people: people.length, annual, sick, casual, cost: people.length >= MIN_GROUP ? Math.round(cost) : null } };
      })
      .filter((r) => (r.cells.people as number) > 0),
  notes: () => [
    `Estimated liability = annual CTC ÷ ${WORKING_DAYS_PER_YEAR} working days × annual leave days left, summed per department.`,
    `Departments with fewer than ${MIN_GROUP} people show no amount, so no one's pay can be worked out from it.`,
  ],
};

const hiringFunnel: SourceDef = {
  id: "hiring_funnel",
  title: "Hiring funnel",
  blurb: "Candidates at each pipeline stage",
  columns: [
    { key: "job", header: "Job", kind: "text", width: 26 },
    { key: "stage", header: "Stage", kind: "text", width: 16 },
    { key: "candidates", header: "Candidates", kind: "int", width: 11 },
    { key: "share", header: "Share", kind: "percent", width: 9 },
  ],
  rows: (ctx) => {
    const job = JOBS[0]!;
    const order = ["Not started", "Scheduled", "Rubric", "Verify", "Report", "Human sign-off"];
    const counts = new Map(order.map((s) => [s, 0]));
    for (const c of CANDIDATES) {
      const st = candidateStage(ctx.state, c.id).stage;
      counts.set(st, (counts.get(st) ?? 0) + 1);
    }
    const total = CANDIDATES.length;
    return order.map((stage) => ({ cells: { job: job.title, stage, candidates: counts.get(stage) ?? 0, share: total ? (counts.get(stage) ?? 0) / total : 0 } }));
  },
};

function inr(n: number): string {
  return `₹${n.toLocaleString("en-IN")}`;
}

export const DATASETS: Record<"employees" | "requests" | "attendance" | "leave_balances" | "payroll" | "hiring" | "audit", SourceDef> = {
  employees,
  requests,
  attendance,
  leave_balances: leaveBalances,
  payroll,
  hiring,
  audit,
};

export const REPORTS: Record<"headcount" | "attendance_exceptions" | "leave_liability" | "hiring_funnel", SourceDef> = {
  headcount,
  attendance_exceptions: attendanceExceptions,
  leave_liability: leaveLiability,
  hiring_funnel: hiringFunnel,
};

export const SOURCES: Record<SourceId, SourceDef> = { ...DATASETS, ...REPORTS };
