"use client";
// Admin: how agents vote (threshold, quorum, timeout) and how often they resolve things without a person.
import { useState, type FormEvent } from "react";
import { agentMetrics } from "@/lib/agents/consensus";
import { updateAgentSettings } from "@/lib/agents/settings";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch } from "@/lib/store/store";
import { BarList, Meter, SERIES } from "../charts";
import { toast } from "../Toaster";
import { Button, Card, Field, Tip, cx, inputClass } from "../ui";

export function AgentSettings() {
  const { state, ctx } = useCurrent();
  const cur = state.agentos.settings;
  const [threshold, setThreshold] = useState(String(cur.escalateThreshold));
  const [quorum, setQuorum] = useState(String(cur.quorum));
  const [timeout, setTimeoutMin] = useState(String(cur.voteTimeoutMinutes));
  const m = agentMetrics(state);
  const save = (e: FormEvent) => {
    e.preventDefault();
    try {
      dispatch((s) => updateAgentSettings(s, { escalateThreshold: Number(threshold), quorum: Number(quorum), voteTimeoutMinutes: Number(timeout) }, ctx()));
      toast({ tone: "success", title: "Agent vote settings saved", body: "Applies to votes opened from now on." });
    } catch (err) {
      toast({ tone: "error", title: "Could not save", body: (err as Error).message });
    }
  };
  return (
    <Card
      className="mt-4"
      title={
        <span className="flex items-center gap-1.5">
          Agent votes <Tip>When 2+ agents are involved or a risk tag appears, agents vote (risk 0–1, fixed weights). No quorum or a split vote goes to a person; weighted risk at or above the threshold escalates. Red zones always go to a person.</Tip>
        </span>
      }
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3" data-testid="agent-metrics">
          <div>
            <p className="text-sm text-slate-700">
              Resolved by agents: <strong className="tabular-nums">{m.autonomous}</strong> of <span className="tabular-nums">{m.incidents}</span> incidents
            </p>
            <Meter value={m.autonomous} max={Math.max(1, m.incidents)} color={SERIES.green} label={`${m.autonomous} of ${m.incidents} incidents resolved without a person`} />
          </div>
          <p className="text-sm text-slate-700">
            Time to a person (median): <strong>{m.timeToHumanMinutes.median === undefined ? "—" : `${m.timeToHumanMinutes.median} min`}</strong>{" "}
            <span className="text-slate-500">({m.timeToHumanMinutes.count} escalations)</span>
          </p>
          <p className="text-sm text-slate-700">
            Votes: <strong className="tabular-nums">{m.ballots}</strong>
            {m.votesPerIncident !== undefined && <span className="text-slate-500"> · {m.votesPerIncident} votes cast per incident</span>}
          </p>
          <BarList title="Escalations by reason" rows={m.escalationsByReason.map((r) => ({ label: r.label, value: r.count }))} color={SERIES.orange} empty="No escalations yet." />
        </div>
        <form onSubmit={save} noValidate className="grid content-start gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
          <Field label="Escalate at risk ≥" htmlFor="agent-threshold" hint="0.30–0.95">
            <input id="agent-threshold" type="number" step="0.05" min={0.3} max={0.95} className={cx(inputClass)} value={threshold} onChange={(e) => setThreshold(e.target.value)} />
          </Field>
          <Field label="Quorum (votes)" htmlFor="agent-quorum" hint="1–5">
            <input id="agent-quorum" type="number" min={1} max={5} className={cx(inputClass)} value={quorum} onChange={(e) => setQuorum(e.target.value)} />
          </Field>
          <Field label="Vote timeout (min)" htmlFor="agent-timeout" hint="1–240">
            <input id="agent-timeout" type="number" min={1} max={240} className={cx(inputClass)} value={timeout} onChange={(e) => setTimeoutMin(e.target.value)} />
          </Field>
          <Button type="submit" className="sm:col-span-3 lg:col-span-1 xl:col-span-3 sm:justify-self-start" data-testid="save-agent-settings">
            Save
          </Button>
        </form>
      </div>
    </Card>
  );
}
