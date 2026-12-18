"use client";
// Incoming escalation call (SIMULATED). Rings for the person it is for (Admin sees all). Acknowledge is logged;
// Later snoozes for the urgent SLA and then rings Admin. The script is read aloud by the browser (mutable).
import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { VOICE_LABEL, isMuted, setMuted, speak, stopSpeaking } from "@/lib/voice";
import { useSpeechSupport } from "../MicButton";
import type { EscalationCall } from "@/lib/agents/roster";
import { HR_EMERGENCY_LINE, maskPhone, phoneFor } from "@/lib/engine/calls";
import { useCurrent } from "@/lib/store/hooks";
import { raiseAgentEvent } from "@/lib/store/store";
import { Icon } from "../icons";
import { Button, SimulatedTag } from "../ui";

export function CallWidget() {
  const { state, session } = useCurrent();
  const me = session.role === "admin" ? "admin" : session.role === "hr" ? session.hrId : null;
  const ringing = state.agentos.artifacts.filter((a) => {
    const c = a.data.call as EscalationCall | undefined;
    return a.kind === "escalation" && a.status === "human_review" && c?.status === "ringing" && (me === "admin" || c.to === me);
  });
  const card = me ? ringing[ringing.length - 1] : undefined;
  const call = card?.data.call as EscalationCall | undefined;
  const { tts } = useSpeechSupport();
  const [muted, setMutedState] = useState(isMuted);
  const spoken = useRef("");
  const ringKey = card && call ? `${card.id}:${call.attempts}` : "";
  // Speak each ring once (a new attempt speaks again). Stop when the call is answered or snoozed.
  useEffect(() => {
    if (!ringKey) {
      stopSpeaking();
      spoken.current = "";
      return;
    }
    if (muted || spoken.current === ringKey || !call) return;
    spoken.current = ringKey;
    speak(call.script, "en-IN");
  }, [ringKey, muted, call]);
  useEffect(() => () => stopSpeaking(), []);
  if (!me || !card || !call) return null;
  const who = call.to === "admin" ? "Admin (HR line)" : (state.employees.find((e) => e.id === call.to)?.name ?? call.to);
  const number = maskPhone(call.to === "admin" ? HR_EMERGENCY_LINE : phoneFor(call.to));
  const toggleMute = () => {
    setMuted(!muted);
    setMutedState(!muted);
    if (!muted) stopSpeaking();
    else {
      spoken.current = ringKey;
      speak(call.script, "en-IN");
    }
  };
  const act = (type: "call.acknowledged" | "call.later") => raiseAgentEvent(type, { cardId: card.id, role: session.role }, card.incidentId);
  return (
    <motion.section
      role="alertdialog"
      aria-labelledby="call-title"
      aria-describedby="call-script"
      data-testid="call-widget"
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      className="glass-panel mb-4 p-4 text-slate-900"
    >
      <div className="flex flex-wrap items-center gap-3">
        <motion.span
          aria-hidden
          className="grid h-11 w-11 place-items-center rounded-full text-rose-600 ring-1 ring-inset ring-rose-400/50"
          animate={{ opacity: [1, 0.55, 1] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
        >
          <Icon name="phone" className="h-5 w-5" />
        </motion.span>
        <div className="min-w-0 flex-1 basis-48">
          <p id="call-title" className="font-semibold">
            Incoming escalation call → {who}
            {call.attempts > 1 && <span className="ml-1 text-rose-600">(attempt {call.attempts})</span>}
          </p>
          <p className="text-xs text-slate-500">
            {number} · {ringing.length > 1 ? `${ringing.length} calls waiting` : "1 call waiting"} <SimulatedTag />
          </p>
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          <Button size="sm" className="flex-1 sm:flex-none" onClick={() => act("call.acknowledged")} data-testid="call-ack">
            Acknowledge
          </Button>
          <Button size="sm" variant="secondary" className="flex-1 sm:flex-none" onClick={() => act("call.later")} data-testid="call-later">
            Later
          </Button>
          {tts && (
            <button type="button" onClick={toggleMute} aria-pressed={!muted} aria-label={muted ? "Read the script aloud" : "Mute the spoken script"} className="rounded-full px-2.5 text-xs text-slate-600 ring-1 ring-inset ring-slate-900/15 hover:text-slate-900" data-testid="call-mute">
              {muted ? "Sound off" : "Sound on"}
            </button>
          )}
        </div>
      </div>
      <p id="call-script" className="mt-3 rounded-lg bg-slate-900/[0.05] px-3 py-2 text-sm text-slate-800">
        “{call.script}”
      </p>
      <p className="mt-2 text-[10px] text-slate-500">{VOICE_LABEL}</p>
    </motion.section>
  );
}
