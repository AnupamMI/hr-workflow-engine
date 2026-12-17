// Phase 5: browser speech, with the Web Speech API mocked (vitest runs in Node).
import { describe, expect, it } from "vitest";
import { asEmployee, base } from "@/lib/engine/__tests__/helpers";
import { sendChatMessage, startConversation } from "@/lib/engine";
import { raise } from "@/lib/agents/external";
import { routeQuestion } from "@/lib/agents/roster";
import type { ChatMessage } from "@/lib/engine/types";
import { VOICE_LABEL, listen, normalizeSpoken, speak, spokenReply, speechSupport, stopSpeaking, type RecognitionLike, type SpeechGlobals, type UtteranceLike } from "../voice";

const T = "2026-12-18T05:00:00.000Z";

function mockSpeech() {
  const recognitions: RecognitionLike[] = [];
  const spoken: UtteranceLike[] = [];
  let cancels = 0;
  class Rec implements RecognitionLike {
    lang = "";
    interimResults = false;
    continuous = true;
    maxAlternatives = 5;
    onresult: RecognitionLike["onresult"] = null;
    onerror: RecognitionLike["onerror"] = null;
    onend: RecognitionLike["onend"] = null;
    started = false;
    constructor() {
      recognitions.push(this);
    }
    start() {
      this.started = true;
    }
    stop() {
      this.onend?.();
    }
    abort() {}
  }
  class Utt implements UtteranceLike {
    lang = "";
    rate = 0;
    voice: unknown = null;
    onend: (() => void) | null = null;
    constructor(public text: string) {}
  }
  const w: SpeechGlobals = {
    webkitSpeechRecognition: Rec,
    SpeechSynthesisUtterance: Utt,
    speechSynthesis: {
      speak: (u) => spoken.push(u),
      cancel: () => void cancels++,
      getVoices: () => [
        { lang: "en-US", name: "US" },
        { lang: "en-IN", name: "Indian English" },
        { lang: "hi-IN", name: "Hindi" },
      ],
    },
  };
  /** Fire a recognition result: `parts` are [text, isFinal]. */
  const result = (r: RecognitionLike, parts: Array<[string, boolean]>) =>
    r.onresult?.({ resultIndex: 0, results: parts.map(([t, isFinal]) => Object.assign([{ transcript: t }], { isFinal })) });
  return { w, recognitions, spoken, cancels: () => cancels, result };
}

describe("browser speech", () => {
  it("detects support, and falls back to typing when the browser has none", () => {
    expect(speechSupport({})).toEqual({ stt: false, tts: false });
    expect(speechSupport(mockSpeech().w)).toEqual({ stt: true, tts: true });
    expect(listen({ lang: "en-IN", onFinal: () => {} }, {})).toBeUndefined();
    expect(speak("hi", "en-IN", {})).toBe(false);
  });

  it("listens in the chosen language, shows the live transcript, and hands over the final text once", () => {
    const m = mockSpeech();
    const interim: string[] = [];
    const finals: string[] = [];
    let ended = 0;
    const d = listen({ lang: "hi-IN", onInterim: (t) => interim.push(t), onFinal: (t) => finals.push(t), onEnd: () => ended++ }, m.w)!;
    const r = m.recognitions[0]!;
    expect(r).toMatchObject({ lang: "hi-IN", interimResults: true, continuous: false, maxAlternatives: 1 });
    m.result(r, [["how many", false]]);
    m.result(r, [["how many leaves do I have", true]]);
    expect(interim).toEqual(["how many", "how many leaves do I have"]);
    expect(finals).toEqual([]); // nothing is sent until the browser ends the turn
    d.stop();
    expect(finals).toEqual(["how many leaves do I have"]);
    expect(ended).toBe(1);
  });

  it("sends nothing when nothing was heard, and reports errors", () => {
    const m = mockSpeech();
    const finals: string[] = [];
    const errors: string[] = [];
    const d = listen({ lang: "en-IN", onFinal: (t) => finals.push(t), onError: (c) => errors.push(c) }, m.w)!;
    m.recognitions[0]!.onerror?.({ error: "no-speech" });
    d.stop();
    expect(finals).toEqual([]);
    expect(errors).toEqual(["no-speech"]);
  });

  it("speaks with a voice for the language, never over itself, and can be stopped", () => {
    const m = mockSpeech();
    expect(speak("Your request is approved.", "en-IN", m.w)).toBe(true);
    expect(m.spoken[0]).toMatchObject({ text: "Your request is approved.", lang: "en-IN", voice: { name: "Indian English" } });
    speak("नमस्ते", "hi-IN", m.w);
    expect(m.spoken[1]!.voice).toMatchObject({ name: "Hindi" });
    expect(m.cancels()).toBe(2); // each new reply cancels the previous one
    stopSpeaking(m.w);
    expect(m.cancels()).toBe(3);
  });

  it("adds English keywords to Hindi transcripts from a visible table, leaves English alone", () => {
    expect(normalizeSpoken("मेरी छुट्टी कितनी बची है", "hi-IN")).toBe("मेरी छुट्टी कितनी बची है (leave, balance)");
    expect(normalizeSpoken("मुझे सैलरी सर्टिफिकेट चाहिए", "hi-IN")).toBe("मुझे सैलरी सर्टिफिकेट चाहिए (salary, certificate)");
    expect(normalizeSpoken("  leave balance  ", "en-IN")).toBe("leave balance");
    expect(normalizeSpoken("नमस्ते", "hi-IN")).toBe("नमस्ते");
  });

  it("labels the demo honestly", () => {
    expect(VOICE_LABEL).toBe("Browser speech (demo; processed by the browser vendor). Production: Exotel/Twilio + self-hosted Whisper.");
  });
});

describe("spoken phrasing in the Help bot", () => {
  it("answers natural spoken balance questions itself instead of handing them to a person", () => {
    for (const text of ["how many leave days do I have", "how many leaves do I have left", "kitni chutti bachi hai", normalizeSpoken("मेरी छुट्टी कितनी बची है", "hi-IN")]) {
      const b = base();
      const r = startConversation(b, "e04", asEmployee(b, "e04"));
      const s = sendChatMessage(r.state, { conversationId: r.conversationId, text }, asEmployee(b, "e04"));
      const c = s.conversations.find((x) => x.id === r.conversationId)!;
      expect([text, c.status, c.messages.at(-1)!.text]).toEqual([text, "bot", expect.stringMatching(/leave balance/)]);
    }
  });
});

describe("spoken replies", () => {
  const msg = (card: ChatMessage["card"], text = "Here's your leave balance. (Source: Leave policy §1)"): ChatMessage => ({ id: "m", at: T, from: "bot", text, card });
  it("reads card numbers aloud but never a salary figure or phone number", () => {
    expect(spokenReply(msg({ kind: "balances", available: { annual: 14, sick: 1, casual: 5 }, pending: { annual: 0, sick: 0, casual: 0 } }))).toBe(
      "Here's your leave balance. Annual: 14 days. Sick: 1 day. Casual: 5 days.",
    );
    const doc = spokenReply(msg({ kind: "confirm_document", actionId: "a", documentType: "salary_certificate", maskedSalary: "₹X,XX,X00", status: "pending" }, "I can request a salary certificate. Salary: ₹X,XX,X00"));
    expect(doc).toContain("Tap Confirm");
    expect(doc).not.toContain("₹");
    expect(doc).toContain("an amount shown on screen");
    const call = spokenReply(msg({ kind: "emergency_call", toId: "e29", toName: "Varun Thakur", toRole: "HR partner", phoneMasked: "+91-9XXXX-X0029" }, "Calling your HR partner."));
    expect(call).toBe("Calling your HR partner. Tap the call button to reach Varun Thakur.");
    expect(call).not.toMatch(/\d{4}/);
  });
});

describe("Talk to HR → Chief", () => {
  it("routes a spoken question by the visible table and logs the route only, never the words", () => {
    const words = "What are the leave rules during the sale?";
    expect(routeQuestion(words)?.to).toBe("policy");
    const s = raise(base(), { type: "chief.ask", payload: { channel: "voice", route: "policy", lang: "en-IN", conversationId: "CONV-1" }, incidentId: "INC-VOICE-CONV-1", idempotencyKey: "v1" }, T);
    const line = s.audit.find((a) => a.action === "Voice question routed");
    expect(line?.detail).toBe("CONV-1 (en-IN): topic policy question (policy); answered by the Help bot");
    expect(JSON.stringify(s.agentos.events)).not.toContain("leave rules during the sale");
    // No agent-to-agent chatter for voice: the Help bot answers, the Chief only records the route.
    expect(s.agentos.messages.filter((m) => m.incidentId === "INC-VOICE-CONV-1")).toEqual([]);
    expect(s.agentos.flags).toEqual([]);
  });

  it("an unknown topic is logged as general (Help bot first, then a person)", () => {
    const s = raise(base(), { type: "chief.ask", payload: { channel: "voice", route: "", conversationId: "CONV-2" }, incidentId: "INC-VOICE-CONV-2", idempotencyKey: "v2" }, T);
    expect(s.audit.find((a) => a.action === "Voice question routed")?.detail).toMatch(/general → Help bot/);
  });
});
