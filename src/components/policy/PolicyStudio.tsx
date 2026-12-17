"use client";
// Policy as software: draft a rule change, see the 10 golden scenarios and a replay of past requests update live,
// publish it as a new version (Admin), roll back in one click, and keep per-person exceptions in a ledger.
import { useMemo, useState, type FormEvent } from "react";
import { dateOf } from "@/lib/engine/dates";
import { RULE_LABELS } from "@/lib/engine/internal";
import type { RuleId } from "@/lib/engine/types";
import { dateTime } from "@/lib/format";
import {
  EXCEPTABLE_RULES,
  EXCEPTION_MAX_DAYS,
  POLICY_FIELDS,
  SIM_OUTCOME_LABELS,
  activeVersion,
  diffRules,
  exceptionStatus,
  getPath,
  grantException,
  policySuggestions,
  publishPolicy,
  replayable,
  revokeException,
  rollbackPolicy,
  runGolden,
  setPath,
  showValue,
  simulatePolicy,
  type PolicyRules,
  type SimCounts,
  type SimOutcome,
} from "@/lib/policy";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, setSession } from "@/lib/store/store";
import { SERIES, TableView } from "../charts";
import { toast } from "../Toaster";
import { Badge, Button, Card, EmptyState, Field, PageHeader, Tip, cx, inputClass } from "../ui";

const SIM_SIZES = [10, 25, 50, 100];

export function PolicyStudio() {
  const { state, session, ctx } = useCurrent();
  const active = activeVersion(state);
  const [draft, setDraft] = useState<PolicyRules>(() => structuredClone(active.rules));
  const [note, setNote] = useState("");
  const [simN, setSimN] = useState(25);
  const isAdmin = session.role === "admin";

  const changes = diffRules(active.rules, draft);
  const golden = useMemo(() => runGolden(draft), [draft]);
  const sim = useMemo(() => simulatePolicy(state, draft, simN), [state, draft, simN]);
  const goldenOk = golden.every((g) => g.ok);

  if (session.role !== "hr" && session.role !== "admin") {
    return (
      <EmptyState>
        Policy versions are for HR and Admin.{" "}
        <button type="button" className="text-indigo-700 underline" onClick={() => setSession({ role: "hr" })}>
          Switch to HR
        </button>
      </EmptyState>
    );
  }

  const publish = (e: FormEvent) => {
    e.preventDefault();
    try {
      const next = dispatch((s) => publishPolicy(s, draft, note, ctx()));
      const v = activeVersion(next);
      setNote("");
      setDraft(structuredClone(v.rules));
      toast({ tone: "success", title: `Published ${v.id}`, body: "New decisions use it; decisions already made keep the version they were made under." });
    } catch (err) {
      toast({ tone: "error", title: "Not published", body: (err as Error).message });
    }
  };

  const rollback = (id: string) => {
    try {
      const next = dispatch((s) => rollbackPolicy(s, id, ctx()));
      setDraft(structuredClone(activeVersion(next).rules));
      toast({ tone: "success", title: `Rolled back to ${id}`, body: `Saved as ${activeVersion(next).id}; history is kept.` });
    } catch (err) {
      toast({ tone: "error", title: "Not rolled back", body: (err as Error).message });
    }
  };

  return (
    <>
      <PageHeader
        title="Policy"
        subtitle={`Active: ${active.id} · ${active.note} · ${active.by}, ${dateTime(active.at)}`}
        help="Rules are versioned like software. A change must pass 10 golden scenarios before it is published; every decision records the version it was made under; any earlier version can be restored in one click."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          title="Draft a change"
          action={
            changes.length > 0 && (
              <Button size="sm" variant="secondary" onClick={() => setDraft(structuredClone(active.rules))}>
                Reset
              </Button>
            )
          }
        >
          <ul className="divide-y divide-slate-100" data-testid="policy-fields">
            {POLICY_FIELDS.map((f) => {
              const v = getPath(draft, f.path);
              const was = getPath(active.rules, f.path);
              const changed = v !== was;
              const id = `pf-${f.path}`;
              return (
                <li key={f.path} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <label htmlFor={id} className="min-w-0 flex-1 text-sm text-slate-700">
                    {f.label}
                    {f.unit && <span className="text-slate-500"> ({f.unit})</span>}
                    {changed && <span className="ml-1 text-xs text-amber-700">was {showValue(was)}</span>}
                  </label>
                  {f.kind === "boolean" ? (
                    <input id={id} type="checkbox" className="size-5 accent-indigo-600" checked={v as boolean} onChange={(e) => setDraft(setPath(draft, f.path, e.target.checked))} data-testid={id} />
                  ) : (
                    <input
                      id={id}
                      type="number"
                      step={f.step ?? 1}
                      className={cx(inputClass, "!w-24 shrink-0 text-right", changed && "ring-amber-400")}
                      value={String(v)}
                      onChange={(e) => e.target.value !== "" && Number.isFinite(Number(e.target.value)) && setDraft(setPath(draft, f.path, Number(e.target.value)))}
                      data-testid={id}
                    />
                  )}
                </li>
              );
            })}
          </ul>
          <form onSubmit={publish} className="mt-4 space-y-2 border-t border-slate-200 pt-4">
            <p className="text-sm text-slate-700" data-testid="draft-diff">
              {changes.length ? (
                <>
                  <strong>{changes.length} change{changes.length > 1 ? "s" : ""}:</strong> {changes.map((c) => `${c.label} ${showValue(c.from)} → ${showValue(c.to)}`).join("; ")}
                </>
              ) : (
                "No changes yet: edit a value to see its effect."
              )}
            </p>
            {isAdmin ? (
              <>
                <Field label="Why (saved with the version)" htmlFor="policy-note">
                  <input id="policy-note" className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} placeholder="e.g. Shorter notice during the sale" data-testid="policy-note" />
                </Field>
                <Button type="submit" disabled={!changes.length || !goldenOk || note.trim().length < 5} data-testid="publish-policy">
                  Publish as v{Math.max(...state.policyBook.versions.map((v) => v.n)) + 1}
                </Button>
                {!goldenOk && changes.length > 0 && <p className="text-xs font-medium text-rose-700">Blocked: fix the failing golden scenarios first.</p>}
              </>
            ) : (
              <p className="text-xs text-slate-500">HR can try drafts and simulate them; Admin publishes.</p>
            )}
          </form>
        </Card>

        <div className="space-y-4">
          <Card title={`Golden scenarios: ${golden.filter((g) => g.ok).length} of ${golden.length} pass`} action={<Badge tone={goldenOk ? "green" : "red"}>{goldenOk ? "✓ can publish" : "✗ blocked"}</Badge>}>
            <ol className="space-y-1.5 text-sm" data-testid="golden">
              {golden.map((g) => (
                <li key={g.id} className={cx("flex gap-2", !g.ok && "rounded-lg bg-rose-50 p-1.5")} data-ok={g.ok}>
                  <span aria-hidden className={g.ok ? "text-emerald-600" : "text-rose-600"}>
                    {g.ok ? "✓" : "✗"}
                  </span>
                  <span className="min-w-0">
                    <span className="font-mono text-xs text-slate-500">{g.id}</span> {g.title} → <em>{g.expect}</em>
                    {!g.ok && <span className="block text-xs font-medium text-rose-700">With this draft: {g.got}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
          <SimulatorCard sim={sim} simN={simN} setSimN={setSimN} available={replayable(state).length} changed={changes.length > 0} />
        </div>
      </div>

      <Card title="Versions" className="mt-4">
        <ol className="space-y-3" data-testid="versions">
          {[...state.policyBook.versions].reverse().map((v, i, list) => {
            const prev = list[i + 1];
            const diff = prev ? diffRules(prev.rules, v.rules) : [];
            return (
              <li key={v.id} className="rounded-xl bg-white/60 p-3 ring-1 ring-slate-900/5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-slate-900">{v.id}</span>
                  {v.id === active.id && <Badge tone="green">active</Badge>}
                  {v.rollbackOf && <Badge tone="amber">restores {v.rollbackOf}</Badge>}
                  {v.golden ? <Badge tone="blue">golden {v.golden.passed}/{v.golden.total}</Badge> : v.n > 1 && <Badge tone="neutral">engine setting (not golden-checked)</Badge>}
                  <span className="text-xs text-slate-500">
                    {v.by} · {dateTime(v.at)}
                  </span>
                  {isAdmin && v.id !== active.id && (
                    <Button size="sm" variant="secondary" className="ml-auto" onClick={() => rollback(v.id)} data-testid={`rollback-${v.id}`}>
                      Roll back to {v.id}
                    </Button>
                  )}
                </div>
                <p className="mt-1 text-sm text-slate-700">{v.note}</p>
                {diff.length > 0 && (
                  <ul className="mt-1 text-xs text-slate-600">
                    {diff.map((c) => (
                      <li key={c.path}>
                        {c.label}: <span className="line-through decoration-rose-400">{showValue(c.from)}</span> → <strong>{showValue(c.to)}</strong>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      </Card>

      <ExceptionLedger />
    </>
  );
}

function SimulatorCard({ sim, simN, setSimN, available, changed }: { sim: ReturnType<typeof simulatePolicy>; simN: number; setSimN: (n: number) => void; available: number; changed: boolean }) {
  const rows: Array<{ key: keyof SimCounts; label: string }> = [
    { key: "auto", label: SIM_OUTCOME_LABELS.auto },
    { key: "person", label: SIM_OUTCOME_LABELS.person },
    { key: "rejected", label: SIM_OUTCOME_LABELS.rejected },
    { key: "clashes", label: "…of which team clashes" },
  ];
  const max = Math.max(1, ...rows.flatMap((r) => [sim.before[r.key], sim.after[r.key]]));
  const delta = (k: keyof SimCounts) => sim.after[k] - sim.before[k];
  return (
    <Card
      title={
        <span className="flex items-center gap-1.5">
          Simulator
          <Tip>Each past request is checked twice, at the time it was submitted and against the same data: with the active rules and with the draft. So every difference comes from the rule change. Person reviews are the cost shown; no money figure is invented.</Tip>
        </span>
      }
      action={
        <select aria-label="How many past requests" className={cx(inputClass, "!w-28 py-1 text-xs")} value={simN} onChange={(e) => setSimN(Number(e.target.value))} data-testid="sim-n">
          {SIM_SIZES.map((n) => (
            <option key={n} value={n}>
              last {n}
            </option>
          ))}
        </select>
      }
    >
      <p className="mb-3 text-xs text-slate-600">
        Replaying {sim.sample} of {available} leave and document requests{available < 20 ? " (Demo → Simulate events adds more history)" : ""}.{" "}
        {changed ? (
          <strong data-testid="sim-summary">
            {sim.changes.length} would be decided differently · person reviews {sim.before.person} → {sim.after.person} ({delta("person") > 0 ? "+" : ""}
            {delta("person")})
          </strong>
        ) : (
          "Change a value to compare."
        )}
      </p>
      <figure aria-label="Decisions before and after the draft">
        <ul className="mb-2 flex gap-4 text-xs text-slate-600" aria-label="Legend">
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: SERIES.blue }} />
            Active rules
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: SERIES.orange }} />
            Draft
          </li>
        </ul>
        <ul className="space-y-2.5" data-testid="sim-chart">
          {rows.map((r) => (
            <li key={r.key} className="text-sm">
              <div className="flex justify-between text-slate-700">
                <span>{r.label}</span>
                <span className="tabular-nums text-xs text-slate-500">
                  {sim.before[r.key]} → <strong className="text-slate-900">{sim.after[r.key]}</strong>
                </span>
              </div>
              {(["before", "after"] as const).map((k) => (
                <div key={k} className="mt-0.5 h-2 rounded-full bg-slate-100" title={`${k === "before" ? "Active rules" : "Draft"}: ${sim[k][r.key]}`}>
                  <div className="h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${(sim[k][r.key] / max) * 100}%`, background: k === "before" ? SERIES.blue : SERIES.orange }} />
                </div>
              ))}
            </li>
          ))}
        </ul>
        <TableView caption="Decisions before and after" columns={["", "Active rules", "Draft"]} rows={rows.map((r) => [r.label, sim.before[r.key], sim.after[r.key]])} />
      </figure>
      {sim.changes.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-slate-100 pt-2 text-xs text-slate-700" data-testid="sim-changes">
          {sim.changes.slice(0, 8).map((c) => (
            <li key={c.requestId}>
              <span className="font-mono text-slate-500">{c.requestId}</span> {c.who}, {c.what}: {label(c.before)} → <strong>{label(c.after)}</strong>
              <span className="text-slate-500"> ({c.because.join(", ")})</span>
            </li>
          ))}
          {sim.changes.length > 8 && <li className="text-slate-500">…and {sim.changes.length - 8} more</li>}
        </ul>
      )}
    </Card>
  );
}
const label = (o: SimOutcome) => SIM_OUTCOME_LABELS[o].toLowerCase();

function ExceptionLedger() {
  const { state, ctx, session } = useCurrent();
  const today = dateOf(ctx().now);
  const people = state.employees.filter((e) => e.status !== "left");
  const [employeeId, setEmployeeId] = useState("");
  const [ruleId, setRuleId] = useState<RuleId>("leave.notice");
  const [days, setDays] = useState("14");
  const [reason, setReason] = useState("");
  const suggestions = policySuggestions(state, today);
  const list = [...state.policyBook.exceptions].reverse();

  const grant = (e: FormEvent) => {
    e.preventDefault();
    try {
      dispatch((s) => grantException(s, { employeeId, ruleId, reason, days: Number(days) }, ctx()));
      setReason("");
      toast({ tone: "success", title: "Exception granted", body: "It ends on its own on the last day." });
    } catch (err) {
      toast({ tone: "error", title: "Not granted", body: (err as Error).message });
    }
  };

  return (
    <Card
      title={
        <span className="flex items-center gap-1.5">
          Exception ledger
          <Tip>A named person may skip one rule that would otherwise send their case to a person, for up to {EXCEPTION_MAX_DAYS} days, with a reason and an approver. Hard rules (balance, overlapping leave, dates) can never be excused. The reason stays here, not in the activity log.</Tip>
        </span>
      }
      className="mt-4"
    >
      {suggestions.map((s) => (
        <p key={s.ruleId} className="mb-3 rounded-lg bg-amber-50 p-2.5 text-sm text-amber-900 ring-1 ring-amber-200" data-testid="policy-suggestion">
          💡 {s.text}
        </p>
      ))}
      <form onSubmit={grant} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_6rem_2fr_auto] lg:items-end">
        <Field label="Person" htmlFor="ex-person">
          <select id="ex-person" className={inputClass} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} required data-testid="ex-person">
            <option value="">Choose…</option>
            {people.map((p) => (
              <option key={p.id} value={p.id} disabled={p.id === (session.role === "hr" ? session.hrId : "")}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Rule" htmlFor="ex-rule">
          <select id="ex-rule" className={inputClass} value={ruleId} onChange={(e) => setRuleId(e.target.value as RuleId)} data-testid="ex-rule">
            {EXCEPTABLE_RULES.map((r) => (
              <option key={r} value={r}>
                {RULE_LABELS[r]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Days" htmlFor="ex-days">
          <input id="ex-days" type="number" min={1} max={EXCEPTION_MAX_DAYS} className={inputClass} value={days} onChange={(e) => setDays(e.target.value)} data-testid="ex-days" />
        </Field>
        <Field label="Reason" htmlFor="ex-reason">
          <input id="ex-reason" className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="e.g. Carer duties until the end of the month" data-testid="ex-reason" />
        </Field>
        <Button type="submit" disabled={!employeeId} data-testid="grant-exception">
          Grant
        </Button>
      </form>
      {list.length ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm" data-testid="exceptions">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="py-1 pr-2 font-medium">Id</th>
                <th className="py-1 pr-2 font-medium">Person</th>
                <th className="py-1 pr-2 font-medium">Rule</th>
                <th className="py-1 pr-2 font-medium">Dates</th>
                <th className="py-1 pr-2 font-medium">Reason · approver</th>
                <th className="py-1 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((x) => {
                const st = exceptionStatus(x, today);
                return (
                  <tr key={x.id}>
                    <td className="py-1.5 pr-2 font-mono text-xs">{x.id}</td>
                    <td className="py-1.5 pr-2">{state.employees.find((e) => e.id === x.employeeId)?.name ?? x.employeeId}</td>
                    <td className="py-1.5 pr-2">{RULE_LABELS[x.ruleId]}</td>
                    <td className="py-1.5 pr-2 text-xs tabular-nums">
                      {x.from} → {x.until}
                    </td>
                    <td className="py-1.5 pr-2 text-xs">
                      {x.reason} · {x.approvedBy.name}
                    </td>
                    <td className="py-1.5">
                      <span className="flex items-center gap-2">
                        <Badge tone={st === "active" ? "green" : st === "revoked" ? "red" : "neutral"}>{st}</Badge>
                        {st === "active" && (
                          <button type="button" className="text-xs text-rose-700 underline" onClick={() => dispatch((s) => revokeException(s, x.id, ctx()))}>
                            Revoke
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-3 text-sm text-slate-500">No exceptions granted.</p>
      )}
    </Card>
  );
}
