"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useId, useState } from "react";
import { computeMetrics } from "@/lib/engine";
import { getState, passTime, resetDemo, setSession, simulate, useAppState, useSession, type Role } from "@/lib/store/store";
import { ClientArea } from "./ClientArea";
import { NotificationBell } from "./NotificationBell";
import { RESET_CONFIRM, confirmAction } from "./ConfirmDialog";
import { toast } from "./Toaster";
import { Button, cx, inputClass } from "./ui";

const ROLES: Array<{ id: Role; label: string }> = [
  { id: "employee", label: "Employee" },
  { id: "manager", label: "Manager" },
  { id: "hr", label: "HR" },
  { id: "admin", label: "Admin" },
];

export const NAV: Record<Role, Array<{ href: string; label: string }>> = {
  employee: [
    { href: "/", label: "My dashboard" },
    { href: "/employee/leave", label: "Apply leave" },
    { href: "/employee/document", label: "Request document" },
    { href: "/employee/ask", label: "Ask HR" },
    { href: "/how-it-works", label: "How it works" },
  ],
  manager: [
    { href: "/", label: "My approvals" },
    { href: "/how-it-works", label: "How it works" },
  ],
  hr: [
    { href: "/", label: "My tasks" },
    { href: "/how-it-works", label: "How it works" },
  ],
  admin: [
    { href: "/", label: "Overview" },
    { href: "/admin/log", label: "Activity log" },
    { href: "/admin/bot", label: "Help bot" },
    { href: "/how-it-works", label: "How it works" },
  ],
};

export function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
            HR
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-sm font-semibold text-slate-900">No-touch HR Workflow Engine</span>
            <span className="hidden text-xs text-slate-500 sm:block">Rules automate, AI assists, humans decide.</span>
          </span>
        </Link>
        <ClientArea fallback={<div className="h-9 w-20 animate-pulse rounded-lg bg-slate-100 md:w-96" />}>
          <div className="flex items-center gap-2">
            <div className="hidden md:block">
              <DesktopControls />
            </div>
            <NotificationBell />
            <MobileMenu />
          </div>
        </ClientArea>
      </div>
      <ClientArea fallback={<div className="hidden h-11 md:block" />}>
        <div className="hidden md:block">
          <DesktopNav />
        </div>
      </ClientArea>
    </header>
  );
}

/** Demo-wide actions, shared by the desktop bar and the mobile menu. */
function useDemoActions(onDone?: () => void) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const switchRole = (role: Role) => {
    setSession({ role });
    onDone?.();
    router.push("/");
  };

  const runSimulation = () => {
    setBusy(true);
    const before = computeMetrics(getState());
    const n = simulate(20);
    const after = computeMetrics(getState());
    setBusy(false);
    onDone?.();
    toast({
      tone: "success",
      title: `Simulated ${n} events`,
      body: `No-touch rate is now ${Math.round(after.noTouchRate * 100)}% (${after.noTouch.count} of ${after.noTouch.of}; was ${Math.round(before.noTouchRate * 100)}%). ${after.pendingHR} waiting for approval.`,
    });
  };

  const passTwelveHours = () => {
    const { reminders, escalated } = passTime(12);
    const offsetH = Math.round(getState().clockOffsetMs / 3_600_000);
    onDone?.();
    const parts = [
      reminders ? `${reminders} overdue step(s): reminder sent to the owner (see the bell).` : "",
      escalated ? `${escalated} step(s) overdue a full extra SLA escalated to the next person.` : "",
    ].filter(Boolean);
    toast({
      tone: reminders || escalated ? "warning" : "info",
      title: `12 hours passed (demo clock +${offsetH} h)`,
      body: parts.length ? parts.join(" ") : "Nothing is overdue, so no reminders.",
    });
  };

  const reset = async () => {
    if (!(await confirmAction(RESET_CONFIRM))) return;
    resetDemo();
    onDone?.();
    toast({ tone: "info", title: "Demo data reset", body: "Back to the starting data." });
    router.push("/");
  };

  return { busy, switchRole, runSimulation, passTwelveHours, reset };
}

function RoleSwitch({ onSwitch, wide = false }: { onSwitch: (r: Role) => void; wide?: boolean }) {
  const session = useSession();
  return (
    <div role="radiogroup" aria-label="Role" className={cx("inline-flex rounded-lg bg-slate-100 p-0.5", wide && "flex w-full")}>
      {ROLES.map((r) => (
        <button
          key={r.id}
          type="button"
          role="radio"
          aria-checked={session.role === r.id}
          onClick={() => onSwitch(r.id)}
          className={cx(
            "rounded-md px-3 text-sm font-medium transition-colors",
            wide ? "flex-1 py-2.5" : "py-1.5",
            session.role === r.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
          )}
        >
          {r.label}
        </button>
      ))}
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

function DesktopControls() {
  const a = useDemoActions();
  return (
    <div className="flex items-center gap-2">
      <RoleSwitch onSwitch={a.switchRole} />
      <Button variant="secondary" size="sm" onClick={a.runSimulation} disabled={a.busy} title="Generate 20 random, realistic requests">
        Simulate events
      </Button>
      <Button variant="secondary" size="sm" onClick={a.passTwelveHours} title="Move the demo clock forward 12 hours; overdue steps get reminders">
        Simulate time passing
      </Button>
      <Button variant="ghost" size="sm" onClick={a.reset} title="Clear everything and start again">
        Reset demo data
      </Button>
    </div>
  );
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
              "whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium",
              l.active ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
            )}
          >
            {l.label}
          </Link>
        ))}
      </nav>
      <ActingAs id="acting-as-desktop" />
    </div>
  );
}

/** Phones: one "Menu" button opens a panel with every link and control, each a full-width tap target. */
function MobileMenu() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const a = useDemoActions(close);
  const links = useNavLinks();
  const panelId = useId();
  const current = links.find((l) => l.active);

  return (
    <div className="md:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
      >
        <span aria-hidden className="text-base leading-none">{open ? "✕" : "☰"}</span>
        <span className="max-w-[7rem] truncate whitespace-nowrap">{open ? "Close" : (current?.label ?? "Menu")}</span>
      </button>
      {open && (
        <div id={panelId} className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-slate-200 bg-white px-4 pb-5 pt-3 shadow-lg">
          <nav aria-label="Main">
            <ul className="space-y-1">
              {links.map((l) => (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    onClick={close}
                    aria-current={l.active ? "page" : undefined}
                    className={cx(
                      "block rounded-lg px-3 py-3 text-base font-medium",
                      l.active ? "bg-indigo-50 text-indigo-700" : "text-slate-800 hover:bg-slate-100",
                    )}
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="mt-4 space-y-3 border-t border-slate-200 pt-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">View as</p>
            <RoleSwitch onSwitch={a.switchRole} wide />
            <ActingAs id="acting-as-mobile" />
          </div>
          <div className="mt-4 grid gap-2 border-t border-slate-200 pt-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Demo</p>
            <Button variant="secondary" onClick={a.runSimulation} disabled={a.busy}>Simulate events</Button>
            <Button variant="secondary" onClick={a.passTwelveHours}>Simulate time passing (+12 h)</Button>
            <Button variant="danger" onClick={a.reset}>Reset demo data</Button>
          </div>
        </div>
      )}
    </div>
  );
}
