"use client";
import { useEffect } from "react";
import { resetDemo } from "@/lib/store/store";
import { RESET_CONFIRM, confirmAction } from "./ConfirmDialog";
import { Button } from "./ui";

/** What people see when a page breaks: plain words, and two ways out. */
export function FriendlyError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const resetAndRetry = async () => {
    if (!(await confirmAction(RESET_CONFIRM))) return;
    try {
      resetDemo();
    } catch {
      // storage may be the problem: clear it directly
      try {
        localStorage.removeItem("hr-demo:state");
      } catch {}
    }
    retry();
  };

  return (
    <div role="alert" className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
      <p aria-hidden className="text-4xl">🧭</p>
      <h1 className="mt-3 text-xl font-semibold text-slate-900">Something went wrong</h1>
      <p className="mt-2 text-sm text-slate-600">
        This page hit a problem. Usually trying again works. If it keeps happening, the demo data in this browser may be damaged: resetting it fixes that.
      </p>
      <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
        <Button className="py-2.5" onClick={() => retry()}>
          Try again
        </Button>
        <Button variant="danger" className="py-2.5" onClick={resetAndRetry}>
          Reset demo data
        </Button>
      </div>
      {error instanceof Error && error.message && (
        <details className="mt-5 text-left text-xs text-slate-500">
          <summary className="cursor-pointer">Technical details</summary>
          <p className="mt-2 break-words font-mono">{error.message}</p>
        </details>
      )}
    </div>
  );
}
