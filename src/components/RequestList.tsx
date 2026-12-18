"use client";
import Link from "@/components/AppLink";
import type { AppState, HRRequest } from "@/lib/engine";
import { TYPE_LABELS, requestSummary, timeAgo } from "@/lib/format";
import { Badge, EmptyState, StatusBadge } from "./ui";

export function RequestList({ state, requests, showEmployee = false, empty = "No requests yet.", emptyAction }: {
  state: AppState;
  requests: HRRequest[];
  showEmployee?: boolean;
  empty?: string;
  emptyAction?: { href: string; label: string };
}) {
  if (!requests.length) return <EmptyState action={emptyAction}>{empty}</EmptyState>;
  return (
    <ul className="-mx-2 divide-y divide-slate-100">
      {requests.map((r) => {
        const who = state.employees.find((e) => e.id === r.employeeId)?.name ?? (r.payload.kind === "joiner" ? r.payload.name : r.employeeId);
        return (
          <li key={r.id}>
            <Link href={`/requests?id=${r.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-2.5 hover:bg-slate-50">
              <Badge>{TYPE_LABELS[r.type]}</Badge>
              <span className="min-w-0 flex-1 truncate text-sm text-slate-800">
                {showEmployee && <span className="font-medium">{who} · </span>}
                {requestSummary(state, r)}
              </span>
              <StatusBadge status={r.status} humanTouched={r.humanTouched} />
              <span className="w-20 text-right text-xs text-slate-500">{timeAgo(r.submittedAt)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
