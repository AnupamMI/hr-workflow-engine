"use client";
// Who used the Google Sheets feed and the MCP server on this server instance: metadata only, never data.
import { useCallback, useEffect, useState } from "react";
import { dateTime } from "@/lib/format";
import { Button, Card, EmptyState } from "@/components/ui";

interface Entry {
  at: string;
  channel: string;
  principal: string;
  action: string;
  rows: number;
  outcome: string;
}

export function AccessLogCard({ readKey }: { readKey: string }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/access-log?key=${encodeURIComponent(readKey)}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setEntries(((await res.json()) as { entries: Entry[] }).entries);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [readKey]);
  useEffect(() => {
    let live = true;
    fetch(`/api/access-log?key=${encodeURIComponent(readKey)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { entries: Entry[] }) => live && setEntries(d.entries))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [readKey]);
  return (
    <Card
      title="Access log: Sheets feed and MCP"
      action={
        <Button size="sm" variant="secondary" onClick={load} data-testid="access-log-refresh">
          Refresh
        </Button>
      }
    >
      {failed ? (
        <EmptyState>Couldn&apos;t load the access log.</EmptyState>
      ) : entries === null ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : entries.length === 0 ? (
        <EmptyState>No one has used the feed or the MCP server on this server yet.</EmptyState>
      ) : (
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left text-xs" data-testid="access-log">
            <thead className="text-slate-500">
              <tr>
                <th className="px-1 py-1.5 font-medium">When</th>
                <th className="px-1 py-1.5 font-medium">Channel</th>
                <th className="px-1 py-1.5 font-medium">Key</th>
                <th className="px-1 py-1.5 font-medium">Tool or report</th>
                <th className="px-1 py-1.5 text-right font-medium">Rows</th>
                <th className="px-1 py-1.5 font-medium">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/5">
              {entries.slice(0, 50).map((e, i) => (
                <tr key={`${e.at}-${i}`}>
                  <td className="whitespace-nowrap px-1 py-1.5 text-slate-600">{dateTime(e.at)}</td>
                  <td className="px-1 py-1.5 text-slate-600">{e.channel === "mcp" ? "MCP" : "Sheets"}</td>
                  <td className="px-1 py-1.5 text-slate-600">{e.principal}</td>
                  <td className="px-1 py-1.5 font-mono text-slate-900">{e.action}</td>
                  <td className="px-1 py-1.5 text-right tabular-nums text-slate-900">{e.rows}</td>
                  <td className={e.outcome === "ok" ? "px-1 py-1.5 text-emerald-700" : "px-1 py-1.5 text-amber-700"}>{e.outcome.replace(/_/g, " ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">This server&apos;s memory only (last 200). Also printed as one JSON line per access in the server log.</p>
    </Card>
  );
}
