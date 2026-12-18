// Optional LLM phrasing. Decisions never come from here: rules and scores decide, and the caller always has a
// template sentence. An LLM may only reword that sentence. Personal data is masked before any call.
//   LLM_PROVIDER = none (default) | groq | local
//   groq:  GROQ_API_KEY, optional GROQ_MODEL           (hosted, OpenAI-compatible API)
//   local: LLM_LOCAL_URL (OpenAI-compatible, e.g. a vLLM or Ollama server), optional LLM_LOCAL_MODEL
// Any failure, timeout or suspicious output falls back to the template.

export type ProviderName = "none" | "groq" | "local";

export interface PhraseResult {
  text: string;
  provider: ProviderName;
  /** True when the template text was used (provider none, or the call failed). */
  template: boolean;
}

export interface MaskResult {
  masked: string;
  /** Placeholder → original, to put real values back after the call. Never sent anywhere. */
  map: Map<string, string>;
}

const PATTERNS: Array<[RegExp, string]> = [
  [/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "EMAIL"],
  [/\+?91[-\s]?\d{5}[-\s]?\d{5}|\b\d{10}\b|\+91-9X{4}-X\d{4}/g, "PHONE"],
  [/₹\s?[\d,]+(\.\d+)?(\s?(L|lakh|Cr|crore))?/g, "AMOUNT"],
  [/\b[A-Z]{5}\d{4}[A-Z]\b/g, "PAN"],
  [/\b\d{4}\s?\d{4}\s?\d{4}\b/g, "AADHAAR"],
  [/\b(e\d{2,3}|REQ-\d+|EXP-\d+|CAND-\d+)\b/g, "ID"],
];

/** Replace names (given), emails, phones, ₹ amounts, PAN/Aadhaar-like numbers and record ids with placeholders. */
export function maskPersonalData(text: string, names: string[] = []): MaskResult {
  const map = new Map<string, string>();
  const counters: Record<string, number> = {};
  const token = (kind: string, value: string) => {
    for (const [k, v] of map) if (v === value) return k;
    const k = `[${kind}_${(counters[kind] = (counters[kind] ?? 0) + 1)}]`;
    map.set(k, value);
    return k;
  };
  let out = text;
  for (const n of [...new Set(names.filter((x) => x.trim().length > 1))].sort((a, b) => b.length - a.length)) {
    const re = new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g");
    out = out.replace(re, (m) => token("NAME", m));
    const first = n.split(/\s+/)[0]!;
    if (first.length > 2) out = out.replace(new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g"), (m) => token("NAME", m));
  }
  for (const [re, kind] of PATTERNS) out = out.replace(re, (m) => token(kind, m));
  return { masked: out, map };
}

export function unmask(text: string, map: Map<string, string>): string {
  let out = text;
  for (const [k, v] of map) out = out.split(k).join(v);
  return out;
}

export function providerName(env: Record<string, string | undefined> = process.env): ProviderName {
  const p = (env.LLM_PROVIDER ?? "none").trim().toLowerCase();
  return p === "groq" || p === "local" ? p : "none";
}

type Fetch = typeof fetch;

/**
 * Reword `template` in plain, friendly English (or keep it). The LLM sees only the masked text.
 * The reply is accepted only if every placeholder survives and no new digits appear (no invented facts).
 */
export async function phrase(template: string, opts: { names?: string[]; env?: Record<string, string | undefined>; fetchImpl?: Fetch; timeoutMs?: number; system?: string } = {}): Promise<PhraseResult> {
  const env = opts.env ?? process.env;
  const provider = providerName(env);
  if (provider === "none") return { text: template, provider, template: true };
  const { masked, map } = maskPersonalData(template, opts.names);
  const url = provider === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : `${(env.LLM_LOCAL_URL ?? "http://localhost:8000").replace(/\/$/, "")}/v1/chat/completions`;
  const model = provider === "groq" ? (env.GROQ_MODEL ?? "llama-3.1-8b-instant") : (env.LLM_LOCAL_MODEL ?? "local");
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (provider === "groq") {
    if (!env.GROQ_API_KEY) return { text: template, provider, template: true };
    headers.authorization = `Bearer ${env.GROQ_API_KEY}`;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 4000);
  try {
    const res = await (opts.fetchImpl ?? fetch)(url, {
      method: "POST",
      headers,
      signal: ctrl.signal,
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 300,
        messages: [
          { role: "system", content: opts.system ?? "Rewrite the user's text in plain, friendly English. Keep every fact and every [PLACEHOLDER] exactly. Add no facts, numbers or promises. Reply with the rewritten text only." },
          { role: "user", content: masked },
        ],
      }),
    });
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const out = data.choices?.[0]?.message?.content?.trim() ?? "";
    const digits = (s: string) => (s.replace(/\[[A-Z]+_\d+\]/g, "").match(/\d+/g) ?? []).sort().join(",");
    const keepsPlaceholders = [...map.keys()].every((k) => out.includes(k));
    if (!out || out.length > masked.length * 3 + 200 || !keepsPlaceholders || digits(out) !== digits(masked)) throw new Error("rejected");
    return { text: unmask(out, map), provider, template: false };
  } catch {
    return { text: template, provider, template: true };
  } finally {
    clearTimeout(timer);
  }
}
