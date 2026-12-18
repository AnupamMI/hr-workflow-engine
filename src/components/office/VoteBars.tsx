"use client";
// One ballot: each voter's risk (0–1) as a bar, the fixed weight beside it, the threshold as a line and the
// weighted score as a marker, so you can see whether the vote crosses the threshold.
import { motion } from "motion/react";
import { ROSTER } from "@/lib/agents/roster";
import type { Ballot } from "@/lib/agents/types";
import { SERIES } from "../charts";
import { Badge, cx } from "../ui";

const agentName = (id: string) => ROSTER.find((a) => a.id === id)?.name ?? id;

export const OUTCOME_LABEL: Record<string, { label: string; tone: "green" | "red" | "amber" | "neutral" }> = {
  autonomous: { label: "Below threshold — agents settle it", tone: "green" },
  escalate: { label: "Crossed threshold — escalated to a person", tone: "red" },
  human: { label: "A person decides", tone: "amber" },
};

export function VoteBars({ ballot }: { ballot: Ballot }) {
  const out = ballot.outcome ? OUTCOME_LABEL[ballot.outcome]! : { label: "Voting…", tone: "neutral" as const };
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <figure className="space-y-2" data-testid="ballot" data-outcome={ballot.outcome ?? "open"}>
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-slate-900">{ballot.subject}</span>
        <Badge tone={out.tone}>{out.label}</Badge>
      </figcaption>
      <div className="flex flex-wrap gap-1">
        {ballot.riskTags.map((t) => (
          <span key={t} className="rounded px-1.5 py-0.5 font-mono text-[10px] text-slate-500 ring-1 ring-inset ring-slate-900/10">
            {t}
          </span>
        ))}
      </div>
      <ul className="space-y-1.5">
        {ballot.voters.map((id) => {
          const v = ballot.votes.find((x) => x.agentId === id);
          const risk = typeof v?.risk === "number" ? v.risk : undefined;
          return (
            <li key={id} className="grid grid-cols-[6.5rem_1fr_3.5rem] items-center gap-2 text-xs">
              <span className="truncate text-slate-700">{agentName(id)}</span>
              <span className="relative h-1.5 rounded-full bg-slate-900/[0.07]" title={v?.reason}>
                {risk !== undefined && (
                  <motion.span
                    className="absolute inset-y-0 left-0 rounded-full"
                    style={{ backgroundColor: SERIES.orange }}
                    initial={{ width: 0 }}
                    animate={{ width: pct(risk) }}
                    transition={{ duration: 0.6, ease: "easeOut" }}
                  />
                )}
                <span aria-hidden className="absolute inset-y-[-4px] w-px bg-indigo-500" style={{ left: pct(ballot.threshold) }} />
              </span>
              <span className="text-right tabular-nums text-slate-600">
                {risk !== undefined ? `${risk.toFixed(2)} ×${v!.weight}` : v ? (v.abstained === "timeout" ? "timeout" : "abstain") : "…"}
              </span>
            </li>
          );
        })}
      </ul>
      {typeof ballot.score === "number" && (
        <div className="grid grid-cols-[6.5rem_1fr_3.5rem] items-center gap-2 text-xs">
          <span className="font-medium text-slate-900">Weighted</span>
          <span className="relative h-2 rounded-full bg-slate-900/[0.07]">
            <motion.span
              className="absolute inset-y-0 left-0 rounded-full"
              style={{ backgroundColor: ballot.outcome === "escalate" ? SERIES.red : SERIES.green }}
              initial={{ width: 0 }}
              animate={{ width: pct(ballot.score) }}
              transition={{ duration: 0.8, ease: "easeOut", delay: 0.3 }}
            />
            <span aria-hidden className="absolute inset-y-[-5px] w-px bg-indigo-500" style={{ left: pct(ballot.threshold) }} />
          </span>
          <span className={cx("text-right font-semibold tabular-nums", ballot.outcome === "escalate" ? "text-rose-700" : "text-slate-900")} data-testid="ballot-score">
            {ballot.score.toFixed(2)}
          </span>
        </div>
      )}
      <p className="text-xs text-slate-600">
        <span className="mr-1 inline-block h-2.5 w-px bg-indigo-500 align-middle" aria-hidden /> threshold {ballot.threshold.toFixed(2)} · {ballot.why ?? "Waiting for votes."}
      </p>
      <details className="text-xs text-slate-600">
        <summary className="cursor-pointer select-none text-slate-500">Reasons</summary>
        <ul className="mt-1 space-y-0.5">
          {ballot.votes.map((v) => (
            <li key={v.agentId}>
              <strong className="font-medium text-slate-800">{agentName(v.agentId)}:</strong> {v.reason}
            </li>
          ))}
        </ul>
      </details>
    </figure>
  );
}
