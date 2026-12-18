"use client";
// Extra B2: describe a process in plain language → editable workflow config + diagram → golden cases, replay and
// impact → publish as a policy version (Admin). Deterministic parser; an LLM may only tidy the wording, if enabled.
import { useMemo, useState } from "react";
import { OWNERS, PROCESS_EXAMPLES, TRIGGERS, type LimitPeriod, type OwnerKind, type TriggerKind } from "@/data/agentos/processes";
import { publishProcess, retireProcess } from "@/lib/policy";
import { describeSpec, parseProcess, processId, processName, showAmount, unitOf, type ParseResult, type ProcessSpec } from "@/lib/process/parse";
import { OUTCOME_LABELS, impactOf, processMermaid, replay, runProcessGolden } from "@/lib/process/run";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch } from "@/lib/store/store";
import { MermaidDiagram } from "../MermaidDiagram";
import { toast } from "../Toaster";
import { Badge, Button, Card, Field, SimulatedTag, Tip, inputClass } from "../ui";

/** inputClass without its full width, for inputs that sit side by side. */
const inlineInput = inputClass.replace("block w-full", "inline-block");

const OUTCOME_TONE = { not_covered: "neutral", exception_to_hr: "amber", auto_approved: "green", needs_approval: "blue" } as const;

export function ProcessBuilder() {
  const { state, session, ctx } = useCurrent();
  const [text, setText] = useState(PROCESS_EXAMPLES[0]!);
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [spec, setSpec] = useState<ProcessSpec | null>(null);
  const [tidyNote, setTidyNote] = useState("");
  const isAdmin = session.role === "admin";
  const inForce = state.policyBook.processes ?? [];

  const read = (t = text) => {
    const r = parseProcess(t);
    setParsed(r);
    setSpec(r.spec ? structuredClone(r.spec) : null);
  };
  const tidy = async () => {
    try {
      const res = await fetch("/api/process/tidy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
      const j = (await res.json()) as { text?: string; provider?: string; changed?: boolean; error?: string };
      if (!res.ok || !j.text) throw new Error(j.error ?? String(res.status));
      if (j.changed) {
        setTidyNote(`Reworded by the LLM (${j.provider}). The parser reads the new text; check it.`);
        setText(j.text);
        read(j.text);
      } else setTidyNote(j.provider === "none" ? "LLM is off (LLM_PROVIDER=none, the default): the parser reads your words as written." : "The LLM kept your wording.");
    } catch (e) {
      setTidyNote(`Couldn't reach the tidy service (${(e as Error).message}); the parser reads your words as written.`);
    }
  };
  const edit = (patch: Partial<ProcessSpec>) =>
    setSpec((s) => {
      if (!s) return s;
      const next = { ...s, ...patch };
      return { ...next, id: processId(next), name: processName(next) };
    });

  return (
    <Card
      className="mt-4"
      title={
        <span id="process" className="flex items-center gap-1.5">
          Describe a process → tested workflow
          <Tip>Write the rule as you would say it. A fixed parser (no AI) turns it into a workflow: trigger, who it covers, approval steps, limits and time limits. It lists anything it couldn&apos;t read or had to assume. Edit anything, check the diagram, run the golden cases and the replay, then Admin publishes it as a policy version (roll back any time).</Tip>
        </span>
      }
    >
      <Field label="The process, in plain words" htmlFor="proc-text">
        <textarea id="proc-text" className={inputClass} rows={2} value={text} onChange={(e) => setText(e.target.value)} data-testid="proc-text" />
      </Field>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => read()} data-testid="proc-read">
          Turn into a workflow
        </Button>
        <Button size="sm" variant="secondary" onClick={tidy} data-testid="proc-tidy">
          Tidy wording (optional LLM)
        </Button>
        {PROCESS_EXAMPLES.map((ex, i) => (
          <button key={ex} type="button" className="text-xs text-indigo-700 underline" onClick={() => { setText(ex); read(ex); }} data-testid={`proc-example-${i}`}>
            Example {i + 1}
          </button>
        ))}
      </div>
      {tidyNote && <p className="mt-1 text-xs text-slate-500" data-testid="proc-tidy-note">{tidyNote}</p>}

      {parsed && <ParseReport parsed={parsed} />}
      {spec && <SpecEditor spec={spec} edit={edit} />}
      {spec && <TestPanel spec={spec} isAdmin={isAdmin} onPublished={() => { setParsed(null); setSpec(null); }} />}

      <div className="mt-4" data-testid="proc-in-force">
        <p className="text-sm font-medium text-slate-900">In force ({inForce.length})</p>
        {!inForce.length && <p className="text-sm text-slate-500">None yet.</p>}
        <ul className="mt-1 space-y-1">
          {inForce.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 text-sm">
              <Badge tone="green">{p.name}</Badge>
              <span className="text-slate-700" data-testid={`proc-summary-${p.id}`}>{describeSpec(p)}</span>
              <span className="text-xs text-slate-500">from “{p.source}”</span>
              {isAdmin && (
                <Button size="sm" variant="secondary" data-testid={`proc-retire-${p.id}`} onClick={() => {
                  try {
                    dispatch((s) => retireProcess(s, p.id, ctx()));
                    toast({ tone: "success", title: "Process retired", body: "New policy version. Roll back to bring it back." });
                  } catch (e) {
                    toast({ tone: "error", title: "Not retired", body: (e as Error).message });
                  }
                }}>
                  Retire
                </Button>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-slate-500">Published processes are versioned, tested and shown here; employees submitting them as a live request type is Designed, not built.</p>
      </div>
    </Card>
  );
}

function ParseReport({ parsed }: { parsed: ParseResult }) {
  return (
    <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2" data-testid="proc-report">
      <div>
        <p className="font-medium text-slate-900">Understood</p>
        <ul className="list-disc pl-5 text-slate-700">
          {parsed.understood.map((u) => (
            <li key={u.meaning + u.text}>
              <span className="text-slate-500">“{u.text}”</span> → {u.meaning}
            </li>
          ))}
        </ul>
      </div>
      <div className="space-y-1">
        {!!parsed.missing.length && (
          <p className="text-rose-700" data-testid="proc-missing">Missing: {parsed.missing.join(" ")}</p>
        )}
        {!!parsed.notUnderstood.length && (
          <p className="text-amber-800" data-testid="proc-not-understood">Not understood (ignored): {parsed.notUnderstood.map((x) => `“${x}”`).join(", ")}</p>
        )}
        {!!parsed.assumed.length && <p className="text-slate-600" data-testid="proc-assumed">Assumed: {parsed.assumed.join(" ")}</p>}
        {!parsed.missing.length && !parsed.notUnderstood.length && !parsed.assumed.length && <p className="text-emerald-700">Everything was read; nothing assumed.</p>}
      </div>
    </div>
  );
}

function SpecEditor({ spec, edit }: { spec: ProcessSpec; edit: (p: Partial<ProcessSpec>) => void }) {
  const unit = unitOf(spec.trigger);
  const num = (v: string) => (v === "" ? undefined : Math.max(0, Math.round(Number(v))));
  const setStep = (i: number, patch: Partial<ProcessSpec["steps"][number]>) => edit({ steps: spec.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2" data-testid="proc-editor">
      <div className="space-y-2 text-sm">
        <p className="font-medium text-slate-900">
          Workflow: <span data-testid="proc-name">{spec.name}</span> <Badge tone="neutral">{spec.id}</Badge>
        </p>
        <Field label="Request type" htmlFor="proc-trigger">
          <select id="proc-trigger" className={inputClass} value={spec.trigger} onChange={(e) => edit({ trigger: e.target.value as TriggerKind })}>
            {TRIGGERS.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
        </Field>
        <p className="text-slate-700">Covers: {spec.audience.label}</p>
        <div>
          <p className="font-medium text-slate-900">Approval steps (in order)</p>
          {spec.steps.map((s, i) => (
            <div key={i} className="mt-1 flex flex-wrap items-center gap-2">
              <span className="w-5 text-slate-500">{i + 1}.</span>
              <select aria-label={`Step ${i + 1} owner`} className={`${inlineInput} w-44`} value={s.owner} onChange={(e) => setStep(i, { owner: e.target.value as OwnerKind })} data-testid={`proc-step-${i}`}>
                {OWNERS.map((o) => (
                  <option key={o.id} value={o.id}>{o.label}</option>
                ))}
              </select>
              <input aria-label={`Step ${i + 1} hours`} type="number" min={1} max={720} className={`${inlineInput} w-20`} value={s.slaHours} onChange={(e) => setStep(i, { slaHours: num(e.target.value) ?? 0 })} />
              <span className="text-slate-500">h</span>
              <Button size="sm" variant="secondary" onClick={() => edit({ steps: spec.steps.filter((_, j) => j !== i) })}>Remove</Button>
            </div>
          ))}
          <Button size="sm" variant="secondary" className="mt-1" onClick={() => edit({ steps: [...spec.steps, { owner: "hr", slaHours: spec.steps.at(-1)?.slaHours ?? 24 }] })} data-testid="proc-add-step">
            Add step
          </Button>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Field label={`Limit (${unit === "amount" ? "₹" : "days"})`} htmlFor="proc-limit">
            <input id="proc-limit" type="number" min={0} className={`${inlineInput} w-28`} value={spec.limit?.max ?? ""} onChange={(e) => { const v = num(e.target.value); edit({ limit: v === undefined ? undefined : { max: v, per: spec.limit?.per ?? "request" } }); }} data-testid="proc-limit" />
          </Field>
          <Field label="per" htmlFor="proc-per">
            <select id="proc-per" className={`${inlineInput} w-28`} value={spec.limit?.per ?? "request"} disabled={!spec.limit} onChange={(e) => spec.limit && edit({ limit: { ...spec.limit, per: e.target.value as LimitPeriod } })}>
              <option value="request">request</option>
              <option value="week">week</option>
              <option value="month">month</option>
            </select>
          </Field>
          <Field label="Notice (days)" htmlFor="proc-notice">
            <input id="proc-notice" type="number" min={0} className={`${inlineInput} w-20`} value={spec.noticeDays ?? ""} onChange={(e) => edit({ noticeDays: num(e.target.value) })} />
          </Field>
          <Field label={`Auto-approve up to${unit === "amount" ? " (₹)" : " (days)"}`} htmlFor="proc-auto">
            <input id="proc-auto" type="number" min={0} className={`${inlineInput} w-28`} value={spec.autoApproveUpTo ?? ""} onChange={(e) => edit({ autoApproveUpTo: num(e.target.value) })} />
          </Field>
        </div>
        <p className="text-xs text-slate-500">Anything over the limit or short on notice goes to HR as an exception with the reason; nothing is auto-rejected.</p>
      </div>
      <div className="min-w-0" data-testid="proc-diagram">
        <MermaidDiagram source={processMermaid(spec)} label={`Workflow diagram: ${spec.name}`} inReadme={false} />
      </div>
    </div>
  );
}

function TestPanel({ spec, isAdmin, onPublished }: { spec: ProcessSpec; isAdmin: boolean; onPublished: () => void }) {
  const { state, ctx } = useCurrent();
  const golden = useMemo(() => runProcessGolden(state, spec), [state, spec]);
  const rep = useMemo(() => replay(state, spec), [state, spec]);
  const impact = useMemo(() => impactOf(state, spec), [state, spec]);
  const [note, setNote] = useState("");
  const passed = golden.filter((g) => g.ok).length;
  const publish = () => {
    try {
      dispatch((s) => publishProcess(s, spec, note, ctx()));
      toast({ tone: "success", title: "Published", body: `${spec.name} is in force as a new policy version.` });
      onPublished();
    } catch (e) {
      toast({ tone: "error", title: "Not published", body: (e as Error).message });
    }
  };
  return (
    <div className="mt-4 space-y-4 text-sm">
      <div data-testid="proc-golden">
        <p className="font-medium text-slate-900">
          Golden cases: {passed}/{golden.length} pass {golden.length && passed === golden.length ? <Badge tone="green">ready</Badge> : <Badge tone="amber">fix before publishing</Badge>}
        </p>
        <p className="text-xs text-slate-500">Boundary cases written from the description (not from the engine): at the limit, one over, short notice, the auto-approve edge, someone not covered.</p>
        <div className="mt-1 overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left">
            <thead className="text-xs text-slate-500">
              <tr><th className="py-1 pr-2">Case</th><th className="pr-2">Expected</th><th className="pr-2">Got</th><th>Route</th></tr>
            </thead>
            <tbody>
              {golden.map((g) => (
                <tr key={g.id} className="border-t border-slate-900/5" data-testid={`proc-case-${g.id}`}>
                  <td className="py-1 pr-2">{g.ok ? "✓" : "✗"} {g.id} · {g.label}</td>
                  <td className="pr-2">{OUTCOME_LABELS[g.expect]}</td>
                  <td className="pr-2"><Badge tone={OUTCOME_TONE[g.got.outcome]}>{OUTCOME_LABELS[g.got.outcome]}</Badge></td>
                  <td className="text-slate-600">{g.got.route.map((r) => r.person.name).join(" → ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div data-testid="proc-replay">
        <p className="font-medium text-slate-900">
          Replay {rep.source.startsWith("SIMULATED") && <SimulatedTag />}
        </p>
        <p className="text-xs text-slate-500">{rep.source}</p>
        {!!rep.rows.length && (
          <div className="mt-1 max-h-64 overflow-auto">
            <table className="w-full min-w-[30rem] text-left">
              <thead className="text-xs text-slate-500">
                <tr><th className="py-1 pr-2">Past request</th><th className="pr-2">Size</th><th className="pr-2">Was</th><th>Under this process</th></tr>
              </thead>
              <tbody>
                {rep.rows.map((r) => (
                  <tr key={r.id} className={`border-t border-slate-900/5 ${r.changed ? "bg-amber-50" : ""}`}>
                    <td className="py-1 pr-2">{r.id} · {r.employee}</td>
                    <td className="pr-2">{r.size}</td>
                    <td className="pr-2">{r.was}</td>
                    <td><Badge tone={OUTCOME_TONE[r.now]}>{OUTCOME_LABELS[r.now]}</Badge>{r.changed && <span className="ml-1 text-xs text-amber-800">changes</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div data-testid="proc-impact">
        <p className="font-medium text-slate-900">Impact</p>
        <ul className="list-disc pl-5 text-slate-700">
          <li>
            Covers {impact.people} {impact.people === 1 ? "person" : "people"}
            {impact.byCompany.length ? ` (${impact.byCompany.map((c) => `${c.company} ${c.n}`).join(", ")})` : ""}.
          </li>
          <li>Approvers: {impact.approvers.map((a) => `${a.name} (${a.role}, ${a.people})`).join(", ") || "none"}.</li>
          {impact.fallbacks.map((f) => <li key={f} className="text-amber-800">{f}</li>)}
          <li>{impact.replayed ? `${impact.changed} of ${impact.replayed} past requests would end differently.` : "No past requests to compare."}</li>
          {spec.limit && <li>Limit {showAmount(spec.trigger, spec.limit.max)} per {spec.limit.per}.</li>}
        </ul>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Why (shown in the version history)" htmlFor="proc-note">
          <input id="proc-note" className={`${inlineInput} w-full max-w-72 sm:w-72`} value={note} onChange={(e) => setNote(e.target.value)} placeholder={`Process published: ${spec.name}`} />
        </Field>
        <Button onClick={publish} disabled={!isAdmin || !golden.length || passed !== golden.length} data-testid="proc-publish">
          Publish as policy version
        </Button>
        {!isAdmin && <span className="text-xs text-slate-500">HR can draft and test; Admin publishes.</span>}
      </div>
    </div>
  );
}
