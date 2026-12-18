"use client";
// Header: logo + role pills on the left; bell + one "Demo" menu on the right. Page links and "Acting as" below.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { computeMetrics, runDemoScenario } from "@/lib/engine";
import { dispatch, getSession, getState, nowISO, passTime, resetDemo, setSession, simulate, useAppState, useSession, type Role } from "@/lib/store/store";
import { BRAND } from "@/data/brand";
import { ClientArea } from "./ClientArea";
import { NotificationBell } from "./NotificationBell";
import { RESET_CONFIRM, confirmAction } from "./ConfirmDialog";
import { IconBriefcase, IconCheck, IconChevron, IconClock, IconMenu, IconPlay, IconReset, IconShield, IconSpark, IconTeam, IconUser, IconX } from "./icons";
import { toast } from "./Toaster";
import { cx, inputClass } from "./ui";

const ROLES: Array<{ id: Role; label: string; icon: ReactNode }> = [
  { id: "employee", label: "Employee", icon: <IconUser /> },
  { id: "manager", label: "Manager", icon: <IconTeam /> },
  { id: "hr", label: "HR", icon: <IconBriefcase /> },
  { id: "admin", label: "Admin", icon: <IconShield /> },
];

export const NAV: Record<Role, Array<{ href: string; label: string }>> = {
  employee: [
    { href: "/", label: "My dashboard" },
    { href: "/requests", label: "Requests" },
    { href: "/employee/leave", label: "Apply leave" },
    { href: "/employee/document", label: "Documents" },
    { href: "/employee/ask", label: "Ask HR" },
    { href: "/attendance", label: "Attendance" },
    { href: "/pay", label: "Pay" },
    { href: "/how-it-works", label: "How it works" },
    { href: "/about", label: "About" },
  ],
  manager: [
    { href: "/", label: "My approvals" },
    { href: "/requests", label: "Requests" },
    { href: "/brief", label: "Monday brief" },
    { href: "/attendance", label: "Attendance" },
    { href: "/pay", label: "Expenses" },
    { href: "/how-it-works", label: "How it works" },
    { href: "/about", label: "About" },
  ],
  hr: [
    { href: "/", label: "My tasks" },
    { href: "/requests", label: "Requests" },
    { href: "/office", label: "Office" },
    { href: "/policy", label: "Policy" },
    { href: "/workforce", label: "Workforce" },
    { href: "/compliance", label: "Compliance" },
    { href: "/hiring", label: "Hiring" },
    { href: "/how-it-works", label: "How it works" },
    { href: "/about", label: "About" },
  ],
  admin: [
    { href: "/", label: "Overview" },
    { href: "/requests", label: "Requests" },
    { href: "/office", label: "Office" },
    { href: "/policy", label: "Policy" },
    { href: "/workforce", label: "Workforce" },
    { href: "/compliance", label: "Compliance" },
    { href: "/admin/log", label: "Activity log" },
    { href: "/admin/bot", label: "Help bot" },
    { href: "/admin/templates", label: "Templates" },
    { href: "/hiring", label: "Hiring" },
    { href: "/api-docs", label: "API" },
    { href: "/how-it-works", label: "How it works" },
    { href: "/about", label: "About" },
  ],
};

export function Header() {
  return (
    <header className="glass-bar sticky top-0 z-40">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5">
        <Link href="/" className="flex shrink-0 items-center gap-2" aria-label={`${BRAND.name} — home`}>
          <span aria-hidden className="grid h-8 w-8 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-sm font-bold text-white shadow-md shadow-indigo-500/30">
            P
          </span>
          <span className="hidden text-sm font-semibold text-slate-900 lg:block">{BRAND.name}</span>
        </Link>
        <ClientArea fallback={<div className="h-9 flex-1" />}>
          <div className="hidden min-w-0 flex-1 md:block">
            <RoleSwitch />
          </div>
          <div className="ml-auto flex items-center gap-2">
            <NotificationBell />
            <DemoMenu />
            <MobileMenu />
          </div>
        </ClientArea>
      </div>
      <ClientArea fallback={<div className="h-11" />}>
        <div className="px-4 pb-2 md:hidden">
          <RoleSwitch wide />
        </div>
        <div className="hidden md:block">
          <DesktopNav />
        </div>
      </ClientArea>
    </header>
  );
}

function RoleSwitch({ wide = false }: { wide?: boolean }) {
  const session = useSession();
  const router = useRouter();
  const switchRole = (role: Role) => {
    if (role === session.role) return;
    setSession({ role });
    router.push("/");
    toast({ tone: "info", title: `Now viewing as ${ROLES.find((r) => r.id === role)!.label}` }, 2500);
  };
  return (
    <div role="radiogroup" aria-label="Role" className={cx("relative inline-flex rounded-full bg-slate-900/5 p-1 ring-1 ring-inset ring-white/60", wide && "flex w-full")}>
      {ROLES.map((r) => {
        const active = session.role === r.id;
        return (
          <button
            key={r.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => switchRole(r.id)}
            className={cx(
              "relative inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition-colors",
              wide && "flex-1 gap-1 px-1 text-xs",
              active ? "text-indigo-700" : "text-slate-600 hover:text-slate-900",
            )}
          >
            {active && <motion.span layoutId={wide ? "role-pill-m" : "role-pill"} className="absolute inset-0 rounded-full bg-white shadow-sm" transition={{ type: "spring", stiffness: 500, damping: 35 }} />}
            <span className="relative">{r.icon}</span>
            <span className="relative">{r.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Close a popover on outside click or Escape. */
export function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

export const popIn = {
  initial: { opacity: 0, scale: 0.96, y: -4 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.96, y: -4 },
  transition: { type: "spring" as const, stiffness: 500, damping: 32, mass: 0.6 },
};

function DemoMenu() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const ref = useDismiss(open, close);
  const router = useRouter();
  const menuId = useId();

  const tryPath = (decision: "approve" | "reject") => {
    const session = getSession();
    const state = getState();
    const me = state.employees.find((e) => e.id === session.employeeId)!;
    const manager = state.employees.find((e) => e.id === me.managerId);
    try {
      const { requestId } = dispatch((s) => runDemoScenario(s, me.id, decision, { now: nowISO(), actor: { type: "employee", id: me.id, name: me.name } }));
      toast({
        tone: decision === "approve" ? "success" : "warning",
        title: `${manager?.name ?? "Manager"} ${decision === "approve" ? "approved" : "rejected"} ${requestId}`,
        body: decision === "approve" ? "Next: HR finishes it." : "With a comment saying why.",
      });
      router.push(`/requests?id=${requestId}`);
    } catch (e) {
      toast({ tone: "error", title: "Couldn't run the demo", body: (e as Error).message });
    }
  };
  const runSimulation = () => {
    const before = computeMetrics(getState());
    const n = simulate(20);
    const after = computeMetrics(getState());
    toast({ tone: "success", title: `Simulated ${n} events`, body: `No-touch rate ${Math.round(before.noTouchRate * 100)}% → ${Math.round(after.noTouchRate * 100)}%` });
  };
  const passTwelveHours = () => {
    const { reminders, escalated, calls } = passTime(12);
    const offsetH = Math.round(getState().clockOffsetMs / 3_600_000);
    const body = [calls && `📞 ${calls} auto-call${calls === 1 ? "" : "s"} for urgent steps (simulated)`, reminders && `${reminders} overdue reminder${reminders === 1 ? "" : "s"} sent`, escalated && `${escalated} escalated`].filter(Boolean).join(" · ");
    toast({ tone: reminders || escalated || calls ? "warning" : "info", title: `+12 h (demo clock +${offsetH} h)`, body: body || "Nothing overdue." });
  };
  const reset = async () => {
    if (!(await confirmAction(RESET_CONFIRM))) return;
    resetDemo();
    toast({ tone: "info", title: "Demo data reset" });
    router.push("/");
  };
  const items: Array<{ label: string; icon: ReactNode; run: () => void; tone?: string; id: string }> = [
    { id: "try-approval", label: "Try approval", icon: <IconCheck className="h-4 w-4 text-emerald-600" />, run: () => tryPath("approve") },
    { id: "try-rejection", label: "Try rejection", icon: <IconX className="h-4 w-4 text-rose-600" />, run: () => tryPath("reject") },
    { id: "simulate-events", label: "Simulate events", icon: <IconSpark className="h-4 w-4 text-violet-600" />, run: runSimulation },
    { id: "simulate-time", label: "Simulate time passing", icon: <IconClock className="h-4 w-4 text-amber-600" />, run: passTwelveHours },
    { id: "reset", label: "Reset demo data", icon: <IconReset className="h-4 w-4" />, run: () => void reset(), tone: "text-rose-700" },
  ];

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((o) => !o)}
        className="btn-press inline-flex h-9 items-center gap-1.5 rounded-full bg-indigo-600 px-3.5 text-sm font-medium text-white shadow-md shadow-indigo-600/25 hover:bg-indigo-500"
      >
        <IconPlay className="h-3.5 w-3.5" />
        Demo
        <IconChevron className={cx("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            {...popIn}
            id={menuId}
            role="menu"
            aria-label="Demo"
            style={{ transformOrigin: "top right" }}
            className="glass-panel absolute right-0 top-11 z-50 w-60 p-1.5"
          >
            {items.map((it, i) => (
              <button
                key={it.id}
                type="button"
                role="menuitem"
                data-testid={`demo-${it.id}`}
                onClick={() => {
                  close();
                  it.run();
                }}
                className={cx(
                  "flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-white/80",
                  it.tone,
                  i === 2 && "mt-1 border-t border-slate-900/10",
                )}
              >
                {it.icon}
                {it.label}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ActingAs({ id }: { id: string }) {
  const session = useSession();
  const state = useAppState();
  if (session.role === "hr") {
    return (
      <div className="flex items-center gap-2 text-sm text-slate-600">
        <label htmlFor={id} className="whitespace-nowrap">Acting as</label>
        <select id={id} className={cx(inputClass, "min-w-0 py-1.5 md:w-auto")} value={session.hrId} onChange={(e) => setSession({ hrId: e.target.value })}>
          {state.employees
            .filter((e) => e.isHR && e.status !== "left")
            .map((e) => (
              <option key={e.id} value={e.id}>
                {e.name} — {e.title}
              </option>
            ))}
        </select>
      </div>
    );
  }
  if (session.role === "admin") return <p className="text-sm text-slate-600">Acting as Admin</p>;
  if (session.role === "manager") {
    const managerIds = new Set(state.employees.flatMap((e) => (e.managerId && e.status !== "left" ? [e.managerId] : [])));
    return (
      <div className="flex items-center gap-2 text-sm text-slate-600">
        <label htmlFor={id} className="whitespace-nowrap">Acting as</label>
        <select id={id} className={cx(inputClass, "min-w-0 py-1.5 md:w-auto")} value={session.managerId} onChange={(e) => setSession({ managerId: e.target.value })}>
          {state.employees
            .filter((e) => managerIds.has(e.id) && e.status !== "left")
            .map((e) => (
              <option key={e.id} value={e.id}>
                {e.name} — {e.title}
              </option>
            ))}
        </select>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 text-sm text-slate-600">
      <label htmlFor={id} className="whitespace-nowrap">Acting as</label>
      <select id={id} className={cx(inputClass, "min-w-0 py-1.5 md:w-auto")} value={session.employeeId} onChange={(e) => setSession({ employeeId: e.target.value })}>
        {state.companies.map((c) => (
          <optgroup key={c.id} label={c.name}>
            {state.employees
              .filter((e) => e.companyId === c.id && e.status !== "left")
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} — {e.title}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

function useNavLinks() {
  const session = useSession();
  const pathname = usePathname();
  return NAV[session.role].map((l) => ({ ...l, active: l.href === "/" ? pathname === "/" : pathname.startsWith(l.href) }));
}

function DesktopNav() {
  const links = useNavLinks();
  return (
    <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pb-2">
      <nav aria-label="Main" className="flex flex-wrap gap-1">
        {links.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            aria-current={l.active ? "page" : undefined}
            className={cx(
              "relative whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition-colors",
              l.active ? "text-indigo-700" : "text-slate-600 hover:bg-white/60 hover:text-slate-900",
            )}
          >
            {l.active && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-full bg-indigo-500/10 ring-1 ring-inset ring-indigo-500/20" transition={{ type: "spring", stiffness: 500, damping: 35 }} />}
            <span className="relative">{l.label}</span>
          </Link>
        ))}
      </nav>
      <ActingAs id="acting-as-desktop" />
    </div>
  );
}

/** Phones: page links and "Acting as" in one panel. */
function MobileMenu() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const ref = useDismiss(open, close);
  const links = useNavLinks();
  const panelId = useId();
  return (
    <div ref={ref} className="md:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? "Close menu" : "Menu"}
        onClick={() => setOpen((o) => !o)}
        className="btn-press grid h-9 w-9 place-items-center rounded-full bg-white/70 text-slate-800 ring-1 ring-inset ring-slate-900/10"
      >
        {open ? <IconX /> : <IconMenu />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div {...popIn} id={panelId} style={{ transformOrigin: "top right" }} className="glass-panel absolute inset-x-2 top-14 z-50 max-h-[calc(100dvh-5rem)] overflow-y-auto p-3">
            <nav aria-label="Main">
              <ul className="space-y-1">
                {links.map((l) => (
                  <li key={l.href}>
                    <Link
                      href={l.href}
                      onClick={close}
                      aria-current={l.active ? "page" : undefined}
                      className={cx("block rounded-xl px-3 py-3 text-base font-medium", l.active ? "bg-indigo-500/10 text-indigo-700" : "text-slate-800 hover:bg-white/70")}
                    >
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="mt-3 border-t border-slate-900/5 pt-3">
              <ActingAs id="acting-as-mobile" />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
