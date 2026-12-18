// Portals: one per role, each under /app/<portal>. Pure data + functions (no React), so links, redirects, the
// landing page and tests all read the same map.
import type { Role } from "@/lib/store/store";

export type Portal = Role;

export const PORTAL_ORDER: Portal[] = ["employee", "manager", "hr", "admin", "platform"];

export interface PortalPage {
  /** Path under /app/<portal>; "" is the portal home. */
  slug: string;
  label: string;
  /** Icon name (see components/icons). */
  icon: string;
  /** Shown in the portal nav (pages like a candidate report are reached from inside). */
  nav: boolean;
  /** One of the first four in the phone bottom bar. */
  primary?: boolean;
}

export interface PortalInfo {
  id: Portal;
  label: string;
  /** One line on the landing page. */
  line: string;
  /** 3–4 capabilities for the landing page card. */
  can: string[];
  icon: string;
  /** Static Tailwind classes for the portal's accent colour. */
  accent: { text: string; soft: string; ring: string; solid: string; gradient: string; dot: string };
  pages: PortalPage[];
}

const p = (slug: string, label: string, icon: string, nav = true, primary = false): PortalPage => ({ slug, label, icon, nav, primary });

export const PORTALS: Record<Portal, PortalInfo> = {
  employee: {
    id: "employee",
    label: "Employee",
    line: "Leave, documents, pay and answers, mostly decided in seconds.",
    can: ["Apply for leave with an instant verdict", "One-click letters and certificates", "Payslip with “Why?” on every line", "Assistant by chat or voice"],
    icon: "user",
    accent: { text: "text-indigo-700", soft: "bg-indigo-500/10", ring: "ring-indigo-500/25", solid: "bg-indigo-600 hover:bg-indigo-500", gradient: "from-indigo-500 to-violet-600", dot: "bg-indigo-500" },
    pages: [p("", "Home", "home", true, true), p("requests", "My requests", "inbox", true, true), p("leave", "Apply leave", "calendar", true, true), p("documents", "Documents", "doc", true), p("assistant", "Assistant", "chat", true, true), p("learning", "Learning", "book", true), p("attendance", "Attendance", "pin", true), p("pay", "Pay", "wallet", true)],
  },
  manager: {
    id: "manager",
    label: "Manager",
    line: "Only the decisions that need you, with the reasons attached.",
    can: ["Approvals inbox with recommendations and reasons", "Monday brief: who's off, what's waiting", "Team calendar", "Attendance corrections and expenses"],
    icon: "team",
    accent: { text: "text-emerald-700", soft: "bg-emerald-500/10", ring: "ring-emerald-500/25", solid: "bg-emerald-600 hover:bg-emerald-500", gradient: "from-emerald-500 to-teal-600", dot: "bg-emerald-500" },
    pages: [p("", "Approvals", "check", true, true), p("brief", "Monday brief", "spark", true, true), p("requests", "Team requests", "inbox", true, true), p("performance", "Performance", "chart", true), p("attendance", "Attendance", "pin", true, true), p("expenses", "Expenses", "wallet", true)],
  },
  hr: {
    id: "hr",
    label: "HR",
    line: "Today's tasks and the few cases agents escalated, with votes and reasons.",
    can: ["Tasks grouped overdue / today / later", "Review cards escalated by agents", "Hiring with rubric scores and sign-off", "Workforce, compliance and policy gaps"],
    icon: "briefcase",
    accent: { text: "text-violet-700", soft: "bg-violet-500/10", ring: "ring-violet-500/25", solid: "bg-violet-600 hover:bg-violet-500", gradient: "from-violet-500 to-fuchsia-600", dot: "bg-violet-500" },
    pages: [
      p("", "Today", "home", true, true),
      p("reviews", "Reviews", "alert", true, true),
      p("requests", "Requests", "inbox", true, true),
      p("hiring", "Hiring", "user-plus", true, true),
      p("hiring/interview", "Interview", "mic", false),
      p("hiring/report", "Candidate report", "doc", false),
      p("onboarding", "Onboarding", "flow", true),
      p("learning", "Learning", "book", true),
      p("performance", "Performance", "chart", true),
      p("workforce", "Workforce", "team", true),
      p("compliance", "Compliance", "shield", true),
      p("policy", "Policy", "book", true),
    ],
  },
  admin: {
    id: "admin",
    label: "Admin",
    line: "Run the platform: metrics, policy, templates, settings and the Agent Office.",
    can: ["Overview metrics with “Why?”", "Policy versions, simulator and rollback", "Templates, Help bot and SLA settings", "The full Agent Office"],
    icon: "shield",
    accent: { text: "text-amber-700", soft: "bg-amber-500/10", ring: "ring-amber-500/25", solid: "bg-amber-600 hover:bg-amber-500", gradient: "from-amber-500 to-orange-600", dot: "bg-amber-500" },
    pages: [
      p("", "Overview", "chart", true, true),
      p("office", "Agent Office", "spark", true, true),
      p("policy", "Policy", "book", true, true),
      p("requests", "Requests", "inbox", true),
      p("workforce", "Workforce", "team", true),
      p("compliance", "Compliance", "shield", true),
      p("templates", "Templates", "doc", true),
      p("assistant", "Help bot", "chat", true),
      p("log", "Activity log", "list", true),
      p("settings", "Settings", "settings", true, true),
    ],
  },
  platform: {
    id: "platform",
    label: "Platform",
    line: "The engineering console: event board, red team, agent health and the API.",
    can: ["Event board with hash-chain check", "Red-team report card and agent health", "API docs, demo keys and load-test results", "Self-healing log and LLM provider"],
    icon: "terminal",
    accent: { text: "text-cyan-700", soft: "bg-cyan-500/10", ring: "ring-cyan-500/25", solid: "bg-cyan-700 hover:bg-cyan-600", gradient: "from-cyan-500 to-sky-700", dot: "bg-cyan-500" },
    pages: [p("", "Console", "terminal", true, true), p("events", "Event board", "list", true, true), p("api", "API & keys", "code", true, true)],
  },
};

/**
 * Logical paths (the routes before portals existed, still used inside components and stored links) → the page in
 * each portal that shows it. The first portal listed is the default owner.
 */
export const LOGICAL: Array<{ path: string; in: Partial<Record<Portal, string>> }> = [
  { path: "/", in: { employee: "", manager: "", hr: "", admin: "", platform: "" } },
  { path: "/requests", in: { employee: "requests", manager: "requests", hr: "requests", admin: "requests" } },
  { path: "/employee/leave", in: { employee: "leave" } },
  { path: "/employee/document", in: { employee: "documents" } },
  { path: "/employee/ask", in: { employee: "assistant" } },
  { path: "/attendance", in: { employee: "attendance", manager: "attendance" } },
  { path: "/pay", in: { employee: "pay", manager: "expenses" } },
  { path: "/brief", in: { manager: "brief" } },
  { path: "/onboarding", in: { hr: "onboarding" } },
  { path: "/learning", in: { employee: "learning", hr: "learning" } },
  { path: "/performance", in: { manager: "performance", hr: "performance" } },
  { path: "/hiring", in: { hr: "hiring" } },
  { path: "/hiring/interview", in: { hr: "hiring/interview" } },
  { path: "/hiring/report", in: { hr: "hiring/report" } },
  { path: "/office", in: { admin: "office", hr: "reviews", platform: "events" } },
  { path: "/policy", in: { admin: "policy", hr: "policy" } },
  { path: "/workforce", in: { hr: "workforce", admin: "workforce" } },
  { path: "/compliance", in: { hr: "compliance", admin: "compliance" } },
  { path: "/admin/log", in: { admin: "log" } },
  { path: "/admin/bot", in: { admin: "assistant" } },
  { path: "/admin/templates", in: { admin: "templates" } },
  { path: "/admin/settings", in: { admin: "settings" } },
  { path: "/api-docs", in: { platform: "api" } },
];

/** Public pages: no portal, no role. */
export const PUBLIC_PATHS = ["/how-it-works", "/about", "/verify"];

export const portalHome = (portal: Portal) => `/app/${portal}`;
export const portalPath = (portal: Portal, slug: string) => (slug ? `/app/${portal}/${slug}` : `/app/${portal}`);

/** The portal a pathname is in, or null outside /app. */
export function portalOf(pathname: string): Portal | null {
  const m = /^\/app\/([a-z]+)/.exec(pathname);
  return m && (PORTAL_ORDER as string[]).includes(m[1]) ? (m[1] as Portal) : null;
}

/** Does this portal have a page at this slug? */
export function hasPage(portal: Portal, slug: string): boolean {
  return PORTALS[portal].pages.some((pg) => pg.slug === slug);
}

/**
 * Where a link should go. Logical paths resolve to the current portal when it shows that page, otherwise to the
 * page's owner portal. /app/…, public pages, external links and in-page anchors are returned unchanged.
 */
export function resolveHref(href: string, current: Portal | null): string {
  if (!href.startsWith("/") || href.startsWith("/app/") || href === "/app" || href.startsWith("/api/")) return href;
  const cut = href.search(/[?#]/);
  const path = cut < 0 ? href : href.slice(0, cut);
  const rest = cut < 0 ? "" : href.slice(cut);
  if (PUBLIC_PATHS.includes(path)) return href;
  const entry = LOGICAL.find((l) => l.path === path);
  if (!entry) return href;
  if (path === "/" && !current) return "/";
  // Stay in the current portal when it shows the page; Platform engineers fall back to Admin; otherwise the owner.
  const portal = current && entry.in[current] !== undefined ? current : current === "platform" && entry.in.admin !== undefined ? "admin" : (Object.keys(entry.in)[0] as Portal);
  return portalPath(portal, entry.in[portal]!) + rest;
}

/** The page a logical path lands on, for the landing page's service cards. */
export function landingTarget(path: string): { portal: Portal; href: string } {
  const href = resolveHref(path, null);
  return { portal: portalOf(href) ?? "employee", href };
}

/** Which portals can open a logical page (for "Available to" chips). */
export function availableTo(path: string): Portal[] {
  const cut = path.search(/[?#]/);
  const entry = LOGICAL.find((l) => l.path === (cut < 0 ? path : path.slice(0, cut)));
  return entry ? PORTAL_ORDER.filter((pt) => entry.in[pt] !== undefined) : [];
}

/** Agent actors are stored with this id prefix (see lib/agents/adapter.ts). */
const AGENT_ID_PREFIX = "agent:";

/**
 * How an actor is shown to the person looking. Employees and managers see outcomes, not agent internals: an
 * agent appears as "Pravah (automatic)". HR, Admin and Platform see the agent's name.
 */
export function actorForViewer<A extends { type: string; id: string; name: string }>(actor: A, portal: Portal | null): A {
  if ((portal === "employee" || portal === "manager") && actor.id.startsWith(AGENT_ID_PREFIX)) return { ...actor, name: "Pravah (automatic)", type: "automatic" };
  return actor;
}
