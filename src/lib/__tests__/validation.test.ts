import { describe, expect, it } from "vitest";
import { askFormSchema, decisionSchema, documentFormSchema, faqFormSchema, leaveFormSchema, validate } from "../validation";

describe("form validation", () => {
  it("leave form: type, dates and reason; end can't be before start", () => {
    expect(validate(leaveFormSchema, { leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-05", reason: " Trip " })).toEqual({
      ok: true,
      data: { leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-05", reason: "Trip" },
    });
    const bad = validate(leaveFormSchema, { leaveType: "annual", startDate: "2027-01-05", endDate: "2027-01-04", reason: "" });
    expect(bad).toEqual({ ok: false, errors: { endDate: "The end date can't be before the start date." } });
    const missing = validate(leaveFormSchema, { leaveType: "holiday", startDate: "", endDate: "2027-02-30", reason: "x".repeat(301) });
    expect(missing.ok === false && Object.keys(missing.errors).sort()).toEqual(["endDate", "leaveType", "reason", "startDate"]);
  });

  it("decision: approving needs no comment, rejecting does", () => {
    expect(validate(decisionSchema, { decision: "approve", comment: "" }).ok).toBe(true);
    expect(validate(decisionSchema, { decision: "reject", comment: "   " })).toEqual({ ok: false, errors: { comment: "Add a comment saying why it is rejected." } });
    expect(validate(decisionSchema, { decision: "reject", comment: "Release week" }).ok).toBe(true);
  });

  it("document, ask and FAQ forms", () => {
    expect(validate(documentFormSchema, { documentType: "passport", purpose: "" }).ok).toBe(false);
    expect(validate(askFormSchema, { text: "hi" })).toMatchObject({ ok: false, errors: { text: expect.stringMatching(/a little more/) } });
    const ok = validate(faqFormSchema, { answer: "Salary is paid monthly.", keywords: "pay, salary" });
    expect(ok.ok && ok.data.keywords).toEqual(["pay", "salary"]);
  });
});
