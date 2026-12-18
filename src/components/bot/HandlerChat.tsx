"use client";
import { Icon } from "../icons";
import { useState, type FormEvent } from "react";
import { canViewConversation, replyInConversation, resolveConversation, suggestReply, type HRRequest } from "@/lib/engine";
import { dateTime } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, nowISO } from "@/lib/store/store";
import { handlerReplySchema, validate } from "@/lib/validation";
import { toast } from "../Toaster";
import { Badge, Button, Card, FieldError, SimulatedTag, cx, fieldA11y, inputClass, invalidClass } from "../ui";

/** The help-bot conversation behind a ticket. Message text is shown only to the employee and the assigned handler. */
export function HandlerChat({ ticket }: { ticket: HRRequest }) {
  const { state, actor, ctx } = useCurrent();
  const p = ticket.payload.kind === "query" ? ticket.payload : undefined;
  const conv = p?.conversationId ? state.conversations.find((c) => c.id === p.conversationId) : undefined;
  const [draft, setDraft] = useState("");
  const [source, setSource] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  if (!p || !conv) return null;

  const employee = state.employees.find((e) => e.id === conv.employeeId);
  const isHandler = conv.status === "with_human" && ticket.assignee?.id === actor.id;
  const canSee = canViewConversation(state, conv, actor.id);
  const summary = p.handoff;

  const run = (fn: () => void, ok: string) => {
    if (busy) return;
    setBusy(true);
    try {
      fn();
      toast({ tone: "success", title: ok });
    } catch (err) {
      toast({ tone: "error", title: "Could not do that", body: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const send = (e: FormEvent) => {
    e.preventDefault();
    const v = validate(handlerReplySchema, { text: draft });
    if (!v.ok) {
      setError(v.errors.text);
      document.getElementById("handler-reply")?.focus();
      return;
    }
    setError(undefined);
    const text = v.data.text;
    run(() => {
      dispatch((s) => replyInConversation(s, { conversationId: conv.id, text }, ctx()));
      setDraft("");
      setSource(undefined);
    }, "Reply sent");
  };

  const useSuggestion = () => {
    const s = suggestReply(state, conv.id, actor.name, nowISO());
    setDraft(s.text);
    setSource(s.source);
  };

  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          Help chat {conv.handoff?.confidential && <Badge tone="neutral"><Icon name="lock" className="h-3 w-3" /> Confidential</Badge>}
        </span>
      }
    >
      {summary && canSee && (
        <div className="mb-4 rounded-lg bg-slate-50 p-3 text-sm">
          <p className="font-medium text-slate-900">Hand-over summary</p>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-slate-700">
            <dt className="text-slate-500">About</dt>
            <dd>{summary.intent}</dd>
            <dt className="text-slate-500">Why</dt>
            <dd>{summary.reason}</dd>
          </dl>
          <ul className="mt-2 list-disc space-y-0.5 pl-5 text-slate-700">
            {summary.details.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500">Bot already tried: {summary.botTried.join(" · ")}</p>
        </div>
      )}

      {canSee ? (
        <ol className="max-h-96 space-y-2 overflow-y-auto rounded-lg border border-slate-100 p-3" aria-label="Messages">
          {conv.messages.map((m) => (
            <li key={m.id} className={cx("flex flex-col", m.from === "employee" ? "items-start" : "items-end")}>
              <span className="text-[11px] text-slate-500">
                {m.from === "employee" ? employee?.name : m.from === "handler" ? m.author : "Help bot"} · {dateTime(m.at)}
              </span>
              <span
                className={cx(
                  "max-w-[85%] rounded-xl px-3 py-1.5 text-sm whitespace-pre-line",
                  m.from === "employee" ? "bg-slate-100 text-slate-900" : m.from === "handler" ? "bg-emerald-50 ring-1 ring-emerald-200" : "bg-indigo-50 text-slate-800",
                )}
              >
                {m.text}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700">
          Messages are private. Only {employee?.name ?? "the employee"} and {ticket.assignee?.name ?? "the assigned handler"} can read this conversation.
          {summary && !summary.confidential && <> Topic: {summary.intent}.</>}
        </p>
      )}

      {isHandler && (
        <form onSubmit={send} noValidate className="mt-4 space-y-2" aria-busy={busy}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="handler-reply" className="text-sm font-medium text-slate-800">
              Your reply to {employee?.name.split(" ")[0]}
            </label>
            <Button variant="secondary" size="sm" onClick={useSuggestion}>
              Suggest a reply (demo)
            </Button>
          </div>
          <textarea
            id="handler-reply"
            rows={4}
            value={draft}
            onChange={(e) => {
              setError(undefined);
              setDraft(e.target.value);
            }}
            className={cx(inputClass, error && invalidClass)}
            {...fieldA11y("handler-reply", error)}
            placeholder="Write a reply…"
          />
          {error && <FieldError id="handler-reply-error">{error}</FieldError>}
          {source !== undefined || draft ? (
            <p className="flex items-center gap-2 text-xs text-slate-500">
              <SimulatedTag>AI assist — demo</SimulatedTag> Suggestions are drafts{source ? ` from ${source}` : ""}. Edit before sending — nothing is sent automatically.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>
              Send reply
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => run(() => dispatch((s) => resolveConversation(s, { conversationId: conv.id }, ctx())), "Conversation resolved")}
            >
              Mark resolved
            </Button>
          </div>
        </form>
      )}
      {!isHandler && canSee && conv.status === "with_human" && actor.id === conv.employeeId && (
        <p className="mt-3 text-sm text-slate-600">Reply to {ticket.assignee?.name ?? "HR"} from the Help button.</p>
      )}
    </Card>
  );
}
