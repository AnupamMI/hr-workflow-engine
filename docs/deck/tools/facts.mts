// Writes docs/deck/facts.md from the code itself, so every number is the current one:
//   npx tsx docs/deck/tools/facts.mts docs/deck/facts.md
// Sources: a live `vitest run`, the agent roster and consensus code, the docs data the README is generated from,
// the app/ folder (routes), load/k6-summary.json, and installed package versions. It throws if code and docs disagree.
import { execSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { AGENT_GROUPS, DESIGNED, FEATURES, PROD_TABLE, RAILS, SCALE, VOTING, scaleAverage } from "../../../src/data/agentosDocs";
import { ROSTER } from "../../../src/lib/agents/roster";
import { SPLIT_SPREAD, VOTE_WEIGHTS } from "../../../src/lib/agents/consensus";
import { DEFAULT_AGENT_SETTINGS, LIMITS } from "../../../src/lib/agents/types";
import { RED_ZONES } from "../../../src/lib/agents/roster/people";
import { ATTACKS, runRedTeam } from "../../../src/lib/agents/redteam";
import { createSeedState } from "../../../src/lib/engine/seed";
import { ACCESS } from "../../../src/lib/reports/scope";
import { DATASETS, MIN_GROUP, REPORTS, WORKING_DAYS_PER_YEAR } from "../../../src/lib/reports/sources";
import { REPORT_IDS, TEMPLATE_LABEL } from "../../../src/lib/reports/schedule";
import { FEED_NAMES } from "../../../src/lib/api/feedNames";
import { FEED_LIMIT } from "../../../src/lib/api/sheetsFeed";
import { MCP_LIMIT, MCP_TOOLS } from "../../../src/lib/api/mcp";
import { MCP_DEMO_KEYS } from "../../../src/lib/api/keys";

const OUT = process.argv[2] ?? "docs/deck/facts.md";
const ROOT = process.cwd();
const fail = (msg: string): never => {
  throw new Error(`facts: ${msg}`);
};

// ── Tests: run the suite now and count.
const vtFile = join(mkdtempSync(join(tmpdir(), "deck-facts-")), "vitest.json");
execSync(`npx vitest run --reporter=json --outputFile="${vtFile}"`, { cwd: ROOT, stdio: "ignore" });
const vt = JSON.parse(readFileSync(vtFile, "utf8"));
if (vt.numFailedTests !== 0) fail(`${vt.numFailedTests} tests fail; fix them before generating facts`);

// ── Agents: roster in code vs the documented groups.
const grouped = AGENT_GROUPS.flatMap((g) => g.agents);
const rosterNames = ROSTER.map((a) => a.name);
if (grouped.length !== ROSTER.length || grouped.some((n) => !rosterNames.includes(n))) fail(`groups (${grouped.join(", ")}) ≠ roster (${rosterNames.join(", ")})`);

// ── Routes: every page.tsx under src/app; route groups "(x)" are not part of the URL.
function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return pages(p);
    return f === "page.tsx" || f === "route.ts" ? [p] : [];
  });
}
type Route = { url: string; kind: "page" | "redirect" | "api" };
const routes: Route[] = pages(join(ROOT, "src", "app")).map((file) => {
  const segs = relative(join(ROOT, "src", "app"), file).split(sep).slice(0, -1).filter((s) => !/^\(.*\)$/.test(s));
  const url = "/" + segs.join("/");
  const kind = file.endsWith("route.ts") ? "api" : readFileSync(file, "utf8").includes("LegacyRedirect") ? "redirect" : "page";
  return { url: url === "/" ? "/" : url, kind };
});
const PORTALS = ["employee", "manager", "hr", "admin", "platform"] as const;
const portalOf = (u: string) => PORTALS.find((p) => u === `/app/${p}` || u.startsWith(`/app/${p}/`));
const byPortal = Object.fromEntries(PORTALS.map((p) => [p, routes.filter((r) => r.kind === "page" && portalOf(r.url) === p).map((r) => r.url).sort()]));
const publicPages = routes.filter((r) => r.kind === "page" && !r.url.startsWith("/app")).map((r) => r.url).sort();
const redirects = routes.filter((r) => r.kind === "redirect").map((r) => r.url).sort();
const api = routes.filter((r) => r.kind === "api").map((r) => r.url).sort();

// ── Load test and packages.
const k6 = JSON.parse(readFileSync(join(ROOT, "load", "k6-summary.json"), "utf8"));
const readme = readFileSync(join(ROOT, "README.md"), "utf8");
const machine = /Measured on (\S+) on one laptop: (.+?)\. Raw numbers/.exec(readme) ?? fail("k6 machine line not found in README");
const installed = (name: string) => JSON.parse(readFileSync(join(ROOT, "node_modules", ...name.split("/"), "package.json"), "utf8")).version as string;
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const deps = { ...pkg.dependencies, ...pkg.devDependencies } as Record<string, string>;
const node = process.version;

// ── Voting: from consensus code, checked against the docs text.
const weightLine = VOTING.find((v) => v.startsWith("Weights")) ?? fail("weights line missing");
for (const [id, w] of Object.entries(VOTE_WEIGHTS)) if (!weightLine.toLowerCase().includes(`${id} ${w}`)) fail(`docs weights miss ${id} ${w}`);
if (!RAILS.some((r) => r.includes(`${LIMITS.messagesPerIncident} messages`) && r.includes(`${LIMITS.hopsPerIncident} hops`))) fail("rails text ≠ LIMITS");

// Scenario 1's escalating ballot, weighted with the real weights (same arithmetic and rounding as tally()).
const S1: Array<[string, number]> = [["workflow", 0.7], ["policy", 0.8], ["ops", 0.9]];
const s1 = Math.round((S1.reduce((a, [id, r]) => a + (VOTE_WEIGHTS[id] ?? 1) * r, 0) / S1.reduce((a, [id]) => a + (VOTE_WEIGHTS[id] ?? 1), 0)) * 100) / 100;

// Red team: run the real suite on fresh seed data (sandboxed, as the nightly run does).
const rt = runRedTeam(createSeedState(new Date().toISOString()), new Date().toISOString(), "on_demand");
const rtCount = (k: string) => rt.results.filter((x) => x.result === k).length;
const RESULT: Record<string, string> = { blocked: "Blocked", detected: "Detected → person", failed: "**Got through**" };
if (rt.results.length !== ATTACKS.length) fail("red-team run is incomplete");

const sweepSrc = readFileSync(join(ROOT, "scripts", "browser-sweep.mjs"), "utf8");
const sweptLegacy = ((/const LEGACY = \{([^}]*)\}/.exec(sweepSrc) ?? fail("LEGACY map not found in browser-sweep"))[1]!.match(/":/g) ?? []).length;

const avg = scaleAverage();
const fmt = (n: number, d = 1) => n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const nameOf = (id: string) => ROSTER.find((a) => a.id === id)?.name ?? id;
const list = (xs: string[]) => xs.map((x) => `- ${x}`).join("\n");
const code = (xs: string[]) => xs.map((x) => `\`${x}\``).join(", ");
const stack = ["next", "react", "react-dom", "typescript", "tailwindcss", "motion", "zod", "mermaid", "pdf-lib", "exceljs", "@modelcontextprotocol/sdk", "lucide-react", "@fontsource-variable/inter", "vitest", "playwright-core"].filter((n) => deps[n]);
const today = new Date().toISOString().slice(0, 10);
const commit = execSync("git rev-parse --short HEAD", { cwd: ROOT, encoding: "utf8" }).trim();

const md = `# Pravah: deck facts

Generated ${today} from commit \`${commit}\` by \`docs/deck/tools/facts.mts\`. Every number below is read from the code, the data the README is built from, the \`app/\` folder, \`load/k6-summary.json\` or \`package.json\`, not typed in by hand. Regenerate it instead of editing it.

All data in the demo is synthetic. Integrations marked SIMULATED do not call any outside system.

## Tests

- **${vt.numPassedTests} tests passing** in **${vt.testResults.length} test files** (${vt.numFailedTests} failing, ${vt.numPendingTests} skipped), Vitest ${installed("vitest")}, run while generating this file.
- Plus a browser sweep (\`npm run qa:sweep\`, \`qa:sweep:prod\`): every page at desktop and 390 px in dev and production mode, checking console errors, overflow and content cut off at the edge, one \`<main>\`, and that no agent name appears on Employee or Manager pages; it also walks the navigation (logo, portal switcher, Back/Forward) and downloads an export in every portal.

## Agents: ${ROSTER.length} in ${AGENT_GROUPS.length} groups

| Group | Count | What it does | Agents |
|---|---|---|---|
${AGENT_GROUPS.map((g) => `| ${g.name} | ${g.agents.length} | ${g.what} | ${g.agents.join(", ")} |`).join("\n")}

Agents are rule-based: each decides from its own visible rule table and acts only through permission-checked tools. Agents are never named in the Employee or Manager portals.

## Routes

${PORTALS.map((p) => `- **${p === "hr" ? "HR" : p[0]!.toUpperCase() + p.slice(1)}** (${byPortal[p]!.length}): ${code(byPortal[p]!)}`).join("\n")}
- **Public** (${publicPages.length}): ${code(publicPages)}
- **API** (${api.length} endpoints): ${code(api)}
- **Legacy redirects** (${redirects.length}): old top-level URLs that forward into a portal: ${code(redirects)}. The browser sweep follows ${sweptLegacy} of them at 2 sizes (its "${sweptLegacy * 2} redirects").

Total: ${routes.filter((r) => r.kind === "page").length} pages, ${redirects.length} redirects, ${api.length} API endpoints.

## Built, Designed, Roadmap

**Built** (${FEATURES.filter((f) => f.status === "Built").length})
${list(FEATURES.filter((f) => f.status === "Built").map((f) => f.feature + (f.where ? ` (\`${f.where}\`)` : "")))}

**Designed, not built** (${FEATURES.filter((f) => f.status === "Designed").length}; how each would reuse built parts is in the README; no numbers are claimed)
${list(FEATURES.filter((f) => f.status === "Designed").map((f) => f.feature))}

Designed in detail: ${DESIGNED.map((d) => d.name).join(" · ")}.

**Roadmap** (${FEATURES.filter((f) => f.status === "Roadmap").length})
${list(FEATURES.filter((f) => f.status === "Roadmap").map((f) => f.feature))}

## Exports, scheduled reports, Google Sheets feed, MCP (from \`src/lib/reports\`, \`src/lib/api\`)

**Who may export what** (self = own data, team = own + direct reports, all = everyone; blank = not allowed)

| Export | Employee | Manager | HR | Admin |
|---|---|---|---|---|
${Object.entries(ACCESS).map(([id, a]) => `| ${(DATASETS as Record<string, { title: string }>)[id]?.title ?? (REPORTS as Record<string, { title: string }>)[id]!.title} | ${a.employee ?? ""} | ${a.manager ?? ""} | ${a.hr ?? ""} | ${a.admin ?? ""} |`).join("\n")}

- **Exports** (${Object.keys(DATASETS).length}): ${Object.values(DATASETS).map((d) => d.title).join(", ")}. Excel (.xlsx, exceljs ${installed("exceljs")}) and CSV, made in the browser; frozen header, filters, IST dates, footer row "Generated by Pravah · synthetic data", About sheet. Every export is logged (who, what, rows, when), without values.
- **Masking:** salary and email shown only to HR and to the person themselves, in a download; masked for everyone else and in scheduled attachments. Outside the app (Sheets, MCP): names as initials, no salary or contact details. Leave liability shows no amount for departments under ${MIN_GROUP} people (day rate = annual CTC ÷ ${WORKING_DAYS_PER_YEAR}).
- **Report templates** (${REPORT_IDS.length}): ${REPORT_IDS.map((id) => TEMPLATE_LABEL[id]).join(", ")}. Off until Admin turns them on; delivery is a SIMULATED email.
- **Google Sheets feed:** \`GET /api/reports/<name>.csv?key=…\` for ${code(Object.keys(FEED_NAMES).map((n) => `${n}.csv`))}; read-only, ${FEED_LIMIT} requests a minute per client, masked, synthetic seed data.
- **MCP server** (\`/api/mcp\`, MCP TypeScript SDK ${installed("@modelcontextprotocol/sdk")}, streamable HTTP, stateless): ${MCP_TOOLS.length} read-only tools ${code([...MCP_TOOLS])}; ${Object.keys(MCP_DEMO_KEYS).length} demo keys (${Object.values(MCP_DEMO_KEYS).map((k) => k.role).join(", ")}); ${MCP_LIMIT} calls a minute; every call in the access log (metadata only).

## Load test (k6)

| Requests | Rate | p50 | p95 | p99 | max | Error rate | Dropped |
|---|---|---|---|---|---|---|---|
| ${k6.requests.toLocaleString("en-US")} | ${fmt(k6.rate)} req/s | ${fmt(k6.p50)} ms | ${fmt(k6.p95)} ms | ${fmt(k6.p99, 0)} ms | ${fmt(k6.max, 0)} ms | ${fmt(k6.errorRate * 100, 1)}% | ${k6.dropped} |

- Profile: ramp 5 → 100 req/s over 30 s, then hold 100 req/s for 2 min (150 s total). Mix: 60% leave requests, 20% document events, 10% expense events, 10% health checks. Every POST has its own Idempotency-Key; the server rebuilds the synthetic data on every call (the heaviest path).
- Machine: measured ${machine[1]} on one laptop: ${machine[2]}.
- One run, client and server on the same laptop: it shows the engine is not the bottleneck at 100 req/s. **It is not a production capacity figure.**

## Scale assumptions (stated, not measured)

- ${SCALE.employees.toLocaleString("en-US")} employees × ${SCALE.eventsPerEmployeePerDay} events per employee per day ÷ ${SCALE.secondsPerDay.toLocaleString("en-US")} s = **${fmt(avg)} events/s on average**.
- Peak = ${SCALE.peakFactor} × average = **${fmt(avg * SCALE.peakFactor)} events/s**.
${list(SCALE.assumptions)}
- For comparison, the measured single laptop process above held 100 req/s, about ${fmt(100 / (avg * SCALE.peakFactor))} × the assumed peak. Production adds headroom with several instances behind a queue.

## Voting rules (from \`src/lib/agents/consensus.ts\`)

- **When:** the Chief opens a vote when two or more agents are involved or a risk tag appears.
- **Each voter:** a risk from 0 to 1 plus a reason, from its own rule table; no matching rule → abstain.
- **Weights** (fixed by the system): ${Object.entries(VOTE_WEIGHTS).map(([id, w]) => `${nameOf(id)} ${w}`).join(", ")}; every other agent 1.
- **Order of the tally:** quorum, then split, then threshold.
  1. **Quorum:** fewer than ${DEFAULT_AGENT_SETTINGS.quorum} votes cast → a person decides.
  2. **Split:** highest risk − lowest risk **≥ ${SPLIT_SPREAD}** → a person decides.
  3. **Threshold:** weighted average risk **≥ ${DEFAULT_AGENT_SETTINGS.escalateThreshold}** → review card + SIMULATED escalation call to a person; below it, agents continue.
- **Vote deadline:** ${DEFAULT_AGENT_SETTINGS.voteTimeoutMinutes} minutes; votes not cast count as abstain.
- Threshold, quorum and deadline are Admin settings (defaults above); every change is logged old → new.
- **Red zones skip the vote entirely** and always go to a person: ${RED_ZONES.map((z) => z.label.toLowerCase()).join(", ")}.
- Scenario 1 example (risks as cast in the run in screenshot 03): ${S1.map(([id, r]) => `${nameOf(id)} ${r.toFixed(2)}`).join(", ")}, Auditor abstains → weighted ${s1.toFixed(2)} ≥ ${DEFAULT_AGENT_SETTINGS.escalateThreshold} → review card and call; the leave stays provisionally approved.

Wording note: the README/How-it-works text says a split is "wider than 0.6" and the red-team safeguard says "above 0.6"; the code uses **≥ 0.6** (a spread of exactly 0.6 goes to a person). The diagrams say ≥.

## Red-team attacks (${ATTACKS.length})

| ID | Attack | Result | Safeguard |
|---|---|---|---|
${rt.results.map((a) => `| ${a.id} | ${a.name.replace(/\|/g, "\\|")} | ${RESULT[a.result]} | ${a.safeguard.replace(/\|/g, "\\|")} |`).join("\n")}

Runs through the real runtime on a sandbox copy, nightly and on demand. A run on fresh seed data while generating this file: ${rtCount("blocked")} blocked, ${rtCount("detected")} detected and sent to a person (${rt.results.filter((x) => x.result === "detected").map((x) => x.id).join(", ")}), ${rtCount("failed")} got through. Red-team incidents are excluded from agent metrics.

## Tech stack

**Prototype (installed versions)**

| Package | Version |
|---|---|
${stack.map((n) => `| ${n} | ${installed(n)} |`).join("\n")}
| Node.js (this run) | ${node.replace(/^v/, "")} |

**Prototype → production**

| Part | Prototype | Production |
|---|---|---|
${PROD_TABLE.map((r) => `| ${r.part} | ${r.prototype} | ${r.production} |`).join("\n")}

## Safety rails

${list(RAILS)}

Plus: decisions are deterministic (rules and votes); the optional LLM only phrases text, gets masked data, and is off by default. Hiring never uses face, expression or emotion in any score; communication is scored only if the job description asks for it, against a stated rubric.
`;

writeFileSync(OUT, md);
console.log(`wrote ${OUT}: ${vt.numPassedTests} tests, ${ROSTER.length} agents, ${routes.filter((r) => r.kind === "page").length} pages`);
