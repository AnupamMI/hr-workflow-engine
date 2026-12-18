"use client";
// Demo actions (moved from the old header into each portal's profile menu): try a path, simulate, reset.
import type { ReactNode } from "react";
import { computeMetrics, runDemoScenario } from "@/lib/engine";
import { dispatch, getSession, getState, nowISO, passTime, resetDemo, simulate } from "@/lib/store/store";
import { useAppRouter } from "../AppLink";
import { RESET_CONFIRM, confirmAction } from "../ConfirmDialog";
import { Icon } from "../icons";
import { toast } from "../Toaster";

export interface DemoAction {
  id: string;
  label: string;
  icon: ReactNode;
  run: () => void;
  tone?: string;
  /** Starts a new group in the menu. */
  divider?: boolean;
}

export function useDemoActions(): DemoAction[] {
  const router = useAppRouter();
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
    const { reminders, escalated, calls, reports } = passTime(12);
    const offsetH = Math.round(getState().clockOffsetMs / 3_600_000);
    const body = [calls && `${calls} auto-call${calls === 1 ? "" : "s"} for urgent steps (simulated)`, reminders && `${reminders} overdue reminder${reminders === 1 ? "" : "s"} sent`, escalated && `${escalated} escalated`, reports && `${reports} scheduled report${reports === 1 ? "" : "s"} emailed (simulated)`].filter(Boolean).join(" · ");
    toast({ tone: reminders || escalated || calls ? "warning" : "info", title: `+12 h (demo clock +${offsetH} h)`, body: body || "Nothing overdue." });
  };
  const reset = async () => {
    if (!(await confirmAction(RESET_CONFIRM))) return;
    resetDemo();
    toast({ tone: "info", title: "Demo data reset" });
    router.push("/");
  };
  return [
    { id: "try-approval", label: "Try approval", icon: <Icon name="check" className="h-4 w-4 text-emerald-600" />, run: () => tryPath("approve") },
    { id: "try-rejection", label: "Try rejection", icon: <Icon name="alert" className="h-4 w-4 text-rose-600" />, run: () => tryPath("reject") },
    { id: "simulate-events", label: "Simulate events", icon: <Icon name="spark" className="h-4 w-4 text-violet-600" />, run: runSimulation, divider: true },
    { id: "simulate-time", label: "Simulate time passing", icon: <Icon name="clock" className="h-4 w-4 text-amber-600" />, run: passTwelveHours },
    { id: "scenarios", label: "Agent scenarios (Admin)", icon: <Icon name="flow" className="h-4 w-4 text-cyan-700" />, run: () => router.push("/app/admin/office") },
    { id: "reset", label: "Reset demo data", icon: <Icon name="swap" className="h-4 w-4" />, run: () => void reset(), tone: "text-rose-700", divider: true },
  ];
}
