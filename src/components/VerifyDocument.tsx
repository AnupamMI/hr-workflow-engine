"use client";
// Check a letter's verification code against the documents issued in this demo (metadata only).
import { useState, type FormEvent } from "react";
import { verifyDocument } from "@/lib/engine";
import { dateTime } from "@/lib/format";
import { useCurrent } from "@/lib/store/hooks";
import { Button, Card, Field, PageHeader, cx, inputClass } from "./ui";

export function VerifyDocument() {
  const { state } = useCurrent();
  const [code, setCode] = useState("");
  const [checked, setChecked] = useState<string | null>(null);
  const hit = checked ? verifyDocument(state, checked) : null;
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setChecked(code);
  };
  return (
    <>
      <PageHeader title="Verify a document" subtitle="Enter the code printed at the bottom of a letter." help="Checks the documents issued in this browser's demo data. Shows only the reference, title, name and date." />
      <Card className="max-w-xl">
        <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
          <Field label="Verification code" htmlFor="code">
            <input id="code" className={cx(inputClass, "font-mono uppercase")} placeholder="ABCD-EF23" value={code} onChange={(e) => setCode(e.target.value)} maxLength={12} />
          </Field>
          <Button type="submit" disabled={!code.trim()}>
            Verify
          </Button>
        </form>
        {checked && (
          <div role="status" data-testid="verify-result" className={cx("mt-4 rounded-xl p-3 text-sm ring-1", hit ? "bg-emerald-50 text-emerald-900 ring-emerald-200" : "bg-rose-50 text-rose-900 ring-rose-200")}>
            {hit ? (
              <>
                <p className="font-semibold">✓ Genuine (sample) document</p>
                <p className="mt-1">
                  {hit.title} for {hit.name} · <span className="font-mono">{hit.refNo}</span> · issued {dateTime(hit.issuedAt)}
                </p>
              </>
            ) : (
              <p className="font-semibold">✗ No document with this code.</p>
            )}
          </div>
        )}
      </Card>
    </>
  );
}
