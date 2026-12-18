// Loading saved demo data safely. localStorage can hold anything: an older version of the app's data, a half-written
// value, or something edited by hand. Old versions are migrated step by step; anything unreadable is replaced by
// fresh demo data, and the caller is told why so it can say so.
import { z } from "zod";
import { defaultFrustrationKeywords, defaultSensitiveTopics } from "@/data/bot";
import { policyFaqs } from "@/data/policy";
import { SCHEMA_VERSION, createSeedState } from "./seed";
import { DEFAULT_TEMPLATES } from "@/data/documentTemplates";
import { issueDocumentInto } from "./documents";
import { emptyAgentOS } from "@/lib/agents/board";
import { initialPolicyBook } from "@/lib/policy/versions";
import { emptyWorkforce, seedAttendanceInto } from "@/lib/workforce/attendance";
import { seedComplianceInto } from "@/lib/compliance/calendar";
import type { AppState, DocumentType } from "./types";

const id = z.string().min(1);
const iso = z.string().min(10);

/** Structural check of the parts the app relies on. Loose: extra fields are kept, not stripped. */
const requestSchema = z.looseObject({
  id,
  type: z.enum(["leave", "document", "joiner", "mover", "leaver", "query"]),
  status: z.enum(["submitted", "pending_approval", "approved", "completed", "rejected"]),
  employeeId: z.string(),
  submittedAt: iso,
  payload: z.looseObject({ kind: z.string() }),
  timeline: z.array(z.looseObject({ stage: z.string(), at: iso })),
  escalations: z.array(z.unknown()),
  exceptionRuleIds: z.array(z.string()),
});

export const appStateSchema = z.looseObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  seededAt: iso,
  seq: z.number().int().nonnegative(),
  companies: z.array(z.looseObject({ id })).min(1),
  departments: z.array(z.looseObject({ id })).min(1),
  employees: z.array(z.looseObject({ id, name: z.string(), companyId: z.string() })).min(1),
  balances: z.record(z.string(), z.looseObject({ annual: z.number(), sick: z.number(), casual: z.number() })),
  holidays: z.array(z.looseObject({ date: z.string(), name: z.string() })),
  policy: z.looseObject({ annualEntitlement: z.looseObject({ annual: z.number() }), noticeExempt: z.array(z.string()) }),
  salaryBands: z.array(z.looseObject({ id })),
  workflows: z.array(z.looseObject({ id, steps: z.array(z.unknown()) })).min(1),
  config: z.looseObject({
    leave: z.looseObject({ autoApproveMaxDays: z.number(), teamClashLimit: z.number(), minNoticeDays: z.number() }),
    documents: z.looseObject({ autoIssue: z.boolean() }),
    sla: z.looseObject({ normalHours: z.number(), urgentHours: z.number() }),
    precedent: z.looseObject({ enabled: z.boolean() }),
  }),
  requests: z.array(requestSchema),
  audit: z.array(z.unknown()),
  integrations: z.array(z.unknown()),
  tasks: z.array(z.looseObject({ id, requestId: z.string(), assignee: z.string() })),
  courses: z.array(z.unknown()),
  documents: z.array(z.looseObject({ employeeId: z.string(), refNo: z.string(), verificationCode: z.string(), body: z.string() })),
  templates: z.record(z.string(), z.looseObject({ title: z.string(), body: z.string() })),
  agentos: z.looseObject({
    events: z.array(z.looseObject({ id, type: z.string(), incidentId: z.string(), idempotencyKey: z.string(), hash: z.string(), prevHash: z.string() })),
    messages: z.array(z.looseObject({ id, from: z.string(), to: z.string(), incidentId: z.string() })),
    actions: z.array(z.looseObject({ key: z.string(), agentId: z.string() })),
    flags: z.array(z.looseObject({ id, kind: z.string() })),
    artifacts: z.array(z.looseObject({ id, kind: z.string() })).default([]),
    cursor: z.looseObject({ audit: z.number(), documents: z.number() }),
    pending: z.array(z.string()),
    policyVersion: z.string(),
    seq: z.number(),
    ballots: z.array(z.looseObject({ id, incidentId: z.string(), status: z.string() })).default([]),
    settings: z
      .looseObject({ escalateThreshold: z.number().min(0).max(1), quorum: z.number().int().min(1), voteTimeoutMinutes: z.number().positive() })
      .default({ escalateThreshold: 0.7, quorum: 2, voteTimeoutMinutes: 15 }),
  }),
  policyBook: z
    .looseObject({
      active: z.string(),
      versions: z.array(z.looseObject({ id, n: z.number(), rules: z.looseObject({}) })).min(1),
      exceptions: z.array(z.looseObject({ id, employeeId: z.string(), ruleId: z.string(), until: z.string() })),
    })
    .optional(),
  workforce: z
    .looseObject({
      attendance: z.array(z.looseObject({ id, employeeId: z.string(), date: z.string(), status: z.string() })),
      regularisations: z.array(z.looseObject({ id, employeeId: z.string(), status: z.string() })),
      seq: z.number(),
      offers: z.array(z.looseObject({ id, employeeId: z.string(), status: z.string() })).default([]),
      temps: z.array(z.looseObject({ id })).default([]),
      expenses: z.array(z.looseObject({ id, employeeId: z.string(), status: z.string() })).default([]),
    })
    .optional(),
  compliance: z
    .looseObject({
      done: z.array(z.looseObject({ itemId: z.string() })),
      acks: z.array(z.looseObject({ employeeId: z.string(), version: z.string() })),
      certificates: z.array(z.looseObject({ id, employeeId: z.string(), expires: z.string() })),
    })
    .optional(),
  itAccounts: z.array(z.looseObject({ employeeId: z.string() })),
  payroll: z.array(z.looseObject({ employeeId: z.string() })),
  dismissedSuggestions: z.array(z.string()),
  hrAvailability: z.record(z.string(), z.unknown()),
  clockOffsetMs: z.number(),
  bot: z.looseObject({ confidenceThreshold: z.number(), faqs: z.array(z.unknown()), sensitiveTopics: z.array(z.unknown()) }),
  conversations: z.array(z.looseObject({ id, employeeId: z.string(), messages: z.array(z.unknown()) })),
  notifications: z.array(z.looseObject({ id, to: z.string(), read: z.boolean() })),
});

type Raw = Record<string, unknown>;

/** One step per version: MIGRATIONS[n] turns version n into version n + 1. */
const MIGRATIONS: Record<number, (s: Raw) => Raw> = {
  // v2 → v3: help bot settings and conversations.
  2: (s) => ({
    ...s,
    schemaVersion: 3,
    bot: {
      confidenceThreshold: 0.55,
      faqs: structuredClone(policyFaqs),
      sensitiveTopics: structuredClone(defaultSensitiveTopics),
      frustrationKeywords: [...defaultFrustrationKeywords],
    },
    conversations: [],
  }),
  // v3 → v4: official statuses (Submitted → Pending Approval → Approved / Rejected → Completed), notifications.
  3: (s) => ({
    ...s,
    schemaVersion: 4,
    notifications: [],
    requests: (s.requests as Array<Record<string, unknown>>).map((r) => ({
      ...r,
      status: r.status === "pending_hr" ? "pending_approval" : r.status === "in_progress" ? "submitted" : r.status,
      ...(r.status === "pending_hr" ? { stage: "approval" } : {}),
    })),
  }),
};

/** v4 → v5: letter templates; issued documents get a reference number, verification code and their text. */
function migrateDocuments(s: Raw): Raw {
  const next = { ...s, schemaVersion: 5, templates: structuredClone(DEFAULT_TEMPLATES), documents: [] as unknown[] } as unknown as AppState;
  for (const d of (s.documents as Array<{ employeeId: string; requestId: string; documentType: DocumentType; issuedAt: string; id: string }>) ?? []) {
    const req = (s.requests as Array<{ id: string; payload?: { purpose?: string } }>).find((r) => r.id === d.requestId);
    const issued = issueDocumentInto(next, { employeeId: d.employeeId, requestId: d.requestId, documentType: d.documentType, purpose: req?.payload?.purpose }, d.issuedAt);
    issued.id = d.id; // keep the old id
  }
  return next as unknown as Raw;
}
MIGRATIONS[4] = migrateDocuments;
// v5 → v6: AgentOS event board (starts empty; the adapter reads existing activity on the first tick).
MIGRATIONS[5] = (s) => ({ ...s, schemaVersion: 6, agentos: emptyAgentOS() });

export const OLDEST_MIGRATABLE = Math.min(...Object.keys(MIGRATIONS).map(Number));

export type LoadResult =
  | { status: "ok"; state: AppState }
  | { status: "migrated"; state: AppState; from: number }
  | { status: "fresh"; state: AppState }
  | { status: "reset"; state: AppState; reason: string };

/** Turn whatever was in storage (raw text, or null) into a usable state. Never throws. */
export function loadState(raw: string | null, now: string): LoadResult {
  if (raw === null || raw === "") return { status: "fresh", state: createSeedState(now) };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return reset(now, "Saved demo data could not be read (it was damaged).");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return reset(now, "Saved demo data was not in the expected format.");

  let data = parsed as Raw;
  const from = typeof data.schemaVersion === "number" ? data.schemaVersion : NaN;
  if (!Number.isInteger(from)) return reset(now, "Saved demo data had no version.");
  if (from > SCHEMA_VERSION) return reset(now, `Saved demo data is from a newer version of the app (v${from}).`);
  if (from < OLDEST_MIGRATABLE) return reset(now, `Saved demo data is from an old version (v${from}) that can't be upgraded.`);

  try {
    for (let v = from; v < SCHEMA_VERSION; v++) data = MIGRATIONS[v](data);
  } catch {
    return reset(now, `Saved demo data (v${from}) could not be upgraded.`);
  }

  const check = appStateSchema.safeParse(data);
  if (!check.success) {
    const where = check.error.issues[0]?.path.join(".") || "data";
    return reset(now, `Saved demo data was damaged (problem at “${where}”).`);
  }
  const state = check.data as unknown as AppState;
  // Added after v6 without a version bump: older saves start their policy history at the current rules.
  if (!state.policyBook) state.policyBook = initialPolicyBook(state.config, state.seededAt);
  if (!state.workforce) {
    state.workforce = emptyWorkforce();
    seedAttendanceInto(state, now);
  }
  if (!state.compliance) seedComplianceInto(state, now);
  return from === SCHEMA_VERSION ? { status: "ok", state } : { status: "migrated", state, from };
}

function reset(now: string, reason: string): LoadResult {
  return { status: "reset", state: createSeedState(now), reason };
}
