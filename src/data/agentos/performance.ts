// SYNTHETIC goals and peer kudos used as review evidence. Made up for the demo.
export interface EvidenceItem {
  id: string;
  employeeId: string;
  kind: "goal" | "kudos" | "delivery";
  date: string;
  text: string;
  source: string;
}

export const PERFORMANCE_EVIDENCE: EvidenceItem[] = [
  { id: "EVD-1", employeeId: "e04", kind: "goal", date: "2026-09-30", text: "Shipped the new checkout page; page load down from 3.1 s to 1.8 s.", source: "Q3 goals tracker" },
  { id: "EVD-2", employeeId: "e04", kind: "kudos", date: "2026-10-14", text: "Helped Vikram debug the payments outage at 2 am.", source: "Peer kudos (Arjun Nair)" },
  { id: "EVD-3", employeeId: "e04", kind: "delivery", date: "2026-11-20", text: "Wrote 120 tests for the cart service; coverage 54% → 81%.", source: "Engineering dashboard" },
  { id: "EVD-4", employeeId: "e04", kind: "goal", date: "2026-12-05", text: "Mentoring goal: onboarded one intern (not yet reviewed by mentee).", source: "Q4 goals tracker" },
  { id: "EVD-5", employeeId: "e05", kind: "kudos", date: "2026-11-02", text: "Fixed a flaky deployment script.", source: "Peer kudos (Kavya Iyer)" },
  { id: "EVD-6", employeeId: "e14", kind: "goal", date: "2026-10-01", text: "Delivered the Java 21 upgrade for order sync.", source: "Q3 goals tracker" },
  { id: "EVD-7", employeeId: "e14", kind: "delivery", date: "2026-11-15", text: "Cut order-sync errors by 30% (from 1,000 to 700 a week).", source: "Ops dashboard" },
  { id: "EVD-8", employeeId: "e14", kind: "kudos", date: "2026-12-01", text: "Ran the Kubernetes brown-bag for the team.", source: "Peer kudos (Siddharth Joshi)" },
];

/** A review draft needs at least this many evidence items; fewer → "insufficient evidence". */
export const MIN_REVIEW_EVIDENCE = 3;
