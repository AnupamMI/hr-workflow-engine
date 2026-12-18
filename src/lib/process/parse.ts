// Extra B2: plain-language process → workflow config. Deterministic: fixed vocabulary (src/data/agentos/processes.ts)
// and a handful of sentence patterns. Anything it cannot read is listed as "not understood"; anything it had to
// assume is listed as "assumed". Nothing is guessed silently. (An LLM may only tidy the wording first, if enabled.)
import { AUDIENCES, DEFAULT_STEP_SLA_HOURS, GENERIC_TRIGGER_WORDS, NUMBER_WORDS, OWNERS, TRIGGERS, type AudienceKind, type LimitPeriod, type OwnerKind, type TriggerKind } from "@/data/agentos/processes";

export interface ProcessStep {
  owner: OwnerKind;
  slaHours: number;
}
export interface ProcessSpec {
  id: string;
  name: string;
  source: string;
  trigger: TriggerKind;
  audience: { kind: AudienceKind; value?: string; label: string };
  steps: ProcessStep[];
  /** In the trigger's unit: days, or ₹ for money triggers. */
  limit?: { max: number; per: LimitPeriod };
  noticeDays?: number;
  /** Requests up to this size skip the approval steps. */
  autoApproveUpTo?: number;
}
export interface ParseResult {
  spec: ProcessSpec | null;
  understood: Array<{ text: string; meaning: string }>;
  notUnderstood: string[];
  assumed: string[];
  missing: string[];
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = (w: string) => new RegExp(`(^|[^a-z'])${esc(w)}(?=$|[^a-z'])`);

/** Lower case, digits for number words, plain numbers for ₹20,000 / Rs 500 / 20k. */
export function normalise(text: string): string {
  let t = text.toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
  t = t.replace(/\b(rs\.?|inr)\s*/g, "₹");
  t = t.replace(/(\d),(?=\d{2,3}\b)/g, "$1");
  t = t.replace(/(\d+)\s*k\b/g, (_, n: string) => String(Number(n) * 1000));
  t = t.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, (w) => String(NUMBER_WORDS[w]));
  return t;
}

export const unitOf = (t: TriggerKind) => TRIGGERS.find((x) => x.id === t)!.unit;
export const ownerLabel = (o: OwnerKind) => OWNERS.find((x) => x.id === o)!.label;
export const triggerLabel = (t: TriggerKind) => TRIGGERS.find((x) => x.id === t)!.label;
export const showAmount = (t: TriggerKind, n: number) => (unitOf(t) === "amount" ? `₹${n.toLocaleString("en-IN")}` : `${n} day${n === 1 ? "" : "s"}`);

/** The workflow in one line, from the config (not the original words, which may have been edited since). */
export function describeSpec(spec: ProcessSpec): string {
  const parts = [
    spec.steps.length ? spec.steps.map((s) => `${ownerLabel(s.owner)} approves (${s.slaHours} h)`).join(" → ") : "No approval steps",
    spec.limit ? `max ${showAmount(spec.trigger, spec.limit.max)} per ${spec.limit.per}` : "",
    spec.noticeDays !== undefined ? `${spec.noticeDays} d notice` : "",
    spec.autoApproveUpTo !== undefined ? `auto-approve up to ${showAmount(spec.trigger, spec.autoApproveUpTo)}` : "",
  ];
  return parts.filter(Boolean).join(" · ");
}

export function processId(spec: Pick<ProcessSpec, "trigger" | "audience">): string {
  return `PR-${spec.trigger}-${spec.audience.kind}${spec.audience.value ? `-${spec.audience.value}` : ""}`;
}
export function processName(spec: Pick<ProcessSpec, "trigger" | "audience">): string {
  return `${triggerLabel(spec.trigger)} · ${spec.audience.kind === "all" ? "Everyone" : spec.audience.label.split(" (")[0]}`;
}

/** Owners named in a clause, in the order they appear (longest phrase wins; "IT" only in capitals). */
function ownersIn(clause: string, original: string): OwnerKind[] {
  const hits: Array<{ at: number; owner: OwnerKind }> = [];
  let rest = clause;
  for (const o of OWNERS) {
    for (const w of o.words) {
      if (o.id === "it" && w === "it") {
        const m = /\bIT\b/.exec(original);
        if (m && !hits.some((h) => h.owner === "it")) hits.push({ at: clause.indexOf(" it") >= 0 ? clause.indexOf(" it") : 0, owner: "it" });
        continue;
      }
      let m: RegExpExecArray | null;
      while ((m = wordRe(w).exec(rest))) {
        const at = m.index + m[1]!.length;
        hits.push({ at, owner: o.id });
        rest = rest.slice(0, at) + " ".repeat(w.length) + rest.slice(at + w.length);
      }
    }
  }
  return hits.sort((a, b) => a.at - b.at).map((h) => h.owner).filter((o, i, all) => all.indexOf(o) === i);
}

export function parseProcess(text: string): ParseResult {
  const out: ParseResult = { spec: null, understood: [], notUnderstood: [], assumed: [], missing: [] };
  const source = text.trim();
  if (!source) return { ...out, missing: ["Describe the process in a sentence or two."] };
  const t = normalise(source);
  const say = (snippet: string, meaning: string) => out.understood.push({ text: snippet.trim(), meaning });

  // What the request is for
  let trigger: TriggerKind | undefined;
  let triggerWord = "";
  for (const generic of [false, true]) {
    let at = Infinity;
    for (const tr of TRIGGERS)
      for (const w of tr.words) {
        if (GENERIC_TRIGGER_WORDS.includes(w) !== generic) continue;
        const m = wordRe(w).exec(t);
        if (m && m.index < at) {
          at = m.index;
          trigger = tr.id;
          triggerWord = w;
        }
      }
    if (trigger) break;
  }
  if (!trigger) out.missing.push(`What the request is for (one of: ${TRIGGERS.map((x) => x.label.toLowerCase()).join(", ")}).`);

  // Who it covers: the words before the first verb
  const subject = t.split(/\b(need|needs|must|can|may|require|requires|get|gets|should|are allowed|is allowed)\b/)[0] ?? t;
  let audience: ProcessSpec["audience"] | undefined;
  for (const a of AUDIENCES) {
    const w = a.words.find((x) => wordRe(x).test(subject));
    if (w) {
      audience = { kind: a.kind, ...(a.value ? { value: a.value } : {}), label: a.label };
      say(w, `Who: ${a.label}`);
      break;
    }
  }
  if (!audience) {
    audience = { kind: "all", label: "Everyone" };
    out.assumed.push("Who: not said, so everyone.");
  }
  if (trigger) say(triggerWord, `For: ${triggerLabel(trigger)}`);

  // Clause by clause
  const clauses = t
    .split(/[.;]|,(?!\d)|\bthen\b|\band then\b/)
    .map((c) => c.trim())
    .filter(Boolean);
  const originalClauses = source.split(/[.;]|,(?!\d)|\bthen\b/i).map((c) => c.trim()).filter(Boolean);
  const steps: OwnerKind[] = [];
  let sla: number | undefined;
  let limit: ProcessSpec["limit"];
  let notice: number | undefined;
  let auto: number | undefined;
  clauses.forEach((clause, i) => {
    let used = false;
    let c = clause;
    const autoM = /auto[- ]?approv\w*\s*(?:if\s*)?(?:up to|under|below|for up to|upto|<=?)\s*₹?(\d+)/.exec(c);
    if (autoM) {
      auto = Number(autoM[1]) - (/under|below/.test(autoM[0]) ? 1 : 0);
      say(autoM[0], `Auto-approve up to ${autoM[1]}`);
      c = c.replace(autoM[0], " ");
      used = true;
    }
    const slaM = /within\s*(\d+)\s*(hours?|hrs?|h|working days?|days?)\b/.exec(c);
    if (slaM) {
      sla = Number(slaM[1]) * (/day/.test(slaM[2]!) ? 24 : 1);
      say(slaM[0], `Each approval step: ${sla} h`);
      c = c.replace(slaM[0], " ");
      used = true;
    }
    const noticeM = /(\d+)\s*(?:working )?days?'?s?\s*(?:of\s*)?(?:advance\s*)?notice|notice of\s*(\d+)\s*days?|at least\s*(\d+)\s*days?\s*(?:in advance|ahead|before)/.exec(c);
    if (noticeM) {
      notice = Number(noticeM[1] ?? noticeM[2] ?? noticeM[3]);
      say(noticeM[0], `Notice: at least ${notice} day${notice === 1 ? "" : "s"}`);
      c = c.replace(noticeM[0], " ");
      used = true;
    }
    const limM = /(?:max(?:imum)?|up to|upto|no more than|at most|not more than|limit of)\s*₹?(\d+)\s*(?:days?)?\s*(?:(?:a|per|each|every|in a)\s*(week|month|request|claim|time))?/.exec(c);
    if (limM) {
      const per: LimitPeriod = limM[2] === "week" ? "week" : limM[2] === "month" ? "month" : "request";
      limit = { max: Number(limM[1]), per };
      say(limM[0], `Limit: ${limM[1]} per ${per}`);
      c = c.replace(limM[0], " ");
      used = true;
    }
    if (/approv|sign[- ]?off|ok from|okay from|consent|go[- ]ahead/.test(c)) {
      const found = ownersIn(c, originalClauses[i] ?? source);
      for (const o of found) if (!steps.includes(o)) steps.push(o);
      if (found.length) {
        say(c.replace(/\s+/g, " ").trim(), `Approval: ${found.map(ownerLabel).join(" → ")}`);
        used = true;
      }
    }
    const leftover = c.replace(/\s+/g, " ").trim();
    const onlySubject = audience && AUDIENCES.some((a) => a.words.some((w) => wordRe(w).test(leftover))) && leftover.split(" ").length <= 6;
    const onlyTrigger = trigger && TRIGGERS.some((x) => x.words.some((w) => wordRe(w).test(leftover))) && leftover.split(" ").length <= 6;
    if (!used && !onlySubject && !onlyTrigger && leftover.length > 2) out.notUnderstood.push(originalClauses[i] ?? clause);
  });

  if (!trigger) return out;
  if (!steps.length) {
    steps.push("manager");
    out.assumed.push("Who approves: not said, so the manager.");
  }
  if (sla === undefined) out.assumed.push(`Time for each approval: not said, so ${DEFAULT_STEP_SLA_HOURS} h.`);
  if (auto !== undefined && limit && auto > limit.max) out.assumed.push(`Auto-approve (${auto}) is above the limit (${limit.max}); requests over the limit still go to HR.`);
  const base = { trigger, audience };
  out.spec = {
    id: processId(base),
    name: processName(base),
    source,
    trigger,
    audience,
    steps: steps.map((owner) => ({ owner, slaHours: sla ?? DEFAULT_STEP_SLA_HOURS })),
    ...(limit ? { limit } : {}),
    ...(notice !== undefined ? { noticeDays: notice } : {}),
    ...(auto !== undefined ? { autoApproveUpTo: auto } : {}),
  };
  return out;
}
