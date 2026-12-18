"use client";
// In-app notifications for whoever is using the app: step changes, new tasks and overdue reminders.
import { Icon } from "./icons";
import { useAppRouter } from "@/components/AppLink";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useRef, useState } from "react";
import { markNotificationsRead, notificationsFor, type AppNotification } from "@/lib/engine";
import { timeAgo } from "@/lib/format";
import { dispatch, nowISO, notificationRecipient, useAppState, useSession } from "@/lib/store/store";
import { cx } from "./ui";

const KIND_ICON: Record<AppNotification["kind"], string> = { status: "check", task: "list", overdue: "clock", escalated: "alert" };
const KIND_TONE: Record<AppNotification["kind"], string> = {
  status: "text-indigo-600",
  task: "text-sky-600",
  overdue: "text-rose-600",
  escalated: "text-amber-600",
};

export function NotificationBell() {
  const state = useAppState();
  const session = useSession();
  const router = useAppRouter();
  const to = notificationRecipient(session);
  const items = notificationsFor(state, to);
  const unread = items.filter((n) => !n.read).length;
  const [open, setOpen] = useState(false);
  const panelId = useId();
  // Shake the bell whenever the unread count goes up.
  const [shakeKey, setShakeKey] = useState(0);
  const prevUnread = useRef(unread);
  useEffect(() => {
    if (unread > prevUnread.current) setShakeKey((k) => k + 1);
    prevUnread.current = unread;
  }, [unread]);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const openItem = (n: AppNotification) => {
    dispatch((s) => markNotificationsRead(s, to, [n.id]));
    setOpen(false);
    if (n.requestId) router.push(`/requests?id=${n.requestId}`);
    else if (n.link) router.push(n.link);
  };
  const now = Date.parse(nowISO());

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        data-testid="bell"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Notifications, ${unread} unread`}
        onClick={() => setOpen((o) => !o)}
        className="btn-press relative grid h-9 w-9 place-items-center rounded-full bg-white/70 text-slate-700 ring-1 ring-inset ring-slate-900/10 hover:bg-white"
      >
        <svg key={shakeKey} aria-hidden viewBox="0 0 24 24" className={cx("h-5 w-5", shakeKey > 0 && "bell-shake")} fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" strokeLinejoin="round" />
          <path d="M10.3 20a2 2 0 0 0 3.4 0" strokeLinecap="round" />
        </svg>
        {unread > 0 && (
          <motion.span key={unread} initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ duration: 0.4, ease: "easeOut" as const }} data-testid="bell-count" className="absolute -right-1.5 -top-1.5 min-w-5 rounded-full bg-rose-600 px-1 text-center text-[11px] font-semibold leading-5 text-white">
            {unread > 99 ? "99+" : unread}
          </motion.span>
        )}
      </button>
      <AnimatePresence>
      {open && (
        <motion.div
          id={panelId}
          initial={{ opacity: 0, scale: 0.96, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: -4 }}
          transition={{ duration: 0.4, ease: "easeOut" as const }}
          style={{ transformOrigin: "top right" }}
          className="glass-panel fixed inset-x-2 top-16 z-50 max-h-[70dvh] overflow-y-auto sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-96"
        >
          <div className="sticky top-0 flex items-center justify-between border-b border-slate-900/5 bg-white/90 px-4 py-2.5 backdrop-blur">
            <p className="text-sm font-semibold text-slate-900">Notifications {unread > 0 && <span className="font-normal text-slate-500">· {unread} unread</span>}</p>
            {unread > 0 && (
              <button type="button" className="text-xs font-medium text-indigo-700 hover:underline" onClick={() => dispatch((s) => markNotificationsRead(s, to))}>
                Mark all read
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">Nothing yet. You&apos;ll hear here when a step changes, a task is assigned to you, or something is overdue.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {items.slice(0, 30).map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => openItem(n)} className={cx("flex w-full gap-3 px-4 py-3 text-left hover:bg-slate-50", !n.read && "bg-indigo-50/50")}>
                    <span aria-hidden className={cx("mt-0.5 text-sm", KIND_TONE[n.kind])}><Icon name={KIND_ICON[n.kind]} className="h-3.5 w-3.5" /></span>
                    <span className="min-w-0 flex-1">
                      <span className={cx("block text-sm", n.read ? "text-slate-700" : "font-semibold text-slate-900")}>{n.title}</span>
                      <span className="block text-xs text-slate-600">{n.body}</span>
                      <span className="mt-0.5 block text-[11px] text-slate-400">{timeAgo(n.at, now)}</span>
                    </span>
                    {!n.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-indigo-600" aria-label="unread" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}
