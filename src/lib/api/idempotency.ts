// Idempotency-Key support for POST endpoints. A retry with the same key and the same body gets the first response
// again (header `idempotent-replayed: true`) instead of creating a second request. Same key with a different body is
// refused (422); a retry while the first call is still running gets 409.
//
// Prototype: kept in this server's memory only, for 15 minutes, capped in size, never logged or written anywhere.
// Production: Redis (SET key NX EX 86400) shared by every instance, keyed by API client.

export const IDEMPOTENCY_TTL_MS = 15 * 60 * 1000;
const MAX_ENTRIES = 1000;
const MAX_TOTAL_BYTES = 50_000_000;
const KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

interface Entry {
  bodyHash: string;
  at: number;
  status?: number;
  body?: string;
}

const store = new Map<string, Entry>();
let totalBytes = 0;

function drop(k: string) {
  const e = store.get(k);
  if (!e) return;
  totalBytes -= e.body?.length ?? 0;
  store.delete(k);
}

function sweep(now: number) {
  for (const [k, e] of store) {
    if (now - e.at > IDEMPOTENCY_TTL_MS) drop(k);
    else break; // insertion order = age order
  }
  while (store.size > MAX_ENTRIES || totalBytes > MAX_TOTAL_BYTES) drop(store.keys().next().value!);
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

const problem = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

/** Run `fn` at most once per (route, Idempotency-Key). Without the header it simply runs. */
export async function withIdempotency(route: string, req: Request, bodyText: string, fn: () => Promise<Response>, now = Date.now()): Promise<Response> {
  const key = req.headers.get("idempotency-key");
  if (key === null) return fn();
  if (!KEY_RE.test(key)) return problem(400, "Idempotency-Key must be 8–128 letters, digits, '.', '_', ':' or '-' (a UUID works).");
  sweep(now);
  const k = `${route} ${key}`;
  const bodyHash = await sha256(bodyText);
  if (store.has(k) && now - store.get(k)!.at > IDEMPOTENCY_TTL_MS) drop(k);
  const seen = store.get(k);
  if (seen) {
    if (seen.bodyHash !== bodyHash) return problem(422, "This Idempotency-Key was already used with a different body.");
    if (seen.status === undefined) return problem(409, "A request with this Idempotency-Key is still being processed. Retry shortly.");
    return new Response(seen.body, { status: seen.status, headers: { "content-type": "application/json", "cache-control": "no-store", "idempotent-replayed": "true" } });
  }
  store.set(k, { bodyHash, at: now });
  let res: Response;
  try {
    res = await fn();
  } catch (e) {
    drop(k);
    throw e;
  }
  if (res.status >= 500) {
    drop(k); // server errors may be retried for real
    return res;
  }
  const body = await res.text();
  const entry = store.get(k);
  if (entry) {
    entry.status = res.status;
    entry.body = body;
    totalBytes += body.length;
  }
  const headers = new Headers(res.headers);
  return new Response(body, { status: res.status, headers });
}

/** Tests only. */
export function resetIdempotency() {
  store.clear();
  totalBytes = 0;
}
