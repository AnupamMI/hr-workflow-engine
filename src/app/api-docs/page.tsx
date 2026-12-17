import type { Metadata } from "next";
import { ApiTryIt } from "@/components/ApiTryIt";
import { Card, PageHeader, SimulatedTag } from "@/components/ui";
import { DEMO_WEBHOOK_KEY } from "@/lib/api/keys";

export const metadata: Metadata = { title: "API · No-touch HR" };

const ENDPOINTS = [
  { method: "GET", path: "/api/health", what: "Is the API up?", codes: "200" },
  { method: "POST", path: "/api/requests", what: "Submit a leave or document request. The rules decide at once.", codes: "201 · 400" },
  { method: "POST", path: "/api/requests/decision", what: "The step owner approves or rejects. Rejecting needs a comment.", codes: "200 · 400 · 404" },
  { method: "POST", path: "/api/webhooks/inbound", what: "Another system pushes an event. Needs the x-api-key header.", codes: "202 · 400 · 401" },
];

const EXAMPLE = `curl -X POST /api/requests \\
  -H "content-type: application/json" \\
  -d '{"type":"leave","employeeId":"e04","leaveType":"annual",
       "startDate":"2027-01-18","endDate":"2027-01-26"}'

# → 201 { "request": { "statusName": "Pending Approval",
#        "nextTask": { "owner": "Priya Sharma", ... } }, "state": {...} }

curl -X POST /api/requests/decision \\
  -H "content-type: application/json" \\
  -d '{"requestId":"REQ-…","decision":"approve","state":{…state from above…}}'

curl -X POST /api/webhooks/inbound \\
  -H "x-api-key: ${DEMO_WEBHOOK_KEY}" -H "content-type: application/json" \\
  -d '{"event":"document.requested",
       "data":{"employeeId":"e04","documentType":"salary_certificate"}}'`;

export default function Page() {
  return (
    <>
      <PageHeader
        title="API"
        subtitle="A small stateless REST API over the same workflow engine."
        help="Stateless: the server keeps nothing. Each call starts from the demo data, or from the state you send back from an earlier call. Nothing is logged."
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
        </Card>
        <ApiTryIt />
        <Card title="Examples">
          <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs leading-relaxed text-slate-100">{EXAMPLE}</pre>
        </Card>
      </div>
    </>
  );
}
