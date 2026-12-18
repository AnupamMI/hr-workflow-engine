// Optional: an LLM may tidy the wording of a described process into the parser's sentence patterns. It never
// decides anything: the deterministic parser still reads the result, the person sees both texts, and the same
// guards apply as for all LLM text (masked first; rejected if a number changes). Off by default (LLM_PROVIDER=none).
import { phrase } from "@/lib/llm/provider";

export const TIDY_SYSTEM =
  "Rewrite the HR process description as short sentences in this form: '<who> need <approver> approval for <request type>, max <N> days a week, with <N> days notice, auto-approve up to <N>, within <N> hours.' Use only facts in the text; keep every number and [PLACEHOLDER] exactly; add nothing. Reply with the sentences only.";

export async function tidyProcessText(text: string, env: Record<string, string | undefined> = process.env, fetchImpl?: typeof fetch) {
  const clean = text.slice(0, 600);
  const r = await phrase(clean, { env, system: TIDY_SYSTEM, ...(fetchImpl ? { fetchImpl } : {}) });
  return { text: r.text, provider: r.provider, changed: !r.template && r.text.trim() !== clean.trim() };
}
