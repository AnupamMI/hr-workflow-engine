"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const KEY = "hr-demo:demo-banner";

function wasDismissed(): boolean {
  try {
    return localStorage.getItem(KEY) === "dismissed";
  } catch {
    return false;
  }
}

/** Slim notice that this is a demo. Rendered inside ClientArea, so it reads localStorage only in the browser. */
export function DemoBanner() {
  const [hidden, setHidden] = useState(wasDismissed);
  // Portals carry no docs links (About and How it works are reached from the landing page and footer).
  const inPortal = (usePathname() ?? "").startsWith("/app/");
  if (hidden) return null;
  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(KEY, "dismissed");
    } catch {
      // Storage blocked: hide for this page view only.
    }
  };
  return (
    <div role="note" aria-label="Demo mode" data-testid="demo-banner" className="border-b border-violet-200 bg-violet-50/90 text-xs text-violet-900">
      <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-1.5">
        <p className="min-w-0 flex-1">
          <span className="font-semibold">Demo mode</span>
          <span className="text-violet-800"> · Synthetic data · role switcher instead of login · integrations SIMULATED · data stays in this browser</span>
          {!inPortal && (
            <>
              <span className="text-violet-800"> · </span>
              <Link href="/about" className="font-medium underline underline-offset-2 hover:text-violet-700">
                About this demo
              </Link>
            </>
          )}
        </p>
        <button type="button" onClick={dismiss} aria-label="Hide this notice" className="-my-1 shrink-0 rounded-md px-1.5 py-0.5 text-base leading-none text-violet-700 hover:bg-violet-100 focus-visible:outline-2 focus-visible:outline-violet-600">
          ×
        </button>
      </div>
    </div>
  );
}
