// One-click documents: templates with {{placeholders}}, filled from employee data, with a reference number and a
// verification code. Everything here is SAMPLE output for a demo. The PDF itself is drawn in the browser.
import { DEFAULT_TEMPLATES } from "@/data/documentTemplates";
import { dateOf, humanDate } from "./dates";
import { audit, getEmployee as findEmployee, nextId } from "./internal";
import type { AppState, DocumentTemplate, DocumentType, EngineContext, IssuedDocument, ISODateTime } from "./types";

export const DOCUMENT_TYPES: DocumentType[] = ["salary_certificate", "experience_letter", "offer_letter", "relieving_letter", "noc"];

export const DOCUMENT_INFO: Record<DocumentType, { short: string; approval: "auto" | "hr" }> = {
  salary_certificate: { short: "For a loan, visa or rental. Issued at once.", approval: "auto" },
  experience_letter: { short: "Proof of your time here. HR approves first.", approval: "hr" },
  offer_letter: { short: "A copy of your offer letter. Issued at once.", approval: "auto" },
  relieving_letter: { short: "Confirms your exit date. HR approves first.", approval: "hr" },
  noc: { short: "No objection for a visa, studies or a side project. Issued at once.", approval: "auto" },
};

export const PLACEHOLDERS: Array<{ key: string; label: string }> = [
  { key: "name", label: "Employee name" },
  { key: "employeeId", label: "Employee ID" },
  { key: "role", label: "Job title" },
  { key: "department", label: "Department" },
  { key: "company", label: "Company" },
  { key: "city", label: "Office city" },
  { key: "joinedOn", label: "Joining date" },
  { key: "lastDay", label: "Last working day" },
  { key: "ctcMasked", label: "Annual CTC (masked)" },
  { key: "purpose", label: "Purpose given" },
  { key: "date", label: "Date of issue" },
  { key: "refNo", label: "Reference number" },
];

function getEmployee(state: AppState, id: string) {
  const e = findEmployee(state, id);
  if (!e) throw new Error(`Unknown employee ${id}.`);
  return e;
}

export const SIGNATORY = "Authorised signatory (sample)";

/**
 * Letters are issued by a fictional company, never on a real company's letterhead: the demo's company names are
 * only labels, and a letter that names a real employer could be passed off as genuine.
 */
export const LETTER_ISSUER = { name: "Acme Ventures Pvt. Ltd.", code: "ACV", note: "Fictional sample company · not a real document" };

export function templateFor(state: AppState, type: DocumentType): DocumentTemplate {
  return state.templates?.[type] ?? DEFAULT_TEMPLATES[type];
}

/** CTC with only the leading lakhs digits shown, e.g. ₹18,XX,XXX per year. Full salary never appears on a letter. */
export function maskCTC(amount: number): string {
  const full = Math.round(amount).toLocaleString("en-IN");
  const [head, ...rest] = full.split(",");
  return `₹${[head, ...rest.map((g) => g.replace(/\d/g, "X"))].join(",")} per year`;
}

/** Next reference number for the year, e.g. ACV/HR/2026/0012. */
export function nextRefNo(state: AppState, at: ISODateTime): string {
  const prefix = `${LETTER_ISSUER.code}/HR/${dateOf(at).slice(0, 4)}/`;
  const used = state.documents.filter((d) => d.refNo?.startsWith(prefix)).length;
  return `${prefix}${String(used + 1).padStart(4, "0")}`;
}

function fnv(text: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

const B32 = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I

/** Deterministic 8-character code from the document's identity, e.g. 7KQ3-PX9M. Re-computed to verify. */
export function verificationCode(refNo: string, employeeId: string, issuedAt: ISODateTime): string {
  const src = `${refNo}|${employeeId}|${issuedAt}`;
  let n = fnv(src, 2166136261) * 2 ** 8 + (fnv(src, 16777619) & 0xff);
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += B32[n % 32];
    n = Math.floor(n / 32);
  }
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

export interface DocVarsInput {
  employeeId: string;
  purpose?: string;
  issuedAt: ISODateTime;
  refNo: string;
}

export function documentVars(state: AppState, input: DocVarsInput): Record<string, string> {
  const e = getEmployee(state, input.employeeId);
  const company = state.companies.find((c) => c.id === e.companyId);
  const dept = state.departments.find((d) => d.id === e.departmentId);
  return {
    name: e.name,
    employeeId: e.id.toUpperCase(),
    role: e.title,
    department: dept?.name ?? "—",
    company: LETTER_ISSUER.name,
    city: company?.city ?? e.location,
    joinedOn: humanDate(e.joinDate),
    lastDay: e.lastDay ? humanDate(e.lastDay) : "the present day",
    ctcMasked: maskCTC(e.salary),
    purpose: input.purpose?.trim() || "official purposes",
    date: humanDate(dateOf(input.issuedAt)),
    refNo: input.refNo,
  };
}

/** Replace {{key}} with its value. Unknown keys are left in place and listed, so an editor can spot typos. */
export function fillTemplate(body: string, vars: Record<string, string>): { text: string; unknown: string[] } {
  const unknown = new Set<string>();
  const text = body.replace(/\{\{\s*([a-zA-Z]+)\s*\}\}/g, (m, key: string) => {
    if (key in vars) return vars[key]!;
    unknown.add(key);
    return m;
  });
  return { text, unknown: [...unknown] };
}

/** Build the issued document (number, code, filled text). Mutates state.documents. */
export function issueDocumentInto(
  state: AppState,
  input: { employeeId: string; requestId: string; documentType: DocumentType; purpose?: string },
  at: ISODateTime,
): IssuedDocument {
  const e = getEmployee(state, input.employeeId);
  const refNo = nextRefNo(state, at);
  const tpl = templateFor(state, input.documentType);
  const vars = documentVars(state, { employeeId: e.id, purpose: input.purpose, issuedAt: at, refNo });
  const doc: IssuedDocument = {
    id: nextId(state, "DOC"),
    employeeId: e.id,
    requestId: input.requestId,
    documentType: input.documentType,
    issuedAt: at,
    refNo,
    verificationCode: verificationCode(refNo, e.id, at),
    title: tpl.title,
    body: fillTemplate(tpl.body, vars).text,
    companyId: e.companyId,
  };
  state.documents.push(doc);
  return doc;
}

/** Look a code up among issued documents. Returns metadata only. */
export function verifyDocument(state: AppState, code: string) {
  const c = code.trim().toUpperCase();
  const d = state.documents.find((x) => x.verificationCode === c);
  if (!d || verificationCode(d.refNo, d.employeeId, d.issuedAt) !== d.verificationCode) return null;
  return { refNo: d.refNo, title: d.title, issuedAt: d.issuedAt, name: getEmployee(state, d.employeeId).name };
}

/** Admin edits a template. Only the change is logged (which template, length), never the text. */
export function updateTemplate(prev: AppState, input: { documentType: DocumentType; title: string; body: string }, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "admin") throw new Error("Only an admin can edit templates.");
  const title = input.title.trim();
  const body = input.body.trim();
  if (!title || title.length > 80) throw new Error("Give the template a title (up to 80 characters).");
  if (body.length < 20 || body.length > 4000) throw new Error("The letter text should be 20 to 4,000 characters.");
  const state = structuredClone(prev);
  state.templates = { ...(state.templates ?? DEFAULT_TEMPLATES), [input.documentType]: { title, body, updatedAt: ctx.now, updatedBy: ctx.actor.name } };
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Template updated", detail: `${title} template saved (${body.length} characters).` });
  return state;
}

export function resetTemplate(prev: AppState, documentType: DocumentType, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "admin") throw new Error("Only an admin can edit templates.");
  const state = structuredClone(prev);
  state.templates = { ...(state.templates ?? DEFAULT_TEMPLATES), [documentType]: structuredClone(DEFAULT_TEMPLATES[documentType]) };
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Template reset", detail: `${DEFAULT_TEMPLATES[documentType].title} template reset to the default.` });
  return state;
}

/** Everything a letter shows, in one place, so the on-screen preview and the PDF always match. */
export interface LetterParts {
  company: string;
  city: string;
  refNo: string;
  date: string;
  title: string;
  paragraphs: string[];
  signatory: string;
  signer: string;
  verificationCode: string;
}

export function letterParts(
  state: AppState,
  doc: Pick<IssuedDocument, "employeeId" | "issuedAt" | "refNo" | "title" | "body" | "verificationCode">,
): LetterParts {
  const e = getEmployee(state, doc.employeeId);
  const company = state.companies.find((c) => c.id === e.companyId);
  const hr = company ? state.employees.find((x) => x.id === company.hrPartnerId) : undefined;
  return {
    company: LETTER_ISSUER.name,
    city: company?.city ?? e.location,
    refNo: doc.refNo,
    date: humanDate(dateOf(doc.issuedAt)),
    title: doc.title,
    paragraphs: doc.body.split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean),
    signatory: SIGNATORY,
    signer: hr ? `${hr.name}, ${hr.title}` : "HR",
    verificationCode: doc.verificationCode,
  };
}

/** A not-yet-issued letter from the current template, for previews (Admin → Templates). */
export function previewLetter(state: AppState, type: DocumentType, employeeId: string, now: ISODateTime, override?: DocumentTemplate) {
  const tpl = override ?? templateFor(state, type);
  const refNo = `${LETTER_ISSUER.code}/HR/${dateOf(now).slice(0, 4)}/0000`;
  const { text, unknown } = fillTemplate(tpl.body, documentVars(state, { employeeId, issuedAt: now, refNo, purpose: "a home loan application" }));
  return {
    parts: letterParts(state, { employeeId, issuedAt: now, refNo, title: tpl.title, body: text, verificationCode: "XXXX-XXXX" }),
    unknown,
  };
}
