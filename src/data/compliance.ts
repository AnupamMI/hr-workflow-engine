// SYNTHETIC compliance calendar inputs. Due dates are indicative for the demo: real dates depend on the state,
// the establishment and the current rules. Certificates and acknowledgements are made up.

export const COMPLIANCE_NOTE = "Indicative due dates for the demo. Real dates depend on the state, the establishment and current rules.";

export interface FilingRule {
  id: string;
  name: string;
  /** monthly: due on `day` of the month after the period. yearly: due on `month`/`day`. */
  every: "monthly" | "yearly";
  day: number;
  month?: number;
  why: string;
}

export const FILINGS: FilingRule[] = [
  { id: "pf-ecr", name: "PF ECR return and payment", every: "monthly", day: 15, why: "Employees' Provident Fund: monthly return for the previous month's wages." },
  { id: "esi", name: "ESI contribution", every: "monthly", day: 15, why: "Employees' State Insurance: monthly contribution for eligible staff." },
  { id: "tds-24q", name: "TDS return (Form 24Q), Oct–Dec", every: "yearly", month: 1, day: 31, why: "Quarterly return of tax deducted from salaries (Q3)." },
  { id: "posh", name: "POSH annual report", every: "yearly", month: 1, day: 31, why: "Internal Committee's annual report under the POSH Act (date varies by district)." },
];

/** SYNTHETIC certificates with expiries, as days from the demo's "today" when the data is created. */
export const CERTIFICATES: Array<{ employeeId: string; name: string; expiresInDays: number }> = [
  { employeeId: "e18", name: "Forklift operator licence", expiresInDays: 5 },
  { employeeId: "e20", name: "First-aid certificate", expiresInDays: 18 },
  { employeeId: "e14", name: "Fire warden training", expiresInDays: -8 },
];

/** SYNTHETIC: these people have not acknowledged the current policy version yet. */
export const NOT_ACKNOWLEDGED = ["e04", "e09", "e19"];
/** Days after a policy version is published that everyone should have acknowledged it. */
export const ACK_WITHIN_DAYS = 14;
/** "Due soon" window. */
export const DUE_SOON_DAYS = 7;
