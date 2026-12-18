"use client";
// A mic button with a live transcript. Uses the browser's speech recognition when present; otherwise the
// button is disabled and says to type instead (the text box next to it always works).
import { Icon } from "./icons";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { VOICE_LABEL, VOICE_LANGS, listen, normalizeSpoken, speechSupport, type Dictation, type VoiceLang } from "@/lib/voice";
import { cx } from "./ui";

const noop = () => () => {};
/** Speech support is a browser fact: false on the server, read once on the client. */
export function useSpeechSupport() {
  const stt = useSyncExternalStore(noop, () => speechSupport().stt, () => false);
  const tts = useSyncExternalStore(noop, () => speechSupport().tts, () => false);
  return { stt, tts };
}

const ERRORS: Record<string, string> = {
  "not-allowed": "Microphone permission was refused. Type instead.",
  "service-not-allowed": "Speech recognition is blocked here. Type instead.",
  "no-speech": "Didn't hear anything. Try again or type.",
  network: "Speech service unreachable. Type instead.",
};

export function MicButton({
  lang,
  onFinal,
  label = "Speak",
  className,
}: {
  lang: VoiceLang;
  onFinal: (text: string) => void;
  label?: string;
  className?: string;
}) {
  const { stt } = useSpeechSupport();
  const [live, setLive] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>();
  const dict = useRef<Dictation | undefined>(undefined);
  useEffect(() => () => dict.current?.stop(), []);

  const toggle = () => {
    if (dict.current) {
      dict.current.stop();
      return;
    }
    setError(undefined);
    setLive("");
    dict.current = listen({
      lang,
      onInterim: (t) => setLive(t),
      onFinal: (t) => onFinal(normalizeSpoken(t, lang)),
      onError: (code) => setError(ERRORS[code] ?? `Speech error (${code}). Type instead.`),
      onEnd: () => {
        dict.current = undefined;
        setLive(null);
      },
    });
    if (!dict.current) setLive(null);
  };

  const listening = live !== null;
  return (
    <div className={cx("min-w-0", className)}>
      <button
        type="button"
        onClick={toggle}
        disabled={!stt}
        aria-pressed={listening}
        title={stt ? VOICE_LABEL : "This browser has no speech recognition: type instead."}
        data-testid="mic"
        className={cx(
          "inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium ring-1 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-50",
          listening ? "text-rose-600 ring-rose-500/60" : "text-slate-800 ring-slate-900/15 hover:bg-slate-900/5",
        )}
      >
        <Icon name="mic" className={cx("h-4 w-4", listening && "animate-pulse motion-reduce:animate-none")} />
        {listening ? "Listening… tap to stop" : label}
      </button>
      {listening && (
        <p className="mt-1 text-xs text-slate-700" aria-live="polite" data-testid="live-transcript">
          {live || "…"}
        </p>
      )}
      {error && <p className="mt-1 text-xs text-rose-700">{error}</p>}
      {!stt && <p className="mt-1 text-[11px] text-slate-500">No speech recognition in this browser: type instead.</p>}
    </div>
  );
}

export function LangSelect({ value, onChange }: { value: VoiceLang; onChange: (v: VoiceLang) => void }) {
  return (
    <select
      aria-label="Speech language"
      value={value}
      onChange={(e) => onChange(e.target.value as VoiceLang)}
      className="rounded-full border-0 bg-white px-2 py-1.5 text-xs text-slate-800 ring-1 ring-slate-300"
    >
      {VOICE_LANGS.map((l) => (
        <option key={l.id} value={l.id}>
          {l.label}
        </option>
      ))}
    </select>
  );
}
