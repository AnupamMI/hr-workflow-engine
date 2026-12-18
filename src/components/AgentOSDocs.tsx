// AgentOS documentation blocks for /how-it-works and /about. Content lives in data/agentosDocs.ts.
import { MermaidDiagram } from "@/components/MermaidDiagram";
import { Badge, Card } from "@/components/ui";
import { ARCH_MERMAID, DESIGNED, HIRING_MERMAID, ER_AGENTS_MERMAID, ER_WORKFORCE_MERMAID, EXTRAS, ER_CORE_MERMAID, FEATURES, LAYERS, PROD_TABLE, RAILS, SCALE, SCHEMAS, VOTING, scaleAverage, type Status } from "@/data/agentosDocs";

const List = ({ items }: { items: string[] }) => (
  <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
    {items.map((t) => (
      <li key={t}>{t}</li>
    ))}
  </ul>
);
const n = (x: number) => x.toLocaleString("en-IN");

export function AgentOSHowItWorks() {
  const avg = scaleAverage();
  return (
    <section className="space-y-4" aria-labelledby="agentos-h">
      <h2 id="agentos-h" className="pt-4 text-lg font-semibold text-slate-900">
        The agent layer: three layers
      </h2>
      <div className="grid gap-4 lg:grid-cols-3">
        {LAYERS.map((l) => (
          <Card key={l.name} title={l.name}>
            <p className="text-sm text-slate-700">{l.what}</p>
          </Card>
        ))}
      </div>
      <Card title="Architecture: three layers">
        <MermaidDiagram source={ARCH_MERMAID} label="Architecture: role pages, Help bot, Agent Office and REST API call the workflow engine; the engine checks policy rules, writes the audit log and publishes events to the hash-chained board; agents act through tools and vote; votes at or above the threshold go to a person; an optional LLM only phrases text." />
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Voting">
          <List items={VOTING} />
        </Card>
        <Card title="Safety rails">
          <List items={RAILS} />
        </Card>
      </div>
      <Card title="Hiring pipeline">
        <MermaidDiagram source={HIRING_MERMAID} label="Hiring pipeline: evidence from interview answers, scored on a visible 0 to 4 rubric with the quoted sentence, claimed skills verified against the evidence, a candidate report, then HR signs off." />
        <p className="mt-2 text-sm text-slate-600">Face, expression, emotion, voice tone and accent are never used in any score. Communication is scored only when the job description lists it. The SIMULATED identity check needs consent and is never part of a score.</p>
      </Card>
      <Card title="Self-running extras: how they work">
        <ul className="space-y-2 text-sm text-slate-700" data-testid="extras">
          {EXTRAS.map((x) => (
            <li key={x.name}>
              <span className="font-medium text-slate-900">{x.name}</span> <span className="font-mono text-xs text-slate-500">{x.where}</span>
              <br />
              {x.how}
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Data model">
        <div className="space-y-6">
          <MermaidDiagram source={ER_CORE_MERMAID} label="Requests and policy: companies have departments and employees and set overrides; employees have managers, submit requests, may have policy exceptions and acknowledge policy; each request creates tasks, may issue a document, is checked under a policy version and is logged in the audit log; a policy version includes company overrides, clauses and described processes; a clause answers masked gap questions." />
          <MermaidDiagram source={ER_AGENTS_MERMAID} label="Agents: a request raises agent events; an incident id groups events, messages, tool-call records, ballots with votes, artifacts such as review cards, and flags; and flags." />
          <MermaidDiagram source={ER_WORKFORCE_MERMAID} label="Workforce and red team: employees check in (rounded distance only, never coordinates), request attendance corrections, receive shift offers and claim expenses; a red-team run records one result per attack." />
        </div>
        <div className="-mx-4 mt-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium sm:pl-0">Record</th>
                <th className="px-4 py-2 font-medium sm:pr-0">Main fields</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 align-top">
              {SCHEMAS.map((s) => (
                <tr key={s.name}>
                  <td className="whitespace-nowrap px-4 py-2 font-mono text-xs text-slate-900 sm:pl-0">{s.name}</td>
                  <td className="px-4 py-2 text-slate-700 sm:pr-0">{s.fields}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Scale maths (assumptions, not measurements)">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1 font-mono text-sm text-slate-800" data-testid="scale-maths">
            <p>
              {n(SCALE.employees)} employees × {SCALE.eventsPerEmployeePerDay} events/day = {n(SCALE.employees * SCALE.eventsPerEmployeePerDay)} events/day
            </p>
            <p>
              {n(SCALE.employees * SCALE.eventsPerEmployeePerDay)} ÷ {n(SCALE.secondsPerDay)} s = {avg.toFixed(1)}/s ≈ <strong>{Math.round(avg)} events/s average</strong>
            </p>
            <p>
              Peak {SCALE.peakFactor} × {avg.toFixed(1)} = {(avg * SCALE.peakFactor).toFixed(0)}/s ≈ <strong>60 events/s peak</strong>
            </p>
          </div>
          <div>
            <List items={SCALE.assumptions} />
            <p className="mt-2 text-sm text-slate-700">
              Measured for comparison: the demo API on one laptop process held 100 requests/second for 2 minutes with p95 40 ms and 0% errors (k6; see the README for the machine and method).
            </p>
          </div>
        </div>
      </Card>
    </section>
  );
}

const TONE = { Built: "green", Designed: "amber", Roadmap: "neutral" } as const satisfies Record<Status, string>;

export function AgentOSAbout() {
  return (
    <>
      <Card title="Prototype vs production">
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[36rem] text-left text-sm" data-testid="prod-table">
            <thead className="text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium sm:pl-0">Part</th>
                <th className="px-2 py-2 font-medium">This demo</th>
                <th className="px-4 py-2 font-medium sm:pr-0">Production design</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 align-top">
              {PROD_TABLE.map((r) => (
                <tr key={r.part}>
                  <td className="px-4 py-2 font-medium text-slate-900 sm:pl-0">{r.part}</td>
                  <td className="px-2 py-2 text-slate-700">{r.prototype}</td>
                  <td className="px-4 py-2 text-slate-700 sm:pr-0">{r.production}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Designed, not built yet">
        <div className="space-y-3" data-testid="designed">
          {DESIGNED.map((d) => (
            <div key={d.name} className="text-sm">
              <p className="flex items-center gap-2 font-medium text-slate-900">
                {d.name} <Badge tone="amber">Designed</Badge>
              </p>
              <p className="text-slate-700">{d.text}</p>
              <p className="text-xs text-slate-500">Reuses: {d.reuses}</p>
            </div>
          ))}
        </div>
      </Card>
      <Card title="What is built, designed or on the roadmap">
        <p className="mb-2 text-xs text-slate-500">Built = in this demo and tested. Designed = specified, not built yet. Roadmap = later.</p>
        <ul className="divide-y divide-slate-100" data-testid="feature-status">
          {FEATURES.map((f) => (
            <li key={f.feature} className="flex items-start justify-between gap-3 py-2 text-sm">
              <span className="text-slate-700">
                {f.feature}
                {f.where && <span className="ml-1 font-mono text-xs text-slate-500">{f.where}</span>}
              </span>
              <Badge tone={TONE[f.status]}>{f.status}</Badge>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
