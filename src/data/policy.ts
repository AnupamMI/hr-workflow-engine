import type { FaqEntry } from "@/lib/engine/types";

/**
 * The HR policy the help bot answers from. Answers may contain {placeholders} that are filled in from the live
 * rule settings, so the bot never quotes an out-of-date number. Admin can edit the answer text and keywords.
 */
export const policyFaqs: FaqEntry[] = [
  {
    id: "LV-1",
    section: "Leave policy §1 — Leave types and entitlement",
    title: "How much leave do I get?",
    keywords: ["entitle", "leave types", "types of leave", "how many leaves do i get", "how many days of leave", "per year", "pro-rated", "pro rated", "leave quota", "yearly leave"],
    answer:
      "Every employee gets {annualDays} days of annual leave, {sickDays} days of sick leave and {casualDays} days of casual leave each calendar year. New joiners get a pro-rated share from their joining month. Weekends and public holidays do not count as leave days.",
  },
  {
    id: "LV-2",
    section: "Leave policy §2 — Applying and notice",
    title: "How early do I need to apply?",
    keywords: ["notice for leave", "how early", "in advance", "advance notice", "apply before", "auto-approve", "auto approve", "approved automatically", "who approves", "approval process", "minimum notice"],
    answer:
      "Apply in the HR app at least {minNoticeDays} days before planned leave. Leave of up to {maxDays} working days, with enough balance, enough notice and team cover, is approved automatically. Anything else is reviewed by HR.",
  },
  {
    id: "LV-3",
    section: "Leave policy §3 — Sick and emergency leave",
    title: "What about sick or emergency leave?",
    keywords: ["sick leave policy", "emergency leave", "emergency", "provisional", "medical leave", "no notice", "short notice"],
    answer:
      "Sick leave needs no advance notice. If urgent sick or emergency leave would otherwise be held up by a rule, it is approved provisionally and HR reviews it afterwards. HR may reverse a provisional approval; the leave days are then given back.",
  },
  {
    id: "LV-4",
    section: "Leave policy §4 — Public holidays",
    title: "Which public holidays do we get?",
    keywords: ["public holiday", "holiday calendar", "festival", "national holiday", "holidays policy"],
    answer: "The group follows one public holiday calendar ({holidaysThisYear} holidays this year). Public holidays are not counted as leave.",
  },
  {
    id: "LV-5",
    section: "Leave policy §5 — Team cover",
    title: "Can my whole team be off together?",
    keywords: ["team cover", "same time", "same dates", "clash", "colleagues off", "teammates off", "team leave", "together"],
    answer:
      "To keep teams running, leave is approved automatically only when no more than {teamClashLimit} other person(s) from the same team are off on those dates. Otherwise HR reviews it.",
  },
  {
    id: "DOC-1",
    section: "Documents policy §1 — Letters and certificates",
    title: "How do I get a letter or certificate?",
    keywords: ["certificate policy", "how to get a letter", "experience letter policy", "how long does a certificate take", "documents policy", "letter take"],
    answer:
      "Salary certificates are {autoIssueText}. Experience letters are issued automatically on your last working day; current employees can request one and HR confirms the purpose first.",
  },
  {
    id: "EX-1",
    section: "Exit policy §1 — Notice period",
    title: "What is the notice period?",
    keywords: ["notice period", "how long is notice", "serve notice", "notice when leaving", "buy-out", "buyout"],
    answer: "The notice period for resignation is {resignationNoticeDays} days. Any shorter notice or buy-out is agreed with HR.",
  },
  {
    id: "PAY-1",
    section: "Payroll policy §1 — Salary payment",
    title: "When is salary paid?",
    keywords: ["salary date", "payday", "pay day", "salary credited", "when is salary", "when will i get paid", "payslip", "pay slip", "salary slip"],
    answer: "Salary is credited on the last working day of each month. Payslips are available in the payroll portal from the 1st of the next month.",
  },
  {
    id: "POSH-1",
    section: "Conduct policy §1 — Complaints (POSH)",
    title: "How are complaints handled?",
    keywords: ["posh", "complaint process", "how to complain", "raise a complaint", "grievance", "code of conduct"],
    answer:
      "Complaints about harassment or misconduct are handled confidentially by HR under the POSH policy. Tell the help bot or choose \"Talk to a person\": only you and the HR person handling it can see the conversation.",
  },
];
