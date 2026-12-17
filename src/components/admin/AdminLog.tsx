"use client";
// Global activity log for Admin: every action on every request, newest first, with status changes.
import { useState } from "react";
import { useCurrent } from "@/lib/store/hooks";
import { setSession } from "@/lib/store/store";
import { Card, EmptyState, PageHeader, cx, inputClass } from "../ui";
import { ActivityLog } from "../workflow";

const PAGE = 100;

export function AdminLog() {
  const { state, session } = useCurrent();
  const [onlyStatus, setOnlyStatus] = useState(true);
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);

  if (session.role !== "admin") {
    return (
      <EmptyState>
        The activity log is for Admin.{" "}
        <button type="button" className="text-indigo-700 underline" onClick={() => setSession({ role: "admin" })}>
          Switch to Admin
        </button>
      </EmptyState>
    );
  }

  const needle = q.trim().toLowerCase();
  const all = state.audit
    .filter((a) => !onlyStatus || a.toStatus)
    .filter((a) => !needle || [a.requestId, a.actor.name, a.action, a.comment, a.detail].some((v) => v?.toLowerCase().includes(needle)))
    .slice()
    .reverse();
  const statusChanges = state.audit.filter((a) => a.toStatus).length;

  return (
    <>
      <PageHeader title="Activity log" subtitle={`Who did what, when, and how the status changed. ${statusChanges} status changes, ${state.audit.length} entries in all.`} />
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <label htmlFor="log-search" className="sr-only">Search</label>
          <input
            id="log-search"
            type="search"
            className={cx(inputClass, "max-w-xs")}
            placeholder="Search request id, person, action…"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setLimit(PAGE);
            }}
          />
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" className="accent-indigo-600" checked={onlyStatus} onChange={(e) => setOnlyStatus(e.target.checked)} />
            Status changes only
          </label>
          <span className="text-xs text-slate-500">{all.length} shown</span>
        </div>
        <ActivityLog state={state} entries={all.slice(0, limit)} showRequest />
        {all.length > limit && (
          <button type="button" className="mt-3 text-sm font-medium text-indigo-700 hover:underline" onClick={() => setLimit((l) => l + PAGE)}>
            Show {Math.min(PAGE, all.length - limit)} more
          </button>
        )}
      </Card>
    </>
  );
}
