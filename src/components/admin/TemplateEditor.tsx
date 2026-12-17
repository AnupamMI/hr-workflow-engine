"use client";
// Admin → Templates: edit letter text with a live preview filled from a sample (synthetic) employee.
import { useRef, useState } from "react";
import { DOCUMENT_TYPES, PLACEHOLDERS, previewLetter, resetTemplate, templateFor, updateTemplate, type AppState, type DocumentType } from "@/lib/engine";
import { DOCUMENT_LABELS, dateTime } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, nowISO, setSession } from "@/lib/store/store";
import { confirmAction } from "../ConfirmDialog";
import { LetterPreview } from "../documents/Letter";
import { toast } from "../Toaster";
import { Button, Card, EmptyState, Field, PageHeader, SimulatedTag, cx, inputClass } from "../ui";

export function TemplateEditor() {
  const { state, session } = useCurrent();
  const [type, setType] = useState<DocumentType>("salary_certificate");
  if (session.role !== "admin") {
    return (
      <EmptyState>
        Templates are for Admin.{" "}
        <button type="button" className="text-indigo-700 underline" onClick={() => setSession({ role: "admin" })}>
          Switch to Admin
        </button>
      </EmptyState>
    );
  }
  const saved = templateFor(state, type);
  return (
    <>
      <PageHeader title="Templates" subtitle="Letter text for one-click documents." help="Use {{placeholders}}; they are filled from the employee's record when a letter is issued. Letters already issued keep their text." />
      <div role="tablist" aria-label="Templates" className="mb-4 flex flex-wrap gap-1.5">
        {DOCUMENT_TYPES.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={t === type}
            onClick={() => setType(t)}
            className={cx(
              "rounded-full px-3 py-1.5 text-sm transition-colors",
              t === type ? "bg-indigo-600 font-medium text-white shadow" : "bg-white/70 text-slate-700 ring-1 ring-slate-900/10 hover:bg-white",
            )}
          >
            {DOCUMENT_LABELS[t]}
          </button>
        ))}
      </div>
      {/* key: a fresh draft for each template, and after Save / Reset */}
      <Editor key={`${type}-${saved.updatedAt ?? "default"}-${saved.body.length}`} state={state} type={type} />
    </>
  );
}

function Editor({ state, type }: { state: AppState; type: DocumentType }) {
  const { ctx } = useCurrent();
  const saved = templateFor(state, type);
  const [title, setTitle] = useState(saved.title);
  const [body, setBody] = useState(saved.body);
  const [sample, setSample] = useState("e04");
  const area = useRef<HTMLTextAreaElement>(null);
  const dirty = title !== saved.title || body !== saved.body;
  const { parts, unknown } = previewLetter(state, type, sample, nowISO(), { title: title || "(no title)", body });
  const people = state.employees.filter((e) => e.status !== "left" || type === "experience_letter" || type === "relieving_letter");

  const insert = (key: string) => {
    const el = area.current;
    const token = `{{${key}}}`;
    if (!el) return setBody((b) => b + token);
    const { selectionStart: a, selectionEnd: b } = el;
    const next = body.slice(0, a) + token + body.slice(b);
    setBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + token.length, a + token.length);
    });
  };

  const save = () => {
    try {
      dispatch((s) => updateTemplate(s, { documentType: type, title, body }, ctx()));
      toast({ tone: "success", title: "Template saved", body: "New letters use it from now on." });
    } catch (e) {
      toast({ tone: "error", title: "Not saved", body: (e as Error).message });
    }
  };

  const reset = async () => {
    const ok = await confirmAction({ title: `Reset “${DOCUMENT_LABELS[type]}” to the default text?`, body: "Your edits to this template are lost. Letters already issued don't change.", confirmLabel: "Reset template", danger: true });
    if (!ok) return;
    dispatch((s) => resetTemplate(s, type, ctx()));
    toast({ tone: "success", title: "Template reset" });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card
        title="Edit"
        action={saved.updatedAt ? <span className="text-xs text-slate-500">Saved {dateTime(saved.updatedAt)} by {saved.updatedBy}</span> : <span className="text-xs text-slate-500">Default text</span>}
      >
        <div className="space-y-3">
          <Field label="Title" htmlFor="tpl-title">
            <input id="tpl-title" className={inputClass} value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <div>
            <p className="mb-1.5 text-sm font-medium text-slate-800">Insert a placeholder</p>
            <div className="flex flex-wrap gap-1.5">
              {PLACEHOLDERS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  title={p.label}
                  onClick={() => insert(p.key)}
                  className="btn-press rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-xs text-indigo-800 ring-1 ring-indigo-200 hover:bg-indigo-100"
                >
                  {`{{${p.key}}}`}
                </button>
              ))}
            </div>
          </div>
          <Field label="Letter text" htmlFor="tpl-body" error={unknown.length ? `Unknown placeholder${unknown.length > 1 ? "s" : ""}: ${unknown.map((u) => `{{${u}}}`).join(", ")}. It will print as typed.` : undefined}>
            <textarea
              id="tpl-body"
              ref={area}
              data-testid="template-body"
              className={cx(inputClass, "min-h-72 font-mono text-[13px] leading-relaxed")}
              value={body}
              maxLength={4000}
              onChange={(e) => setBody(e.target.value)}
            />
          </Field>
          <p className="text-xs text-slate-500">Leave a blank line between paragraphs. {body.length} / 4,000 characters.</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={save} disabled={!dirty} data-testid="template-save">
              Save template
            </Button>
            <Button variant="secondary" onClick={() => { setTitle(saved.title); setBody(saved.body); }} disabled={!dirty}>
              Undo changes
            </Button>
            <Button variant="danger" onClick={reset} className="ml-auto">
              Reset to default
            </Button>
          </div>
        </div>
      </Card>
      <Card
        title={<span className="flex items-center gap-2">Live preview <SimulatedTag>sample</SimulatedTag></span>}
        action={
          <label className="flex items-center gap-1.5 text-xs text-slate-600">
            For
            <select value={sample} onChange={(e) => setSample(e.target.value)} className="rounded-md border border-slate-200 bg-white px-1.5 py-1 text-xs" aria-label="Sample employee">
              {people.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
        }
      >
        <LetterPreview parts={parts} />
        <p className="mt-2 text-xs text-slate-500">Reference and verification code are placeholders here; real ones are set when a letter is issued.</p>
      </Card>
    </div>
  );
}
