"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { evaluateDocument, submitDocument, type DocumentType } from "@/lib/engine";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, getState, nowISO } from "@/lib/store/store";
import { announceOutcome } from "../outcome";
import { RuleResults, Verdict } from "../RuleResults";
import { toast } from "../Toaster";
import { Button, Card, Field, PageHeader, cx, inputClass } from "../ui";

const OPTIONS: Array<{ id: DocumentType; title: string; body: string }> = [
  { id: "salary_certificate", title: "Salary certificate", body: "For a loan, visa or rental agreement. Usually issued instantly." },
  { id: "experience_letter", title: "Experience letter", body: "Issued automatically when you leave; for current employees HR checks the purpose first." },
];

export function DocumentForm() {
  const { state, me, ctx } = useCurrent();
  const router = useRouter();
  const [documentType, setDocumentType] = useState<DocumentType>("salary_certificate");
  const [purpose, setPurpose] = useState("");
  const preview = evaluateDocument(state, me, { kind: "document", documentType, purpose }, nowISO());

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    try {
      const { requestId } = dispatch((s) => submitDocument(s, { employeeId: me.id, documentType, purpose }, ctx()));
      announceOutcome(getState(), requestId);
      router.push(`/requests?id=${requestId}`);
    } catch (err) {
      toast({ tone: "error", title: "Could not submit", body: (err as Error).message });
    }
  };

  return (
    <>
      <PageHeader title="Request a document" subtitle={`Requesting as ${me.name}.`} />
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <form onSubmit={onSubmit} className="space-y-4">
            <fieldset className="space-y-2">
              <legend className="mb-1.5 text-sm font-medium text-slate-800">Which document?</legend>
              {OPTIONS.map((o) => (
                <label
                  key={o.id}
                  className={cx(
                    "flex cursor-pointer gap-3 rounded-lg border p-3",
                    documentType === o.id ? "border-indigo-500 bg-indigo-50/50 ring-1 ring-indigo-500" : "border-slate-200 hover:bg-slate-50",
                  )}
                >
                  <input type="radio" name="doc" className="mt-1 accent-indigo-600" checked={documentType === o.id} onChange={() => setDocumentType(o.id)} />
                  <span>
                    <span className="block text-sm font-medium text-slate-900">{o.title}</span>
                    <span className="block text-sm text-slate-600">{o.body}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <Field label="Purpose (optional)" htmlFor="purpose">
              <input id="purpose" className={inputClass} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="e.g. Home loan application" />
            </Field>
            <Button type="submit">Submit request</Button>
          </form>
        </Card>
        <Card title="What will happen" className="lg:col-span-2">
          <div className="space-y-3">
            <Verdict check={preview} />
            <RuleResults check={preview} />
          </div>
        </Card>
      </div>
    </>
  );
}
