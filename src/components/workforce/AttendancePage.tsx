"use client";
// Attendance for employees (check in, see the last 10 days, ask for a correction) and managers (decide corrections).
// Attendance only: no tracking and no CCTV. Location is read once when you tap; only the distance to your site is kept.
import { ExportMenu } from "@/components/ExportMenu";
import { useState } from "react";
import { LATE_GRACE_MIN } from "@/data/workforce";
import { dateOf } from "@/lib/engine/dates";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch } from "@/lib/store/store";
import { assignmentFor, checkIn, decideRegularisation, lastWorkingDays, onLeave, pointNear, requestRegularisation, respondOffer, type CheckInInput, type RegularisationKind } from "@/lib/workforce";
import { toast } from "../Toaster";
import { Badge, Button, Card, EmptyState, PageHeader, SimulatedTag, cx, inputClass } from "../ui";
import { SwitchPortal } from "@/components/portal/SwitchPortal";

export const PRIVACY_NOTE = "Attendance only. No tracking and no CCTV: your location is read once when you tap, and only the distance to your site is kept.";

type DayStatus = "present" | "late" | "outside" | "remote" | "missing" | "leave" | "today";
const DAY_TONE: Record<DayStatus, "green" | "amber" | "red" | "neutral" | "blue"> = { present: "green", remote: "green", late: "amber", outside: "red", missing: "red", leave: "blue", today: "neutral" };
const DAY_LABEL: Record<DayStatus, string> = { present: "on time", remote: "remote", late: "late", outside: "outside site", missing: "no check-in", leave: "on leave", today: "not yet" };

export function AttendancePage() {
  const { session } = useCurrent();
  if (session.role === "employee") return <EmployeeAttendance />;
  if (session.role === "manager") return <ManagerAttendance />;
  return (
    <EmptyState>
      Attendance is for employees and managers. HR sees the summary under Workforce.{" "}
      <SwitchPortal portal="employee" to="/attendance" />
    </EmptyState>
  );
}

function EmployeeAttendance() {
  const { state, me, ctx } = useCurrent();
  const today = dateOf(ctx().now);
  const { site, shift, remote } = assignmentFor(me);
  const mine = state.workforce.attendance.filter((r) => r.employeeId === me.id);
  const todayRec = mine.find((r) => r.date === today);
  const [selfie, setSelfie] = useState(false);
  const [selfieFails, setSelfieFails] = useState(false);
  const [fixing, setFixing] = useState<{ date: string; kind: RegularisationKind } | null>(null);
  const [reason, setReason] = useState("");

  const go = (position?: CheckInInput["position"]) => {
    try {
      const next = dispatch((s) => checkIn(s, { employeeId: me.id, ...(position ? { position } : {}), ...(selfie ? { selfie: { consent: true, result: selfieFails ? "failed" : "passed" } } : {}) }, ctx()));
      const r = next.workforce.attendance.at(-1)!;
      toast({ tone: r.status === "outside" ? "error" : r.status === "late" ? "info" : "success", title: `Checked in: ${DAY_LABEL[r.status]}`, body: r.distanceM !== undefined ? `${r.distanceM} m from ${site?.name}.` : "Remote day." });
    } catch (err) {
      toast({ tone: "error", title: "Not checked in", body: (err as Error).message });
    }
  };
  const useDevice = () => {
    if (!navigator.geolocation) return toast({ tone: "error", title: "No location on this device", body: "Use a SIMULATED position instead." });
    navigator.geolocation.getCurrentPosition(
      (p) => go({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: p.coords.accuracy }),
      () => toast({ tone: "error", title: "Location not shared", body: "Nothing was recorded. Use a SIMULATED position instead." }),
      { maximumAge: 0, timeout: 10_000 },
    );
  };

  const days = [...lastWorkingDays(today, 10, state), today].reverse();
  const statusOf = (d: string): DayStatus => {
    const r = mine.find((x) => x.date === d);
    if (r) return r.status;
    if (onLeave(state, me.id, d)) return "leave";
    if (d === today) return "today";
    return remote ? "remote" : "missing";
  };
  const correction = (d: string) => state.workforce.regularisations.filter((r) => r.employeeId === me.id && r.date === d).at(-1);
  const submitFix = () => {
    if (!fixing) return;
    try {
      dispatch((s) => requestRegularisation(s, { ...fixing, reason }, ctx()));
      setFixing(null);
      setReason("");
      toast({ tone: "success", title: "Correction sent", body: "Your manager decides." });
    } catch (err) {
      toast({ tone: "error", title: "Not sent", body: (err as Error).message });
    }
  };

  const offers = state.workforce.offers.filter((o) => o.employeeId === me.id && o.status === "offered");
  const answer = (id: string, ok: boolean) => {
    try {
      dispatch((s) => respondOffer(s, id, ok, ctx()));
      toast({ tone: "success", title: ok ? "Shift accepted" : "Shift declined" });
    } catch (err) {
      toast({ tone: "error", title: "Not saved", body: (err as Error).message });
    }
  };

  return (
    <>
      <PageHeader title="Attendance" subtitle={`${shift.name} shift ${shift.start}–${shift.end} IST`} actions={<ExportMenu sources={["attendance"]} />} />
      {offers.length > 0 && (
        <Card title="Extra shift offered" className="mb-4">
          <ul className="space-y-2" data-testid="my-offers">
            {offers.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="min-w-0 flex-1">
                  {o.warehouse}, {o.shiftId} shift on {o.date} ({o.hours} h{o.otHours ? `, ${o.otHours} h paid as overtime` : ""}). Your choice: saying no is fine.
                </span>
                <Button size="sm" onClick={() => answer(o.id, true)} data-testid={`accept-${o.id}`}>
                  Accept
                </Button>
                <Button size="sm" variant="secondary" onClick={() => answer(o.id, false)}>
                  Decline
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <Card title="Today">
          <p className="mb-3 text-xs text-slate-600">
            {remote ? "Remote: no site check." : `${site?.name}: on site within ${site?.radiusM} m.`} On time up to {LATE_GRACE_MIN} min after the shift starts.
          </p>
          {todayRec ? (
            <p className="text-sm text-slate-700" data-testid="checked-in">
              Checked in at {new Date(todayRec.at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })} IST · <Badge tone={DAY_TONE[todayRec.status]}>{DAY_LABEL[todayRec.status]}</Badge>
              {todayRec.distanceM !== undefined && ` · ${todayRec.distanceM} m from the site`}
              {todayRec.selfie && ` · same-person check ${todayRec.selfie}`}
            </p>
          ) : remote ? (
            <Button onClick={() => go()} data-testid="checkin-remote">
              Check in (remote day)
            </Button>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => site && go(pointNear(site, 35))} data-testid="checkin-site">
                  Check in at {site?.name}
                </Button>
                <Button variant="secondary" onClick={() => site && go(pointNear(site, 1200))} data-testid="checkin-far">
                  Try from 1.2 km away
                </Button>
              </div>
              <p className="text-xs text-slate-500">
                These two use a <SimulatedTag /> position, because the demo sites are not real buildings.{" "}
                <button type="button" className="text-indigo-700 underline" onClick={useDevice}>
                  Use my device location
                </button>{" "}
                (you&apos;ll most likely be &ldquo;outside site&rdquo;).
              </p>
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" className="mt-0.5 size-4 accent-indigo-600" checked={selfie} onChange={(e) => setSelfie(e.target.checked)} data-testid="selfie-optin" />
                <span>
                  Also confirm it&apos;s me with a selfie check <SimulatedTag /> (optional). Used for attendance only; only pass/fail is kept, never the picture. A failed check goes to a person, never to an automatic decision.
                </span>
              </label>
              {selfie && (
                <label className="ml-6 flex items-center gap-2 text-xs text-slate-600">
                  <input type="checkbox" className="size-3.5" checked={selfieFails} onChange={(e) => setSelfieFails(e.target.checked)} /> Demo: make the check fail
                </label>
              )}
            </div>
          )}
          <p className="mt-4 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-600 ring-1 ring-slate-200">{PRIVACY_NOTE}</p>
        </Card>
        <Card title="Last 10 working days">
          <ul className="divide-y divide-slate-100" data-testid="my-days">
            {days.map((d) => {
              const st = statusOf(d);
              const c = correction(d);
              const fixable = st === "missing" || st === "outside" || st === "late";
              return (
                <li key={d} className="py-2 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-24 tabular-nums text-slate-700">{d}</span>
                    <Badge tone={DAY_TONE[st]}>{DAY_LABEL[st]}</Badge>
                    {c && <Badge tone={c.status === "approved" ? "green" : c.status === "rejected" ? "red" : "amber"}>correction {c.status}</Badge>}
                    {fixable && (!c || c.status === "rejected") && (
                      <button type="button" className="ml-auto text-xs text-indigo-700 underline" onClick={() => setFixing({ date: d, kind: st as RegularisationKind })} data-testid={`fix-${d}`}>
                        Ask for a correction
                      </button>
                    )}
                  </div>
                  {fixing?.date === d && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <input aria-label="What happened" className={cx(inputClass, "min-w-0 flex-1")} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. At a client site all day" maxLength={200} data-testid="fix-reason" />
                      <Button size="sm" onClick={submitFix} data-testid="fix-send">
                        Send to manager
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    </>
  );
}

function ManagerAttendance() {
  const { state, session, ctx } = useCurrent();
  const today = dateOf(ctx().now);
  const team = state.employees.filter((e) => e.managerId === session.managerId && e.status !== "left");
  const pending = state.workforce.regularisations.filter((r) => r.status === "pending" && team.some((e) => e.id === r.employeeId));
  const decide = (id: string, ok: boolean) => {
    try {
      dispatch((s) => decideRegularisation(s, id, ok, ctx()));
      toast({ tone: "success", title: ok ? "Correction approved" : "Correction rejected" });
    } catch (err) {
      toast({ tone: "error", title: "Could not decide", body: (err as Error).message });
    }
  };
  return (
    <>
      <PageHeader title="Team attendance" subtitle={`${team.length} people report to you`} actions={<ExportMenu sources={["employees", "attendance", "leave_balances"]} />} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={`Corrections to decide (${pending.length})`}>
          {pending.length ? (
            <ul className="space-y-2" data-testid="pending-corrections">
              {pending.map((r) => (
                <li key={r.id} className="rounded-xl bg-white/60 p-2.5 text-sm ring-1 ring-slate-900/5">
                  <p>
                    <strong>{state.employees.find((e) => e.id === r.employeeId)?.name}</strong> · {r.date} · {DAY_LABEL[r.kind as DayStatus]}
                  </p>
                  <p className="text-slate-600">“{r.reason}”</p>
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" onClick={() => decide(r.id, true)} data-testid={`approve-${r.id}`}>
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
            <p className="text-sm text-slate-500">Nothing to decide.</p>
          )}
        </Card>
        <Card title="Today">
          <ul className="divide-y divide-slate-100 text-sm">
            {team.map((e) => {
              const r = state.workforce.attendance.find((x) => x.employeeId === e.id && x.date === today);
              const st: DayStatus = r ? r.status : onLeave(state, e.id, today) ? "leave" : "today";
              return (
                <li key={e.id} className="flex items-center justify-between py-1.5">
                  <span>{e.name}</span>
                  <Badge tone={DAY_TONE[st]}>{DAY_LABEL[st]}</Badge>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-slate-500">{PRIVACY_NOTE}</p>
        </Card>
      </div>
    </>
  );
}
