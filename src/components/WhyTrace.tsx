"use client";
// Extra B4: a "Why?" button next to a number. Opens the trace: formula, every record it comes from (linked), the rule
// and policy version, and whether the parts add up to the number shown.
import Link from "@/components/AppLink";
import { useEffect, useRef, useState } from "react";
import type { Trace, TraceStep } from "@/lib/why/trace";
import { BodyPortal } from "./BodyPortal";
import { Badge, Button, cx } from "./ui";

const KIND_MARK: Record<TraceStep["kind"], string> = { start: "◦", change: "•", rule: "§", result: "=", note: "!" };

export function WhyButton({ trace, label = "Why?", className, testId }: { trace: () => Trace; label?: string; className?: string; testId?: string }) {
  const [t, setT] = useState<Trace | null>(null);
  return (
    <>
      <button type="button" className={cx("text-xs font-medium text-indigo-700 underline decoration-dotted underline-offset-2 hover:text-indigo-900", className)} onClick={() => setT(trace())} data-testid={testId}>
        {label}
      </button>
      {t && (
        <BodyPortal>
          <WhyDialog trace={t} onClose={() => setT(null)} />
        </BodyPortal>
      )}
    </>
  );
}

function WhyDialog({ trace, onClose }: { trace: Trace | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (trace && !d.open) d.showModal();
    if (!trace && d.open) d.close();
  }, [trace]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-label={trace ? `Why: ${trace.title}` : "Why"}
      className="m-auto w-[min(40rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-2rem)] overflow-auto rounded-2xl bg-white/95 p-0 text-left shadow-2xl backdrop:bg-slate-900/40 backdrop:backdrop-blur-sm"
      data-testid="why-dialog"
    >
      {trace && (
        <div className="p-4 sm:p-5">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-base font-semibold text-slate-900">
              Why {trace.title}: <span className="tabular-nums">{trace.value}</span>
            </h2>
            {trace.reconciles ? <Badge tone="green">adds up</Badge> : <Badge tone="amber">doesn&apos;t add up — see “!”</Badge>}
            <Button size="sm" variant="secondary" onClick={onClose}>
              Close
            </Button>
          </div>
          <p className="rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800" data-testid="why-formula">
            {trace.formula}
          </p>
          <ol className="mt-3 space-y-1.5 text-sm" data-testid="why-steps">
            {trace.steps.map((s, i) => (
              <li key={i} className={cx("flex gap-2", s.kind === "result" && "font-medium text-slate-900", s.kind === "note" && "text-amber-800", s.kind === "rule" && "text-slate-600")}>
                <span aria-hidden className="w-3 shrink-0 text-center text-slate-400">{KIND_MARK[s.kind]}</span>
                <span className="min-w-0 flex-1">
                  {s.href ? (
                    <Link href={s.href} className="underline decoration-slate-300 underline-offset-2 hover:decoration-slate-600" onClick={onClose}>
                      {s.label}
                    </Link>
                  ) : (
                    s.label
                  )}
                  {s.policyVersion && <span className="ml-1 text-xs text-slate-500">· policy {s.policyVersion}</span>}
                </span>
                {s.value && <span className="shrink-0 tabular-nums">{s.value}</span>}
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs text-slate-500">Rebuilt from the records each time you open it; nothing here is an estimate.</p>
        </div>
      )}
    </dialog>
  );
}
