"use client";
// Try-it panel for the stateless demo API. Calls this app's own /api routes; nothing leaves the site.
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { DEMO_WEBHOOK_KEY } from "@/lib/api/keys";
import { Badge, Button, Card } from "./ui";

interface Call {
  label: string;
  method: "GET" | "POST";
  path: string;
  status: number;
  ms: number;
  body: unknown;
}

const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x.toISOString().slice(0, 10);
};

/** Show the response, but fold the big `state` into a one-line note. */
function display(body: unknown): string {
  if (body && typeof body === "object" && "state" in body) {
    const { state, ...rest } = body as { state: { requests?: unknown[] } };
    return JSON.stringify({ ...rest, state: `{ …demo data, ${state?.requests?.length ?? 0} requests… }` }, null, 2);
  }
  return JSON.stringify(body, null, 2);
}

/** Call the API and time it (outside the component, so render stays pure). */
async function timedFetch(method: string, path: string, body: unknown, headers: Record<string, string>) {
  const t0 = performance.now();
  const res = await fetch(path, {
    method,
    headers: body ? { "content-type": "application/json", ...headers } : headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json: unknown = await res.json().catch(() => ({ error: "Response was not JSON." }));
  return { status: res.status, ok: res.ok, json, ms: Math.round(performance.now() - t0) };
}

export function ApiTryIt() {
  const [calls, setCalls] = useState<Call[]>([]);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<{ requestId?: string; state?: unknown }>({});

  async function run(label: string, method: "GET" | "POST", path: string, body?: unknown, headers: Record<string, string> = {}) {
    setBusy(true);
    try {
      const { status, ok, json, ms } = await timedFetch(method, path, body, headers);
      if (ok && path.startsWith("/api/requests") && json && typeof json === "object" && "state" in json) {
        setLast({ requestId: (json as { request?: { id?: string } }).request?.id, state: (json as { state: unknown }).state });
      }
      setCalls((c) => [{ label, method, path, status, ms, body: json }, ...c].slice(0, 8));
    } finally {
      setBusy(false);
    }
  }

  // Dates are built on click (a 7-working-day leave about five weeks out), never during render.
  const leave = () => ({ type: "leave", employeeId: "e04", leaveType: "annual", startDate: addDays(new Date(), 35), endDate: addDays(new Date(), 43), reason: "Family trip" });
  const needsRequest = !last.requestId;

  const tries: Array<{ label: string; hint: string; go: () => void; disabled?: boolean }> = [
    { label: "Health", hint: "GET /api/health", go: () => run("Health", "GET", "/api/health") },
    { label: "Create leave", hint: "POST /api/requests (7 days → manager)", go: () => run("Create leave", "POST", "/api/requests", leave()) },
    {
      label: "Approve it",
      hint: "POST /api/requests/decision",
      disabled: needsRequest,
      go: () => run("Approve it", "POST", "/api/requests/decision", { requestId: last.requestId, decision: "approve", state: last.state }),
    },
    {
      label: "Reject, no comment",
      hint: "expect 400",
      disabled: needsRequest,
      go: () => run("Reject, no comment", "POST", "/api/requests/decision", { requestId: last.requestId, decision: "reject", comment: "", state: last.state }),
    },
    { label: "Invalid input", hint: "expect 400", go: () => run("Invalid input", "POST", "/api/requests", { ...leave(), leaveType: "holiday", endDate: "soon" }) },
    {
      label: "Webhook, wrong key",
      hint: "expect 401",
      go: () => run("Webhook, wrong key", "POST", "/api/webhooks/inbound", { event: "document.requested", data: { employeeId: "e04", documentType: "salary_certificate" } }, { "x-api-key": "wrong" }),
    },
    {
      label: "Webhook, demo key",
      hint: "expect 202",
      go: () =>
        run("Webhook, demo key", "POST", "/api/webhooks/inbound", { event: "document.requested", data: { employeeId: "e04", documentType: "salary_certificate" } }, { "x-api-key": DEMO_WEBHOOK_KEY }),
    },
  ];

  return (
    <Card title="Try it" action={calls.length ? <button type="button" className="text-xs text-slate-500 hover:text-slate-800" onClick={() => setCalls([])}>Clear</button> : undefined}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tries.map((t) => (
          <Button
            key={t.label}
            variant={t.label.startsWith("Create") ? "primary" : "secondary"}
            size="sm"
            disabled={busy || t.disabled}
            onClick={t.go}
            title={t.disabled ? "Create a leave first" : t.hint}
            className="flex-col !items-start !gap-0 text-left"
            data-testid={`try-${t.label.toLowerCase().replace(/[^a-z]+/g, "-")}`}
          >
            <span>{t.label}</span>
            <span className="text-[11px] font-normal opacity-70">{t.hint}</span>
          </Button>
        ))}
      </div>
      <ul className="mt-4 space-y-3" aria-live="polite">
        <AnimatePresence initial={false}>
          {calls.map((c, i) => (
            <motion.li
              key={calls.length - i}
              layout
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="rounded-xl bg-slate-900/[0.03] p-3 ring-1 ring-slate-900/5"
              data-testid="api-call"
            >
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                <Badge tone={c.status < 300 ? "green" : c.status < 500 ? "amber" : "red"}>{c.status}</Badge>
                <span className="font-mono text-slate-700">
                  {c.method} {c.path}
                </span>
                <span className="text-slate-500">· {c.label} · {c.ms} ms</span>
              </div>
              <pre className="max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">{display(c.body)}</pre>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {!calls.length && <p className="mt-4 text-sm text-slate-500">Press a button to call the API. Start with “Create leave”, then “Approve it”.</p>}
    </Card>
  );
}
