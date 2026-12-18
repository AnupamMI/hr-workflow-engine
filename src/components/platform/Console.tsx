"use client";
import { AgentMark } from "@/components/office/AgentCanvas";
// Platform (engineering) console: is the system healthy? Event board + hash chain, agent health, red team,
// self-healing log, API and load-test results, and which optional LLM is configured.
import { useEffect, useState } from "react";
import NextLink from "next/link";
import load from "../../../load/k6-summary.json";
import { verifyChain } from "@/lib/agents/board";
import { ROSTER } from "@/lib/agents/roster";
import { AUTOMATIONS, controlsOf, isAgentOn, isAutomationOn } from "@/lib/controls/switches";
import { dateTime } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { Icon } from "../icons";
import { FadeIn } from "../motion";
import { RedTeamCard } from "../office/RedTeamCard";
import { Badge, Card, EmptyState, PageHeader, SimulatedTag, cx } from "../ui";

type Health = { ok: boolean; status: number } | null;
type Llm = { provider: string; model: string | null; configured: boolean } | null;

function useJson<T>(url: string): [T | null, boolean] {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(url, { cache: "no-store" })
      .then(async (r) => (live ? setData({ ...(await r.json()), status: r.status, ok: r.ok }) : undefined))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [url]);
  return [data, failed];
}

export function PlatformConsole() {
  const { state } = useCurrent();
  const os = state.agentos;
  const chain = verifyChain(os.events);
  const [health, healthFailed] = useJson<NonNullable<Health>>("/api/health");
  const [llm] = useJson<NonNullable<Llm>>("/api/llm");
  const lastRun = os.redteam?.at(-1);
  const passed = lastRun ? lastRun.results.filter((r) => r.result !== "failed").length : null;
  const openFlags = os.flags.length;
  const heals = os.actions.filter((a) => a.tool === "engine.heal").slice(-12).reverse();

  const agents = ROSTER.map((a) => {
    const acts = os.actions.filter((x) => x.agentId === a.id);
    return {
      id: a.id,
      on: isAgentOn(state, a.id),
      name: a.name,
      avatar: a.avatar,
      actions: acts.length,
      failed: acts.filter((x) => !x.ok).length,
      flags: os.flags.filter((f) => f.agentId === a.id).length,
      last: acts.at(-1)?.ts,
    };
  });

  const autosOff = AUTOMATIONS.filter((a) => !isAutomationOn(state, a.id));
  const agentsOff = ROSTER.filter((a) => !isAgentOn(state, a.id));
  const switchLog = controlsOf(state).log;
  const tiles = [
    { icon: "list", label: "Event board", value: `${os.events.length} events`, ok: chain.ok, detail: chain.ok ? "hash chain intact" : `chain broken at #${chain.brokenAt}`, href: "/app/platform/events" },
    { icon: "spark", label: "Agents", value: `${ROSTER.length} agents`, ok: openFlags === 0, detail: openFlags ? `${openFlags} flag${openFlags === 1 ? "" : "s"} raised` : "no flags", href: "#agent-health" },
    { icon: "shield", label: "Red team", value: passed === null ? "not run yet" : `${passed}/${lastRun!.results.length} stopped`, ok: passed === null || passed === lastRun!.results.length, detail: lastRun ? `last run ${dateTime(lastRun.at)}` : "runs on first visit each day", href: "#red-team" },
    { icon: "code", label: "API", value: health ? `HTTP ${health.status}` : healthFailed ? "unreachable" : "checking…", ok: health ? health.ok : !healthFailed, detail: "GET /api/health", href: "/app/platform/api" },
    { icon: "settings", label: "Off switches", value: autosOff.length + agentsOff.length ? `${autosOff.length + agentsOff.length} off` : "all on", ok: true, detail: switchLog.length ? `last change ${dateTime(switchLog.at(-1)!.at)}` : "defaults", href: "#switches" },
    { icon: "chat", label: "LLM provider", value: llm ? llm.provider : "checking…", ok: llm ? llm.configured : true, detail: llm ? (llm.provider === "none" ? "off: template text only" : `${llm.model} · ${llm.configured ? "configured" : "missing key/URL"}`) : "GET /api/llm", href: "#llm" },
  ];

  return (
    <>
      <PageHeader title="Console" subtitle="System health for engineers: board, agents, red team, API." help="Read-only views over the same browser data the other portals use, plus live checks of this server's API." />
      <section aria-label="System status" className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6" data-testid="platform-tiles">
        {tiles.map((t, i) => (
          <FadeIn key={t.label} i={i}>
            <NextLink href={t.href} className="glass-card lift group flex h-full flex-col gap-1 p-3.5 outline-none focus-visible:ring-2 focus-visible:ring-cyan-500">
              <span className="flex items-center justify-between">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-slate-900/[0.05] text-slate-700">
                  <Icon name={t.icon} className="h-4 w-4" />
                </span>
                <span className={cx("h-2.5 w-2.5 rounded-full", t.ok ? "bg-emerald-500" : "bg-rose-500")} aria-label={t.ok ? "healthy" : "needs attention"} />
              </span>
              <span className="text-xs text-slate-500">{t.label}</span>
              <span className="text-sm font-semibold text-slate-900">{t.value}</span>
              <span className="text-xs text-slate-500">{t.detail}</span>
            </NextLink>
          </FadeIn>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <div id="agent-health" className="min-w-0 scroll-mt-28">
          <Card title="Agent health">
            <div className="-mx-4 overflow-x-auto sm:mx-0">
              <table className="w-full min-w-[26rem] text-left text-sm" data-testid="agent-health">
                <thead className="text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-1.5 font-medium sm:pl-0">Agent</th>
                    <th className="px-2 py-1.5 text-right font-medium">Actions</th>
                    <th className="px-2 py-1.5 text-right font-medium">Failed</th>
                    <th className="px-2 py-1.5 text-right font-medium">Flags</th>
                    <th className="px-4 py-1.5 font-medium sm:pr-0">Last active</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/5">
                  {agents.map((a) => (
                    <tr key={a.id}>
                      <td className="whitespace-nowrap px-4 py-1.5 sm:pl-0">
                        <span className="inline-flex items-center gap-2"><AgentMark name={a.name} /> {a.name}</span>
                        {!a.on && <Badge tone="amber" className="ml-1.5">off</Badge>}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{a.actions}</td>
                      <td className={cx("px-2 py-1.5 text-right tabular-nums", a.failed > 0 && "font-medium text-rose-700")}>{a.failed}</td>
                      <td className={cx("px-2 py-1.5 text-right tabular-nums", a.flags > 0 && "font-medium text-amber-700")}>{a.flags}</td>
                      <td className="whitespace-nowrap px-4 py-1.5 text-xs text-slate-500 sm:pr-0">{a.last ? dateTime(a.last) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <div id="switches" className="scroll-mt-28">
            <Card title="Off switches">
              <ul className="space-y-1 text-sm" data-testid="switch-status">
                {AUTOMATIONS.map((a) => {
                  const on = isAutomationOn(state, a.id);
                  return (
                    <li key={a.id} className="flex items-center justify-between gap-2">
                      <span>
                        {a.label} <span className="text-xs text-slate-500">· {a.owner}</span>
                      </span>
                      <Badge tone={on ? "neutral" : "amber"}>{on ? "on" : "off → person"}</Badge>
                    </li>
                  );
                })}
                <li className="flex items-center justify-between gap-2 pt-1">
                  <span>Agents switched off</span>
                  <span className="text-xs text-slate-700">{agentsOff.length ? agentsOff.map((a) => a.name).join(", ") : "none"}</span>
                </li>
              </ul>
              <p className="mt-2 text-xs text-slate-500">Read-only here. Admin changes them in Settings; each change is logged with who and when.</p>
            </Card>
          </div>
          <Card title="Self-healing log">
            {heals.length === 0 ? (
              <EmptyState action={{ href: "/app/admin/office", label: "Run Scenario 9 in Admin" }}>No repairs yet. Scenario 9 shows a stuck step healing itself.</EmptyState>
            ) : (
              <ul className="space-y-2 text-sm" data-testid="heal-log">
                {heals.map((h) => (
                  <li key={h.key} className="rounded-lg bg-white/60 px-3 py-2 ring-1 ring-slate-900/5">
                    <p className="text-slate-800">{h.result}</p>
                    <p className="text-xs text-slate-500">
                      {dateTime(h.ts)} · {h.incidentId} {!h.ok && <Badge tone="red">failed</Badge>}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title={<span className="flex items-center gap-2">Load test <SimulatedTag>measured once</SimulatedTag></span>}>
            <dl className="grid grid-cols-3 gap-2 text-center" data-testid="load-test">
              {[
                { k: "Requests", v: load.requests.toLocaleString("en-IN") },
                { k: "Rate", v: `${Math.round(load.rate)}/s` },
                { k: "Errors", v: `${(load.errorRate * 100).toFixed(1)}%` },
                { k: "p50", v: `${load.p50.toFixed(1)} ms` },
                { k: "p95", v: `${load.p95.toFixed(1)} ms` },
                { k: "p99", v: `${Math.round(load.p99)} ms` },
              ].map((x) => (
                <div key={x.k} className="rounded-xl bg-white/60 p-2 ring-1 ring-slate-900/5">
                  <dt className="text-[11px] text-slate-500">{x.k}</dt>
                  <dd className="text-sm font-semibold tabular-nums text-slate-900">{x.v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-xs text-slate-500">k6 against `next start` on one laptop process (load/k6-api.js). Not a production figure.</p>
          </Card>

          <div id="llm" className="scroll-mt-28">
            <Card title="LLM provider">
              <p className="text-sm text-slate-700">
                Provider: <strong>{llm?.provider ?? "…"}</strong>
                {llm?.model ? ` · model ${llm.model}` : ""}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Optional and phrasing-only: decisions never depend on it, and personal data is masked before any call. Set <code className="font-mono">LLM_PROVIDER</code> (none | groq | local) on the
                server; keys are never sent to the browser.
              </p>
            </Card>
          </div>
        </div>
      </div>

      <div id="red-team" className="mt-4 scroll-mt-28">
        <RedTeamCard />
      </div>
    </>
  );
}
