"use client";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { Button } from "./ui";

export interface ConfirmOptions {
  title: string;
  body?: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** Red confirm button for things that can't be undone. */
  danger?: boolean;
}

interface Pending extends ConfirmOptions {
  resolve: (ok: boolean) => void;
}

let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Ask before doing something destructive. Resolves true only if the person clicks the confirm button. */
export function confirmAction(opts: ConfirmOptions): Promise<boolean> {
  pending?.resolve(false);
  return new Promise((resolve) => {
    pending = { ...opts, resolve };
    emit();
  });
}

function settle(ok: boolean) {
  const p = pending;
  pending = null;
  emit();
  p?.resolve(ok);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Mounted once in the layout. */
export function ConfirmHost() {
  const p = useSyncExternalStore(subscribe, () => pending, () => null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!p) return;
    const before = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") settle(false);
      if (e.key === "Tab" && dialogRef.current) {
        // keep focus inside the dialog
        const items = dialogRef.current.querySelectorAll<HTMLElement>("button");
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, [p]);

  if (!p) return null;
  return (
    <div className="fixed inset-0 z-[60] grid place-items-end bg-slate-900/40 p-4 sm:place-items-center" onClick={() => settle(false)}>
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby={p.body ? "confirm-body" : undefined}
        className="w-full max-w-md rounded-2xl border border-white/60 bg-white/90 p-5 shadow-xl backdrop-blur-xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="confirm-title" className="text-lg font-semibold text-slate-900">
          {p.title}
        </h2>
        {p.body && (
          <p id="confirm-body" className="mt-2 text-sm text-slate-600">
            {p.body}
          </p>
        )}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button ref={cancelRef} variant="secondary" className="py-2.5" onClick={() => settle(false)}>
            {p.cancelLabel ?? "Cancel"}
          </Button>
          <Button variant={p.danger ? "dangerSolid" : "primary"} className="py-2.5" onClick={() => settle(true)}>
            {p.confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export const RESET_CONFIRM: ConfirmOptions = {
  title: "Reset all demo data?",
  body: "Every request, chat, log and rule change goes back to the start. This can't be undone.",
  confirmLabel: "Yes, reset everything",
  cancelLabel: "Keep my data",
  danger: true,
};
