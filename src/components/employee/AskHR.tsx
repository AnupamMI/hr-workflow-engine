"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { classifyQuery, dateOf, submitQuery } from "@/lib/engine";
import { DOCUMENT_LABELS, LEAVE_TYPE_LABELS, TYPE_LABELS, dateRange } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, getState, nowISO } from "@/lib/store/store";
import { useSubmit } from "@/lib/useSubmit";
import { askFormSchema, validate } from "@/lib/validation";
import { announceOutcome } from "../outcome";
import { toast } from "../Toaster";
import { Badge, Button, Card, FieldError, PageHeader, SimulatedTag, cx, fieldA11y, inputClass, invalidClass } from "../ui";

const EXAMPLES = [
  "I need leave from 22 to 24 Dec for a family function",
  "Not feeling well today, taking sick leave",
  "Can I get my salary certificate for a visa application?",
  "I want to resign, what is my notice period?",
  "Who do I talk to about my payslip?",
];

export function AskHR() {
  const { state, me, ctx } = useCurrent();
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | undefined>();
  const { busy, run } = useSubmit();
  const threshold = state.config.ai.confidenceThreshold;
  const c = text.trim() ? classifyQuery(text, dateOf(nowISO()), state.holidays) : null;

  const autoRoute =
    c &&
    c.confidence >= threshold &&
    ((c.workflow === "leave" && c.startDate) || (c.workflow === "document" && c.documentType));

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const v = validate(askFormSchema, { text });
    if (!v.ok) {
      setError(v.errors.text);
      document.getElementById("q")?.focus();
      return;
    }
    setError(undefined);
    void run(
      () => {
        try {
          const res = dispatch((s) => submitQuery(s, { employeeId: me.id, text: v.data.text }, ctx()));
          const target = res.routedRequestId ?? res.requestId;
          announceOutcome(getState(), target);
          router.push(`/requests?id=${target}`);
        } catch (err) {
          toast({ tone: "error", title: "Could not send", body: (err as Error).message });
          throw err;
        }
      },
      { keepBusy: true },
    ).catch(() => undefined);
  };

  return (
    <>
      <PageHeader title="Ask HR" subtitle="Write in your own words. AI assist works out what you need and starts the right workflow." />
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <form onSubmit={onSubmit} noValidate className="space-y-3" aria-busy={busy}>
            <label htmlFor="q" className="block text-sm font-medium text-slate-800">Your message</label>
            <textarea
              id="q"
              rows={4}
              className={cx(inputClass, error && invalidClass)}
              {...fieldA11y("q", error)}
              value={text}
              onChange={(e) => {
                setError(undefined);
                setText(e.target.value);
              }}
              placeholder="e.g. I need leave from 22 to 24 Dec"
            />
            {error && <FieldError id="q-error">{error}</FieldError>}
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLES.map((ex) => (
                <button key={ex} type="button" onClick={() => { setError(undefined); setText(ex); }} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-200">
                  {ex}
                </button>
              ))}
            </div>
            <Button type="submit" disabled={busy}>{busy ? "Sending…" : "Send"}</Button>
          </form>
        </Card>

        <Card title={<span className="flex items-center gap-2">AI assist <SimulatedTag>AI assist — demo</SimulatedTag></span>} className="lg:col-span-2">
          {!c ? (
            <p className="text-sm text-slate-500">Start typing to see how the message is understood. This demo uses keyword rules, not a real AI model.</p>
          ) : (
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-slate-600">Looks like:</span>
                <Badge tone={c.workflow === "unknown" ? "neutral" : "blue"}>{c.workflow === "unknown" ? "Not sure" : TYPE_LABELS[c.workflow]}</Badge>
              </div>
              <div>
                <div className="mb-1 flex justify-between text-xs text-slate-600">
                  <span>Confidence</span>
                  <span className="tabular-nums">{Math.round(c.confidence * 100)}% (needs {Math.round(threshold * 100)}%)</span>
                </div>
                <div className="relative h-2 rounded-full bg-slate-100">
                  <div className={cx("h-2 rounded-full", c.confidence >= threshold ? "bg-emerald-500" : "bg-amber-500")} style={{ width: `${Math.round(c.confidence * 100)}%` }} />
                  <div className="absolute -top-0.5 h-3 w-0.5 bg-slate-500" style={{ left: `${threshold * 100}%` }} aria-hidden />
                </div>
              </div>
              {c.workflow === "leave" && (
                <p className="text-slate-700">
                  {LEAVE_TYPE_LABELS[c.leaveType ?? "annual"]} leave · {c.startDate ? dateRange(c.startDate, c.endDate ?? c.startDate) : <span className="text-amber-700">no dates found</span>}
                </p>
              )}
              {c.workflow === "document" && (
                <p className="text-slate-700">{c.documentType ? DOCUMENT_LABELS[c.documentType] : <span className="text-amber-700">which document is unclear</span>}</p>
              )}
              <p className="text-xs text-slate-500">{c.explanation}</p>
              <p className={cx("rounded-lg border px-3 py-2 font-medium", autoRoute ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-900")}>
                {autoRoute
                  ? `Will start a ${TYPE_LABELS[c.workflow as "leave" | "document"].toLowerCase()} request automatically, then check it against the rules.`
                  : "Will go to HR — a person will read it and reply."}
              </p>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
