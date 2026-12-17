"use client";
import { AnimatePresence, motion } from "motion/react";
import { useSyncExternalStore } from "react";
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

const TONE = {
  success: "border-emerald-200/80 bg-emerald-50/90 text-emerald-900",
  warning: "border-amber-200/80 bg-amber-50/90 text-amber-900",
  error: "border-rose-200/80 bg-rose-50/90 text-rose-900",
  info: "border-white/70 bg-white/90 text-slate-900",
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
          initial={{ opacity: 0, y: 16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, x: 40, transition: { duration: 0.15 } }}
          transition={{ type: "spring", stiffness: 420, damping: 30 }}
          className={cx("pointer-events-auto w-full max-w-sm rounded-2xl border px-4 py-3 shadow-xl shadow-slate-900/10 backdrop-blur-xl", TONE[t.tone])}
        >
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm font-semibold">{t.title}</p>
            <button type="button" onClick={() => dismiss(t.id)} className="-m-1 rounded p-1 text-xs opacity-60 hover:opacity-100" aria-label="Dismiss">
              ✕
            </button>
          </div>
          {t.body && <p className="mt-0.5 text-sm opacity-90">{t.body}</p>}
        </motion.div>
      ))}
      </AnimatePresence>
    </div>
  );
}
