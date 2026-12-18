"use client";
import Link from "@/components/AppLink";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  ALL_CHIPS,
  CHIP_LABELS,
  confirmChatAction,
  openConversationFor,
  sendChatMessage,
  startConversation,
  type ChatCard,
  type ChatMessage,
  type ChipId,
  type Conversation,
} from "@/lib/engine";
import { DOCUMENT_LABELS, LEAVE_TYPE_LABELS, dateRange, dateTime, requestSummary, shortDate } from "@/lib/format";
import { CallNowCard } from "../CallNow";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, raiseAgentEvent } from "@/lib/store/store";
import { routeQuestion } from "@/lib/agents/roster";
import { VOICE_LABEL, isMuted, setMuted, speak, spokenReply, stopSpeaking, type VoiceLang } from "@/lib/voice";
import { LangSelect, MicButton, useSpeechSupport } from "../MicButton";
import { chatMessageSchema, validate } from "@/lib/validation";
import { toast } from "../Toaster";
import { Badge, Button, SimulatedTag, StatusBadge, cx } from "../ui";
import { Icon } from "../icons";

/** How long the "typing…" dots show. Replies are computed instantly; this only makes the exchange readable. */
const TYPING_MS = 450;

/** Window event that opens the assistant panel (see openAssistant). */
export const OPEN_ASSISTANT_EVENT = "pravah:open-assistant";
export const openAssistant = () => window.dispatchEvent(new Event(OPEN_ASSISTANT_EVENT));

/** Floating "Assistant" button + chat panel, on every Employee portal page. */
export function HelpBot() {
  const { session } = useCurrent();
  const pathname = usePathname();
  if (session.role !== "employee" || !pathname.startsWith("/app/employee")) return null;
  return <HelpBotInner key={session.employeeId} />;
}

function HelpBotInner() {
  const { state, me, ctx } = useCurrent();
  const [open, setOpen] = useState(false);
  const [convId, setConvId] = useState<string | null>(() => openConversationFor(state, me.id)?.id ?? null);
  const conv = state.conversations.find((c) => c.id === convId);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const unread = conv ? conv.messages.filter((m) => m.from === "handler" && m.at > (conv.messages.findLast((x) => x.from === "employee")?.at ?? "")).length : 0;

  const openChat = () => {
    if (!conv || conv.status === "resolved") {
      const res = dispatch((s) => startConversation(s, me.id, ctx()));
      setConvId(res.conversationId);
    }
    setOpen(true);
  };

  const newChat = () => {
    const res = dispatch((s) => startConversation(s, me.id, ctx()));
    setConvId(res.conversationId);
  };

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  // "Ask the assistant" buttons elsewhere in the Employee portal open this panel.
  const openRef = useRef(openChat);
  useEffect(() => {
    openRef.current = openChat;
  });
  useEffect(() => {
    const onOpen = () => openRef.current();
    window.addEventListener(OPEN_ASSISTANT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_ASSISTANT_EVENT, onOpen);
  }, []);

  return (
    <>
      {!open && (
        <button
          ref={buttonRef}
          type="button"
          onClick={openChat}
          aria-expanded={false}
          aria-controls={panelId}
          className="glass-panel !rounded-full fixed right-4 bottom-24 z-40 inline-flex items-center gap-2 px-3.5 py-3 text-sm font-medium text-slate-900 transition-colors duration-300 hover:border-indigo-500/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 sm:right-6 md:bottom-6 md:px-5"
        >
          <Icon name="chat" className="h-5 w-5 text-accent" />
          <span className="sr-only md:not-sr-only">Assistant</span>
          {unread > 0 && (
            <span className="bg-accent rounded-full px-1.5 text-xs font-semibold" aria-label={`${unread} new repl${unread === 1 ? "y" : "ies"}`}>
              {unread}
            </span>
          )}
        </button>
      )}
      {open && conv && <ChatPanel id={panelId} conv={conv} onClose={close} onNewChat={newChat} />}
    </>
  );
}

function ChatPanel({ id, conv, onClose, onNewChat }: { id: string; conv: Conversation; onClose: () => void; onNewChat: () => void }) {
  const { state, ctx } = useCurrent();
  const [text, setText] = useState("");
  const [typingFrom, setTypingFrom] = useState<number | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [inputError, setInputError] = useState<string | undefined>();
  const inputRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const [lang, setLang] = useState<VoiceLang>("en-IN");
  const [muted, setMutedState] = useState(isMuted);
  const speakNext = useRef(false);
  const { tts } = useSpeechSupport();

  const visible = typingFrom === null ? conv.messages : conv.messages.slice(0, typingFrom);
  const lastBot = [...visible].reverse().find((m) => m.from !== "employee");
  // Quick replies stay available after every answer, except while the bot waits for an answer to its question.
  const chips = conv.status === "bot" && typingFrom === null && !conv.awaiting ? (lastBot?.chips ?? ALL_CHIPS) : [];
  const withHuman = conv.status === "with_human";
  const handler = conv.handoff ? state.requests.find((r) => r.id === conv.handoff!.ticketId)?.assignee : undefined;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [visible.length, typingFrom]);

  // After a spoken question, read the answer aloud (once), unless muted.
  useEffect(() => {
    if (typingFrom !== null || !speakNext.current) return;
    const last = conv.messages[conv.messages.length - 1];
    if (!last || last.from === "employee") return;
    speakNext.current = false;
    if (!muted) speak(spokenReply(last), lang);
  }, [typingFrom, conv.messages, muted, lang]);
  useEffect(() => () => stopSpeaking(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const send = (input: { text?: string; chip?: ChipId }) => {
    const before = conv.messages.length;
    try {
      dispatch((s) => sendChatMessage(s, { conversationId: conv.id, ...input }, ctx()));
    } catch (err) {
      toast({ tone: "error", title: "Message not sent", body: (err as Error).message });
      return;
    }
    if (conv.status === "bot") {
      setTypingFrom(before + 1);
      setTimeout(() => setTypingFrom(null), TYPING_MS);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (typingFrom !== null) return;
    const v = validate(chatMessageSchema, { text });
    if (!v.ok) {
      setInputError(v.errors.text);
      return;
    }
    setInputError(undefined);
    setText("");
    send({ text: v.data.text });
  };

  /** A spoken question: same checks as typed text; the Chief logs only its route (no words). */
  const onSpoken = (spoken: string) => {
    if (typingFrom !== null) return;
    const v = validate(chatMessageSchema, { text: spoken.slice(0, 500) });
    if (!v.ok) {
      setInputError(v.errors.text);
      return;
    }
    setInputError(undefined);
    // Only the bot answers instantly; a person's reply arrives later and is read in the chat.
    speakNext.current = conv.status === "bot";
    send({ text: v.data.text });
    raiseAgentEvent("chief.ask", { channel: "voice", route: routeQuestion(v.data.text)?.to ?? "", lang, conversationId: conv.id }, `INC-VOICE-${conv.id}`);
  };

  const decide = (actionId: string, confirm: boolean) => {
    if (busyAction) return;
    setBusyAction(actionId);
    const before = conv.messages.length;
    try {
      dispatch((s) => confirmChatAction(s, { conversationId: conv.id, actionId, confirm }, ctx()));
      setTypingFrom(before);
      setTimeout(() => setTypingFrom(null), TYPING_MS);
    } catch (err) {
      toast({ tone: "error", title: "Could not do that", body: (err as Error).message });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section
      id={id}
      role="dialog"
      aria-label="HR help chat"
      className="glass-panel !rounded-none sm:!rounded-2xl fixed inset-0 z-50 flex flex-col sm:inset-auto sm:right-6 sm:bottom-6 sm:h-[min(640px,calc(100vh-3rem))] sm:w-[400px]"
    >
      <header className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
        <span aria-hidden className="grid size-9 place-items-center rounded-full text-accent ring-1 ring-inset ring-indigo-500/40"><Icon name={withHuman ? "user" : "chat"} className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-slate-900">{withHuman && handler ? handler.name : "HR help"}</h2>
          <p className="truncate text-xs text-slate-500">
            {withHuman ? (conv.handoff?.confidential ? "Confidential · HR" : "A person is handling this") : conv.status === "resolved" ? "Resolved" : "Instant answers"}
          </p>
        </div>
        <SimulatedTag>AI assist — demo</SimulatedTag>
        <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600" aria-label="Close help chat">
          ✕
        </button>
      </header>

      <div ref={logRef} role="log" aria-live="polite" aria-label="Conversation" className="flex-1 space-y-3 overflow-y-auto bg-slate-50 px-3 py-4">
        {visible.map((m) => (
          <Message key={m.id} m={m} busy={busyAction !== null} onDecide={decide} />
        ))}
        {typingFrom !== null && (
          <div className="flex items-center gap-1 px-2" aria-label="Help bot is typing">
            {[0, 1, 2].map((i) => (
              <span key={i} className="size-2 animate-bounce rounded-full bg-slate-400 motion-reduce:animate-none" style={{ animationDelay: `${i * 120}ms` }} />
            ))}
          </div>
        )}
      </div>

      {chips.length > 0 && (
        <div className="flex gap-2 overflow-x-auto border-t border-slate-100 px-3 py-2 sm:flex-wrap" aria-label="Quick replies">
          {chips.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => send({ chip: c })}
              className="shrink-0 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-sm font-medium text-indigo-800 hover:bg-indigo-100 focus-visible:outline-2 focus-visible:outline-indigo-600"
            >
              {CHIP_LABELS[c]}
            </button>
          ))}
        </div>
      )}

      {conv.status === "resolved" ? (
        <div className="border-t border-slate-200 p-3">
          <Button className="w-full py-3 text-base" onClick={onNewChat}>
            Start a new chat
          </Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="border-t border-slate-200 p-3">
          {inputError && (
            <p id={`${id}-input-error`} className="mb-2 text-sm font-medium text-rose-700">
              ⚠ {inputError}
            </p>
          )}
          <div className="mb-2 flex flex-wrap items-start gap-2" aria-label="Talk to HR">
            <MicButton lang={lang} onFinal={onSpoken} label="Talk to HR" />
            <LangSelect value={lang} onChange={setLang} />
            {tts && (
              <button
                type="button"
                onClick={() => {
                  setMuted(!muted);
                  setMutedState(!muted);
                  if (!muted) stopSpeaking();
                }}
                aria-pressed={!muted}
                className="rounded-full px-2 py-1.5 text-xs text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"
                data-testid="speak-replies"
              >
                {muted ? "Replies muted" : "Replies spoken"}
              </button>
            )}
            <p className="w-full text-[10px] leading-snug text-slate-500">{VOICE_LABEL}</p>
          </div>
          <div className="flex gap-2">
          <label htmlFor={`${id}-input`} className="sr-only">
            Message
          </label>
          <input
            id={`${id}-input`}
            ref={inputRef}
            value={text}
            onChange={(e) => {
              setInputError(undefined);
              setText(e.target.value);
            }}
            aria-invalid={inputError ? true : undefined}
            aria-describedby={inputError ? `${id}-input-error` : undefined}
            maxLength={500}
            autoComplete="off"
            placeholder={withHuman ? `Message ${handler?.name.split(" ")[0] ?? "HR"}…` : "Type your question…"}
            className="min-w-0 flex-1 rounded-full border-0 bg-slate-100 px-4 py-2.5 text-base text-slate-900 ring-1 ring-inset ring-slate-200 placeholder:text-slate-500 focus:ring-2 focus:ring-indigo-600 sm:text-sm"
          />
          <Button type="submit" className="rounded-full px-5" disabled={typingFrom !== null}>
            Send
          </Button>
          </div>
        </form>
      )}
    </section>
  );
}

function Message({ m, busy, onDecide }: { m: ChatMessage; busy: boolean; onDecide: (actionId: string, confirm: boolean) => void }) {
  const mine = m.from === "employee";
  return (
    <div className={cx("flex flex-col gap-1", mine ? "items-end" : "items-start")}>
      {m.from === "handler" && <span className="px-1 text-xs font-medium text-slate-600">{m.author}</span>}
      <div
        className={cx(
          "max-w-[85%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-line",
          mine ? "rounded-br-md bg-slate-900/[0.08] text-slate-900" : m.from === "handler" ? "rounded-bl-md bg-emerald-50 text-slate-900 ring-1 ring-emerald-200" : "rounded-bl-md bg-white text-slate-900 ring-1 ring-slate-200",
        )}
      >
        {m.text}
      </div>
      {m.card && (
        <div className="w-full max-w-[92%]">
          <CardView card={m.card} busy={busy} onDecide={onDecide} />
        </div>
      )}
      <time className="px-1 text-[11px] text-slate-500" dateTime={m.at}>
        {dateTime(m.at)}
      </time>
    </div>
  );
}

function CardView({ card, busy, onDecide }: { card: ChatCard; busy: boolean; onDecide: (actionId: string, confirm: boolean) => void }) {
  const { state, me } = useCurrent();
  const box = "rounded-xl bg-white p-3 text-sm ring-1 ring-slate-200";
  switch (card.kind) {
    case "confirm_leave":
    case "confirm_document": {
      const done = card.status !== "pending";
      return (
        <div className={cx(box, "ring-indigo-200")}>
          <p className="text-xs font-semibold tracking-wide text-indigo-700 uppercase">Please confirm</p>
          {card.kind === "confirm_leave" ? (
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="text-slate-500">Type</dt>
              <dd className="font-medium">
                {LEAVE_TYPE_LABELS[card.input.leaveType]}
                {card.input.emergency && " · emergency"}
              </dd>
              <dt className="text-slate-500">Dates</dt>
              <dd className="font-medium">{dateRange(card.input.startDate, card.input.endDate)}</dd>
              <dt className="text-slate-500">Working days</dt>
              <dd className="font-medium">{card.days}</dd>
              <dt className="text-slate-500">Rules say</dt>
              <dd>
                <Badge tone={card.verdict === "approve" ? "green" : card.verdict === "reject" ? "red" : "amber"}>
                  {card.verdict === "approve" ? "Auto-approve" : card.verdict === "reject" ? "Would be declined" : "HR decides"}
                </Badge>
              </dd>
            </dl>
          ) : (
            <p className="mt-2">
              <span className="font-medium">{DOCUMENT_LABELS[card.documentType]}</span>
              {card.documentType === "salary_certificate" && <span className="block text-xs text-slate-500">Salary on the letter: {card.maskedSalary} (shown in full on the document)</span>}
            </p>
          )}
          {card.kind === "confirm_leave" && card.verdictReasons.length > 0 && (
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-slate-600">
              {card.verdictReasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
          {done ? (
            <p className="mt-3 text-xs font-medium text-slate-600">
              {card.status === "confirmed" ? (
                <>
                  ✓ Submitted{" "}
                  {card.requestId && (
                    <Link className="text-indigo-700 underline" href={`/requests?id=${card.requestId}`}>
                      {card.requestId}
                    </Link>
                  )}
                </>
              ) : (
                "Cancelled — nothing was submitted"
              )}
            </p>
          ) : (
            <div className="mt-3 flex gap-2">
              <Button className="flex-1 py-2.5" disabled={busy} onClick={() => onDecide(card.actionId, true)}>
                Confirm
              </Button>
              <Button variant="secondary" className="flex-1 py-2.5" disabled={busy} onClick={() => onDecide(card.actionId, false)}>
                Cancel
              </Button>
            </div>
          )}
        </div>
      );
    }
    case "balances":
      return (
        <div className={box}>
          <ul className="grid grid-cols-3 gap-2 text-center">
            {(["annual", "sick", "casual"] as const).map((t) => (
              <li key={t} className="rounded-lg bg-slate-50 py-2">
                <p className="text-2xl font-semibold tabular-nums">{card.available[t]}</p>
                <p className="text-xs text-slate-600">{LEAVE_TYPE_LABELS[t]}</p>
                {card.pending[t] > 0 && <p className="text-[11px] text-amber-700">{card.pending[t]} pending</p>}
              </li>
            ))}
          </ul>
        </div>
      );
    case "requests":
      return (
        <ul className={cx(box, "divide-y divide-slate-100 p-0")}>
          {card.requestIds.map((rid) => {
            const r = state.requests.find((x) => x.id === rid);
            if (!r) return null;
            return (
              <li key={rid}>
                <Link href={`/requests?id=${rid}`} className="flex items-center gap-2 px-3 py-2 hover:bg-slate-50">
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium">{rid}</span> · {requestSummary(state, r)}
                  </span>
                  <StatusBadge status={r.status} humanTouched={r.humanTouched} />
                </Link>
              </li>
            );
          })}
        </ul>
      );
    case "holidays":
      return (
        <ul className={cx(box, "space-y-1")}>
          {card.holidays.map((h) => (
            <li key={h.date} className="flex justify-between gap-3">
              <span>{h.name}</span>
              <span className="text-slate-500 tabular-nums">{shortDate(h.date)}</span>
            </li>
          ))}
        </ul>
      );
    case "policy":
      return (
        <p className="text-xs text-slate-600">
          <Badge tone="neutral">{card.section}</Badge>
        </p>
      );
    case "emergency_call":
      return (
        <div className="space-y-2">
          <CallNowCard person={card} employeeId={me.id} {...(card.requestId ? { requestId: card.requestId } : {})} compact />
          {card.requestId && (
            <Link className="block text-xs font-medium text-indigo-700 underline" href={`/requests?id=${card.requestId}`}>
              Urgent request {card.requestId}
            </Link>
          )}
        </div>
      );
    case "handoff":
      return (
        <p className="text-xs text-slate-600">
          <Badge tone={card.confidential ? "violet" : "amber"}>{card.confidential ? "Confidential" : "With a person"}</Badge> Ticket{" "}
          <Link className="text-indigo-700 underline" href={`/requests?id=${card.ticketId}`}>
            {card.ticketId}
          </Link>
        </p>
      );
  }
}
