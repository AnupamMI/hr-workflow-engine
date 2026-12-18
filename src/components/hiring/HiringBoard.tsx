"use client";
// HR → Hiring: candidates ranked by an explainable fit score, and where each one is in the pipeline.
import { useState } from "react";
import { JOBS } from "@/data/agentos/recruiting";
import { NO_FACE_STATEMENT, PIPELINE_STAGES } from "@/lib/agents/pipeline";
import { FIT_WEIGHTS, candidateStage, hiringIncident, rankCandidates } from "@/lib/agents/roster";
import type { AppState } from "@/lib/engine";
import { useCurrent } from "@/lib/store/hooks";
import { raiseAgentEvent, runScenarioNow } from "@/lib/store/store";
import { toast } from "../Toaster";
import { Badge, Button, ButtonLink, Card, EmptyState, PageHeader, SimulatedTag, Tip, cx } from "../ui";
import { SwitchPortal } from "@/components/portal/SwitchPortal";
import { ExportMenu } from "../ExportMenu";

export function HiringGate({ children }: { children: React.ReactNode }) {
  const { session } = useCurrent();
  if (session.role === "hr" || session.role === "admin") return <>{children}</>;
  return (
    <EmptyState>
      Candidate reports are for HR.{" "}
      <SwitchPortal portal="hr" to="/hiring" />
    </EmptyState>
  );
}

/** Evidence → Rubric → Verify → Report → Human sign-off, with `done` stages filled. */
export function StageStepper({ done, compact }: { done: number; compact?: boolean }) {
  return (
    <ol className={cx("flex flex-wrap items-center gap-1", compact ? "text-[10px]" : "text-xs")} aria-label={`Pipeline: ${done} of 5 stages done`}>
      {PIPELINE_STAGES.map((s, i) => (
        <li key={s} className="flex items-center gap-1">
          <span
            className={cx(
              "rounded-full px-2 py-0.5 ring-1 ring-inset",
              i < done ? "bg-indigo-600 text-white ring-indigo-600" : i === done ? "bg-indigo-50 text-indigo-800 ring-indigo-300" : "bg-white/70 text-slate-500 ring-slate-200",
            )}
          >
            {i < done ? "✓ " : ""}
            {s}
          </span>
          {i < PIPELINE_STAGES.length - 1 && <span aria-hidden className="text-slate-300">→</span>}
        </li>
      ))}
    </ol>
  );
}

const artifactOf = (state: AppState, id: string) => state.agentos.artifacts.find((a) => a.id === id);

export function NoFaceNote() {
  return (
    <p className="rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-900 ring-1 ring-sky-200" data-testid="no-face-note">
      <strong>Fairness:</strong> {NO_FACE_STATEMENT}
    </p>
  );
}

export function HiringBoard() {
  const { state } = useCurrent();
  const job = JOBS[0]!;
  const { ranked } = rankCandidates(job.id);
  const [consent, setConsent] = useState<Record<string, boolean>>({});
  const runScenario = () => {
    runScenarioNow(6);
    toast({ tone: "success", title: "Scenario 6 ran", body: "Rhea Kapoor's report is waiting for your decision." });
  };
  return (
    <HiringGate>
      <PageHeader
        title="Hiring"
        subtitle={`${job.title} · 8 synthetic candidates`}
        help="Agents rank, schedule, interview and verify. They recommend; HR decides. Every step is on the event board."
        actions={
          <>
            <ExportMenu sources={["hiring"]} />
            <Button variant="secondary" onClick={runScenario} data-testid="run-scenario-6">
              ▶ Run Scenario 6
            </Button>
          </>
        }
      />
      <div className="mb-4 space-y-2">
        <NoFaceNote />
        <p className="text-xs text-slate-600">
          Fit score = {FIT_WEIGHTS.mustHave} × must-have skills + {FIT_WEIGHTS.niceToHave} × nice-to-have + {FIT_WEIGHTS.experience} × experience (capped). It uses
          skills the candidate <em>claims</em>; the interview checks them.
        </p>
      </div>
      <ul className="grid gap-3 md:grid-cols-2" data-testid="candidates">
        {ranked.map((c) => {
          const { stage, done } = candidateStage(state, c.candidateId);
          const booking = artifactOf(state, `INT-${c.candidateId}`)?.data as { booked?: { label: string }; status?: string } | undefined;
          const idc = artifactOf(state, `IDC-${c.candidateId}`);
          const inc = hiringIncident(c.candidateId);
          return (
            <li key={c.candidateId}>
              <Card className="h-full">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-slate-900">{c.name}</h3>
                    <p className="text-xs text-slate-500">{c.candidateId}</p>
                  </div>
                  <div className="text-right">
                    <span className="text-lg font-semibold tabular-nums text-slate-900">{c.score.toFixed(2)}</span>
                    <span className="ml-1 align-middle">
                      <Tip align="end">{c.explanation}</Tip>
                    </span>
                    <p className="text-[11px] text-slate-500">fit score</p>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {c.matched.map((s) => (
                    <Badge key={s} tone="green">
                      ✓ {s}
                    </Badge>
                  ))}
                  {c.missing.map((s) => (
                    <Badge key={s} tone="amber">
                      missing {s}
                    </Badge>
                  ))}
                </div>
                <div className="mt-3">
                  <StageStepper done={done} compact />
                  <p className="mt-1 text-xs text-slate-600">
                    {stage === "Scheduled" && booking?.booked ? `Interview booked: ${booking.booked.label}` : stage === "Not started" ? "Not contacted yet" : `Stage: ${stage}`}
                    {booking?.status === "no_show" && " · missed twice, HR to decide"}
                    {idc && ` · identity: ${String(idc.data.result).replace(/_/g, " ")}`}
                  </p>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {done === 0 && !booking && (
                    <Button size="sm" onClick={() => raiseAgentEvent("candidate.shortlisted", { candidateId: c.candidateId, jobId: job.id }, inc)} data-testid={`shortlist-${c.candidateId}`}>
                      Shortlist & book interview
                    </Button>
                  )}
                  {booking?.status === "scheduled" && done < 2 && (
                    <>
                      <ButtonLink size="sm" href={`/hiring/interview?c=${c.candidateId}`} data-testid={`interview-${c.candidateId}`}>
                        Start interview
                      </ButtonLink>
                      <Button size="sm" variant="secondary" onClick={() => raiseAgentEvent("interview.reschedule", { candidateId: c.candidateId, reason: "requested by HR" }, inc)}>
                        Reschedule
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => raiseAgentEvent("interview.no_show", { candidateId: c.candidateId }, inc)}>
                        Mark no-show
                      </Button>
                    </>
                  )}
                  {done >= 4 && (
                    <ButtonLink size="sm" href={`/hiring/report?c=${c.candidateId}`} data-testid={`report-${c.candidateId}`}>
                      Open report
                    </ButtonLink>
                  )}
                </div>
                {booking && !idc && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-900/5 pt-2 text-xs">
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={!!consent[c.candidateId]} onChange={(e) => setConsent({ ...consent, [c.candidateId]: e.target.checked })} />
                      Candidate consents to a “same person” check
                    </label>
                    <SimulatedTag />
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!consent[c.candidateId]}
                      onClick={() => raiseAgentEvent("identity.check", { candidateId: c.candidateId, consent: true, codesMatch: true }, inc)}
                    >
                      Run check
                    </Button>
                    <span className="text-slate-500">Optional. Never part of any score.</span>
                  </div>
                )}
              </Card>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-xs text-slate-500">
        All candidates, calendars and answers are synthetic. Emails are SIMULATED: written to the activity log, never sent.
      </p>
    </HiringGate>
  );
}
