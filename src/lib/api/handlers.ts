// Stateless REST API for the demo. The server keeps no HR data: each call starts from the seeded demo data,
// or from the `state` the caller sends back (the `state` returned by an earlier call). Nothing is logged.
// The one exception is the Idempotency-Key cache (memory only, 15 minutes) so retries don't create duplicates.
import { z } from "zod";
import {
  createSeedState,
  decideException,
  loadState,
  nextTask,
  STATUS_NAMES,
  submitDocument,
  submitLeave,
  SCHEMA_VERSION,
  type AppState,
  type EngineContext,
  type HRRequest,
} from "@/lib/engine";
import { isValidISODate } from "@/lib/engine/dates";
import { submitExpense } from "@/lib/workforce/finance";
import { EXPENSE_CATEGORIES } from "@/data/workforce";
import { withIdempotency } from "./idempotency";

import { DEMO_WEBHOOK_KEY } from "./keys";

export { DEMO_WEBHOOK_KEY };
const webhookKey = () => process.env.HR_DEMO_WEBHOOK_KEY || DEMO_WEBHOOK_KEY;

const MAX_BODY_BYTES = 2_000_000;

const isoDate = z.string().refine(isValidISODate, "Use a date like 2027-01-25.");
const isoDateTime = z.iso.datetime({ offset: true });
const id = z.string().trim().min(1).max(40);

const leaveBody = z
  .object({
    type: z.literal("leave"),
    employeeId: id,
    leaveType: z.enum(["annual", "sick", "casual"]),
    startDate: isoDate,
    endDate: isoDate,
    reason: z.string().trim().max(300).optional(),
    emergency: z.boolean().optional(),
    emergencyKind: z.enum(["medical", "family", "accident"]).optional(),
  })
  .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "The end date can't be before the start date." });

const documentBody = z.object({
  type: z.literal("document"),
  employeeId: id,
  documentType: z.enum(["salary_certificate", "experience_letter", "offer_letter", "relieving_letter", "noc"]),
  purpose: z.string().trim().max(200).optional(),
});

const common = z.object({ state: z.unknown().optional(), now: isoDateTime.optional() });
const requestType = z.object({ type: z.enum(["leave", "document"], { message: "type must be “leave” or “document”." }) });

export const decisionSchema = z.object({
  requestId: id,
  decision: z.enum(["approve", "reject"]),
  comment: z.string().trim().max(500).default(""),
  /** Who decides. Defaults to the owner of the current step. */
  actorId: id.optional(),
  state: z.unknown(),
  now: isoDateTime.optional(),
});

export const EVENT_TYPES = ["leave.requested", "document.requested", "expense.submitted"] as const;

const expenseData = z.object({
  employeeId: id,
  amount: z.number().int().positive().max(100_000),
  category: z.enum(EXPENSE_CATEGORIES),
  spentOn: isoDate,
  note: z.string().trim().max(200).default(""),
  receipt: z.string().trim().min(1, "Give the receipt file name.").max(120),
});

export const webhookSchema = z.object({
  event: z.enum(EVENT_TYPES, { message: `event must be one of: ${EVENT_TYPES.join(", ")}.` }),
  data: z.record(z.string(), z.unknown()),
  state: z.unknown().optional(),
  now: isoDateTime.optional(),
});

type RequestInput = z.infer<typeof leaveBody> | z.infer<typeof documentBody>;

/** Validate against the chosen type's own schema, so every wrong field is named. */
function parseInput(type: "leave" | "document", raw: unknown): RequestInput {
  return type === "leave" ? parse(leaveBody, raw) : parse(documentBody, raw);
}

class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

async function readText(req: Request): Promise<string> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY_BYTES) throw new ApiError(413, "Body too large (max 2 MB).");
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) throw new ApiError(413, "Body too large (max 2 MB).");
  return text;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "Body must be JSON.");
  }
}

/** Read the body once, then run the endpoint at most once per Idempotency-Key. */
function post(route: string, req: Request, fn: (raw: unknown) => Promise<Response>): Promise<Response> {
  return handle(async () => {
    const text = await readText(req);
    return withIdempotency(route, req, text, () => handle(() => fn(parseJson(text))));
  });
}

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) {
    throw new ApiError(
      400,
      "Invalid input.",
      r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  return r.data;
}

function stateFrom(raw: unknown, now: string, required: boolean): AppState {
  if (raw === undefined || raw === null) {
    if (required) throw new ApiError(400, "Send the `state` returned by an earlier call (the API is stateless).");
    return createSeedState(now);
  }
  const r = loadState(JSON.stringify(raw), now);
  if (r.status !== "ok" && r.status !== "migrated") throw new ApiError(400, "`state` is not valid demo data.");
  return r.state;
}

function summary(state: AppState, req: HRRequest, now: string) {
  const task = nextTask(state, req, now);
  return {
    id: req.id,
    type: req.type,
    employeeId: req.employeeId,
    status: req.status,
    statusName: STATUS_NAMES[req.status],
    priority: req.priority,
    ...(req.outcome ? { outcome: req.outcome } : {}),
    needsPerson: req.exceptionRuleIds,
    ...(task ? { nextTask: { step: task.step, owner: task.owner, ownerId: task.ownerId, dueAt: task.dueAt ?? null } } : {}),
  };
}

function employeeCtx(state: AppState, employeeId: string, now: string): EngineContext {
  const e = state.employees.find((x) => x.id === employeeId);
  if (!e) throw new ApiError(400, `Unknown employee “${employeeId}”.`);
  return { now, actor: { type: "employee", id: e.id, name: e.name } };
}

function create(state: AppState, input: RequestInput, now: string) {
  const ctx = employeeCtx(state, input.employeeId, now);
  try {
    const result =
      input.type === "leave"
        ? submitLeave(state, { employeeId: input.employeeId, leaveType: input.leaveType, startDate: input.startDate, endDate: input.endDate, reason: input.reason, emergency: input.emergency, emergencyKind: input.emergencyKind }, ctx)
        : submitDocument(state, { employeeId: input.employeeId, documentType: input.documentType, purpose: input.purpose }, ctx);
    const req = result.state.requests.find((r) => r.id === result.requestId)!;
    return { request: summary(result.state, req, now), state: result.state };
  } catch (e) {
    throw new ApiError(400, e instanceof Error ? e.message : "Could not create the request.");
  }
}

async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError) return json(e.status, { error: e.message, ...(e.details ? { details: e.details } : {}) });
    return json(500, { error: "Something went wrong." });
  }
}

/** Constant-time string compare, so the key can't be guessed from response timing. */
function sameKey(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

// ---- Endpoints ----------------------------------------------------------------------------------

export function health(): Response {
  return json(200, { ok: true, service: "No-touch HR demo API", stateless: true, schemaVersion: SCHEMA_VERSION, time: new Date().toISOString() });
}

/** POST /api/requests: submit a leave or document request; the rules decide straight away. */
export function createRequest(req: Request): Promise<Response> {
  return post("requests", req, async (raw) => {
    const { type } = parse(requestType, raw);
    const input = parseInput(type, raw);
    const { state: rawState, now: at } = parse(common, raw);
    const now = at ?? new Date().toISOString();
    return json(201, create(stateFrom(rawState, now, false), input, now));
  });
}

/** POST /api/requests/decision: the step owner approves or rejects. Rejecting needs a comment. */
export function decideRequest(req: Request): Promise<Response> {
  return post("decision", req, async (raw) => {
    const body = parse(decisionSchema, raw);
    if (body.decision === "reject" && !body.comment) {
      throw new ApiError(400, "Invalid input.", [{ path: "comment", message: "Add a comment saying why it is rejected." }]);
    }
    const now = body.now ?? new Date().toISOString();
    const state = stateFrom(body.state, now, true);
    const target = state.requests.find((r) => r.id === body.requestId);
    if (!target) throw new ApiError(404, `No request “${body.requestId}” in this state.`);
    const actorId = body.actorId ?? target.assignee?.id;
    const actorEmp = state.employees.find((e) => e.id === actorId);
    if (!actorEmp) throw new ApiError(400, "Nobody can decide this request right now.");
    const role = target.assignee?.id === actorEmp.id && /manager/.test(target.assignee.role) ? "manager" : "hr";
    let next: AppState;
    try {
      next = decideException(state, { requestId: body.requestId, decision: body.decision, comment: body.comment }, { now, actor: { type: role, id: actorEmp.id, name: actorEmp.name } });
    } catch (e) {
      throw new ApiError(400, e instanceof Error ? e.message : "Could not decide the request.");
    }
    const updated = next.requests.find((r) => r.id === body.requestId)!;
    return json(200, { request: summary(next, updated, now), state: next });
  });
}

/**
 * POST /api/events: another system (an HRMS, a chat bot, a mobile app) pushes an event. Needs the x-api-key header.
 * (POST /api/webhooks/inbound is the same endpoint under its earlier name.)
 */
export function postEvent(req: Request): Promise<Response> {
  const key = req.headers.get("x-api-key") ?? "";
  if (!sameKey(key, webhookKey())) return Promise.resolve(json(401, { error: "Missing or wrong x-api-key." }));
  return post("events", req, async (raw) => {
    const body = parse(webhookSchema, raw);
    const now = body.now ?? new Date().toISOString();
    const state = stateFrom(body.state, now, false);
    if (body.event === "expense.submitted") {
      const d = parse(expenseData, body.data);
      const ctx = employeeCtx(state, d.employeeId, now);
      let next: AppState;
      try {
        next = submitExpense(state, { amount: d.amount, category: d.category, spentOn: d.spentOn, note: d.note, receipt: d.receipt }, ctx);
      } catch (e) {
        throw new ApiError(400, e instanceof Error ? e.message : "Could not submit the expense.");
      }
      const x = next.workforce.expenses.at(-1)!;
      return json(202, { accepted: true, event: body.event, expense: { id: x.id, status: x.status, checks: x.checks }, state: next });
    }
    const type = body.event === "leave.requested" ? "leave" : "document";
    const input = parseInput(type, { ...body.data, type });
    return json(202, { accepted: true, event: body.event, ...create(state, input, now) });
  });
}

export const inboundWebhook = postEvent;
