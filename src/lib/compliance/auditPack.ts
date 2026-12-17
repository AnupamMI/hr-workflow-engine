// "Audit in one click": a self-contained pack for a period — every decision (who, role, when, policy version),
// policy versions published, exceptions granted (never their reasons), the compliance calendar, and an integrity
// check of the hash-chained event board. Built in the browser; nothing is uploaded.
import { verifyChain } from "@/lib/agents/board";
import { dateOf } from "@/lib/engine/dates";
import type { AppState, ISODate, ISODateTime, RequestStatus } from "@/lib/engine/types";
import { complianceCalendar, type ComplianceItem } from "./calendar";

export interface AuditPack {
  generatedAt: ISODateTime;
  from: ISODate;
  to: ISODate;
  integrity: { events: number; ok: boolean; brokenAt: number; head: string };
  decisions: Array<{ at: ISODateTime; requestId: string; type: string; employeeId: string; by: string; role: string; to: RequestStatus; policyVersion: string }>;
  policyVersions: Array<{ id: string; at: ISODateTime; by: string; note: string; golden: string; rollbackOf?: string }>;
  exceptions: Array<{ id: string; employeeId: string; ruleId: string; from: ISODate; until: ISODate; approvedBy: string; revoked: boolean }>;
  compliance: ComplianceItem[];
  auditEntries: number;
}

const DECISION: RequestStatus[] = ["approved", "rejected", "completed"];

export function buildAuditPack(state: AppState, from: ISODate, to: ISODate, now: ISODateTime): AuditPack {
  if (from > to) throw new Error("The start date must be before the end date.");
  const inRange = (ts: string) => dateOf(ts) >= from && dateOf(ts) <= to;
  const events = state.agentos.events;
  const chain = verifyChain(events);
  const entries = state.audit.filter((a) => inRange(a.at));
  const decisions = entries
    .filter((a) => a.requestId && a.toStatus && DECISION.includes(a.toStatus))
    .map((a) => {
      const r = state.requests.find((x) => x.id === a.requestId);
      return { at: a.at, requestId: a.requestId!, type: r?.type ?? "", employeeId: r?.employeeId ?? "", by: a.actor.name, role: a.actor.type, to: a.toStatus!, policyVersion: r?.ruleCheck?.policyVersion ?? "v1" };
    })
    .sort((a, b) => a.at.localeCompare(b.at));
  return {
    generatedAt: now,
    from,
    to,
    integrity: { events: events.length, ok: chain.ok, brokenAt: chain.brokenAt, head: events.at(-1)?.hash ?? "(no events)" },
    decisions,
    policyVersions: state.policyBook.versions.filter((v) => inRange(v.at)).map((v) => ({ id: v.id, at: v.at, by: v.by, note: v.note, golden: v.golden ? `${v.golden.passed}/${v.golden.total}` : "—", ...(v.rollbackOf ? { rollbackOf: v.rollbackOf } : {}) })),
    // Reasons are personal; the pack keeps who approved what and for how long.
    exceptions: state.policyBook.exceptions.filter((x) => inRange(x.at)).map((x) => ({ id: x.id, employeeId: x.employeeId, ruleId: x.ruleId, from: x.from, until: x.until, approvedBy: x.approvedBy.name, revoked: !!x.revokedAt })),
    compliance: complianceCalendar(state, now),
    auditEntries: entries.length,
  };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const STATUS_TEXT = { done: "Done", overdue: "OVERDUE", due_soon: "Due soon", upcoming: "Upcoming" } as const;

/** A printable, self-contained HTML page (no scripts, no external files). */
export function auditPackHtml(p: AuditPack, nameOf: (id: string) => string): string {
  const table = (head: string[], rows: string[][]) =>
    `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.length ? rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${head.length}">None in this period.</td></tr>`}</tbody></table>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Audit pack ${esc(p.from)} to ${esc(p.to)} (SAMPLE)</title>
<style>body{font:14px/1.5 system-ui,sans-serif;color:#18212f;max-width:960px;margin:32px auto;padding:0 16px}h1{font-size:22px}h2{font-size:16px;margin-top:28px}table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid #d7dbe3;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f2f4f8}.ok{color:#11733a}.bad{color:#b42318}.note{color:#5b6475;font-size:12px}</style></head><body>
<h1>Audit pack · ${esc(p.from)} to ${esc(p.to)}</h1>
<p class="note">SAMPLE from the No-touch HR demo (synthetic data). Generated ${esc(p.generatedAt)}. Contains metadata only: no message text, no exception or correction reasons, no ID or phone numbers.</p>
<h2>Integrity</h2>
<p class="${p.integrity.ok ? "ok" : "bad"}">${p.integrity.ok ? `Hash chain intact: ${p.integrity.events} events, every link verified.` : `Hash chain BROKEN at event #${p.integrity.brokenAt + 1} of ${p.integrity.events}.`}</p>
<p class="note">Last event hash: <code>${esc(p.integrity.head)}</code>. ${p.auditEntries} activity-log entries in this period.</p>
<h2>Decisions (${p.decisions.length})</h2>
${table(["When", "Request", "Type", "Employee", "Decided by", "Role", "Outcome", "Policy"], p.decisions.map((d) => [d.at.replace("T", " ").slice(0, 16), d.requestId, d.type, nameOf(d.employeeId), d.by, d.role, d.to, d.policyVersion]))}
<h2>Policy versions published (${p.policyVersions.length})</h2>
${table(["Version", "When", "By", "Note", "Golden", "Rollback of"], p.policyVersions.map((v) => [v.id, v.at.replace("T", " ").slice(0, 16), v.by, v.note, v.golden, v.rollbackOf ?? ""]))}
<h2>Policy exceptions granted (${p.exceptions.length})</h2>
${table(["Id", "Employee", "Rule", "From", "Until", "Approved by", "Revoked"], p.exceptions.map((x) => [x.id, nameOf(x.employeeId), x.ruleId, x.from, x.until, x.approvedBy, x.revoked ? "yes" : "no"]))}
<h2>Compliance calendar</h2>
${table(["Due", "Item", "Status", "Detail"], p.compliance.map((c) => [c.due, c.title, STATUS_TEXT[c.status], c.detail ?? ""]))}
</body></html>`;
}
