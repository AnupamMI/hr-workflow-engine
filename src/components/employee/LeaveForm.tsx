"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  addDays,
  addWorkingDays,
  availableBalances,
  dateOf,
  evaluateLeave,
  isValidISODate,
  nextWorkingDay,
  submitLeave,
  teamCalendar,
  workingDaysBetween,
  callTarget,
  type EmergencyKind,
  type LeavePayload,
  type LeaveType,
} from "@/lib/engine";
import { LEAVE_TYPE_LABELS, dateRange } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, getState, nowISO } from "@/lib/store/store";
import { useSubmit } from "@/lib/useSubmit";
import { leaveFormSchema, validate, type FieldErrors } from "@/lib/validation";
import { announceOutcome } from "../outcome";
import { RuleResults, Verdict } from "../RuleResults";
import { CallNowCard } from "../CallNow";
import { toast } from "../Toaster";
import { Button, Card, Field, PageHeader, cx, fieldA11y, inputClass, invalidClass } from "../ui";

const EMERGENCY_LABELS: Record<EmergencyKind, string> = { medical: "Medical", family: "Family emergency", accident: "Accident" };

export function LeaveForm() {
  const { state, me, ctx } = useCurrent();
  const router = useRouter();
  const holidays = state.holidays;

  // Default: a short leave about 10 days out — the kind the rules approve on their own.
  const [initial] = useState(() => {
    const start = nextWorkingDay(addDays(dateOf(nowISO()), 10), holidays);
    return { start, end: addWorkingDays(start, 2, holidays) };
  });
  const [leaveType, setLeaveType] = useState<LeaveType>("annual");
  const [startDate, setStartDate] = useState(initial.start);
  const [endDate, setEndDate] = useState(initial.end);
  const [reason, setReason] = useState("");
  const [urgent, setUrgent] = useState(false);
  const [urgentKind, setUrgentKind] = useState<EmergencyKind>("medical");
  const [errors, setErrors] = useState<FieldErrors>({});
  const { busy, run } = useSubmit();
  const clear = (k: string) => {
    if (!errors[k]) return;
    setErrors((prev) => {
      const next = { ...prev };
      delete next[k];
      return next;
    });
  };

  const available = availableBalances(state, me.id);
  const datesValid = isValidISODate(startDate) && isValidISODate(endDate);
  const days = datesValid ? workingDaysBetween(startDate, endDate, holidays) : 0;
  const payload: LeavePayload = { kind: "leave", leaveType, startDate, endDate, days, reason, ...(urgent ? { emergency: true, emergencyKind: urgentKind } : {}) };
  const target = callTarget(state, me.id, nowISO());
  const manager = me.managerId ? state.employees.find((e) => e.id === me.managerId) : undefined;
  const preview = datesValid ? evaluateLeave(state, me, payload, nowISO()) : null;
  const teamOff = datesValid && endDate >= startDate ? teamCalendar(state, me.id, startDate, endDate) : [];

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const v = validate(leaveFormSchema, { leaveType, startDate, endDate, reason, ...(urgent ? { emergency: true, emergencyKind: urgentKind } : {}) });
    if (!v.ok) {
      setErrors(v.errors);
      document.getElementById(Object.keys(v.errors)[0] === "endDate" ? "end" : Object.keys(v.errors)[0] === "reason" ? "reason" : "start")?.focus();
      return;
    }
    setErrors({});
    void run(
      () => {
        try {
          const { requestId } = dispatch((s) => submitLeave(s, { employeeId: me.id, ...v.data }, ctx()));
          announceOutcome(getState(), requestId);
          router.push(`/requests?id=${requestId}`);
        } catch (err) {
          toast({ tone: "error", title: "Could not submit", body: (err as Error).message });
          throw err;
        }
      },
      { keepBusy: true },
    ).catch(() => undefined);
  };

  return (
    <>
      <PageHeader title="Apply for leave" subtitle={`As ${me.name}`} />
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <form onSubmit={onSubmit} noValidate className="space-y-4" aria-busy={busy}>
            <Field label="Leave type" htmlFor="leave-type">
              <select id="leave-type" className={inputClass} value={leaveType} onChange={(e) => setLeaveType(e.target.value as LeaveType)}>
                {(Object.keys(LEAVE_TYPE_LABELS) as LeaveType[]).map((t) => (
                  <option key={t} value={t}>
                    {LEAVE_TYPE_LABELS[t]} — {available[t]} day{available[t] === 1 ? "" : "s"} available
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="From" htmlFor="start" error={errors.startDate}>
                <input
                  id="start"
                  type="date"
                  required
                  className={cx(inputClass, errors.startDate && invalidClass)}
                  {...fieldA11y("start", errors.startDate)}
                  value={startDate}
                  onChange={(e) => {
                    clear("startDate");
                    setStartDate(e.target.value);
                    if (e.target.value > endDate) setEndDate(e.target.value);
                  }}
                />
              </Field>
              <Field label="To" htmlFor="end" error={errors.endDate}>
                <input
                  id="end"
                  type="date"
                  required
                  min={startDate}
                  className={cx(inputClass, errors.endDate && invalidClass)}
                  {...fieldA11y("end", errors.endDate)}
                  value={endDate}
                  onChange={(e) => {
                    clear("endDate");
                    setEndDate(e.target.value);
                  }}
                />
              </Field>
            </div>
            <p className="text-sm text-slate-600">
              {datesValid && endDate >= startDate ? (
                <>
                  <span className="font-semibold text-slate-900">{days} working day{days === 1 ? "" : "s"}</span> ({dateRange(startDate, endDate)}). Weekends and public holidays are not counted.
                </>
              ) : (
                "Pick a start and end date."
              )}
            </p>
            <Field label="Reason (optional)" htmlFor="reason" error={errors.reason}>
              <textarea
                id="reason"
                rows={2}
                className={cx(inputClass, errors.reason && invalidClass)}
                {...fieldA11y("reason", errors.reason)}
                value={reason}
                onChange={(e) => {
                  clear("reason");
                  setReason(e.target.value);
                }}
                placeholder="e.g. Family function"
              />
            </Field>
            <Field label="Approving manager" htmlFor="manager" hint="Filled in from your profile. If the rules can't approve it on their own, it goes to them.">
              <input id="manager" readOnly className={cx(inputClass, "bg-slate-50 text-slate-700")} value={manager ? `${manager.name} — ${manager.title}` : "No manager on file (goes to HR)"} {...fieldA11y("manager", undefined, true)} />
            </Field>
            <fieldset className="space-y-2">
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-rose-200/70 bg-rose-50/50 px-3 py-2.5">
                <span className="text-sm font-medium text-rose-900">Urgent / emergency</span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-checked={urgent}
                  data-testid="urgent-toggle"
                  checked={urgent}
                  onChange={(e) => setUrgent(e.target.checked)}
                  className="peer sr-only"
                />
                <span aria-hidden className={cx("relative h-6 w-11 rounded-full transition-colors", urgent ? "bg-rose-600" : "bg-slate-300")}>
                  <span className={cx("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] duration-200", urgent ? "left-[22px]" : "left-0.5")} />
                </span>
              </label>
              {urgent && (
                <>
                  <div role="radiogroup" aria-label="Kind of emergency" className="flex flex-wrap gap-2">
                    {(Object.keys(EMERGENCY_LABELS) as EmergencyKind[]).map((k) => (
                      <button
                        key={k}
                        type="button"
                        role="radio"
                        aria-checked={urgentKind === k}
                        onClick={() => setUrgentKind(k)}
                        className={cx("rounded-full px-3 py-1.5 text-sm font-medium ring-1 ring-inset", urgentKind === k ? "bg-rose-600 text-white ring-rose-600" : "bg-white/80 text-rose-900 ring-rose-200")}
                      >
                        {EMERGENCY_LABELS[k]}
                      </button>
                    ))}
                  </div>
                  <CallNowCard person={{ toId: target.id, toName: target.name, toRole: target.role }} employeeId={me.id} />
                  <p className="text-xs text-rose-900/80">Marked URGENT: 4 h deadline, and approved provisionally if the rules allow.</p>
                </>
              )}
            </fieldset>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button type="submit" disabled={busy} variant={urgent ? "dangerSolid" : "primary"}>{busy ? "Submitting…" : "Submit request"}</Button>
              <QuickFill
                onPick={(start, len) => {
                  const s = nextWorkingDay(start, holidays);
                  setStartDate(s);
                  setEndDate(addWorkingDays(s, len, holidays));
                }}
              />
            </div>
          </form>
        </Card>

        <div className="space-y-4 lg:col-span-2">
          <Card title="What will happen">
            {preview ? (
              <div className="space-y-3">
                <Verdict check={preview} />
                <RuleResults check={preview} />
                <p className="text-xs text-slate-500">
                  Live preview of the same rules the engine runs on submit. Admin can change the limits.
                </p>
              </div>
            ) : (
              <p className="text-sm text-slate-500">Pick dates to see how the rules will treat this request.</p>
            )}
          </Card>
          {teamOff.length > 0 && (
            <Card title="Teammates off on these dates">
              <ul className="space-y-1 text-sm">
                {teamOff.map((l) => (
                  <li key={l.requestId} className="flex justify-between gap-2">
                    <span>{l.employee.name}</span>
                    <span className="text-xs text-slate-500">{dateRange(l.startDate, l.endDate)}{l.status === "pending" && " · pending"}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

/** Demo shortcuts that show each path through the rules. */
function QuickFill({ onPick }: { onPick: (start: string, len: number) => void }) {
  const today = dateOf(nowISO());
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
      <span>Try:</span>
      <Button size="sm" variant="ghost" onClick={() => onPick(addDays(today, 10), 2)}>Short leave</Button>
      <Button size="sm" variant="ghost" onClick={() => onPick(addDays(today, 14), 6)}>Long leave</Button>
      <Button size="sm" variant="ghost" onClick={() => onPick(addDays(today, 2), 1)}>Short notice</Button>
    </div>
  );
}
