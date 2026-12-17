"use client";
// Incoming escalation call (SIMULATED). Rings for the person it is for (Admin sees all). Acknowledge is logged;
// Later snoozes for the urgent SLA and then rings Admin. Phase 5 adds the spoken script.
import { motion } from "motion/react";
import type { EscalationCall } from "@/lib/agents/roster";
import { HR_EMERGENCY_LINE, maskPhone, phoneFor } from "@/lib/engine/calls";
import { useCurrent } from "@/lib/store/hooks";
import { raiseAgentEvent } from "@/lib/store/store";
import { Button, SimulatedTag } from "../ui";

export function CallWidget() {
  const { state, session } = useCurrent();
  const me = session.role === "admin" ? "admin" : session.role === "hr" ? session.hrId : null;
  const ringing = state.agentos.artifacts.filter((a) => {
    const c = a.data.call as EscalationCall | undefined;
    return a.kind === "escalation" && a.status === "human_review" && c?.status === "ringing" && (me === "admin" || c.to === me);
  });
  if (!me || !ringing.length) return null;
  const card = ringing[ringing.length - 1]!;
  const call = card.data.call as EscalationCall;
  const who = call.to === "admin" ? "Admin (HR line)" : (state.employees.find((e) => e.id === call.to)?.name ?? call.to);
  const number = maskPhone(call.to === "admin" ? HR_EMERGENCY_LINE : phoneFor(call.to));
  const act = (type: "call.acknowledged" | "call.later") => raiseAgentEvent(type, { cardId: card.id, role: session.role }, card.incidentId);
  return (
    <motion.section
      role="alertdialog"
      aria-labelledby="call-title"
      aria-describedby="call-script"
      data-testid="call-widget"
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      className="mb-4 rounded-2xl bg-slate-900 p-4 text-white shadow-xl ring-1 ring-white/10"
    >
      <div className="flex flex-wrap items-center gap-3">
        <motion.span
          aria-hidden
          className="grid h-11 w-11 place-items-center rounded-full bg-rose-500 text-xl"
          animate={{ scale: [1, 1.12, 1], rotate: [0, -12, 12, -12, 0] }}
          transition={{ duration: 1.2, repeat: Infinity, repeatDelay: 0.4 }}
        >
          📞
        </motion.span>
        <div className="min-w-0 flex-1 basis-48">
          <p id="call-title" className="font-semibold">
            Incoming escalation call → {who}
            {call.attempts > 1 && <span className="ml-1 text-rose-300">(attempt {call.attempts})</span>}
          </p>
          <p className="text-xs text-slate-300">
            {number} · {ringing.length > 1 ? `${ringing.length} calls waiting` : "1 call waiting"} <SimulatedTag />
          </p>
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          <Button size="sm" className="flex-1 sm:flex-none !bg-emerald-500 !shadow-none" onClick={() => act("call.acknowledged")} data-testid="call-ack">
            Acknowledge
          </Button>
          <Button size="sm" variant="secondary" className="flex-1 sm:flex-none" onClick={() => act("call.later")} data-testid="call-later">
            Later
          </Button>
        </div>
      </div>
      <p id="call-script" className="mt-3 rounded-lg bg-white/10 px-3 py-2 text-sm text-slate-100">
        “{call.script}”
      </p>
    </motion.section>
  );
}
