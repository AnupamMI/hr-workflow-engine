// Live Google Sheets feed: GET /api/reports/<name>.csv?key=… returns a report as CSV for =IMPORTDATA(…).
// Read-only (GET only), rate-limited, masked (initials, no salary or contact details), synthetic seed data.
// The server keeps no HR data, so the feed always shows the seeded demo company, not changes made in a browser.
import { createSeedState } from "@/lib/engine";
import { REPORTS, buildTable, toCSV, type Viewer } from "@/lib/reports";
import { FEED_NAMES } from "./feedNames";
import { DEMO_READ_KEY } from "./keys";
import { clientOf, keyEquals, rateLimit, recordAccess } from "./secure";

export { FEED_NAMES };

export const FEED_LIMIT = 30;
export const FEED_WINDOW_MS = 60_000;

const readKey = () => process.env.PRAVAH_READ_KEY || DEMO_READ_KEY;
const FEED_VIEWER: Viewer = { role: "hr", id: "sheets-feed", name: "Google Sheets feed (read-only key)" };
const PRINCIPAL = "Sheets read-only key";

function text(status: number, body: string, extra: Record<string, string> = {}): Response {
  return new Response(body + "\n", { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra } });
}

export function sheetsFeed(request: Request, file: string, now = new Date().toISOString()): Response {
  const match = /^([a-z-]+)\.csv$/.exec(file);
  const id = match ? FEED_NAMES[match[1]!] : undefined;
  const key = new URL(request.url).searchParams.get("key");
  const asked = file.replace(/[^a-z0-9.-]/gi, "").slice(0, 40); // caller-supplied: keep it tame in the log
  // Limit every caller, key or not, so the key can't be guessed by trying many.
  const wait = rateLimit(`sheets:${clientOf(request)}`, FEED_LIMIT, FEED_WINDOW_MS);
  if (wait > 0) {
    recordAccess({ channel: "sheets", principal: "anyone", action: asked, rows: 0, outcome: "rate_limited" }, now);
    return text(429, `Too many requests: at most ${FEED_LIMIT} a minute. Try again in ${wait} s.`, { "retry-after": String(wait) });
  }
  if (!keyEquals(key, readKey())) {
    recordAccess({ channel: "sheets", principal: "no valid key", action: asked, rows: 0, outcome: "denied" }, now);
    return text(401, "A valid read-only key is needed: add ?key=… (see Admin → Reports → Connect Google Sheets).");
  }
  if (!id) {
    recordAccess({ channel: "sheets", principal: PRINCIPAL, action: asked, rows: 0, outcome: "not_found" }, now);
    return text(404, `No such report. Use one of: ${Object.keys(FEED_NAMES).map((n) => `${n}.csv`).join(", ")}.`);
  }
  const table = buildTable(createSeedState(now), id, FEED_VIEWER, { now, channel: "sheets" });
  recordAccess({ channel: "sheets", principal: PRINCIPAL, action: REPORTS[id].title, rows: table.rows.length, outcome: "ok" }, now);
  return new Response(toCSV(table), {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `inline; filename="pravah-${match![1]}.csv"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "x-pravah-data": "synthetic; masked",
    },
  });
}
