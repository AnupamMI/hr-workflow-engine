// Browser speech (Web Speech API) with feature detection. Nothing here sends audio anywhere itself; the
// browser vendor may process speech recognition on its servers, which the UI says next to every mic.
// The browser globals are a parameter so tests can pass a mock.
import type { ChatMessage, LeaveType } from "@/lib/engine/types";
import { LEAVE_TYPE_LABELS, dateRange, shortDate } from "@/lib/format";

export const VOICE_LABEL = "Browser speech (demo; processed by the browser vendor). Production: Exotel/Twilio + self-hosted Whisper.";

export type VoiceLang = "en-IN" | "hi-IN";
export const VOICE_LANGS: Array<{ id: VoiceLang; label: string }> = [
  { id: "en-IN", label: "English (India)" },
  { id: "hi-IN", label: "हिन्दी / Hinglish" },
];

/** The minimal shapes we use, so a mock can stand in. */
export interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export interface UtteranceLike {
  text: string;
  lang: string;
  rate: number;
  voice: unknown;
  onend: (() => void) | null;
}

export interface SpeechGlobals {
  SpeechRecognition?: new () => RecognitionLike;
  webkitSpeechRecognition?: new () => RecognitionLike;
  speechSynthesis?: { speak(u: UtteranceLike): void; cancel(): void; getVoices(): Array<{ lang: string; name: string }> };
  SpeechSynthesisUtterance?: new (text: string) => UtteranceLike;
}

const g = (w?: SpeechGlobals): SpeechGlobals => w ?? (typeof window === "undefined" ? {} : (window as unknown as SpeechGlobals));

export function speechSupport(w?: SpeechGlobals): { stt: boolean; tts: boolean } {
  const x = g(w);
  return { stt: !!(x.SpeechRecognition ?? x.webkitSpeechRecognition), tts: !!(x.speechSynthesis && x.SpeechSynthesisUtterance) };
}

export interface Dictation {
  stop(): void;
}

/**
 * Listen once. `onInterim` gets the live transcript while speaking; `onFinal` the finished text.
 * Returns undefined if the browser has no speech recognition (the caller shows a text box instead).
 */
export function listen(
  opts: { lang: VoiceLang; onInterim?: (t: string) => void; onFinal: (t: string) => void; onError?: (code: string) => void; onEnd?: () => void },
  w?: SpeechGlobals,
): Dictation | undefined {
  const x = g(w);
  const Ctor = x.SpeechRecognition ?? x.webkitSpeechRecognition;
  if (!Ctor) return undefined;
  const r = new Ctor();
  r.lang = opts.lang;
  r.interimResults = true;
  r.continuous = false;
  r.maxAlternatives = 1;
  let finalText = "";
  r.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i]!;
      const t = res[0]?.transcript ?? "";
      if (res.isFinal) finalText += t;
      else interim += t;
    }
    opts.onInterim?.((finalText + interim).trim());
  };
  r.onerror = (e) => opts.onError?.(e.error);
  r.onend = () => {
    if (finalText.trim()) opts.onFinal(finalText.trim());
    opts.onEnd?.();
  };
  r.start();
  return { stop: () => r.stop() };
}

/** Say something. Picks a voice for the language if the browser has one. Returns false if speech is unavailable. */
export function speak(text: string, lang: VoiceLang = "en-IN", w?: SpeechGlobals, onEnd?: () => void): boolean {
  const x = g(w);
  if (!x.speechSynthesis || !x.SpeechSynthesisUtterance) return false;
  const u = new x.SpeechSynthesisUtterance(text);
  u.lang = lang;
  u.rate = 1;
  const voice = x.speechSynthesis.getVoices().find((v) => v.lang === lang) ?? x.speechSynthesis.getVoices().find((v) => v.lang.startsWith(lang.slice(0, 2)));
  if (voice) u.voice = voice;
  u.onend = onEnd ?? null;
  x.speechSynthesis.cancel(); // never talk over ourselves
  x.speechSynthesis.speak(u);
  return true;
}

export function stopSpeaking(w?: SpeechGlobals): void {
  g(w).speechSynthesis?.cancel();
}

const MUTE_KEY = "hr-demo:voice-muted";
export function isMuted(): boolean {
  return typeof localStorage !== "undefined" && localStorage.getItem(MUTE_KEY) === "1";
}
export function setMuted(m: boolean): void {
  if (typeof localStorage !== "undefined") localStorage.setItem(MUTE_KEY, m ? "1" : "0");
}

/**
 * Hindi speech comes back in Devanagari, while the Help bot's rules match English keywords. This visible
 * table adds the English keyword after the transcript (in brackets), so a person can see what was understood.
 */
export const HINDI_KEYWORDS: Array<{ match: RegExp; en: string }> = [
  { match: /छुट्टी|छुट्टियां|छुट्टियाँ|अवकाश/, en: "leave" },
  { match: /बैलेंस|बाकी|बची/, en: "balance" },
  { match: /सैलरी|वेतन|तनख्वाह|तनख़्वाह/, en: "salary" },
  { match: /सर्टिफिकेट|प्रमाण/, en: "certificate" },
  { match: /त्योहार|हॉलिडे/, en: "holiday list" },
  { match: /नीति|पॉलिसी|नियम/, en: "policy" },
  { match: /इंसान|व्यक्ति|किसी से बात/, en: "talk to a person" },
  { match: /कल/, en: "tomorrow" },
  { match: /आज/, en: "today" },
  { match: /बीमार|तबीयत/, en: "sick" },
  { match: /इमरजेंसी|आपातकाल/, en: "emergency" },
];

export function normalizeSpoken(text: string, lang: VoiceLang): string {
  const t = text.trim();
  if (lang !== "hi-IN") return t;
  const hints = [...new Set(HINDI_KEYWORDS.filter((k) => k.match.test(t)).map((k) => k.en))];
  return hints.length ? `${t} (${hints.join(", ")})` : t;
}

/**
 * What the Help bot says aloud for a reply: its text plus a short summary of any card. Salary figures and
 * phone numbers are never spoken (someone nearby could hear them); the screen shows them masked.
 */
export function spokenReply(m: ChatMessage): string {
  const text = m.text
    .replace(/[*_#`]/g, "")
    .replace(/\s*\(Source:[^)]*\)/, "")
    .replace(/₹\s?[\dX][\dX,.]*/g, "an amount shown on screen")
    .replace(/\+?\d[\d\s-]{7,}\d/g, "a number shown on screen");
  const parts = [text];
  const c = m.card;
  if (c?.kind === "balances") {
    parts.push((Object.keys(c.available) as LeaveType[]).map((t) => `${LEAVE_TYPE_LABELS[t]}: ${c.available[t]} ${c.available[t] === 1 ? "day" : "days"}`).join(". ") + ".");
  } else if (c?.kind === "confirm_leave" && c.status === "pending") {
    parts.push(`${LEAVE_TYPE_LABELS[c.input.leaveType]}, ${c.days} ${c.days === 1 ? "day" : "days"}, ${dateRange(c.input.startDate, c.input.endDate)}. Tap Confirm to submit, or Cancel.`);
  } else if (c?.kind === "confirm_document" && c.status === "pending") {
    parts.push("Tap Confirm to request it. Figures are shown on screen only.");
  } else if (c?.kind === "holidays") {
    parts.push(c.holidays.slice(0, 3).map((h) => `${h.name}, ${shortDate(h.date)}`).join(". ") + ".");
  } else if (c?.kind === "emergency_call") {
    parts.push(`Tap the call button to reach ${c.toName}.`);
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}
