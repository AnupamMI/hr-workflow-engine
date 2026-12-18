// Small server-side helpers for the read-only endpoints: constant-time key checks, a per-client rate limit, and an
// access log that keeps metadata only (who, what, how many rows, result), never the data that was returned.
import { timingSafeEqual } from "node:crypto";

/** Compare a presented key with an expected one without leaking, through timing, how much of it matched. */
export function keyEquals(presented: string | null | undefined, expected: string): boolean {
  if (!presented) return false;
  const a = Buffer.from(presented);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ------------------------------------------------------------------------------------------------- rate limit

const windows = new Map<string, { start: number; count: number }>();

/** Fixed window per bucket (memory only, per server instance). Returns seconds to wait, or 0 if allowed. */
export function rateLimit(bucket: string, limit: number, windowMs: number, now = Date.now()): number {
  const w = windows.get(bucket);
  if (!w || now - w.start >= windowMs) {
    windows.set(bucket, { start: now, count: 1 });
    if (windows.size > 5000) for (const [k, v] of windows) if (now - v.start >= windowMs) windows.delete(k);
    return 0;
  }
  if (w.count >= limit) return Math.ceil((w.start + windowMs - now) / 1000);
  w.count++;
  return 0;
}

export function resetRateLimits(): void {
  windows.clear();
}

/** The caller's address as the proxy reports it (first hop), for rate limiting only; never logged. */
export function clientOf(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
}

// ------------------------------------------------------------------------------------------------- access log

export interface AccessEntry {
  at: string;
  channel: "sheets" | "mcp";
  /** Which key was used (its label), never the key itself. */
  principal: string;
  /** Report name or MCP tool. */
  action: string;
  rows: number;
  outcome: "ok" | "denied" | "rate_limited" | "not_found" | "error";
}

const LOG_LIMIT = 200;
const log: AccessEntry[] = [];

/** Record an access (memory only, newest last) and print it as one JSON line for the server's own logs. */
export function recordAccess(e: Omit<AccessEntry, "at">, at = new Date().toISOString()): AccessEntry {
  const entry = { at, ...e };
  log.push(entry);
  if (log.length > LOG_LIMIT) log.splice(0, log.length - LOG_LIMIT);
  if (process.env.NODE_ENV !== "test") console.info(JSON.stringify({ access: entry }));
  return entry;
}

export function accessLog(): AccessEntry[] {
  return log.slice().reverse();
}

export function clearAccessLog(): void {
  log.length = 0;
}
