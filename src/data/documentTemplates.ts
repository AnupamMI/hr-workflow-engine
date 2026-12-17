// Default letter templates. All SAMPLE text for a demo; placeholders are filled from (synthetic) employee data.
import type { DocumentTemplate, DocumentType } from "@/lib/engine/types";

export const DEFAULT_TEMPLATES: Record<DocumentType, DocumentTemplate> = {
  salary_certificate: {
    title: "Salary certificate",
    body: `To whom it may concern,

This is to certify that {{name}} (employee ID {{employeeId}}) is employed with {{company}} as {{role}} in the {{department}} team since {{joinedOn}}.

The annual cost to company (CTC) is {{ctcMasked}}.

This certificate is issued on request for {{purpose}}.`,
  },
  experience_letter: {
    title: "Experience letter",
    body: `To whom it may concern,

This is to certify that {{name}} (employee ID {{employeeId}}) worked with {{company}} as {{role}} in the {{department}} team from {{joinedOn}} to {{lastDay}}.

During this time {{name}} carried out all assigned responsibilities with sincerity and professionalism.

We wish {{name}} every success in the future.`,
  },
  offer_letter: {
    title: "Offer letter (copy)",
    body: `Dear {{name}},

We are pleased to confirm the offer of employment with {{company}} for the role of {{role}} in the {{department}} team, based in {{city}}.

Your date of joining is {{joinedOn}}. Your annual cost to company (CTC) is {{ctcMasked}}, as detailed in the compensation annexure.

This is a copy of the offer letter, issued on request.`,
  },
  relieving_letter: {
    title: "Relieving letter",
    body: `Dear {{name}},

This is to confirm that you have been relieved from your duties as {{role}} at {{company}} with effect from the close of business on {{lastDay}}.

You joined us on {{joinedOn}}. All dues have been settled as per company policy.

We thank you for your contributions and wish you the very best.`,
  },
  noc: {
    title: "No objection certificate",
    body: `To whom it may concern,

This is to certify that {{name}} (employee ID {{employeeId}}) is working with {{company}} as {{role}} since {{joinedOn}}.

{{company}} has no objection to {{name}} applying for {{purpose}}. This certificate does not change the terms of employment.`,
  },
};
