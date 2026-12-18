"use client";
// Learning. Employee: my assigned modules and their quiz. HR: assign a module (made from a text, with 5
// questions) and see completion. Both raise the events the Learning agent already handles.
import { useState } from "react";
import { DEFAULT_LEARNING_TEXT } from "@/lib/agents/roster/talent";
import { completeTask, dateOf } from "@/lib/engine";
import { shortDate } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, raiseAgentEvent } from "@/lib/store/store";
import { learningModules, moduleTask, modulesFor, type LearningModule } from "@/lib/talent/views";
import { Icon } from "../icons";
import { SwitchPortal } from "../portal/SwitchPortal";
import { toast } from "../Toaster";
import { Badge, Button, Card, EmptyState, Field, PageHeader, cx, inputClass } from "../ui";

export function LearningPage() {
  const { session } = useCurrent();
  if (session.role === "employee") return <MyLearning />;
  if (session.role === "hr") return <LearningAdmin />;
  return (
    <EmptyState>
      Learning is in the Employee and HR portals. <SwitchPortal portal="employee" to="/learning" />
    </EmptyState>
  );
}

// ------------------------------------------------------------------ Employee

function MyLearning() {
  const { state, me } = useCurrent();
  const mods = modulesFor(state, me.id);
  return (
    <>
      <PageHeader title="Learning" subtitle="Modules assigned to you. Read the summary, then take the short quiz." />
      {mods.length === 0 ? (
        <EmptyState action={{ href: "/", label: "Back to home" }}>Nothing assigned to you right now. New modules appear here with a due date.</EmptyState>
      ) : (
        <div className="space-y-4" data-testid="my-modules">
          {mods.map((m) => (
            <ModuleCard key={m.id} m={m} />
          ))}
        </div>
      )}
    </>
  );
}

function ModuleCard({ m }: { m: LearningModule }) {
  const { state, me, ctx } = useCurrent();
  const result = m.progress[me.id];
  const task = moduleTask(state, me.id, m.title);
  const [answers, setAnswers] = useState<number[]>(() => m.mcqs.map(() => -1));
  const [open, setOpen] = useState(false);
  const complete = answers.every((a) => a >= 0);
  const submit = () => {
    raiseAgentEvent("learning.answer", { moduleId: m.id, employeeId: me.id, answers }, m.incidentId);
    const correct = m.mcqs.filter((q, i) => answers[i] === q.answer).length;
    const passed = correct >= Math.ceil(m.mcqs.length * 0.6);
    if (passed && task) dispatch((s) => completeTask(s, task.id, ctx()));
    toast({ tone: passed ? "success" : "info", title: passed ? "Passed" : "Not passed yet", body: `${correct} of ${m.mcqs.length} correct${passed ? "" : ". Read the summary and try again."}` });
    setOpen(false);
  };
  return (
    <Card
      title={m.title}
      action={result ? <Badge tone={result.passed ? "green" : "amber"}>{result.passed ? "Passed" : "Try again"} · {result.correct}/{result.total}</Badge> : task ? <Badge tone="blue">Due {shortDate(task.dueDate)}</Badge> : null}
    >
      <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-slate-700">
        {m.summary.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      {!open ? (
        <Button size="sm" variant={result?.passed ? "secondary" : "primary"} onClick={() => setOpen(true)} data-testid="take-quiz">
          <Icon name="book" /> {result ? "Retake the quiz" : "Take the quiz"} ({m.mcqs.length} questions)
        </Button>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (complete) submit();
          }}
          data-testid="quiz"
        >
          {m.mcqs.map((q, qi) => (
            <fieldset key={qi} className="rounded-xl bg-white/60 p-3 ring-1 ring-slate-900/5">
              <legend className="px-1 text-sm font-medium text-slate-900">
                {qi + 1}. {q.question}
              </legend>
              <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                {q.options.map((o, oi) => (
                  <label key={oi} className={cx("flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm ring-1 ring-inset", answers[qi] === oi ? "bg-indigo-50 ring-indigo-300" : "ring-slate-900/10 hover:bg-white")}>
                    <input type="radio" name={`q${qi}`} checked={answers[qi] === oi} onChange={() => setAnswers((a) => a.map((x, i) => (i === qi ? oi : x)))} />
                    {o}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <div className="flex gap-2">
            <Button type="submit" disabled={!complete} data-testid="submit-quiz">
              Submit answers
            </Button>
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ HR

function LearningAdmin() {
  const { state, ctx } = useCurrent();
  const mods = learningModules(state);
  const people = state.employees.filter((e) => e.status !== "left");
  const name = (id: string) => people.find((e) => e.id === id)?.name ?? state.employees.find((e) => e.id === id)?.name ?? id;
  const [title, setTitle] = useState("Sale-mode rules refresher");
  const [text, setText] = useState(DEFAULT_LEARNING_TEXT);
  const [dept, setDept] = useState(state.departments[0]?.id ?? "");
  const assignees = people.filter((e) => e.departmentId === dept).map((e) => e.id);
  const assign = () => {
    raiseAgentEvent("learning.source", { title: title.trim() || "Module", text, assignees }, `INC-LRN-${dateOf(ctx().now)}`);
    toast({ tone: "success", title: "Module assigned", body: `${assignees.length} people, due in 7 days.` });
  };
  const total = mods.reduce((n, m) => n + m.assignees.length, 0);
  const passed = mods.reduce((n, m) => n + m.assignees.filter((a) => m.progress[a]?.passed).length, 0);
  return (
    <>
      <PageHeader title="Learning" subtitle={total ? `${passed} of ${total} assignments passed` : "Assign modules and follow completion."} help="A module is made from the text you paste: a 3-line summary and up to 5 multiple-choice questions taken from its own sentences. Pass mark: 60%." />
      <Card title="Assign a module" className="mb-4">
        <div className="grid gap-3 lg:grid-cols-2">
          <Field label="Title" htmlFor="lrn-title">
            <input id="lrn-title" className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Assign to" htmlFor="lrn-dept" hint={`${assignees.length} people`}>
            <select id="lrn-dept" className={inputClass} value={dept} onChange={(e) => setDept(e.target.value)}>
              {state.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} · {state.companies.find((c) => c.id === d.companyId)?.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="lg:col-span-2">
            <Field label="Source text" htmlFor="lrn-text" hint="Questions come only from this text.">
              <textarea id="lrn-text" rows={4} className={inputClass} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          </div>
        </div>
        <Button className="mt-3" onClick={assign} disabled={!assignees.length || text.trim().length < 40} data-testid="assign-module">
          <Icon name="book" /> Assign module
        </Button>
      </Card>
      {mods.length === 0 ? (
        <EmptyState>No modules yet. Assign one above.</EmptyState>
      ) : (
        <div className="space-y-4" data-testid="module-completion">
          {mods.map((m) => {
            const done = m.assignees.filter((a) => m.progress[a]?.passed).length;
            return (
              <Card key={m.id} title={m.title} action={<span className="text-sm tabular-nums text-slate-700">{m.assignees.length ? `${done}/${m.assignees.length} passed` : "Not assigned"}</span>}>
                {m.assignees.length === 0 ? (
                  <p className="text-sm text-slate-500">Prepared for a joiner&apos;s first week; nobody is assigned yet.</p>
                ) : (
                  <ul className="grid gap-1.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
                    {m.assignees.map((a) => {
                      const p = m.progress[a];
                      return (
                        <li key={a} className="flex items-center justify-between gap-2 rounded-lg bg-white/60 px-2.5 py-1.5 ring-1 ring-slate-900/5">
                          <span className="truncate text-slate-800">{name(a)}</span>
                          <Badge tone={p?.passed ? "green" : p ? "amber" : "neutral"}>{p ? `${p.correct}/${p.total}` : "Not started"}</Badge>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
