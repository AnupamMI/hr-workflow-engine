"use client";
import { AnimatePresence, motion } from "motion/react";
import { useSyncExternalStore } from "react";
import { IconX } from "./icons";
import { cx } from "./ui";

export interface Toast {
  id: number;
  tone: "success" | "warning" | "error" | "info";
  title: string;
  body?: string;
}

let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const EMPTY: Toast[] = [];

export function toast(t: Omit<Toast, "id">, ms = 6000): void {
  const id = nextId++;
  toasts = [...toasts, { ...t, id }];
  emit();
  setTimeout(() => dismiss(id), ms);
}

function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

/** Every toast is glass; only a small status dot says good or bad. */
const DOT = {
  success: "bg-emerald-500",
  warning: "bg-slate-400",
  error: "bg-rose-500",
  info: "bg-indigo-500",
};

export function Toaster() {
  const list = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => toasts,
    () => EMPTY,
  );
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-50 sm:bottom-24 flex flex-col items-center gap-2 px-4 sm:items-end">
      <AnimatePresence initial={false}>
      {list.map((t) => (
        <motion.div
          key={t.id}
          layout
          role="status"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, x: 40, transition: { duration: 0.15 } }}
          transition={{ duration: 0.4, ease: "easeOut" as const }}
          className="glass-panel pointer-events-auto w-full max-w-sm px-4 py-3 text-slate-900"
        >
          <div className="flex items-start justify-between gap-3">
            <p className="flex items-center gap-2 text-sm font-medium">
              <span aria-hidden className={cx("h-1.5 w-1.5 shrink-0 rounded-full", DOT[t.tone])} />
              {t.title}
            </p>
            <button type="button" onClick={() => dismiss(t.id)} className="-m-1 rounded p-1 text-slate-500 hover:text-slate-900" aria-label="Dismiss">
              <IconX className="h-3.5 w-3.5" />
            </button>
          </div>
          {t.body && <p className="mt-1 pl-3.5 text-sm text-slate-600">{t.body}</p>}
        </motion.div>
      ))}
      </AnimatePresence>
    </div>
  );
}
