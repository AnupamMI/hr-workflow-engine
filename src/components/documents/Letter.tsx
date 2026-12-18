"use client";
// On-screen letter (same parts as the PDF) + Download PDF + a dialog to view an issued document.
import Link from "@/components/AppLink";
import { useEffect, useRef, useState } from "react";
import { LETTER_ISSUER, letterParts, type AppState, type IssuedDocument, type LetterParts } from "@/lib/engine";
import { downloadLetterPdf } from "@/lib/pdf";
import { BodyPortal } from "../BodyPortal";
import { toast } from "../Toaster";
import { Button, SimulatedTag, cx } from "../ui";

export function LetterPreview({ parts, className }: { parts: LetterParts; className?: string }) {
  return (
    <article
      aria-label={`${parts.title}, reference ${parts.refNo}`}
      data-testid="letter"
      className={cx("relative overflow-hidden rounded-xl bg-white text-slate-900 shadow-lg ring-1 ring-slate-900/10", className)}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
        <span className="-rotate-[30deg] select-none text-7xl font-black tracking-widest text-rose-600/[0.07] sm:text-8xl">SAMPLE</span>
      </div>
      <div className="h-1.5 bg-indigo-600" />
      <div className="relative p-5 sm:p-8">
        <header className="border-b border-slate-200 pb-3">
          <p className="text-xl font-bold">{parts.company}</p>
          <p className="text-[11px] text-slate-500">{parts.city}, India · {LETTER_ISSUER.note}</p>
        </header>
        <div className="mt-4 flex flex-wrap justify-between gap-2 text-xs sm:text-sm">
          <span>
            Ref: <span className="font-mono">{parts.refNo}</span>
          </span>
          <span>Date: {parts.date}</span>
        </div>
        <h3 className="mt-6 text-center text-sm font-bold uppercase tracking-wide sm:text-base">{parts.title}</h3>
        <div className="mt-5 space-y-3 text-sm leading-relaxed">
          {parts.paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
        <div className="mt-8 text-sm">
          <p>For {parts.company}</p>
          <div className="mt-8 w-44 border-t border-slate-400" />
          <p className="mt-1 font-semibold">{parts.signatory}</p>
          <p className="text-xs text-slate-500">{parts.signer}</p>
        </div>
        <footer className="mt-6 rounded-lg bg-indigo-50/60 px-3 py-2 text-xs ring-1 ring-indigo-100">
          <span className="font-semibold">Verification code: </span>
          <span className="font-mono" data-testid="verification-code">
            {parts.verificationCode}
          </span>
          <span className="text-slate-500"> · check it on the Verify page · SAMPLE, synthetic data</span>
        </footer>
      </div>
    </article>
  );
}

export function DownloadPdfButton({ parts, variant = "primary" }: { parts: LetterParts; variant?: "primary" | "secondary" }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant={variant}
      disabled={busy}
      data-testid="download-pdf"
      onClick={async () => {
        setBusy(true);
        try {
          await downloadLetterPdf(parts);
          toast({ tone: "success", title: "PDF downloaded", body: `${parts.title} · ${parts.refNo}` });
        } catch {
          toast({ tone: "error", title: "Could not make the PDF", body: "Please try again." });
        } finally {
          setBusy(false);
        }
      }}
    >
      <span aria-hidden>⬇</span> {busy ? "Making PDF…" : "Download PDF"}
    </Button>
  );
}

/** Modal with an issued document and its Download PDF button. */
export function DocumentDialog({ state, doc, onClose }: { state: AppState; doc: IssuedDocument | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (doc && !d.open) d.showModal();
    if (!doc && d.open) d.close();
  }, [doc]);
  const parts = doc ? letterParts(state, doc) : null;
  return (
    <BodyPortal>
      <dialog
        ref={ref}
        onClose={onClose}
        onClick={(e) => e.target === ref.current && onClose()}
        aria-label={parts ? `${parts.title} ${parts.refNo}` : "Document"}
        className="m-auto w-[min(44rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-2rem)] overflow-auto rounded-2xl bg-white/95 p-0 shadow-2xl backdrop:bg-slate-900/40 backdrop:backdrop-blur-sm"
      >
        {parts && doc && (
          <div className="p-4 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <h2 className="mr-auto text-lg font-semibold text-slate-900">{parts.title}</h2>
              <SimulatedTag>sample</SimulatedTag>
              <DownloadPdfButton parts={parts} />
              <Button variant="secondary" onClick={onClose} aria-label="Close">
                Close
              </Button>
            </div>
            <LetterPreview parts={parts} />
            <p className="mt-3 text-xs text-slate-500">
              Request <Link href={`/requests?id=${doc.requestId}`} className="underline" onClick={onClose}>{doc.requestId}</Link> · anyone can check the code on{" "}
              <Link href="/verify" className="underline" onClick={onClose}>Verify</Link>.
            </p>
          </div>
        )}
      </dialog>
    </BodyPortal>
  );
}
