"use client";
// Performance. Manager: start the review cycle for the team, edit each evidence-linked draft, approve it (only the
// employee's own manager can). HR: cycle status for everyone. Drafts never carry a rating.
import { useState } from "react";
import { MIN_REVIEW_EVIDENCE } from "@/data/agentos/performance";
import { dateOf } from "@/lib/engine";
import { dateTime, shortDate } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { raiseAgentEvent } from "@/lib/store/store";
import { cycleName, reviewDrafts, type ReviewDraft } from "@/lib/talent/views";
import { Icon } from "../icons";
import { SwitchPortal } from "../portal/SwitchPortal";
import { toast } from "../Toaster";
import { Badge, Button, Card, EmptyState, PageHeader, cx, inputClass } from "../ui";

const STATUS: Record<string, { label: string; tone: "neutral" | "green" | "amber" | "red" | "blue" }> = {
  draft: { label: "Draft to edit", tone: "blue" },
  ready: { label: "Draft to edit", tone: "blue" },
  human_review: { label: "Draft to edit", tone: "blue" },
  approved: { label: "Signed off", tone: "green" },
  needs_info: { label: "More evidence needed", tone: "amber" },
  rejected: { label: "Rejected", tone: "red" },
};

export function PerformancePage() {
  const { session } = useCurrent();
  if (session.role === "manager") return <ManagerReviews />;
  if (session.role === "hr") return <CycleStatus />;
  return (
    <EmptyState>
      Reviews are written by managers; HR follows the cycle. <SwitchPortal portal="manager" to="/performance" />
    </EmptyState>
  );
}

// ------------------------------------------------------------------ Manager

function ManagerReviews() {
  const { state, actor, ctx } = useCurrent();
  const today = dateOf(ctx().now);
  const cycle = cycleName(today);
  const team = state.employees.filter((e) => e.managerId === actor.id && e.status !== "left");
  const drafts = reviewDrafts(state, actor.id);
  const inCycle = drafts.filter((d) => d.cycle === cycle);
  const start = () => {
    const missing = team.filter((e) => !inCycle.some((d) => d.employeeId === e.id));
    for (const e of missing) raiseAgentEvent("review.cycle", { employeeId: e.id, cycle }, `INC-REV-${cycle}-${actor.id}`);
    toast({ tone: "success", title: `Review cycle ${cycle} started`, body: `${missing.length} draft(s) prepared from goals, delivery records and peer kudos.` });
  };
  return (
    <>
      <PageHeader
        title="Performance"
        subtitle={`Cycle ${cycle} · ${inCycle.filter((d) => d.status === "approved").length} of ${team.length} signed off`}
        help="Each draft is built only from recorded evidence (goals, deliveries, peer kudos, courses); every sentence links to its source. No rating is proposed. You edit, then approve; only you can sign off your team's reviews."
      />
      <Card title="Review cycle" className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-600">
            {inCycle.length ? `${inCycle.length} draft(s) for ${cycle}.` : `No drafts for ${cycle} yet.`} Your team: {team.map((e) => e.name).join(", ") || "nobody"}.
          </p>
          <Button onClick={start} disabled={!team.length || inCycle.length >= team.length} data-testid="start-review-cycle">
            <Icon name="chart" /> {inCycle.length ? "Start again for missing drafts" : "Start review cycle"}
          </Button>
        </div>
      </Card>
      {drafts.length === 0 ? (
        <EmptyState>No drafts yet. Start the review cycle to prepare one per person.</EmptyState>
      ) : (
        <div className="space-y-4" data-testid="review-drafts">
          {drafts.map((d) => (
            <DraftEditor key={d.id} d={d} />
          ))}
        </div>
      )}
    </>
  );
}

function DraftEditor({ d }: { d: ReviewDraft }) {
  const [text, setText] = useState(() => d.sentences.map((s) => s.text));
  const [comment, setComment] = useState("");
  const editable = d.status !== "approved";
  const ev = (id: string) => d.evidence.find((x) => x.id === id);
  const sign = (decision: "approve" | "request_changes") => {
    raiseAgentEvent("pipeline.signoff", { artifactId: d.id, decision, role: "manager", comment: comment.trim(), sentences: d.sentences.map((s, i) => ({ ...s, text: text[i]?.trim() || s.text })) }, d.incidentId);
    toast({ tone: "success", title: decision === "approve" ? `Review signed off: ${d.name}` : `Asked for more evidence: ${d.name}` });
  };
  const st = STATUS[d.status] ?? STATUS.draft!;
  return (
    <Card title={<span className="flex flex-wrap items-center gap-2">{d.name}<Badge tone={st.tone}>{st.label}</Badge>{d.cycle && <span className="text-xs font-normal text-slate-500">{d.cycle}</span>}</span>}>
      {d.insufficient && (
        <p className="mb-3 flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200" data-testid="thin-evidence">
          <Icon name="alert" className="mt-0.5 h-4 w-4" /> Not enough evidence: {d.evidence.length} item(s) on record, {MIN_REVIEW_EVIDENCE} needed. Add goals, deliveries or peer kudos before signing off.
        </p>
      )}
      {d.sentences.length === 0 && <p className="text-sm text-slate-500">No evidence on record yet, so there is nothing to draft from.</p>}
      <ol className="space-y-3" data-testid="draft-sentences">
        {d.sentences.map((s, i) => (
          <li key={i}>
            {editable ? (
              <textarea aria-label={`Sentence ${i + 1}`} rows={2} className={inputClass} value={text[i] ?? ""} onChange={(e) => setText((t) => t.map((x, j) => (j === i ? e.target.value : x)))} />
            ) : (
              <p className="text-sm text-slate-800">{s.text}</p>
            )}
            <p className="mt-1 flex flex-wrap gap-1">
              {s.evidence.map((id) => {
                const x = ev(id);
                return (
                  <span key={id} className="rounded-full bg-slate-900/5 px-2 py-0.5 text-[11px] text-slate-600" title={x?.text}>
                    {x ? `${x.source} · ${shortDate(x.date)}` : id.replace(/^course:/, "Course ")}
                  </span>
                );
              })}
            </p>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-slate-500">No rating is proposed. Ratings, if any, are yours to give in the review conversation.</p>
      {editable ? (
        <div className="mt-3 space-y-2">
          <input aria-label="Comment (optional)" placeholder="Comment (optional)" className={inputClass} value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => sign("approve")} disabled={d.insufficient} title={d.insufficient ? "Needs more evidence first" : undefined} data-testid="approve-review">
              Approve and sign off
            </Button>
            <Button size="sm" variant="secondary" onClick={() => sign("request_changes")}>
              Need more evidence
            </Button>
          </div>
        </div>
      ) : (
        d.signOffs.at(-1) && <p className="mt-3 text-sm text-emerald-700">Signed off by {d.signOffs.at(-1)!.by}, {dateTime(d.signOffs.at(-1)!.at)}.</p>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ HR

function CycleStatus() {
  const { state } = useCurrent();
  const drafts = reviewDrafts(state);
  const name = (id: string | null) => (id ? (state.employees.find((e) => e.id === id)?.name ?? id) : "—");
  const signed = drafts.filter((d) => d.status === "approved").length;
  return (
    <>
      <PageHeader title="Performance" subtitle={drafts.length ? `${signed} of ${drafts.length} reviews signed off` : "Review cycle status for every team."} help="Managers start the cycle and sign off their own team's reviews. HR sees the status, not the right to sign." />
      {drafts.length === 0 ? (
        <EmptyState>No review cycle has started yet. Managers start it from their Performance page.</EmptyState>
      ) : (
        <Card title="Review cycle status">
          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[36rem] text-left text-sm" data-testid="cycle-status">
              <thead className="text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2 font-medium sm:pl-0">Employee</th>
                  <th className="px-2 py-2 font-medium">Manager</th>
                  <th className="px-2 py-2 font-medium">Cycle</th>
                  <th className="px-2 py-2 text-right font-medium">Evidence</th>
                  <th className="px-4 py-2 font-medium sm:pr-0">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/5">
                {drafts.map((d) => {
                  const st = STATUS[d.status] ?? STATUS.draft!;
                  return (
                    <tr key={d.id}>
                      <td className="px-4 py-2 font-medium text-slate-900 sm:pl-0">{d.name}</td>
                      <td className="px-2 py-2 text-slate-700">{name(d.managerId)}</td>
                      <td className="px-2 py-2 text-slate-500">{d.cycle ?? "—"}</td>
                      <td className={cx("px-2 py-2 text-right tabular-nums", d.insufficient && "font-medium text-amber-700")}>{d.evidence.length}{d.insufficient && " (thin)"}</td>
                      <td className="px-4 py-2 sm:pr-0">
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
