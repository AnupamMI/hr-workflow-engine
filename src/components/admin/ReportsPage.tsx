"use client";
// Admin → Reports: four report templates with a schedule and recipients, "Run now" (download), the SIMULATED
// outbox, and the live Google Sheets feed (=IMPORTDATA) with the formula to copy.
import { useState, useSyncExternalStore } from "react";
import { FEED_NAMES } from "@/lib/api/feedNames";
import { DEMO_READ_KEY } from "@/lib/api/keys";
import {
  MAX_RECIPIENTS,
  REPORTS,
  REPORT_IDS,
  SCHEDULER,
  TEMPLATE_LABEL,
  buildTable,
  deliverDueReports,
  describe,
  logExport,
  nextRun,
  reportsState,
  updateSchedule,
  type Cadence,
  type ReportId,
  type ReportSchedule,
  type SchedulePatch,
} from "@/lib/reports";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, nowISO } from "@/lib/store/store";
import { dateTime } from "@/lib/format";
import { SwitchPortal } from "@/components/portal/SwitchPortal";
import { downloadTable } from "../ExportMenu";
import { toast } from "../Toaster";
import { Badge, Button, Card, EmptyState, PageHeader, SimulatedTag, cx, inputClass } from "../ui";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const HOURS = Array.from({ length: 24 }, (_, h) => [`${String(h).padStart(2, "0")}:00`, `${String(h).padStart(2, "0")}:30`]).flat();
export const SHEETS_NOTE = "Demo uses a read-only key in the URL; production uses Google Sheets API with a service account (OAuth).";

const noSubscribe = () => () => {};
/** The app's own address, for the formula (empty while rendering on the server). */
function useOrigin(): string {
  return useSyncExternalStore(noSubscribe, () => window.location.origin, () => "");
}

export function ReportsPage() {
  const { state, session, actor } = useCurrent();
  const host = useOrigin();
  if (session.role !== "admin") {
    return (
      <EmptyState>
        Scheduled reports are for Admin. <SwitchPortal portal="admin" to="/admin/reports" />
      </EmptyState>
    );
  }
  const r = reportsState(state);
  const now = nowISO();
  const change = (id: ReportId, patch: SchedulePatch) => {
    try {
      dispatch((s) => updateSchedule(s, id, patch, actor, nowISO()));
    } catch (e) {
      toast({ tone: "error", title: "Not saved", body: e instanceof Error ? e.message : "Couldn't change the schedule." });
    }
  };
  const runNow = async (id: ReportId) => {
    const at = nowISO();
    const t = buildTable(state, id, { ...SCHEDULER, name: actor.name }, { now: at, channel: "download" });
    await downloadTable(t, "xlsx");
    dispatch((s) => logExport(s, t, "XLSX", actor, at));
    toast({ tone: "success", title: `${t.title} downloaded`, body: `${t.rows.length} rows. Logged.` });
  };
  const sendDue = () => {
    const { sent } = dispatch((s) => deliverDueReports(s, nowISO()));
    toast({ tone: sent ? "success" : "info", title: sent ? `${sent} report email${sent === 1 ? "" : "s"} sent (SIMULATED)` : "Nothing is due yet", body: sent ? "See the outbox below." : "Turn a schedule on, then use Simulate time passing in the profile menu." });
  };
  const people = state.employees.filter((e) => e.status !== "left" && (e.isHR || state.employees.some((x) => x.managerId === e.id)));
  const nameOf = (id: string) => state.employees.find((e) => e.id === id)?.name ?? id;

  return (
    <>
      <PageHeader
        title="Reports"
        subtitle="Scheduled reports, a SIMULATED outbox and a live Google Sheets feed"
        help="Schedules start off. When one is due it is emailed (SIMULATED: recorded, not sent) with the .xlsx named as the attachment. Attachments use Admin's scope with salary and contact details masked."
        actions={
          <Button variant="secondary" size="sm" onClick={sendDue} data-testid="send-due">
            Send due reports now
          </Button>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        {REPORT_IDS.map((id) => (
          <ScheduleCard key={id} id={id} sc={r.schedules[id]} next={nextRun(r.schedules[id], now)} people={people} onChange={(p) => change(id, p)} onRun={() => runNow(id)} />
        ))}
      </div>

      <Card title={<span className="inline-flex items-center gap-2">Outbox <SimulatedTag /></span>} className="mt-4">
        {r.outbox.length === 0 ? (
          <EmptyState>No report emails yet. Turn a schedule on, then use Simulate time passing (profile menu → Demo) or Send due reports now.</EmptyState>
        ) : (
          <div className="-mx-1 overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm" data-testid="outbox">
              <thead className="text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-1 py-2 font-medium">Sent</th>
                  <th className="px-1 py-2 font-medium">Report</th>
                  <th className="px-1 py-2 font-medium">To</th>
                  <th className="px-1 py-2 font-medium">Attachment</th>
                  <th className="px-1 py-2 text-right font-medium">Rows</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/5">
                {r.outbox.slice(0, 20).map((m) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap px-1 py-2 text-slate-600">{dateTime(m.at)}</td>
                    <td className="px-1 py-2 text-slate-900">
                      {REPORTS[m.report].title}
                      {m.slots > 1 && <span className="ml-1 text-xs text-slate-500">(covers {m.slots} runs)</span>}
                    </td>
                    <td className="px-1 py-2 text-slate-600">{m.to.map(nameOf).join(", ")}</td>
                    <td className="px-1 py-2 font-mono text-xs text-slate-600">{m.attachment}</td>
                    <td className="px-1 py-2 text-right tabular-nums text-slate-900">{m.rows}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-slate-500">Nothing is emailed. Each entry is also in the Activity log (who, what, rows, when; no data).</p>
      </Card>

      <SheetsCard host={host} />
    </>
  );
}

function ScheduleCard({ id, sc, next, people, onChange, onRun }: { id: ReportId; sc: ReportSchedule; next: string | null; people: Array<{ id: string; name: string; title: string }>; onChange: (p: SchedulePatch) => void; onRun: () => void }) {
  const [picking, setPicking] = useState(false);
  const field = cx(inputClass, "py-1.5");
  return (
    <Card
      title={TEMPLATE_LABEL[id]}
      action={
        <label className="inline-flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" role="switch" className="accent-indigo-600" checked={sc.enabled} onChange={(e) => onChange({ enabled: e.target.checked })} data-testid={`schedule-${id}`} />
          {sc.enabled ? "On" : "Off"}
        </label>
      }
    >
      <p className="text-sm text-slate-600">{REPORTS[id].blurb}.</p>
      <p className="mt-1 text-xs text-slate-500" data-testid={`next-${id}`}>
        {sc.enabled && next ? `Next: ${dateTime(next)} IST · ${describe(sc)}` : `Off · would run ${describe(sc)}`}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <label className="text-xs text-slate-500">
          Repeat
          <select className={field} value={sc.cadence} onChange={(e) => onChange({ cadence: e.target.value as Cadence })}>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select>
        </label>
        <label className="text-xs text-slate-500">
          Time (IST)
          <select className={field} value={sc.time} onChange={(e) => onChange({ time: e.target.value })}>
            {HOURS.map((h) => (
              <option key={h}>{h}</option>
            ))}
          </select>
        </label>
        {sc.cadence === "weekly" && (
          <label className="text-xs text-slate-500">
            Day
            <select className={field} value={sc.weekday} onChange={(e) => onChange({ weekday: Number(e.target.value) })}>
              {WEEKDAYS.map((d, i) => (
                <option key={d} value={i + 1}>{d}</option>
              ))}
            </select>
          </label>
        )}
        {sc.cadence === "monthly" && (
          <label className="text-xs text-slate-500">
            Day of month
            <select className={field} value={sc.monthDay} onChange={(e) => onChange({ monthDay: Number(e.target.value) })}>
              {Array.from({ length: 28 }, (_, i) => (
                <option key={i + 1}>{i + 1}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="mt-3">
        <button type="button" className="text-left text-sm text-slate-700 hover:text-slate-900" aria-expanded={picking} onClick={() => setPicking((p) => !p)} data-testid={`recipients-${id}`}>
          <span className="text-xs text-slate-500">Recipients ({sc.recipients.length}/{MAX_RECIPIENTS}): </span>
          {sc.recipients.length ? sc.recipients.map((r) => people.find((p) => p.id === r)?.name ?? r).join(", ") : "nobody yet"}
          <span className="ml-1 text-xs text-accent">{picking ? "Done" : "Change"}</span>
        </button>
        {picking && (
          <fieldset className="mt-2 grid max-h-48 gap-1 overflow-y-auto rounded-lg p-2 ring-1 ring-inset ring-slate-900/10 sm:grid-cols-2">
            <legend className="sr-only">Recipients</legend>
            {people.map((p) => (
              <label key={p.id} className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  className="accent-indigo-600"
                  checked={sc.recipients.includes(p.id)}
                  onChange={(e) => onChange({ recipients: e.target.checked ? [...sc.recipients, p.id] : sc.recipients.filter((x) => x !== p.id) })}
                />
                <span className="min-w-0 truncate">
                  {p.name} <span className="text-xs text-slate-500">· {p.title}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <p className="mt-1 text-[11px] text-slate-500">Chosen from the synthetic directory; addresses can&rsquo;t be typed in.</p>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={onRun} data-testid={`run-${id}`}>
          Run now (.xlsx)
        </Button>
        {sc.enabled && <Badge tone="green">Scheduled</Badge>}
      </div>
    </Card>
  );
}

function SheetsCard({ host }: { host: string }) {
  const [name, setName] = useState<string>(Object.keys(FEED_NAMES)[0]!);
  const url = `${host || "https://your-pravah-host"}/api/reports/${name}.csv?key=${DEMO_READ_KEY}`;
  const formula = `=IMPORTDATA("${url}")`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(formula);
      toast({ tone: "success", title: "Formula copied", body: "Paste it into cell A1 of a Google Sheet." });
    } catch {
      toast({ tone: "warning", title: "Couldn't copy", body: "Select the formula and copy it by hand." });
    }
  };
  return (
    <Card title="Connect Google Sheets" className="mt-4">
      <div className="space-y-3" data-testid="sheets-panel">
        <p className="text-sm text-slate-600">A live, read-only feed. Paste the formula into a Google Sheet and it pulls the report as CSV, refreshing on Google&rsquo;s schedule (about hourly).</p>
        <label className="block text-xs text-slate-500">
          Report
          <select className={cx(inputClass, "mt-1 py-1.5 sm:w-auto")} value={name} onChange={(e) => setName(e.target.value)} data-testid="sheets-report">
            {Object.entries(FEED_NAMES).map(([n, id]) => (
              <option key={n} value={n}>{REPORTS[id].title}</option>
            ))}
          </select>
        </label>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg bg-slate-900/[0.05] px-3 py-2 font-mono text-xs text-slate-800 ring-1 ring-inset ring-slate-900/10" data-testid="sheets-formula">
            {formula}
          </code>
          <Button size="sm" onClick={copy} data-testid="copy-formula">
            Copy formula
          </Button>
        </div>
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200" data-testid="sheets-note">
          {SHEETS_NOTE}
        </p>
        <ul className="list-disc space-y-1 pl-5 text-xs text-slate-500">
          <li>Synthetic data: the server keeps no HR data, so the feed shows the seeded demo company, not changes made in your browser.</li>
          <li>Masked: names are initials; no salary or contact details. Payroll and the activity log are not on the feed.</li>
          <li>Read-only and limited to 30 requests a minute. Every request is in the access log (Platform → API & keys).</li>
          <li>Google fetches the URL from its own servers, so the app must be on a public address (localhost won&rsquo;t work).</li>
        </ul>
      </div>
    </Card>
  );
}
