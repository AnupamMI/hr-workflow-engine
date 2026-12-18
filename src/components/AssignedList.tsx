"use client";
import Link from "@/components/AppLink";
import type { AppState, HRRequest } from "@/lib/engine";
import { TYPE_LABELS, requestSummary } from "@/lib/format";
import { SlaTimer } from "./Sla";
import { Badge, EmptyState } from "./ui";
import { Icon } from "./icons";

/** A handler's own work: oldest SLA first, with live timers. Help chats are marked. */
export function AssignedList({ state, requests, empty }: { state: AppState; requests: HRRequest[]; empty: string }) {
  if (!requests.length) return <EmptyState>{empty}</EmptyState>;
  return (
    <ul className="-mx-2 divide-y divide-slate-100">
      {requests.map((r) => {
        const who = state.employees.find((e) => e.id === r.employeeId)?.name ?? r.employeeId;
        const chat = r.payload.kind === "query" && r.payload.conversationId;
        return (
          <li key={r.id}>
            <Link href={`/requests?id=${r.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-2.5 hover:bg-slate-50">
              {chat ? <Badge tone="violet"><Icon name="chat" className="h-3 w-3" /> Help chat</Badge> : <Badge>{TYPE_LABELS[r.type]}</Badge>}
              {r.priority === "urgent" && <Badge tone="red">Urgent</Badge>}
              <span className="min-w-0 flex-1 truncate text-sm text-slate-800">
                <span className="font-medium">{who} · </span>
                {requestSummary(state, r)}
              </span>
              <SlaTimer request={r} />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
