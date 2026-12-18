"use client";
// "Call now": a big red tel: button for emergencies. The number stays masked until the person taps it, and
// every tap is logged (masked) in the activity log and the integrations log.
import { useState } from "react";
import { HR_EMERGENCY_LINE, logCall, maskPhone, phoneFor } from "@/lib/engine";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch } from "@/lib/store/store";
import { toast } from "./Toaster";
import { SimulatedTag, cx } from "./ui";
import { Icon } from "./icons";

export interface CallPerson {
  toId: string;
  toName: string;
  toRole: string;
}

const numberFor = (id: string) => (id === "hr-line" ? HR_EMERGENCY_LINE : phoneFor(id));

/** One tap-to-call link: masked until tapped, then the full number shows and the call is logged. */
export function CallLink({ person, requestId, employeeId, className, children }: { person: CallPerson; requestId?: string; employeeId: string; className?: string; children?: React.ReactNode }) {
  const { ctx } = useCurrent();
  const [revealed, setRevealed] = useState(false);
  const full = numberFor(person.toId);
  return (
    <a
      href={`tel:${full.replace(/-/g, "")}`}
      data-testid={`call-${person.toId}`}
      onClick={() => {
        setRevealed(true);
        dispatch((s) => logCall(s, { ...(requestId ? { requestId } : {}), employeeId, toId: person.toId, toName: person.toName, toRole: person.toRole, phone: full }, ctx()));
        toast({ tone: "info", title: `Calling ${person.toName}…`, body: "Logged in the activity log (number masked)." }, 3500);
      }}
      className={className}
    >
      {children}
      <span className="tabular-nums">{revealed ? full : maskPhone(full)}</span>
    </a>
  );
}

export function CallNowCard({ person, requestId, employeeId, compact = false }: { person: CallPerson; requestId?: string; employeeId: string; compact?: boolean }) {
  return (
    <div data-testid="call-now" className={cx("rounded-2xl border border-rose-200 bg-rose-50/90 text-rose-950", compact ? "p-3" : "p-4")}>
      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
        Emergency? Call {person.toName} ({person.toRole}) now <SimulatedTag>synthetic numbers</SimulatedTag>
      </p>
      <CallLink
        person={person}
        requestId={requestId}
        employeeId={employeeId}
        className="btn-press mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-base font-semibold text-white shadow-lg shadow-rose-600/30 hover:bg-rose-500"
      >
        <Icon name="phone" className="h-5 w-5" /> Call now ·
      </CallLink>
      <CallLink
        person={{ toId: "hr-line", toName: "HR emergency line", toRole: "HR" }}
        requestId={requestId}
        employeeId={employeeId}
        className="mt-2 flex items-center justify-center gap-1.5 text-sm font-medium text-rose-800 underline-offset-2 hover:underline"
      >
        Or the HR emergency line ·
      </CallLink>
    </div>
  );
}
