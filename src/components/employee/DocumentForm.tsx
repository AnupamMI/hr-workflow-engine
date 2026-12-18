"use client";
// One-click documents: pick a letter, it is filled from your record and shown at once (or sent to HR first).
import Link from "@/components/AppLink";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { DOCUMENT_INFO, DOCUMENT_TYPES, evaluateDocument, letterParts, submitDocument, type DocumentType } from "@/lib/engine";
import { DOCUMENT_LABELS } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, getState, nowISO } from "@/lib/store/store";
import { documentFormSchema, validate } from "@/lib/validation";
import { DownloadPdfButton, LetterPreview } from "../documents/Letter";
import { toast } from "../Toaster";
import { Badge, Button, Card, Field, PageHeader, SimulatedTag, cx, inputClass, invalidClass } from "../ui";

type Result =
  | { kind: "issued"; requestId: string; docId: string }
  | { kind: "waiting"; requestId: string; who: string; why: string }
  | { kind: "rejected"; requestId: string; why: string };

export function DocumentForm() {
  const { state, me, ctx } = useCurrent();
  const [purpose, setPurpose] = useState("");
  const [purposeError, setPurposeError] = useState<string>();
  const [busy, setBusy] = useState<DocumentType | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const get = (documentType: DocumentType) => {
    const v = validate(documentFormSchema, { documentType, purpose });
    if (!v.ok) {
      setPurposeError(v.errors.purpose);
      document.getElementById("purpose")?.focus();
      return;
    }
    setPurposeError(undefined);
    setBusy(documentType);
    try {
      const { requestId } = dispatch((s) => submitDocument(s, { employeeId: me.id, ...v.data }, ctx()));
      const s = getState();
      const r = s.requests.find((x) => x.id === requestId)!;
      const doc = s.documents.find((d) => d.requestId === requestId);
      if (doc) {
        setResult({ kind: "issued", requestId, docId: doc.id });
        toast({ tone: "success", title: `${doc.title} ready`, body: `Issued instantly · ${doc.refNo}` });
      } else if (r.status === "rejected") {
        setResult({ kind: "rejected", requestId, why: r.timeline.at(-1)?.note.replace(/^Automatically rejected: /, "") ?? "" });
      } else {
        setResult({ kind: "waiting", requestId, who: r.assignee?.name ?? "HR", why: r.exceptionReasons.join(" ") });
        toast({ tone: "warning", title: `Sent to ${r.assignee?.name ?? "HR"} for approval`, body: "It is generated automatically once approved." });
      }
    } catch (err) {
      toast({ tone: "error", title: "Could not request it", body: (err as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const issued = result?.kind === "issued" ? state.documents.find((d) => d.id === result.docId) : undefined;
  const parts = issued ? letterParts(state, issued) : null;

  return (
    <>
      <PageHeader
        title="Documents"
        subtitle="One click: filled from your record, ready to download."
        help="Letters are SAMPLES filled from synthetic data. Salary is masked. Experience and relieving letters need HR approval first, then they are generated automatically."
      />
      <Card className="mb-4">
        <Field label="Purpose (optional)" htmlFor="purpose" error={purposeError}>
          <input
            id="purpose"
            className={cx(inputClass, purposeError && invalidClass)}
            value={purpose}
            maxLength={200}
            onChange={(e) => {
              setPurposeError(undefined);
              setPurpose(e.target.value);
            }}
            placeholder="e.g. Home loan application"
          />
        </Field>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {DOCUMENT_TYPES.map((t) => {
            const info = DOCUMENT_INFO[t];
            const check = evaluateDocument(state, me, { kind: "document", documentType: t, purpose }, nowISO());
            const blocked = check.decision === "reject";
            const instant = check.decision === "approve";
            return (
              <li key={t} className="glass-card lift flex flex-col p-4" data-testid={`doc-${t}`}>
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium text-slate-900">{DOCUMENT_LABELS[t]}</p>
                  {blocked ? <Badge tone="red">Already requested</Badge> : instant ? <Badge tone="green">⚡ Instant</Badge> : <Badge tone="amber">HR approves</Badge>}
                </div>
                <p className="mt-1 flex-1 text-sm text-slate-600">{info.short}</p>
                <Button className="mt-3 w-full" variant={instant ? "primary" : "secondary"} disabled={!!busy || blocked} onClick={() => get(t)} data-testid={`get-${t}`}>
                  {busy === t ? "Working…" : instant ? "Get it now" : "Request it"}
                </Button>
              </li>
            );
          })}
        </ul>
      </Card>

      <AnimatePresence mode="wait">
        {result && (
          <motion.div key={result.requestId} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
            {parts && issued ? (
              <Card
                title={<span className="flex items-center gap-2">{parts.title} <SimulatedTag>sample</SimulatedTag></span>}
                action={<DownloadPdfButton parts={parts} />}
              >
                <LetterPreview parts={parts} className="mx-auto max-w-2xl" />
                <p className="mt-3 text-center text-xs text-slate-500">
                  Saved in <Link href="/" className="underline">My documents</Link> · request{" "}
                  <Link href={`/requests?id=${issued.requestId}`} className="underline">{issued.requestId}</Link>
                </p>
              </Card>
            ) : (
              <Card>
                <p className={cx("font-medium", result.kind === "rejected" ? "text-rose-700" : "text-amber-800")} data-testid="doc-result">
                  {result.kind === "waiting" ? `Sent to ${result.who} for approval.` : "Not issued."}
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  {result.kind === "waiting" ? `${result.why} You'll get a notification, and the letter appears in My documents once approved.` : "why" in result ? result.why : ""}
                </p>
                <Link href={`/requests?id=${result.requestId}`} className="mt-2 inline-block text-sm text-indigo-700 underline">
                  Track {result.requestId}
                </Link>
              </Card>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
