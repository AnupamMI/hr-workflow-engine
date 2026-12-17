// SYNTHETIC pulse-survey free-text responses (team-level, anonymous). Written for the demo.
export interface PulseResponse {
  id: string;
  departmentId: string;
  score: number; // 1–5
  text: string;
}

export const PULSE_RESPONSES: PulseResponse[] = [
  { id: "P01", departmentId: "sd-cat", score: 2, text: "Sale week workload is too high, we stayed late every night." },
  { id: "P02", departmentId: "sd-cat", score: 2, text: "Too many late nights during the sale; overtime is not planned." },
  { id: "P03", departmentId: "sd-cat", score: 3, text: "Targets keep changing mid-week, priorities are unclear." },
  { id: "P04", departmentId: "sd-cat", score: 4, text: "My manager recognises good work in the weekly call." },
  { id: "P05", departmentId: "sd-cat", score: 2, text: "Leave approvals take too long in peak season." },
  { id: "P06", departmentId: "sd-eng", score: 4, text: "Good learning budget, I finished two courses." },
  { id: "P07", departmentId: "sd-eng", score: 3, text: "On-call workload during sales is heavy." },
  { id: "P08", departmentId: "sd-eng", score: 2, text: "Priorities are unclear between product and ops teams." },
  { id: "P09", departmentId: "sd-eng", score: 4, text: "Team recognises help from others; nice culture." },
  { id: "P10", departmentId: "sd-eng", score: 3, text: "Would like more growth path clarity and career conversations." },
  { id: "P11", departmentId: "uc-cs", score: 2, text: "Ticket workload is too high, we need more people on weekends." },
  { id: "P12", departmentId: "uc-cs", score: 3, text: "Career growth path is not clear for support roles." },
  { id: "P13", departmentId: "uc-cs", score: 4, text: "Manager is supportive and recognises effort." },
  { id: "P14", departmentId: "uc-cs", score: 2, text: "Late shifts every week; workload keeps growing." },
  { id: "P15", departmentId: "st-fin", score: 3, text: "Month-end close deadlines are tight, priorities unclear." },
  { id: "P16", departmentId: "st-fin", score: 4, text: "Learning sessions on GST were useful." },
  { id: "P17", departmentId: "st-hr", score: 3, text: "Career growth conversations happen rarely." },
  { id: "P18", departmentId: "uc-prod", score: 4, text: "Recognition in demos is motivating." },
];

/** Theme lexicon: a response belongs to a theme if it contains any of its keywords. Visible and editable. */
export const PULSE_THEMES: Array<{ id: string; label: string; keywords: string[]; action: string }> = [
  { id: "workload", label: "Workload & late hours", keywords: ["workload", "late", "overtime", "on-call", "weekends", "shifts"], action: "Review shift and overtime plan for peak weeks; add relief cover." },
  { id: "clarity", label: "Unclear priorities", keywords: ["priorities", "unclear", "targets", "changing"], action: "Agree a weekly top-3 priority list and share it with the team." },
  { id: "growth", label: "Career growth", keywords: ["career", "growth", "path"], action: "Hold growth conversations with each report this month." },
  { id: "recognition", label: "Recognition (positive)", keywords: ["recognises", "recognition", "supportive"], action: "Keep the weekly recognition slot." },
  { id: "approvals", label: "Slow approvals", keywords: ["approvals", "approval", "take too long"], action: "Turn on sale-mode leave rules and watch approval SLAs." },
];

/** Below this many responses per team, themes are shown with a small-sample caveat. */
export const PULSE_MIN_SAMPLE = 5;
