// MCP server (read-only, permission-checked) at /api/mcp, using the official MCP TypeScript SDK over streamable
// HTTP in stateless mode: every request is answered on its own, with JSON responses.
//
// Auth: an API key in "Authorization: Bearer <key>" (or "x-api-key"). Each demo key acts as one synthetic person
// with that role's scope (employee = own data, manager = team, HR = everyone). Data leaves the app here, usually
// to an AI model, so names become initials and salary and contact details are never returned. Every call is
// recorded in the access log (who, which tool, how many rows, result); the data itself is not logged.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { renderFaq } from "@/lib/engine/bot";
import { createSeedState } from "@/lib/engine";
import type { AppState, RequestStatus, RequestType } from "@/lib/engine/types";
import { REPORTS, ReportAccessError, buildTable, canExport, toCSV, type ReportId, type Viewer } from "@/lib/reports";
import { MCP_DEMO_KEYS } from "./keys";
import { clientOf, keyEquals, rateLimit, recordAccess } from "./secure";

export const MCP_TOOLS = ["list_employees", "get_requests", "run_report", "get_policy_section"] as const;
export const MCP_LIMIT = 60;

interface Principal {
  label: string;
  viewer: Viewer;
}

/** Look up the presented key (constant-time compare against each demo key). */
export function principalFor(request: Request): Principal | null {
  const auth = request.headers.get("authorization");
  const presented = auth?.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : request.headers.get("x-api-key");
  for (const [key, p] of Object.entries(MCP_DEMO_KEYS)) {
    if (keyEquals(presented, key)) return { label: p.label, viewer: { role: p.role, id: p.id, name: p.label } };
  }
  return null;
}

type ToolResult = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

const ok = (data: unknown): ToolResult => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });
const refuse = (message: string): ToolResult => ({ content: [{ type: "text", text: message }], isError: true });

/** Run a tool body with the permission check, masking and access log around it. */
function audited(principal: Principal, tool: string, run: () => { result: ToolResult; rows: number }): ToolResult {
  try {
    const { result, rows } = run();
    recordAccess({ channel: "mcp", principal: principal.label, action: tool, rows, outcome: result.isError ? "denied" : "ok" });
    return result;
  } catch (e) {
    const denied = e instanceof ReportAccessError;
    recordAccess({ channel: "mcp", principal: principal.label, action: tool, rows: 0, outcome: denied ? "denied" : "error" });
    return refuse(denied ? e.message : "The tool failed. Nothing was changed (the server is read-only).");
  }
}

/** Rows of a table as objects keyed by column header. */
function records(t: ReturnType<typeof buildTable>) {
  return t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c.header, r[i]])));
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

export function buildMcpServer(principal: Principal, state: AppState, now: string): McpServer {
  const server = new McpServer(
    { name: "pravah-hr", version: "1.0.0" },
    {
      instructions:
        "Read-only access to Pravah's synthetic HR demo data, limited to the API key's role (employee: own data; manager: their team; HR: everyone). Names are initials; salary and contact details are never returned.",
    },
  );
  const v = principal.viewer;
  const base = { now, channel: "mcp" as const };

  server.registerTool(
    "list_employees",
    {
      title: "List employees",
      description: "People you may see (your scope), with id, initials, title, department, manager id, location, band and status. Optional department filter.",
      inputSchema: { department: z.string().max(60).optional().describe("Department name, e.g. Engineering") },
      annotations: READ_ONLY,
    },
    ({ department }) =>
      audited(principal, "list_employees", () => {
        const t = buildTable(state, "employees", v, base);
        let rows = records(t).map((r) => ({ id: r["Employee ID"], initials: r["Name"], title: r["Title"], department: r["Department"], managerId: r["Manager ID"], location: r["Location"], band: r["Band"], status: r["Status"] }));
        if (department) rows = rows.filter((r) => String(r.department).toLowerCase() === department.toLowerCase());
        return { result: ok({ scope: t.scopeLabel, count: rows.length, employees: rows, note: t.notes.at(-1) }), rows: rows.length };
      }),
  );

  server.registerTool(
    "get_requests",
    {
      title: "Get requests",
      description: "HR requests in your scope, newest first: id, type, what it is about, status, outcome, submitted/completed (IST). Never includes text people typed.",
      inputSchema: {
        status: z.enum(["submitted", "pending_approval", "approved", "rejected", "completed"]).optional(),
        type: z.enum(["leave", "document", "joiner", "mover", "leaver", "query"]).optional(),
        limit: z.number().int().min(1).max(50).default(20),
      },
      annotations: READ_ONLY,
    },
    ({ status, type, limit }) =>
      audited(principal, "get_requests", () => {
        const t = buildTable(state, "requests", v, { ...base, filter: { status: status as RequestStatus | undefined, type: type as RequestType | undefined } });
        const rows = records(t).slice(0, limit);
        return { result: ok({ scope: t.scopeLabel, total: t.rows.length, returned: rows.length, requests: rows }), rows: rows.length };
      }),
  );

  server.registerTool(
    "run_report",
    {
      title: "Run a report",
      description: "Run a report template and get it as CSV: headcount, attendance_exceptions, leave_liability, hiring_funnel. HR sees everything; a manager gets team-level headcount and attendance exceptions.",
      inputSchema: { name: z.enum(["headcount", "attendance_exceptions", "leave_liability", "hiring_funnel"]) },
      annotations: READ_ONLY,
    },
    ({ name }) =>
      audited(principal, `run_report:${name}`, () => {
        if (!canExport(name, v.role)) return { result: refuse(`This key's role may not run the ${REPORTS[name as ReportId].title.toLowerCase()} report.`), rows: 0 };
        const t = buildTable(state, name as ReportId, v, base);
        return { result: ok({ report: t.title, scope: t.scopeLabel, rows: t.rows.length, notes: t.notes, csv: toCSV(t) }), rows: t.rows.length };
      }),
  );

  server.registerTool(
    "get_policy_section",
    {
      title: "Get a policy section",
      description: "HR policy text (with the current rule values filled in). Pass a section id such as LV-2, or words to search for. Leave both empty to list sections.",
      inputSchema: { id: z.string().max(20).optional(), query: z.string().max(100).optional() },
      annotations: READ_ONLY,
    },
    ({ id, query }) =>
      audited(principal, "get_policy_section", () => {
        const faqs = state.bot.faqs;
        if (!id && !query) {
          const list = faqs.map((f) => ({ id: f.id, section: f.section, title: f.title }));
          return { result: ok({ sections: list }), rows: list.length };
        }
        const q = query?.toLowerCase();
        const hits = faqs.filter((f) => (id ? f.id.toLowerCase() === id.toLowerCase() : [f.section, f.title, f.answer, ...f.keywords].some((s) => s.toLowerCase().includes(q!)))).slice(0, 5);
        if (!hits.length) return { result: refuse("No policy section matches. Call get_policy_section with no arguments to list them."), rows: 0 };
        return { result: ok({ sections: hits.map((f) => ({ id: f.id, section: f.section, title: f.title, text: renderFaq(f, state, now) })) }), rows: hits.length };
      }),
  );

  return server;
}

function jsonError(status: number, message: string, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32001, message }, id: null }), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...extra },
  });
}

/** Handle one MCP request (POST JSON-RPC; GET/DELETE are refused in stateless mode by the SDK). */
export async function mcpHandler(request: Request, now = new Date().toISOString()): Promise<Response> {
  const wait = rateLimit(`mcp:${clientOf(request)}`, MCP_LIMIT, 60_000);
  if (wait > 0) {
    recordAccess({ channel: "mcp", principal: "anyone", action: "request", rows: 0, outcome: "rate_limited" }, now);
    return jsonError(429, `Too many requests: at most ${MCP_LIMIT} a minute.`, { "retry-after": String(wait) });
  }
  const principal = principalFor(request);
  if (!principal) {
    recordAccess({ channel: "mcp", principal: "no valid key", action: "request", rows: 0, outcome: "denied" }, now);
    return jsonError(401, "Send an API key: Authorization: Bearer <key>. Demo keys are on Platform → API & keys.", { "www-authenticate": 'Bearer realm="pravah-mcp"' });
  }
  const server = buildMcpServer(principal, createSeedState(now), now);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    // Stateless: nothing is kept between requests.
    void server.close();
  }
}
