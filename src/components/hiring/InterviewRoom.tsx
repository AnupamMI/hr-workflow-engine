"use client";
// Text interview (the candidate's screen in this demo). 5 questions from claimed skills, adaptive follow-ups,
// scored afterwards on the visible rubric. Answers can be typed or spoken (browser speech; transcript only).
import { useSearchParams } from "next/navigation";
import { useAppRouter } from "@/components/AppLink";
import { VOICE_LABEL, type VoiceLang } from "@/lib/voice";
import { LangSelect, MicButton } from "../MicButton";
import { useState, type FormEvent } from "react";
import { SCRIPTED_ANSWERS, DEFAULT_ANSWER } from "@/data/agentos/hiring";
import { JOBS } from "@/data/agentos/recruiting";
import { candidateById, criterionFor, followUpFor, hiringIncident, planInterview, type TranscriptTurn } from "@/lib/agents/roster";
import { raiseAgentEvent } from "@/lib/store/store";
import { Button, Card, EmptyState, Field, PageHeader, SimulatedTag, cx, inputClass } from "../ui";
import { HiringGate, NoFaceNote } from "./HiringBoard";

export function InterviewRoom() {
  const id = useSearchParams().get("c") ?? "";
  const router = useAppRouter();
  const c = candidateById(id);
  const job = JOBS[0]!;
  const plan = c ? planInterview(job, c) : [];
  const [turns, setTurns] = useState<TranscriptTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [micLang, setMicLang] = useState<VoiceLang>("en-IN");
  const [pendingFollowUp, setPendingFollowUp] = useState<string | undefined>();
  if (!c) return <EmptyState>No candidate with id “{id}”.</EmptyState>;

  const i = turns.length - (pendingFollowUp ? 1 : 0);
  const q = plan[i];
  const finished = i >= plan.length && !pendingFollowUp;
  const sample = () => {
    const a = SCRIPTED_ANSWERS[c.id]?.[q?.skill ?? ""] ?? DEFAULT_ANSWER;
    setDraft(pendingFollowUp ? (a.followUp ?? DEFAULT_ANSWER.followUp) : a.answer);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !q) return;
    if (pendingFollowUp) {
      setTurns(turns.map((t, k) => (k === turns.length - 1 ? { ...t, followUpAnswer: text } : t)));
      setPendingFollowUp(undefined);
    } else {
      const f = followUpFor(q, text);
      setTurns([...turns, { questionId: q.id, answer: text, ...(f ? { followUp: f } : {}) }]);
      setPendingFollowUp(f);
    }
    setDraft("");
  };
  const finish = () => {
    raiseAgentEvent("interview.completed", { candidateId: c.id, jobId: job.id, transcript: turns }, hiringIncident(c.id));
    router.push(`/hiring/report?c=${c.id}`);
  };

  return (
    <HiringGate>
      <PageHeader title={`Interview: ${c.name}`} subtitle={job.title} help="Questions come from the skills the candidate claims. A thin answer gets one follow-up asking for a concrete example." />
      <div className="mb-4">
        <NoFaceNote />
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
        <Card title={finished ? "All questions answered" : `Question ${Math.min(i + 1, plan.length)} of ${plan.length}${pendingFollowUp ? " · follow-up" : ""}`}>
          <ol className="mb-4 space-y-3 text-sm" aria-live="polite" data-testid="transcript">
            {turns.map((t) => {
              const qq = plan.find((p) => p.id === t.questionId)!;
              return (
                <li key={t.questionId} className="space-y-1">
                  <p className="font-medium text-slate-900">🎙️ {qq.text}</p>
                  <p className="rounded-lg bg-slate-50 px-3 py-2 text-slate-700">{t.answer}</p>
                  {t.followUp && <p className="font-medium text-slate-900">🎙️ {t.followUp}</p>}
                  {t.followUpAnswer && <p className="rounded-lg bg-slate-50 px-3 py-2 text-slate-700">{t.followUpAnswer}</p>}
                </li>
              );
            })}
            {!finished && !pendingFollowUp && q && <li className="font-medium text-slate-900">🎙️ {q.text}</li>}
          </ol>
          {finished ? (
            <Button onClick={finish} data-testid="finish-interview">
              Finish and score
            </Button>
          ) : (
            <form onSubmit={submit} className="space-y-2">
              <Field label="Answer" htmlFor="answer">
                <textarea id="answer" rows={3} className={cx(inputClass, "w-full")} value={draft} onChange={(e) => setDraft(e.target.value)} data-testid="answer" />
                <div className="mt-2 flex flex-wrap items-start gap-2">
                  <MicButton lang={micLang} label="Answer by voice" onFinal={(t) => setDraft((d) => (d ? `${d} ${t}` : t))} />
                  <LangSelect value={micLang} onChange={setMicLang} />
                  <p className="w-full text-[10px] text-slate-500">{VOICE_LABEL} The transcript is scored like typed text; the voice itself is never scored.</p>
                </div>
              </Field>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" disabled={!draft.trim()} data-testid="send-answer">
                  Send answer
                </Button>
                <Button variant="ghost" size="sm" onClick={sample} data-testid="sample-answer">
                  Fill a sample answer
                </Button>
                <SimulatedTag>synthetic candidate</SimulatedTag>
              </div>
            </form>
          )}
        </Card>
        <Card title="How this answer is scored">
          {q ? (
            <>
              <p className="text-xs text-slate-600">{criterionFor(q).label}: one point per signal found (0–4).</p>
              <ul className="mt-2 space-y-1 text-xs text-slate-700">
                {criterionFor(q).signals.map((s) => (
                  <li key={s.id}>• {s.label}</li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-xs text-slate-600">Scores and quotes appear in the report.</p>
          )}
          <p className="mt-3 text-xs text-slate-500">
            {job.communicationRequired ? "Communication is also scored, because the job description lists it." : "Communication is not scored for this role."}
          </p>
        </Card>
      </div>
    </HiringGate>
  );
}
