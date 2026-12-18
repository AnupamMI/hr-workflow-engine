// The API page body: endpoints, the demo keys, a try-it panel, curl examples, the MCP server and the access log.
import { ApiTryIt } from "@/components/ApiTryIt";
import { Card, PageHeader, SimulatedTag } from "@/components/ui";
import { DEMO_READ_KEY, DEMO_WEBHOOK_KEY, MCP_DEMO_KEYS } from "@/lib/api/keys";
import { AccessLogCard } from "./AccessLogCard";

const ENDPOINTS = [
  { method: "GET", path: "/api/health", what: "Is the API up?", codes: "200" },
  { method: "POST", path: "/api/requests", what: "Submit a leave or document request. The rules decide at once.", codes: "201 · 400 · 409 · 422" },
  { method: "POST", path: "/api/requests/decision", what: "The step owner approves or rejects. Rejecting needs a comment.", codes: "200 · 400 · 404 · 409 · 422" },
  { method: "POST", path: "/api/events", what: "Another system pushes an event: leave.requested, document.requested or expense.submitted. Needs the x-api-key header.", codes: "202 · 400 · 401 · 409 · 422" },
  { method: "POST", path: "/api/webhooks/inbound", what: "Earlier name of /api/events (kept so old callers still work).", codes: "202 · 400 · 401" },
  { method: "GET", path: "/api/reports/<name>.csv", what: "Google Sheets feed for =IMPORTDATA: headcount, attendance-exceptions, leave-liability, hiring-funnel. Read-only, masked, ?key= read key, 30 a minute.", codes: "200 · 401 · 404 · 429" },
  { method: "POST", path: "/api/mcp", what: "MCP server (streamable HTTP): list_employees, get_requests, run_report, get_policy_section. Bearer API key; scoped to the key's role.", codes: "200 · 401 · 429" },
  { method: "GET", path: "/api/access-log", what: "Who used the Sheets feed and the MCP server: key label, tool or report, rows, result. No data. ?key= read key.", codes: "200 · 401" },
];

const MCP_CONFIG = `# Claude Code
claude mcp add --transport http pravah https://<your-host>/api/mcp \\
  --header "Authorization: Bearer demo-mcp-hr"

# Any client that takes a JSON config with remote HTTP servers
{
  "mcpServers": {
    "pravah": {
      "type": "http",
      "url": "https://<your-host>/api/mcp",
      "headers": { "Authorization": "Bearer demo-mcp-hr" }
    }
  }
}

# Or by hand: list the tools
curl -X POST https://<your-host>/api/mcp \\
  -H "authorization: Bearer demo-mcp-hr" \\
  -H "content-type: application/json" \\
  -H "accept: application/json, text/event-stream" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`;

const EXAMPLE = `curl -X POST /api/requests \\
  -H "content-type: application/json" \\
  -d '{"type":"leave","employeeId":"e04","leaveType":"annual",
       "startDate":"2027-01-18","endDate":"2027-01-26"}'

# → 201 { "request": { "statusName": "Pending Approval",
#        "nextTask": { "owner": "Priya Sharma", ... } }, "state": {...} }

curl -X POST /api/requests/decision \\
  -H "content-type: application/json" \\
  -d '{"requestId":"REQ-…","decision":"approve","state":{…state from above…}}'

curl -X POST /api/events \\
  -H "x-api-key: ${DEMO_WEBHOOK_KEY}" -H "content-type: application/json" \\
  -H "Idempotency-Key: 3f6c1e2a-7d1b-4c55-9a0e-8b2f9d6c1a77" \\
  -d '{"event":"expense.submitted",
       "data":{"employeeId":"e04","amount":900,"category":"meals",
               "spentOn":"2026-12-15","receipt":"bill.jpg"}}'

# Send the same call again with the same Idempotency-Key: you get the first
# response back (header idempotent-replayed: true), not a second expense.`;

/** API reference + try-it + examples (Platform portal). */
export function ApiDocs() {
  return (
    <>
      <PageHeader
        title="API"
        subtitle="A small stateless REST API over the same workflow engine."
        help="Stateless: the server keeps no HR data (only Idempotency-Key replies, in memory for 15 minutes). Each call starts from the demo data, or from the state you send back from an earlier call. The request endpoints log nothing; the Sheets feed and MCP server keep an access log in memory (metadata only)."
      />
      <div className="space-y-4">
        <Card title={<span className="flex items-center gap-2">Endpoints <SimulatedTag>demo</SimulatedTag></span>}>
          <ul className="divide-y divide-slate-900/5">
            {ENDPOINTS.map((e) => (
              <li key={e.path} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                <span className="w-60 shrink-0 font-mono text-sm">
                  <span className={e.method === "GET" ? "text-emerald-700" : "text-indigo-700"}>{e.method}</span> <span className="text-slate-900">{e.path}</span>
                </span>
                <span className="flex-1 text-sm text-slate-700">{e.what}</span>
                <span className="text-xs tabular-nums text-slate-500">{e.codes}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">
            Stateless: send back the <code className="font-mono">state</code> from one call to the next. Webhook demo key: <code className="font-mono">{DEMO_WEBHOOK_KEY}</code> (set{" "}
            <code className="font-mono">HR_DEMO_WEBHOOK_KEY</code> to change it).
          </p>
          <p className="mt-2 text-xs text-slate-500">
            <strong className="text-slate-700">Idempotency-Key</strong> (optional, any POST): retrying with the same key and body returns the first response instead of doing the work again. Same key with a
            different body → 422; while the first call is still running → 409. The prototype keeps keys in this server&apos;s memory for 15 minutes; production would use Redis shared by every instance.
          </p>
        </Card>
        <ApiTryIt />
        <Card title="Examples">
          <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs leading-relaxed text-slate-100">{EXAMPLE}</pre>
        </Card>
        <Card title="MCP server (read-only)">
          <div className="space-y-3 text-sm text-slate-700" data-testid="mcp-panel">
            <p>
              Connect an MCP client (an AI assistant or the MCP Inspector) to <code className="font-mono">/api/mcp</code>. Built with the official MCP TypeScript SDK, streamable HTTP, stateless. Four tools, all
              read-only: <code className="font-mono">list_employees</code>, <code className="font-mono">get_requests</code>, <code className="font-mono">run_report</code>,{" "}
              <code className="font-mono">get_policy_section</code>.
            </p>
            <ul className="list-disc space-y-1 pl-5 text-xs text-slate-600">
              <li>Each demo key acts as one synthetic person, with that role&apos;s scope: employee = own data, manager = team, HR = everyone. A tool the role may not use is refused.</li>
              <li>Data leaves the app here, so names are initials and salary and contact details are never returned. Typed text (reasons, chat messages) is never included.</li>
              <li>Every call goes in the access log below: key label, tool, rows, result. Not the data. 60 calls a minute.</li>
              <li>Synthetic seed data (the server keeps no HR data). Production would use OAuth per user instead of shared demo keys.</li>
            </ul>
            <div className="-mx-1 overflow-x-auto">
              <table className="w-full min-w-[28rem] text-left text-xs">
                <thead className="text-slate-500">
                  <tr>
                    <th className="px-1 py-1 font-medium">Demo key</th>
                    <th className="px-1 py-1 font-medium">Acts as</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/5 font-mono">
                  {Object.entries(MCP_DEMO_KEYS).map(([key, p]) => (
                    <tr key={key}>
                      <td className="px-1 py-1.5 text-slate-900">{key}</td>
                      <td className="px-1 py-1.5 text-slate-600">
                        {p.role} · {p.id}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs leading-relaxed text-slate-100">{MCP_CONFIG}</pre>
            <p className="text-xs text-slate-500">
              Google Sheets feed key: <code className="font-mono">{DEMO_READ_KEY}</code> (set <code className="font-mono">PRAVAH_READ_KEY</code> to change it). The formula is on Admin → Reports.
            </p>
          </div>
        </Card>
        <AccessLogCard readKey={DEMO_READ_KEY} />
      </div>
    </>
  );
}
