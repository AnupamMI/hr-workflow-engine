"use client";
// HR / Admin: what to sort out before payroll (attendance), plus staffing and finance cards (Phase 7b/7c).
import { ExportMenu } from "@/components/ExportMenu";
import Link from "@/components/AppLink";
import { LATE_FLAG_COUNT } from "@/data/workforce";
import { dateOf } from "@/lib/engine/dates";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch } from "@/lib/store/store";
import { attendanceAnomalies, decideRegularisation, lastWorkingDays, type AnomalyKind } from "@/lib/workforce";
import { toast } from "../Toaster";
import { Badge, Button, Card, EmptyState, PageHeader, Tip } from "../ui";
import { PRIVACY_NOTE } from "./AttendancePage";
import { StaffingCard } from "./StaffingCard";
import { FinanceCard } from "./FinanceCard";
import { SwitchPortal } from "@/components/portal/SwitchPortal";

const KIND_LABEL: Record<AnomalyKind, string> = { missing: "No check-in, no leave", outside: "Outside the site", late: "Late repeatedly", identity: "Same-person check failed" };
const KIND_TONE: Record<AnomalyKind, "red" | "amber"> = { missing: "red", outside: "amber", late: "amber", identity: "red" };

export function WorkforcePage() {
  const { session } = useCurrent();
  if (session.role !== "hr" && session.role !== "admin") {
    return (
      <EmptyState>
        Workforce is for HR and Admin.{" "}
        <SwitchPortal portal="hr" to="/workforce" />
      </EmptyState>
    );
  }
  return (
    <>
      <PageHeader
        title="Workforce"
        subtitle="Attendance before payroll · staffing · budgets and pay"
        actions={<ExportMenu sources={["employees", "attendance", "leave_balances", "payroll"]} />}
      />
      <AttendanceBeforePayroll />
      <StaffingCard />
      <FinanceCard />
    </>
  );
}

function AttendanceBeforePayroll() {
  const { state, ctx } = useCurrent();
  const today = dateOf(ctx().now);
  const days = lastWorkingDays(today, 10, state);
  const anomalies = attendanceAnomalies(state, days[0]!, days.at(-1)!);
  const pending = state.workforce.regularisations.filter((r) => r.status === "pending");
  const name = (id: string) => state.employees.find((e) => e.id === id)?.name ?? id;
  const decide = (id: string, ok: boolean) => {
    try {
      dispatch((s) => decideRegularisation(s, id, ok, ctx()));
      toast({ tone: "success", title: ok ? "Correction approved" : "Correction rejected" });
    } catch (err) {
      toast({ tone: "error", title: "Could not decide", body: (err as Error).message });
    }
  };
  const lop = anomalies.reduce((a, x) => a + x.lopDays, 0);
  return (
    <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
      <Card
        title={
          <span className="flex items-center gap-1.5">
            Attendance to sort out before payroll
            <Tip>
              Last 10 working days ({days[0]} → {days.at(-1)}). Flags: a working day with no check-in and no leave (would be unpaid if nobody corrects it), a check-in outside the site, late {LATE_FLAG_COUNT}+ times, or a failed same-person check. A person decides every flag.
            </Tip>
          </span>
        }
        action={<Badge tone={anomalies.length ? "amber" : "green"}>{anomalies.length ? `${anomalies.length} to check · ${lop} unpaid day${lop === 1 ? "" : "s"} at risk` : "clean"}</Badge>}
      >
        {anomalies.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32rem] text-left text-sm" data-testid="anomalies">
              <thead className="text-xs text-slate-500">
                <tr>
                  <th className="py-1 pr-2 font-medium">Person</th>
                  <th className="py-1 pr-2 font-medium">Flag</th>
                  <th className="py-1 pr-2 font-medium">Days</th>
                  <th className="py-1 font-medium">Unpaid if not corrected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {anomalies.map((a) => (
                  <tr key={`${a.employeeId}-${a.kind}`}>
                    <td className="py-1.5 pr-2">{name(a.employeeId)}</td>
                    <td className="py-1.5 pr-2">
                      <Badge tone={KIND_TONE[a.kind]}>{KIND_LABEL[a.kind]}</Badge>
                      <span className="block text-xs text-slate-500">{a.detail}</span>
                    </td>
                    <td className="py-1.5 pr-2 text-xs tabular-nums">{a.dates.join(", ")}</td>
                    <td className="py-1.5 tabular-nums">{a.lopDays ? `${a.lopDays} day${a.lopDays > 1 ? "s" : ""}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-slate-500">Nothing to sort out.</p>
        )}
        <p className="mt-3 text-xs text-slate-500">
          {PRIVACY_NOTE} Employees ask for corrections on <Link className="text-indigo-700 underline" href="/attendance">Attendance</Link>; their manager or HR decides.
        </p>
      </Card>
      <Card title={`Corrections waiting (${pending.length})`}>
        {pending.length ? (
          <ul className="space-y-2" data-testid="hr-corrections">
            {pending.map((r) => (
              <li key={r.id} className="rounded-xl bg-white/60 p-2.5 text-sm ring-1 ring-slate-900/5">
                <p>
                  <strong>{name(r.employeeId)}</strong> · {r.date} · {r.kind}
                </p>
                <p className="text-slate-600">“{r.reason}”</p>
                <div className="mt-2 flex gap-2">
                  <Button size="sm" onClick={() => decide(r.id, true)}>
                    Approve
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => decide(r.id, false)}>
                    Reject
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">None. Managers usually decide these.</p>
        )}
      </Card>
    </div>
  );
}
