import type { SalaryBand } from "@/lib/engine/types";

/** Annual CTC ranges in INR. */
export const salaryBands: SalaryBand[] = [
  { id: "B1", name: "B1 · Associate", min: 400_000, max: 800_000 },
  { id: "B2", name: "B2 · Professional", min: 800_000, max: 1_500_000 },
  { id: "B3", name: "B3 · Senior / Lead", min: 1_500_000, max: 2_500_000 },
  { id: "B4", name: "B4 · Manager", min: 2_500_000, max: 4_000_000 },
  { id: "B5", name: "B5 · Director / CXO", min: 4_000_000, max: 7_000_000 },
];
