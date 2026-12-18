"use client";
import { useState } from "react";
import type { RequestStatus, RequestType } from "@/lib/engine";
import { STATUS_LABELS, TYPE_LABELS } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { filterRequests, requestsVisibleTo } from "@/lib/requests/list";
import { ExportMenu } from "./ExportMenu";
import { RequestList } from "./RequestList";
import { Card, PageHeader, cx, inputClass } from "./ui";

const SCOPE = {
  employee: "Your requests",
  manager: "Your requests and your team's",
  hr: "Everyone's requests",
  admin: "Everyone's requests",
  platform: "Everyone's requests",
} as const;

/** /requests with no id: the requests this role may see, filterable by status and type. */
export function RequestsIndex() {
  const { state, session, actor } = useCurrent();
  const [status, setStatus] = useState<RequestStatus | "all">("all");
  const [type, setType] = useState<RequestType | "all">("all");
  const all = requestsVisibleTo(state, session.role, actor.id);
  const shown = filterRequests(all, status, type);
  const filtered = status !== "all" || type !== "all";
  return (
    <>
      <PageHeader
        title="Requests"
        subtitle={`${SCOPE[session.role]} · ${actor.name}`}
        actions={<ExportMenu sources={["requests"]} filter={{ status: status === "all" ? undefined : status, type: type === "all" ? undefined : type }} />}
      />
      <Card title={filtered ? `${shown.length} of ${all.length}` : `${all.length} total`}>
        <div className="mb-3 grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <select aria-label="Filter by status" data-testid="filter-status" className={cx(inputClass, "py-1.5 sm:w-auto")} value={status} onChange={(e) => setStatus(e.target.value as RequestStatus | "all")}>
            <option value="all">All statuses</option>
            {(Object.keys(STATUS_LABELS) as RequestStatus[]).map((s) => (
              <option key={s} value={s}>{STATUS_LABELS[s]}</option>
            ))}
          </select>
          <select aria-label="Filter by type" data-testid="filter-type" className={cx(inputClass, "py-1.5 sm:w-auto")} value={type} onChange={(e) => setType(e.target.value as RequestType | "all")}>
            <option value="all">All types</option>
            {(Object.keys(TYPE_LABELS) as RequestType[]).map((t) => (
              <option key={t} value={t}>{TYPE_LABELS[t]}</option>
            ))}
          </select>
        </div>
        <RequestList
          state={state}
          requests={shown}
          showEmployee={session.role !== "employee"}
          empty={all.length ? "No requests match these filters." : "No requests yet. Apply for leave or get a document to see the engine at work."}
        />
      </Card>
    </>
  );
}
