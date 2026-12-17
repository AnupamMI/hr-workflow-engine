// Form validation (zod). Checks what a form can know on its own: required fields, real dates, lengths.
// Business rules (balance, notice, overlap…) stay in the engine, which explains its decisions.
import { z } from "zod";
import { isValidISODate } from "@/lib/engine";

const isoDate = (label: string) =>
  z
    .string()
    .min(1, `Pick ${label}.`)
    .refine((d) => isValidISODate(d), `Enter a real date for ${label}.`);

export const leaveFormSchema = z
  .object({
    leaveType: z.enum(["annual", "sick", "casual"], { message: "Choose a leave type." }),
    startDate: isoDate("a start date"),
    endDate: isoDate("an end date"),
    reason: z.string().trim().max(300, "Keep the reason under 300 characters."),
    emergency: z.boolean().optional(),
    emergencyKind: z.enum(["medical", "family", "accident"]).optional(),
  })
  .refine((v) => !isValidISODate(v.startDate) || !isValidISODate(v.endDate) || v.endDate >= v.startDate, {
    path: ["endDate"],
    message: "The end date can't be before the start date.",
  });

export const documentFormSchema = z.object({
  documentType: z.enum(["salary_certificate", "experience_letter", "offer_letter", "relieving_letter", "noc"], { message: "Choose a document." }),
  purpose: z.string().trim().max(200, "Keep the purpose under 200 characters."),
});

export const askFormSchema = z.object({
  text: z.string().trim().min(5, "Write a little more, at least a few words.").max(1000, "Keep it under 1,000 characters."),
});

export const chatMessageSchema = z.object({
  text: z.string().trim().min(1, "Type a message first.").max(500, "Keep messages under 500 characters."),
});

export const handlerReplySchema = z.object({
  text: z.string().trim().min(2, "Write a reply first.").max(2000, "Keep replies under 2,000 characters."),
});

const keywordList = z
  .string()
  .transform((s) => s.split(",").map((k) => k.trim()).filter(Boolean))
  .pipe(z.array(z.string().max(60, "Keep each keyword under 60 characters.")).min(1, "Add at least one keyword."));

export const faqFormSchema = z.object({
  answer: z.string().trim().min(10, "The answer needs at least 10 characters.").max(1200, "Keep the answer under 1,200 characters."),
  keywords: keywordList,
});

export const topicFormSchema = z.object({
  label: z.string().trim().min(2, "Give the topic a name.").max(60, "Keep the name under 60 characters."),
  keywords: keywordList,
  confidential: z.boolean(),
});

export type FieldErrors = Record<string, string>;

/** Run a schema; on failure return the first message per field, ready to show inline. */
export function validate<S extends z.ZodType>(schema: S, data: unknown): { ok: true; data: z.output<S> } | { ok: false; errors: FieldErrors } {
  const r = schema.safeParse(data);
  if (r.success) return { ok: true, data: r.data };
  const errors: FieldErrors = {};
  for (const issue of r.error.issues) {
    const key = issue.path.join(".") || "form";
    errors[key] ??= issue.message;
  }
  return { ok: false, errors };
}

/** Approve / reject: a rejection must say why. */
export const decisionSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    comment: z.string().trim().max(500, "Keep the comment under 500 characters."),
  })
  .refine((v) => v.decision === "approve" || v.comment.length > 0, { path: ["comment"], message: "Add a comment saying why it is rejected." });
