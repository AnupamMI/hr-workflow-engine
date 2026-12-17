"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { computeMetrics } from "@/lib/engine";
import { getState, passTime, resetDemo, setSession, simulate, useAppState, useSession, type Role } from "@/lib/store/store";
import { ClientArea } from "./ClientArea";
import { toast } from "./Toaster";
import { Button, cx, inputClass } from "./ui";

const ROLES: Array<{ id: Role; label: string }> = [
  { id: "employee", label: "Employee" },
  { id: "hr", label: "HR" },
  { id: "admin", label: "Admin" },
];

export const NAV: Record<Role, Array<{ href: string; label: string }>> = {
  employee: [
    { href: "/", label: "My dashboard" },
    { href: "/employee/leave", label: "Apply leave" },
    { href: "/employee/document", label: "Request document" },
    { href: "/employee/ask", label: "Ask HR" },
  ],
  hr: [{ href: "/", label: "Exception queue" }],
  admin: [{ href: "/", label: "Overview" }],
};

export function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="group flex items-center gap-2.5">
          <span aria-hidden className="grid h-8 w-8 place-items-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
            HR
          </span>
          <span className="leading-tight">
            <span className="block text-sm font-semibold text-slate-900">No-touch HR Workflow Engine</span>
            <span className="hidden text-xs text-slate-500 sm:block">Rules automate, AI assists, humans decide.</span>
          </span>
        </Link>
        <ClientArea fallback={<div className="h-9 w-64 animate-pulse rounded-lg bg-slate-100" />}>
          <DemoControls />
        </ClientArea>
      </div>
      <ClientArea fallback={<div className="mx-auto h-11 max-w-6xl px-4" />}>
        <NavBar />
      </ClientArea>
    </header>
  );
}

function DemoControls() {
  const session = useSession();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const switchRole = (role: Role) => {
    setSession({ role });
    router.push("/");
  };

  const onSimulate = () => {
    setBusy(true);
    const before = computeMetrics(getState());
    const n = simulate(20);
    const after = computeMetrics(getState());
    setBusy(false);
    toast({
      tone: "success",
      title: `Simulated ${n} events`,
      body: `No-touch rate is now ${Math.round(after.noTouchRate * 100)}% (was ${Math.round(before.noTouchRate * 100)}%). ${after.pendingHR} case(s) waiting for HR.`,
    });
  };

  const onPassTime = () => {
    const moved = passTime(12);
    const offsetH = Math.round(getState().clockOffsetMs / 3_600_000);
    toast({
      tone: moved ? "warning" : "info",
      title: `12 hours passed (demo clock +${offsetH} h)`,
      body: moved ? `${moved} overdue case(s) escalated to the next approver.` : "Nothing was overdue, so nothing escalated.",
    });
  };

  const onReset = () => {
    if (!window.confirm("Reset all demo data? Requests, logs and rule changes will be cleared.")) return;
    resetDemo();
    toast({ tone: "info", title: "Demo data reset", body: "Back to the starting data." });
    router.push("/");
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="radiogroup" aria-label="Role" className="inline-flex rounded-lg bg-slate-100 p-0.5">
        {ROLES.map((r) => (
          <button
            key={r.id}
            type="button"
            role="radio"
            aria-checked={session.role === r.id}
            onClick={() => switchRole(r.id)}
            className={cx(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              session.role === r.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
            )}
          >
            {r.label}
          </button>
        ))}
      </div>
      <Button variant="secondary" size="sm" onClick={onSimulate} disabled={busy} title="Generate 20 random, realistic requests">
        Simulate events
      </Button>
      <Button variant="secondary" size="sm" onClick={onPassTime} title="Move the demo clock forward 12 hours; overdue cases escalate">
        Simulate time passing
      </Button>
      <Button variant="ghost" size="sm" onClick={onReset} title="Clear everything and start again">
        Reset demo data
      </Button>
    </div>
  );
}

function NavBar() {
  const session = useSession();
  const state = useAppState();
  const pathname = usePathname();
  const links = NAV[session.role];

  return (
    <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pb-2">
      <nav aria-label="Main" className="-mx-1 flex gap-1 overflow-x-auto">
        {links.map((l) => {
          const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
          return (
            <Link
              key={l.href}
              href={l.href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium",
                active ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
              )}
            >
              {l.label}
            </Link>
          );
        })}
      </nav>
      {session.role === "employee" && (
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <span className="whitespace-nowrap">Acting as</span>
          <select
            className={cx(inputClass, "w-auto py-1.5")}
            value={session.employeeId}
            onChange={(e) => setSession({ employeeId: e.target.value })}
          >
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
        </label>
      )}
      {session.role === "hr" && (
        <p className="text-sm text-slate-600">
          Acting as <span className="font-medium text-slate-900">{state.employees.find((e) => e.id === session.hrId)?.name}</span> (HR)
        </p>
      )}
      {session.role === "admin" && <p className="text-sm text-slate-600">Acting as Admin</p>}
    </div>
  );
}
