"use client";
import { catchError, type ErrorInfo } from "next/error";

/** Error boundary for parts of the layout (header, help button) that sit outside the page's error.tsx. */
function WidgetFallback({ name }: { name: string }, { error, retry }: ErrorInfo) {
  console.error(error);
  return (
    <div role="alert" className="mx-auto max-w-6xl px-4 py-2 text-sm text-rose-800">
      The {name} couldn&apos;t load.{" "}
      <button type="button" className="font-medium underline" onClick={() => retry()}>
        Try again
      </button>
    </div>
  );
}

export const WidgetBoundary = catchError(WidgetFallback);
