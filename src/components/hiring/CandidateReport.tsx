"use client";
// Candidate report: strengths, gaps, quoted evidence, flags, scores and the Chief's RECOMMENDATION.
// HR decides (Shortlist / Reject / Need more info); the candidate can ask for a human review. All logged.
import Link from "@/components/AppLink";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { SIGN_OFF_LABELS, type CriterionScore, type SignOffDecision, type VerifyFlag } from "@/lib/agents/pipeline";
import { candidateById, candidateStage, hiringIncident, type IdentityResult, type candidateReport } from "@/lib/agents/roster";
import { dateTime } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { raiseAgentEvent } from "@/lib/store/store";
import { toast } from "../Toaster";
import { Badge, Button, Card, EmptyState, Field, PageHeader, SimulatedTag, cx, inputClass } from "../ui";
import { HiringGate, NoFaceNote, StageStepper } from "./HiringBoard";

type Report = NonNullable<ReturnType<typeof candidateReport>> & { humanReviewRequested?: { at: string; reason: string } };

const STATUS_BADGE: Record<string, { tone: "amber" | "green" | "red" | "blue"; label: string }> = {
  human_review: { tone: "amber", label: "Waiting for HR" },
  approved: { tone: "green", label: "Shortlisted" },
  rejected: { tone: "red", label: "Rejected" },
  needs_info: { tone: "blue", label: "Needs more info" },
};

function ScoreRow({ s }: { s: CriterionScore }) {
  return (
    <li className="py-2">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium text-slate-900">{s.label}</span>
        <span className="tabular-nums text-slate-700">{s.score}/4</span>
      </div>
      <div className="mt-1 flex gap-0.5" aria-hidden>
        {[0, 1, 2, 3].map((k) => (
          <span key={k} className={cx("h-1.5 flex-1 rounded-full", k < s.score ? "bg-indigo-600" : "bg-slate-200")} />
        ))}
      </div>
      <p className="mt-1 text-xs text-slate-600">{s.level}</p>
      {s.hits.length > 0 && (
        <ul className="mt-1 space-y-1">
          {s.hits.map((h) => (
            <li key={h.signal} className="text-xs text-slate-700">
              <span className="text-slate-500">{h.signal}:</span> <q className="italic">{h.quote}</q>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function CandidateReport() {
  const id = useSearchParams().get("c") ?? "";
  const { state } = useCurrent();
  const [comment, setComment] = useState("");
  const [reason, setReason] = useState("");
  const c = candidateById(id);
  const art = state.agentos.artifacts.find((a) => a.id === `RPT-${id}`);
  const idc = state.agentos.artifacts.find((a) => a.id === `IDC-${id}`)?.data as IdentityResult | undefined;
  if (!c) return <EmptyState>No candidate with id “{id}”.</EmptyState>;
  if (!art)
    return (
      <HiringGate>
        <EmptyState>
          No report yet for {c.name}. Finish the interview first. <Link className="text-indigo-700 underline" href="/hiring">Back to Hiring</Link>
        </EmptyState>
      </HiringGate>
    );
  const r = art.data as unknown as Report;
  const badge = STATUS_BADGE[art.status ?? "human_review"] ?? STATUS_BADGE.human_review!;
  const decide = (decision: SignOffDecision) => {
    raiseAgentEvent("pipeline.signoff", { artifactId: art.id, decision, role: "hr", comment: comment.trim() }, hiringIncident(id));
    setComment("");
    toast({ tone: "success", title: `${SIGN_OFF_LABELS[decision]}: ${c.name}`, body: "Recorded on the event board and in the activity log." });
  };
  const requestReview = () => {
    raiseAgentEvent("candidate.review_requested", { candidateId: id, reason: reason.trim() }, hiringIncident(id));
    setReason("");
    toast({ tone: "info", title: "Human review requested", body: "A task was created for the HR partner." });
  };
  return (
    <HiringGate>
      <PageHeader
        title={`Candidate report: ${r.name}`}
        subtitle={`${r.jobTitle}${r.attempt > 1 ? ` · interview ${r.attempt}` : ""}`}
        help="Written by the Chief agent from the Interviewer's scores and the Verifier's flags. It is a recommendation, not a decision."
      />
      <div className="mb-4 space-y-2">
        <StageStepper done={candidateStage(state, id).done} />
        <NoFaceNote />
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-500">Recommendation (not a decision)</p>
                <p className="text-xl font-semibold text-slate-900" data-testid="recommendation">
                  {r.recommendation}
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  Confidence {Math.round(r.confidence * 100)}% · overall {r.overall.toFixed(2)}
                </p>
              </div>
              <Badge tone={badge.tone}>{badge.label}</Badge>
            </div>
            <p className="mt-2 font-mono text-xs text-slate-600">{r.formula}</p>
            <p className="mt-1 text-xs text-slate-500">{r.communicationNote}</p>
          </Card>
          <div className="grid gap-4 md:grid-cols-2">
            <Card title="Strengths">
              {r.strengths.length ? (
                <ul className="space-y-1 text-sm text-slate-700">
                  {r.strengths.map((s) => (
                    <li key={s}>✓ {s}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">None scored 3 or more.</p>
              )}
            </Card>
            <Card title="Gaps">
              {r.gaps.length ? (
                <ul className="space-y-1 text-sm text-slate-700">
                  {r.gaps.map((s) => (
                    <li key={s}>• {s}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">No criterion scored 1 or less.</p>
              )}
            </Card>
          </div>
          <Card title="Verifier flags (claimed vs shown)">
            {r.flags.length ? (
              <ul className="space-y-1 text-sm" data-testid="flags">
                {r.flags.map((f: VerifyFlag) => (
                  <li key={f.id} className="text-amber-900">
                    ⚠ {f.text}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">Every claimed skill was backed by the interview.</p>
            )}
          </Card>
          <Card title="Scores with quoted evidence (rubric 0–4)">
            <ul className="divide-y divide-slate-900/5">
              {r.scores.map((s) => (
                <ScoreRow key={s.criterionId} s={s} />
              ))}
            </ul>
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="HR decision">
            <Field label="Comment (optional)" htmlFor="comment">
              <textarea id="comment" rows={2} className={cx(inputClass, "w-full")} value={comment} onChange={(e) => setComment(e.target.value)} />
            </Field>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => decide("shortlist")} data-testid="decide-shortlist">
                Shortlist
              </Button>
              <Button size="sm" variant="danger" onClick={() => decide("reject")} data-testid="decide-reject">
                Reject
              </Button>
              <Button size="sm" variant="secondary" onClick={() => decide("need_more_info")} data-testid="decide-more">
                Need more info
              </Button>
            </div>
            {r.signOffs?.length ? (
              <ul className="mt-3 space-y-1 border-t border-slate-900/5 pt-2 text-xs text-slate-600" data-testid="signoffs">
                {r.signOffs.map((s, k) => (
                  <li key={k}>
                    <strong>{s.label}</strong> by {s.by} ({s.role}) · {dateTime(s.at)}
                    {s.comment && <> — “{s.comment}”</>}
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
          <Card title="Identity check" action={<SimulatedTag />}>
            {idc ? (
              <>
                <p className="text-sm font-medium text-slate-900">{idc.result.replace(/_/g, " ")}</p>
                <p className="mt-1 text-xs text-slate-600">{idc.method}</p>
              </>
            ) : (
              <p className="text-sm text-slate-500">Not run. It is optional and needs the candidate&apos;s consent.</p>
            )}
            <p className="mt-2 text-xs text-slate-500">Not used in any score.</p>
          </Card>
          <Card title="Candidate's view (demo)">
            {r.humanReviewRequested ? (
              <p className="text-sm text-slate-700" data-testid="review-requested">
                Human review requested {dateTime(r.humanReviewRequested.at)}: “{r.humanReviewRequested.reason}”
              </p>
            ) : (
              <>
                <p className="text-xs text-slate-600">The candidate sees their scores and quotes and can ask a person to review them.</p>
                <Field label="Reason" htmlFor="reason">
                  <input id="reason" className={cx(inputClass, "w-full")} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. My answer was cut off" />
                </Field>
                <Button size="sm" variant="secondary" className="mt-2" onClick={requestReview} data-testid="request-review">
                  Request a human review
                </Button>
              </>
            )}
          </Card>
        </div>
      </div>
    </HiringGate>
  );
}
