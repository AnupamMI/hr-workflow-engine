// Policy gap detector: questions the bot couldn't answer (masked, no record of who asked) are clustered by TF-IDF
// cosine similarity; a cluster of GAP_MIN_QUESTIONS or more is a gap. Each gap gets a draft clause from a visible
// template; HR fills the [brackets] and approves → new policy version with the clause → the bot answers it.
import { CLAUSE_TEMPLATES, GAP_MIN_QUESTIONS, GAP_SIMILARITY, GAP_SYNONYMS } from "@/data/agentos/gaps";
import { bestFaq } from "@/lib/engine/bot";
import type { AppState, EngineContext, FaqEntry, ISODateTime } from "@/lib/engine/types";
import { maskPersonalData } from "@/lib/llm/provider";
import { goldenSummary, runGoldenAll } from "./golden";
import { clausesInForce, rulesOf } from "./versions";
import { updateRuleConfig } from "@/lib/engine/engine";

export interface GapQuestion {
  id: string;
  /** Masked text. Who asked is never stored. */
  text: string;
  at: ISODateTime;
  source: "bot" | "helpdesk" | "scenario";
  resolvedBy?: string;
}

export interface PolicyClause {
  id: string;
  title: string;
  text: string;
  keywords: string[];
  questionIds: string[];
  approvedBy: string;
  at: ISODateTime;
}

export interface GapsState {
  questions: GapQuestion[];
  clauses: PolicyClause[];
  seq: number;
}

export const emptyGaps = (): GapsState => ({ questions: [], clauses: [], seq: 0 });

const STOP = new Set("a an the is are am i my me we our you your to of for in on at by from with and or do does did can could will would should what when where which who how there their this that it be been was were any have has had get gets per about as into than then so if not no yes please allowed rule rules".split(" "));

export function tokens(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/\[[a-z]+_\d+\]/g, " ")
    .split(/[^a-z]+/)
    .filter(Boolean)
    .flatMap((w) => (GAP_SYNONYMS[w] ?? w).split(" "));
  return words
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => (w.length > 5 && w.endsWith("ing") ? w.slice(0, -3) : w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}

type Vec = Map<string, number>;

export function tfidf(docs: string[][]): Vec[] {
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  return docs.map((d) => {
    const v: Vec = new Map();
    for (const t of d) v.set(t, (v.get(t) ?? 0) + 1);
    for (const [t, n] of v) v.set(t, (n / d.length) * (Math.log((1 + docs.length) / (1 + df.get(t)!)) + 1));
    return v;
  });
}

export function cosine(a: Vec, b: Vec): number {
  let dot = 0;
  for (const [t, x] of a) dot += x * (b.get(t) ?? 0);
  const norm = (v: Vec) => Math.sqrt([...v.values()].reduce((s, x) => s + x * x, 0));
  const d = norm(a) * norm(b);
  return d ? dot / d : 0;
}

export interface Gap {
  id: string;
  questions: GapQuestion[];
  topTerms: string[];
  /** Average similarity of members to the cluster centre (0–1), shown as evidence. */
  cohesion: number;
  draft: { templateId?: string; title: string; text: string; keywords: string[] };
}

/** Cluster open questions; return clusters big enough to be a gap. Deterministic (input order). */
export function detectGaps(state: AppState): Gap[] {
  const open = (state.policyBook.gaps?.questions ?? []).filter((q) => !q.resolvedBy && !bestFaq(q.text, state.bot.faqs).faq);
  const docs = open.map((q) => tokens(q.text));
  const vecs = tfidf(docs);
  const clusters: Array<{ members: number[]; centre: Vec }> = [];
  const centreOf = (members: number[]) => {
    const c: Vec = new Map();
    for (const i of members) for (const [t, x] of vecs[i]!) c.set(t, (c.get(t) ?? 0) + x / members.length);
    return c;
  };
  vecs.forEach((v, i) => {
    let best = -1;
    let bestSim = GAP_SIMILARITY;
    clusters.forEach((c, k) => {
      const sim = cosine(v, c.centre);
      if (sim >= bestSim) [best, bestSim] = [k, sim];
    });
    if (best < 0) clusters.push({ members: [i], centre: v });
    else {
      clusters[best]!.members.push(i);
      clusters[best]!.centre = centreOf(clusters[best]!.members);
    }
  });
  return clusters
    .filter((c) => c.members.length >= GAP_MIN_QUESTIONS)
    .map((c) => {
      const topTerms = [...c.centre.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 4).map(([t]) => t);
      const terms = new Set(c.members.flatMap((i) => docs[i]!));
      const tpl = CLAUSE_TEMPLATES.find((t) => t.match.some((m) => terms.has(m)));
      const qs = c.members.map((i) => open[i]!);
      return {
        id: `GAP-${qs.map((q) => q.id).join("+")}`,
        questions: qs,
        topTerms,
        cohesion: Math.round((c.members.reduce((s, i) => s + cosine(vecs[i]!, c.centre), 0) / c.members.length) * 100) / 100,
        draft: tpl
          ? { templateId: tpl.id, title: tpl.title, text: tpl.text, keywords: tpl.keywords }
          : { title: `Policy on ${topTerms.slice(0, 2).join(" and ")}`, text: `[State the rule about ${topTerms.join(", ")}.]`, keywords: topTerms },
      };
    });
}

/** Store a question the bot couldn't answer: masked, without who asked. */
export function recordGapQuestionInto(state: AppState, text: string, at: ISODateTime, source: GapQuestion["source"]): void {
  const clean = text.trim().slice(0, 300);
  if (clean.length < 10) return;
  const masked = maskPersonalData(clean, state.employees.map((e) => e.name)).masked;
  state.policyBook.gaps ??= emptyGaps();
  const g = state.policyBook.gaps;
  if (g.questions.some((q) => q.text === masked && !q.resolvedBy)) return;
  g.questions.push({ id: `Q${++g.seq}`, text: masked, at, source });
}

export const clauseFaqId = (c: PolicyClause) => `CL-${c.id}`;
export function clauseFaq(c: PolicyClause, version: string): FaqEntry {
  return { id: clauseFaqId(c), section: `Policy ${version}, clause ${c.id}: ${c.title}`, title: c.title, keywords: c.keywords, answer: c.text };
}

/** HR or Admin approves a gap's clause: new policy version, golden-checked; the bot answers from it at once. */
export function approveClause(prev: AppState, gapId: string, input: { title: string; text: string; keywords: string[] }, ctx: EngineContext): AppState {
  if (ctx.actor.type !== "hr" && ctx.actor.type !== "admin") throw new Error("HR or Admin approves policy clauses.");
  const gap = detectGaps(prev).find((g) => g.id === gapId);
  if (!gap) throw new Error("That gap is no longer open.");
  const title = input.title.trim();
  const text = input.text.trim();
  if (title.length < 3) throw new Error("Give the clause a title.");
  if (text.length < 20) throw new Error("Write the clause (at least 20 characters).");
  if (/\[[^\]]*\]/.test(text)) throw new Error("Fill in every [bracket] before approving.");
  const keywords = input.keywords.map((k) => k.trim().toLowerCase()).filter((k) => k.length > 2);
  if (!keywords.length) throw new Error("Add at least one keyword so the bot can find it.");
  const golden = goldenSummary(runGoldenAll(rulesOf(prev.config), prev.policyBook.overrides ?? {}, prev.companies));
  if (golden.failed.length) throw new Error(`Blocked: golden scenarios ${golden.failed.join(", ")} fail.`);
  const state = structuredClone(prev);
  state.policyBook.gaps ??= emptyGaps();
  const g = state.policyBook.gaps;
  const clause: PolicyClause = { id: `C${g.clauses.length + 1}`, title, text, keywords, questionIds: gap.questions.map((q) => q.id), approvedBy: ctx.actor.name, at: ctx.now };
  g.clauses.push(clause);
  for (const q of g.questions) if (clause.questionIds.includes(q.id)) q.resolvedBy = clause.id;
  // Close the Office review card for this gap
  for (const a of state.agentos.artifacts) if (a.kind === "policy_gap" && a.status === "human_review" && (a.data as { gapIds?: string[] }).gapIds?.includes(gapId)) a.status = "approved";
  // Rules are unchanged; the new version records the clause list, and the bot gets the answer.
  syncClauseFaqsInto(state, [...clausesInForce(prev), clause.id], `v${Math.max(...prev.policyBook.versions.map((v) => v.n)) + 1}`);
  return updateRuleConfig(state, {}, ctx, `Clause ${clause.id}: ${title}`, { golden });
}

/** Make the bot's clause FAQs match `ids` (used when a version is recorded or rolled back). */
export function syncClauseFaqsInto(state: AppState, ids: string[], version: string): void {
  const clauses = state.policyBook.gaps?.clauses ?? [];
  state.bot.faqs = state.bot.faqs.filter((f) => !f.id.startsWith("CL-"));
  for (const c of clauses.filter((x) => ids.includes(x.id))) state.bot.faqs.push(clauseFaq(c, version));
}
