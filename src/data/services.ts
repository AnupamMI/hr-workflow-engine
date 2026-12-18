// The services catalogue on the landing page. `to` is a logical path (resolved to its owner portal) or an
// /app/… path; `who` lists the portals where the service appears. A test checks both against lib/portals.ts.
import type { Portal } from "@/lib/portals";

export interface Service {
  name: string;
  line: string;
  icon: string;
  to: string;
  who: Portal[];
}

export interface ServiceGroup {
  name: string;
  /** One short line on the bento tile. */
  line: string;
  icon: string;
  services: Service[];
}

export const SERVICE_GROUPS: ServiceGroup[] = [
  {
    name: "People",
    line: "Everyday requests, answered in seconds.",
    icon: "user",
    services: [
      { name: "Leave", line: "Short leave approved in seconds; anything else goes to a person with the reason.", icon: "calendar", to: "/employee/leave", who: ["employee", "manager", "hr"] },
      { name: "Documents", line: "Employment letters issued at once, each with a verify link.", icon: "doc", to: "/employee/document", who: ["employee", "hr"] },
      { name: "Attendance", line: "Check in at your site's geofence; selfie check optional (SIMULATED).", icon: "pin", to: "/attendance", who: ["employee", "manager"] },
      { name: "Pay", line: "Payslip lines with “Why?”; amounts stay hidden until you ask.", icon: "wallet", to: "/pay", who: ["employee"] },
      { name: "Assistant", line: "Ask by chat or voice about your own data; hands off to a person.", icon: "chat", to: "/employee/ask", who: ["employee", "admin"] },
    ],
  },
  {
    name: "Talent",
    line: "From application to first review, with people signing off.",
    icon: "user-plus",
    services: [
      { name: "Hiring pipeline", line: "Applications, interview, candidate report. Faces are never scored.", icon: "user-plus", to: "/hiring", who: ["hr"] },
      { name: "Onboarding", line: "Joiner tracker: readiness, checklist with owners and due dates, documents, blockers.", icon: "flow", to: "/onboarding", who: ["hr"] },
      { name: "Learning", line: "Modules made from a text, with a short quiz; HR follows completion.", icon: "book", to: "/learning", who: ["employee", "hr"] },
      { name: "Performance", line: "Evidence-linked review drafts, never a rating; only the manager signs off.", icon: "chart", to: "/performance", who: ["manager", "hr"] },
    ],
  },
  {
    name: "Workforce & Pay",
    line: "Staffing and money, checked before anything moves.",
    icon: "team",
    services: [
      { name: "Staffing", line: "Sale forecast (SIMULATED) against who is rostered; shifts offered within the rules.", icon: "team", to: "/workforce", who: ["hr", "admin"] },
      { name: "Sale mode", line: "One switch applies sale-time leave rules, and back.", icon: "spark", to: "/workforce", who: ["hr", "admin"] },
      { name: "Budget", line: "Headcount budget burn per department, with “Why?”.", icon: "chart", to: "/workforce", who: ["hr", "admin"] },
      { name: "Payroll pre-flight", line: "Checks the run before it goes, and explains every flag.", icon: "check", to: "/workforce", who: ["hr", "admin"] },
      { name: "Expenses", line: "Claims within policy approve themselves; the rest reach the manager.", icon: "wallet", to: "/pay", who: ["employee", "manager"] },
    ],
  },
  {
    name: "Policy",
    line: "Rules you can read, test and version.",
    icon: "book",
    services: [
      { name: "Policy as software", line: "Versioned rules, tested on golden scenarios, with rollback.", icon: "book", to: "/policy", who: ["hr", "admin"] },
      { name: "Simulator", line: "See what a rule change would have decided before you publish it.", icon: "chart", to: "/policy", who: ["hr", "admin"] },
      { name: "Policy gaps", line: "Questions the assistant couldn't answer, grouped and masked.", icon: "alert", to: "/policy#gaps", who: ["hr", "admin"] },
      { name: "Compliance", line: "Filings calendar, acknowledgements and certificates in one place.", icon: "calendar", to: "/compliance", who: ["hr", "admin"] },
    ],
  },
  {
    name: "Agent Office",
    line: "Agents do the legwork; people own the hard calls.",
    icon: "spark",
    services: [
      { name: "Agent Office", line: "Watch agents handle incidents live, then replay them.", icon: "spark", to: "/office", who: ["admin"] },
      { name: "18 agents", line: "Core, People, Talent and System agents, each with a narrow tool list.", icon: "team", to: "/office", who: ["admin", "platform"] },
      { name: "Votes", line: "Risky cases are voted on; high risk or disagreement goes to a person.", icon: "check", to: "/app/hr/reviews", who: ["hr", "admin"] },
      { name: "Self-healing", line: "Stuck steps are repaired automatically, never past red-zone rules.", icon: "flow", to: "/app/platform", who: ["platform", "admin"] },
    ],
  },
  {
    name: "Trust & Control",
    line: "Off switches, audit trails and attacks that must fail.",
    icon: "shield",
    services: [
      { name: "Off switches", line: "Per agent and per automation, with owner and change log; off sends work to a person.", icon: "settings", to: "/app/admin/settings", who: ["admin", "platform"] },
      { name: "Audit pack", line: "Decisions and filings in one PDF; metadata only.", icon: "shield", to: "/compliance", who: ["hr", "admin"] },
      { name: "Red-team", line: "Daily attacks (prompt injection, loops, floods) that must be stopped.", icon: "lock", to: "/app/platform#red-team", who: ["platform", "admin"] },
      { name: "Event board", line: "Every event hash-chained; one click checks the chain.", icon: "list", to: "/app/platform/events", who: ["platform"] },
    ],
  },
];

export const TRUST = [
  { icon: "user", text: "Synthetic data only" },
  { icon: "eye", text: "Faces never scored" },
  { icon: "check", text: "Every decision explainable" },
  { icon: "shield", text: "Red-team tested" },
];
