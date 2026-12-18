"use client";
import { AgentMark } from "@/components/office/AgentCanvas";
// Admin → Settings: off switches for each automation and each agent, with owner, "when off" route and change log.
import { useState } from "react";
import { ROSTER } from "@/lib/agents/roster";
import { AUTOMATIONS, REQUIRED_AGENTS, agentOwner, controlsOf, isAgentOn, isAutomationOn, setAgentEnabled, setAutomation, type AutomationId } from "@/lib/controls/switches";
import { dateTime } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch } from "@/lib/store/store";
import { toast } from "../Toaster";
import { Badge, Card, Tip, cx, inputClass } from "../ui";

function Switch({ on, label, disabled, onChange, testId }: { on: boolean; label: string; disabled?: boolean; onChange: (v: boolean) => void; testId?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      data-testid={testId}
      className={cx(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        on ? "bg-emerald-600" : "bg-slate-300",
      )}
    >
      <span className={cx("inline-block h-5 w-5 rounded-full bg-white shadow transition-transform", on ? "translate-x-5" : "translate-x-0.5")} />
    </button>
  );
}

export function ControlSettings() {
  const { state, ctx } = useCurrent();
  const [reason, setReason] = useState("");
  const log = controlsOf(state).log;

  const flip = (fn: () => void, title: string) => {
    try {
      fn();
      toast({ tone: "success", title });
      setReason("");
    } catch (err) {
      toast({ tone: "error", title: "Could not change it", body: (err as Error).message });
    }
  };

  return (
    <Card
      className="mt-4"
      title={
        <span className="flex items-center gap-1.5">
          Off switches{" "}
          <Tip>Turning something off never drops work: it goes to a person&apos;s queue instead. Anything added later starts off until someone here turns it on. Chief and Auditor always stay on.</Tip>
        </span>
      }
    >
      <label htmlFor="switch-reason" className="text-sm font-medium text-slate-800">
        Reason for the change <span className="font-normal text-slate-500">(optional, kept in the change log only)</span>
      </label>
      <input id="switch-reason" className={cx(inputClass, "mt-1 mb-4")} value={reason} maxLength={140} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Vendor outage; pausing until fixed" />

      <h3 className="mb-2 text-sm font-semibold text-slate-900">Automations</h3>
      <ul className="mb-5 divide-y divide-slate-900/5" data-testid="automation-switches">
        {AUTOMATIONS.map((a) => {
          const on = isAutomationOn(state, a.id);
          return (
            <li key={a.id} className="flex items-start gap-3 py-2.5">
              <Switch on={on} label={a.label} testId={`switch-${a.id}`} onChange={(v) => flip(() => dispatch((s) => setAutomation(s, a.id as AutomationId, v, ctx(), reason)), `${a.label} switched ${v ? "on" : "off"}`)} />
              <div className="min-w-0 text-sm">
                <p className="font-medium text-slate-900">
                  {a.label} <span className="font-normal text-slate-500">· owner: {a.owner}</span>
                </p>
                <p className="text-slate-600">{on ? a.does : <>Off → {a.whenOff}</>}</p>
              </div>
            </li>
          );
        })}
      </ul>

      <h3 className="mb-2 text-sm font-semibold text-slate-900">Agents</h3>
      <ul className="mb-5 grid gap-x-6 sm:grid-cols-2" data-testid="agent-switches">
        {ROSTER.map((a) => {
          const required = REQUIRED_AGENTS.includes(a.id);
          const on = isAgentOn(state, a.id);
          return (
            <li key={a.id} className="flex items-center gap-3 border-b border-slate-900/5 py-2">
              <Switch on={on} label={`${a.name} agent`} disabled={required} testId={`agent-switch-${a.id}`} onChange={(v) => flip(() => dispatch((s) => setAgentEnabled(s, a.id, a.name, v, ctx(), reason)), `${a.name} switched ${v ? "on" : "off"}`)} />
              <span className="min-w-0 text-sm">
                <span className="font-medium text-slate-900">
                  <span className="inline-flex items-center gap-2"><AgentMark name={a.name} /> {a.name}</span>
                </span>
                <span className="block truncate text-xs text-slate-500">{required ? "Always on: safety rail" : `Owner: ${agentOwner(a.id)}`}</span>
              </span>
            </li>
          );
        })}
      </ul>

      <h3 className="mb-2 text-sm font-semibold text-slate-900">Change log</h3>
      {!log.length ? (
        <p className="text-sm text-slate-500">No changes yet: every switch is at its default.</p>
      ) : (
        <ol className="space-y-1.5 text-sm" data-testid="switch-log">
          {[...log].reverse().map((c, i) => (
            <li key={i} className="flex flex-wrap items-baseline gap-x-2">
              <Badge tone={c.to === "on" ? "green" : "amber"}>{c.to}</Badge>
              <span className="font-medium text-slate-900">{c.label}</span>
              <span className="text-xs text-slate-500">
                {c.by} · {dateTime(c.at)}
                {c.reason ? ` · “${c.reason}”` : ""}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
