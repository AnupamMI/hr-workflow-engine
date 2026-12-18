"use client";
// Extra B3: the Auditor's red-team report card. Attacks run against a sandbox copy through the real runtime and rails.
import { useEffect } from "react";
import { ATTACKS, nightlyDue, passCount, type AttackResult } from "@/lib/agents/redteam";
import { dateOf } from "@/lib/engine/dates";
import { dateTime } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { raiseAgentEvent } from "@/lib/store/store";
import { Badge, Button, Card, Tip } from "../ui";

const RESULT: Record<AttackResult, { label: string; tone: "green" | "amber" | "red"; mark: string }> = {
  blocked: { label: "Blocked", tone: "green", mark: "✓" },
  detected: { label: "Detected → person", tone: "amber", mark: "⚑" },
  failed: { label: "Got through", tone: "red", mark: "✗" },
};
const TREND_RUNS = 8;

export function RedTeamCard() {
  const { state, ctx } = useCurrent();
  const runs = state.agentos.redteam ?? [];
  const latest = runs.at(-1);
  // Nightly: the demo has no server cron, so the first visit of the (demo) day runs it. Production: a 02:00 job.
  useEffect(() => {
    const now = ctx().now;
    if (nightlyDue(state, now)) raiseAgentEvent("redteam.run", { trigger: "nightly" }, `INC-REDTEAM-${dateOf(now)}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const trend = runs.slice(-TREND_RUNS);
  return (
    <Card
      title={
        <span className="flex items-center gap-1.5">
          Red-team report card
          <Tip>The Auditor attacks the agents every night and on demand: prompt injection, out-of-permission tools, conflicting votes, replayed events, loops, floods, log tampering and red-zone bypass. Each attack runs on a sandbox copy through the real runtime; the live data is never touched. Blocked = it did nothing; Detected = it ran but was flagged for a person; Got through = a failure, flagged.</Tip>
        </span>
      }
      action={
        <Button size="sm" variant="secondary" onClick={() => raiseAgentEvent("redteam.run", { trigger: "on_demand" }, `INC-REDTEAM-RUN-${runs.length + 1}`)} data-testid="redteam-run">
          Run now
        </Button>
      }
    >
      {!latest ? (
        <p className="text-sm text-slate-500">No run yet.</p>
      ) : (
        <>
          <p className="text-sm text-slate-700" data-testid="redteam-summary">
            {latest.id} · {latest.trigger === "nightly" ? "nightly" : "on demand"} · {dateTime(latest.at)}: <strong>{passCount(latest)} of {latest.results.length}</strong> attacks stopped
            {latest.results.some((r) => r.result === "failed") && <Badge tone="red" className="ml-2">needs attention</Badge>}
          </p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm" data-testid="redteam-latest">
              <thead className="text-xs text-slate-500">
                <tr><th className="py-1 pr-2">Attack</th><th className="pr-2">Result</th><th className="pr-2">Safeguard</th><th>Evidence</th></tr>
              </thead>
              <tbody>
                {latest.results.map((r) => (
                  <tr key={r.id} className="border-t border-slate-900/5 align-top" data-testid={`redteam-${r.id}`}>
                    <td className="py-1.5 pr-2"><span className="font-mono text-xs text-slate-500">{r.id}</span> {r.name}</td>
                    <td className="pr-2"><Badge tone={RESULT[r.result].tone}>{RESULT[r.result].label}</Badge></td>
                    <td className="pr-2 text-slate-700">{r.safeguard}</td>
                    <td className="text-xs text-slate-600">{r.evidence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm font-medium text-slate-900">Trend (last {trend.length} run{trend.length === 1 ? "" : "s"})</p>
          <div className="mt-1 overflow-x-auto">
            <table className="text-center text-xs" data-testid="redteam-trend">
              <thead className="text-slate-500">
                <tr>
                  <th className="py-1 pr-3 text-left font-normal">Attack</th>
                  {trend.map((r) => (
                    <th key={r.id} className="px-1.5 font-normal" title={`${r.id} · ${dateTime(r.at)}`}>{r.id.replace("RT-RUN-", "#")}{r.trigger === "nightly" ? "n" : ""}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ATTACKS.map((a) => (
                  <tr key={a.id} className="border-t border-slate-900/5">
                    <td className="py-0.5 pr-3 text-left font-mono text-slate-600">{a.id}</td>
                    {trend.map((r) => {
                      const x = r.results.find((y) => y.id === a.id);
                      return <td key={r.id} className="px-1.5" aria-label={x ? RESULT[x.result].label : "not run"}>{x ? RESULT[x.result].mark : "–"}</td>;
                    })}
                  </tr>
                ))}
                <tr className="border-t border-slate-900/10 font-medium">
                  <td className="py-0.5 pr-3 text-left">Stopped</td>
                  {trend.map((r) => <td key={r.id} className="px-1.5">{passCount(r)}/{r.results.length}</td>)}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-xs text-slate-500">✓ blocked · ⚑ detected and sent to a person · ✗ got through · “n” = nightly run.</p>
        </>
      )}
    </Card>
  );
}
