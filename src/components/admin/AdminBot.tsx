"use client";
import { useState } from "react";
import { computeBotMetrics, formatDuration, removeSensitiveTopic, saveSensitiveTopic, updateFaq, type FaqEntry, type SensitiveTopic } from "@/lib/engine";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, setSession } from "@/lib/store/store";
import { confirmAction } from "../ConfirmDialog";
import { faqFormSchema, topicFormSchema, validate, type FieldErrors } from "@/lib/validation";
import { toast } from "../Toaster";
import { Badge, Button, Card, EmptyState, Field, PageHeader, SimulatedTag, cx, fieldA11y, inputClass, invalidClass } from "../ui";

export function AdminBot() {
  const { state, session } = useCurrent();
  if (session.role !== "admin") {
    return (
      <>
        <PageHeader title="Help bot settings" />
        <EmptyState>
          This page is for Admin.{" "}
          <button type="button" className="text-indigo-700 underline" onClick={() => setSession({ role: "admin" })}>
            Switch to Admin
          </button>
        </EmptyState>
      </>
    );
  }
  const m = computeBotMetrics(state);
  const pct = Math.round(m.containmentRate * 100);
  const escalated = m.conversations - m.contained;
  return (
    <>
      <PageHeader
        title="Help bot"
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            Answers from the policy text below. Sensitive topics always go to a person. <SimulatedTag>AI assist — demo</SimulatedTag>
          </span>
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label="Containment rate" value={m.conversations ? `${pct}%` : "—"} detail={`${m.contained} of ${m.conversations} chats solved by the bot`} />
        <Tile label="Handed to a person" value={String(escalated)} detail={`of ${m.conversations} chats`} />
        <Tile label="Avg first human reply" value={formatDuration(m.avgFirstResponseMs)} detail={`over ${state.conversations.filter((c) => c.firstHumanReplyAt).length} hand-overs`} />
        <Tile label="Questions asked" value={String(m.topQuestions.reduce((a, q) => a + q.count, 0))} detail="recognised, all chats" />
      </div>

      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <Card title="Why chats were handed over">
          <CountList rows={m.escalationsByReason.map((r) => ({ key: r.reason, label: r.label, count: r.count }))} empty="No hand-overs yet." />
        </Card>
        <Card title="Top questions">
          <CountList rows={m.topQuestions.map((q) => ({ key: q.intent, label: q.label, count: q.count }))} empty="No questions yet. Open the Help button as an employee." />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={`Policy answers (FAQ) · ${state.bot.faqs.length}`}>
          <p className="mb-3 text-sm text-slate-600">
            The bot only answers from these. Use <code className="rounded bg-slate-100 px-1">{"{minNoticeDays}"}</code>-style placeholders to always quote the live rule values.
          </p>
          <ul className="space-y-2">
            {state.bot.faqs.map((f) => (
              <FaqEditor key={f.id} faq={f} />
            ))}
          </ul>
        </Card>
        <Card title={`Sensitive topics · ${state.bot.sensitiveTopics.length}`}>
          <p className="mb-3 text-sm text-slate-600">The bot never answers these. It hands over at once. Confidential topics go only to HR, never the manager.</p>
          <ul className="space-y-2">
            {state.bot.sensitiveTopics.map((t) => (
              <TopicEditor key={t.id} topic={t} />
            ))}
            <TopicEditor key="new" topic={{ id: "", label: "", keywords: [], confidential: false }} />
          </ul>
        </Card>
      </div>
    </>
  );
}

function Tile({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
      <p className="mt-1 text-xs tabular-nums text-slate-500">{detail}</p>
    </div>
  );
}

function CountList({ rows, empty }: { rows: Array<{ key: string; label: string; count: number }>; empty: string }) {
  if (!rows.length) return <EmptyState>{empty}</EmptyState>;
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((r) => (
        <li key={r.key} className="flex justify-between gap-3 py-2 text-sm">
          <span className="text-slate-800">{r.label}</span>
          <span className="font-semibold tabular-nums text-slate-900">{r.count}</span>
        </li>
      ))}
    </ul>
  );
}

function FaqEditor({ faq }: { faq: FaqEntry }) {
  const { ctx } = useCurrent();
  const [open, setOpen] = useState(false);
  const [answer, setAnswer] = useState(faq.answer);
  const [keywords, setKeywords] = useState(faq.keywords.join(", "));
  const [errors, setErrors] = useState<FieldErrors>({});
  const save = () => {
    const v = validate(faqFormSchema, { answer, keywords });
    if (!v.ok) return setErrors(v.errors);
    try {
      dispatch((s) => updateFaq(s, faq.id, v.data, ctx()));
      setErrors({});
      setOpen(false);
      toast({ tone: "success", title: "Answer saved", body: faq.section });
    } catch (err) {
      setErrors({ form: (err as Error).message });
    }
  };
  return (
    <li className="rounded-lg border border-slate-200">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm hover:bg-slate-50">
        <span>
          <span className="font-medium text-slate-900">{faq.title}</span>
          <span className="block text-xs text-slate-500">{faq.section}</span>
        </span>
        <span aria-hidden className="text-slate-400">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-slate-100 p-3">
          <Field label="Answer" htmlFor={`faq-${faq.id}-a`} error={errors.answer}>
            <textarea
              id={`faq-${faq.id}-a`}
              rows={4}
              className={cx(inputClass, errors.answer && invalidClass)}
              {...fieldA11y(`faq-${faq.id}-a`, errors.answer)}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
            />
          </Field>
          <Field label="Keywords (comma separated)" htmlFor={`faq-${faq.id}-k`} error={errors.keywords}>
            <input
              id={`faq-${faq.id}-k`}
              className={cx(inputClass, errors.keywords && invalidClass)}
              {...fieldA11y(`faq-${faq.id}-k`, errors.keywords)}
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
            />
          </Field>
          {errors.form && <p role="alert" className="text-sm text-rose-700">{errors.form}</p>}
          <Button onClick={save}>Save answer</Button>
        </div>
      )}
    </li>
  );
}

function TopicEditor({ topic }: { topic: SensitiveTopic }) {
  const { ctx } = useCurrent();
  const isNew = !topic.id;
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState(topic.label);
  const [keywords, setKeywords] = useState(topic.keywords.join(", "));
  const [confidential, setConfidential] = useState(topic.confidential);
  const [errors, setErrors] = useState<FieldErrors>({});
  const save = () => {
    const v = validate(topicFormSchema, { label, keywords, confidential });
    if (!v.ok) return setErrors(v.errors);
    try {
      dispatch((s) => saveSensitiveTopic(s, { id: topic.id, ...v.data }, ctx()));
      setErrors({});
      setOpen(false);
      if (isNew) {
        setLabel("");
        setKeywords("");
        setConfidential(false);
      }
      toast({ tone: "success", title: isNew ? "Topic added" : "Topic saved", body: label });
    } catch (err) {
      setErrors({ form: (err as Error).message });
    }
  };
  const remove = async () => {
    const ok = await confirmAction({
      title: `Remove “${topic.label}”?`,
      body: "The bot will stop handing these chats straight to a person.",
      confirmLabel: "Remove topic",
      danger: true,
    });
    if (!ok) return;
    dispatch((s) => removeSensitiveTopic(s, topic.id, ctx()));
    toast({ tone: "info", title: "Topic removed", body: topic.label });
  };
  const id = topic.id || "new";
  return (
    <li className={isNew ? "rounded-lg border border-dashed border-slate-300" : "rounded-lg border border-slate-200"}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm hover:bg-slate-50">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-slate-900">{isNew ? "+ Add a topic" : topic.label}</span>
          {topic.confidential && <Badge tone="violet">🔒 Confidential</Badge>}
          {!isNew && <span className="text-xs text-slate-500">{topic.keywords.length} keywords</span>}
        </span>
        <span aria-hidden className="text-slate-400">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-slate-100 p-3">
          <Field label="Topic name" htmlFor={`topic-${id}-l`} error={errors.label}>
            <input
              id={`topic-${id}-l`}
              className={cx(inputClass, errors.label && invalidClass)}
              {...fieldA11y(`topic-${id}-l`, errors.label)}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </Field>
          <Field label="Keywords (comma separated)" htmlFor={`topic-${id}-k`} hint="A word start is enough: “resign” also matches “resigning”." error={errors.keywords}>
            <textarea
              id={`topic-${id}-k`}
              rows={3}
              className={cx(inputClass, errors.keywords && invalidClass)}
              {...fieldA11y(`topic-${id}-k`, errors.keywords, true)}
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm text-slate-800">
            <input type="checkbox" className="size-4" checked={confidential} onChange={(e) => setConfidential(e.target.checked)} />
            Confidential (HR only, bot only acknowledges)
          </label>
          {errors.form && <p role="alert" className="text-sm text-rose-700">{errors.form}</p>}
          <div className="flex gap-2">
            <Button onClick={save}>{isNew ? "Add topic" : "Save topic"}</Button>
            {!isNew && (
              <Button variant="danger" onClick={remove}>
                Remove
              </Button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
