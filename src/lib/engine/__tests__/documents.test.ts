// One-click documents: templates, reference numbers, verification codes, approval rules, logging, migration.
import { describe, expect, it } from "vitest";
import { decideException, submitDocument } from "../engine";
import {
  documentVars,
  fillTemplate,
  maskCTC,
  resetTemplate,
  templateFor,
  updateTemplate,
  verificationCode,
  verifyDocument,
} from "../documents";
import { loadState } from "../migrate";
import { createSeedState } from "../seed";
import type { AppState, DocumentType } from "../types";
import { NOW, asAdmin, asEmployee, asHR, base } from "./helpers";

const ask = (s: AppState, documentType: DocumentType, employeeId = "e04", purpose = "Home loan") =>
  submitDocument(s, { employeeId, documentType, purpose }, asEmployee(s, employeeId));

describe("templates", () => {
  it("fills every placeholder and lists unknown ones", () => {
    const s = base();
    const vars = documentVars(s, { employeeId: "e04", issuedAt: NOW, refNo: "ACV/HR/2026/0001", purpose: "Visa" });
    const { text, unknown } = fillTemplate("{{name}} · {{role}} · {{company}} · {{joinedOn}} · {{ctcMasked}} · {{date}} · {{refNo}} · {{oops}}", vars);
    expect(text).toContain("Kavya Iyer");
    expect(text).toContain("Acme Ventures Pvt. Ltd.");
    expect(text).not.toContain("Snapdeal");
    expect(text).toContain("17 Dec 2026");
    expect(text).toContain("ACV/HR/2026/0001");
    expect(text).toContain("{{oops}}");
    expect(unknown).toEqual(["oops"]);
  });

  it("masks CTC: only the leading digits show", () => {
    expect(maskCTC(1_850_000)).toBe("₹18,XX,XXX per year");
    expect(maskCTC(950_000)).toBe("₹9,XX,XXX per year");
  });
});

describe("issuing", () => {
  it("salary certificate is issued at once with a ref no, verification code and masked CTC", () => {
    const { state, requestId } = ask(base(), "salary_certificate");
    const req = state.requests.find((r) => r.id === requestId)!;
    expect(req.status).toBe("completed");
    const doc = state.documents.find((d) => d.requestId === requestId)!;
    expect(doc.refNo).toMatch(/^ACV\/HR\/2026\/\d{4}$/);
    expect(doc.verificationCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(doc.verificationCode).toBe(verificationCode(doc.refNo, doc.employeeId, doc.issuedAt));
    expect(doc.body).toContain("Kavya Iyer");
    expect(doc.body).toContain("XX,XXX");
    const salary = state.employees.find((e) => e.id === "e04")!.salary;
    expect(JSON.stringify(state)).not.toContain(salary.toLocaleString("en-IN"));
    expect(verifyDocument(state, doc.verificationCode.toLowerCase())).toMatchObject({ refNo: doc.refNo, name: "Kavya Iyer" });
    expect(verifyDocument(state, "AAAA-BBBB")).toBeNull();
  });

  it("reference numbers count up per year", () => {
    let s = base();
    s = ask(s, "salary_certificate").state;
    s = ask(s, "offer_letter").state;
    const refs = s.documents.map((d) => d.refNo);
    expect(refs[1]!.slice(-4)).toBe(String(Number(refs[0]!.slice(-4)) + 1).padStart(4, "0"));
  });

  it.each(["experience_letter", "relieving_letter"] as const)("%s waits for HR, then is generated on approval", (type) => {
    const { state, requestId } = ask(base(), type);
    expect(state.requests.find((r) => r.id === requestId)!.status).toBe("pending_approval");
    expect(state.documents.some((d) => d.requestId === requestId)).toBe(false);
    const after = decideException(state, { requestId, decision: "approve", comment: "" }, asHR());
    expect(after.requests.find((r) => r.id === requestId)!.status).toBe("completed");
    expect(after.documents.find((d) => d.requestId === requestId)).toMatchObject({ documentType: type, employeeId: "e04" });
  });

  it("logs metadata only: the letter text never reaches the activity or integration logs", () => {
    const { state, requestId } = ask(base(), "noc", "e04", "Visa for a conference");
    const doc = state.documents.find((d) => d.requestId === requestId)!;
    const logs = JSON.stringify([state.audit, state.integrations]);
    expect(logs).toContain(doc.refNo);
    expect(logs).not.toContain(doc.body.slice(0, 60));
    expect(logs).not.toContain("XX,XXX");
  });
});

describe("Admin templates", () => {
  it("only admins edit; issued letters keep their text; reset restores the default", () => {
    const issued = ask(base(), "salary_certificate").state;
    const before = issued.documents.at(-1)!.body;
    expect(() => updateTemplate(issued, { documentType: "salary_certificate", title: "X", body: "Hello {{name}}, long enough text." }, asHR())).toThrow(/admin/);
    const edited = updateTemplate(issued, { documentType: "salary_certificate", title: "Salary cert", body: "Hello {{name}}, long enough text." }, asAdmin());
    expect(templateFor(edited, "salary_certificate").title).toBe("Salary cert");
    expect(edited.documents.at(-1)!.body).toBe(before);
    expect(edited.audit.at(-1)).toMatchObject({ action: "Template updated" });
    expect(JSON.stringify(edited.audit.at(-1))).not.toContain("long enough text");
    const next = ask(edited, "salary_certificate", "e08").state;
    expect(next.documents.at(-1)!.body).toBe(`Hello ${next.employees.find((e) => e.id === "e08")!.name}, long enough text.`);
    expect(templateFor(resetTemplate(edited, "salary_certificate", asAdmin()), "salary_certificate").title).toBe("Salary certificate");
  });
});

describe("migration v4 → v5", () => {
  it("adds templates and back-fills ref no, code and text on documents already issued", () => {
    const s = createSeedState(NOW) as unknown as Record<string, unknown>;
    const v4: Record<string, unknown> = { ...s, schemaVersion: 4 };
    delete v4.templates;
    v4.documents = (s.documents as Array<Record<string, unknown>>).map(({ id, employeeId, requestId, documentType, issuedAt }) => ({ id, employeeId, requestId, documentType, issuedAt }));
    expect((v4.documents as unknown[]).length).toBeGreaterThan(0);
    const r = loadState(JSON.stringify(v4), NOW);
    expect(r.status).toBe("migrated");
    expect(r.state.templates.noc.title).toBe("No objection certificate");
    for (const d of r.state.documents) {
      expect(d.refNo).toMatch(/\/HR\/\d{4}\/\d{4}$/);
      expect(d.verificationCode).toBe(verificationCode(d.refNo, d.employeeId, d.issuedAt));
      expect(d.body.length).toBeGreaterThan(50);
    }
  });
});
