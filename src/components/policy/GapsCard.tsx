"use client";
// Policy gaps: questions the bot couldn't answer, clustered (TF-IDF). HR edits the draft clause and approves it.
import { useState } from "react";
import { GAP_MIN_QUESTIONS } from "@/data/agentos/gaps";
import { approveClause, detectGaps, type Gap } from "@/lib/policy";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, raiseAgentEvent } from "@/lib/store/store";
import { toast } from "../Toaster";
import { Badge, Button, Card, Field, Tip, inputClass } from "../ui";

export function GapsCard() {
  const { state } = useCurrent();
  const gaps = detectGaps(state);
  const g = state.policyBook.gaps;
  const open = (g?.questions ?? []).filter((q) => !q.resolvedBy);
  return (
    <Card
      className="mt-4"
      title={
        <span id="gaps" className="flex items-center gap-1.5">
          Policy gaps
          <Tip>Questions the Help bot couldn&apos;t answer are kept as text only, masked, without who asked. Similar ones are grouped by TF-IDF similarity; {GAP_MIN_QUESTIONS} or more alike is a gap. Each gap gets a draft clause from a visible template: fill in the [brackets], then approve. That publishes a new policy version and the bot answers from it.</Tip>
        </span>
      }
      action={
        <Button size="sm" variant="secondary" onClick={() => raiseAgentEvent("policy.gap_review", {}, `INC-GAPS-${state.policyBook.versions.length}-${open.length}`)} data-testid="gap-review">
          Run gap review
        </Button>
      }
    >
      <p className="mb-3 text-sm text-slate-600" data-testid="gap-summary">
        {open.length} unanswered question{open.length === 1 ? "" : "s"} · {gaps.length} gap{gaps.length === 1 ? "" : "s"} · {(g?.clauses ?? []).length} clause{(g?.clauses ?? []).length === 1 ? "" : "s"} approved
        {!open.length && " (Office → Scenario 8 adds a week of them)"}
      </p>
      <div className="space-y-3" data-testid="gaps">
        {gaps.map((x) => (
          <GapItem key={x.id} gap={x} />
        ))}
      </div>
    </Card>
  );
}

function GapItem({ gap }: { gap: Gap }) {
  const { ctx, session } = useCurrent();
  const [title, setTitle] = useState(gap.draft.title);
  const [text, setText] = useState(gap.draft.text);
  const [keywords, setKeywords] = useState(gap.draft.keywords.join(", "));
  const blanks = (text.match(/\[[^\]]*\]/g) ?? []).length;
  const approve = () => {
    try {
      dispatch((s) => approveClause(s, gap.id, { title, text, keywords: keywords.split(",") }, ctx()));
      toast({ tone: "success", title: "Clause approved", body: "New policy version; the Help bot answers it now." });
    } catch (e) {
      toast({ tone: "error", title: "Not approved", body: (e as Error).message });
    }
  };
  const id = gap.draft.templateId ?? gap.id;
  return (
    <div className="rounded-xl bg-white/60 p-3 ring-1 ring-slate-900/5" data-testid={`gap-${id}`}>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <strong className="text-slate-900">{gap.draft.title}</strong>
        <Badge tone="amber">{gap.questions.length} similar questions</Badge>
        <span className="text-xs text-slate-500">
          top terms: {gap.topTerms.join(", ")} · cohesion {gap.cohesion}
        </span>
      </p>
      <ul className="mt-1 list-disc pl-5 text-xs text-slate-600">
        {gap.questions.map((q) => (
          <li key={q.id}>{q.text}</li>
        ))}
      </ul>
      <div className="mt-3 grid gap-2">
        <Field label="Clause title" htmlFor={`t-${id}`}>
          <input id={`t-${id}`} className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={`Clause text${blanks ? ` (${blanks} blank${blanks > 1 ? "s" : ""} to fill)` : ""}`} htmlFor={`x-${id}`}>
          <textarea id={`x-${id}`} rows={3} className={inputClass} value={text} onChange={(e) => setText(e.target.value)} data-testid={`gap-text-${id}`} />
        </Field>
        <Field label="Keywords the bot matches (comma-separated)" htmlFor={`k-${id}`}>
          <input id={`k-${id}`} className={inputClass} value={keywords} onChange={(e) => setKeywords(e.target.value)} />
        </Field>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={approve} disabled={session.role !== "hr" && session.role !== "admin"} data-testid={`gap-approve-${id}`}>
          Approve clause
        </Button>
        <span className="text-xs text-slate-500">Template text, no AI. Golden scenarios run before it is published.</span>
      </div>
    </div>
  );
}
