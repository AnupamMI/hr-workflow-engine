// Reusable "Evidence → Rubric → Verify → Report → Human sign-off" pipeline.
// Used for candidate interviews, performance reviews and onboarding document checks.
// Everything here is deterministic: visible rubric signals, quoted evidence, stated weights. The pipeline only
// RECOMMENDS; a person signs off. Face, expression or emotion are never inputs to any score.

export interface RubricCriterion {
  id: string;
  label: string;
  /** What 0, 1, 2, 3 and 4 mean, shown next to every score. */
  levels: [string, string, string, string, string];
  /** Signals that each add a point (max 4). Visible in the UI. */
  signals: Array<{ id: string; label: string; test: RegExp }>;
}

export interface EvidenceRef {
  id: string;
  /** The exact text the score is based on. */
  quote: string;
  source: string;
}

export interface CriterionScore {
  criterionId: string;
  label: string;
  score: number; // 0–4
  level: string;
  /** Which signals fired, each with the sentence that triggered it. */
  hits: Array<{ signal: string; quote: string }>;
}

export interface VerifyFlag {
  id: string;
  severity: "info" | "warning";
  text: string;
  evidence: string[];
}

export type SignOffDecision = "shortlist" | "reject" | "need_more_info" | "approve" | "request_changes";

export interface SignOff {
  decision: SignOffDecision;
  by: string;
  at: string;
  comment: string;
}

export interface PipelineReport {
  strengths: string[];
  gaps: string[];
  flags: VerifyFlag[];
  scores: CriterionScore[];
  /** 0–1 overall, with the formula shown. */
  overall: number;
  formula: string;
  recommendation: string;
  confidence: number;
  /** Always true: a person decides. */
  needsHumanSignOff: true;
}

const sentences = (text: string) =>
  text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

/** Score one text against one criterion: each signal that fires adds 1 (max 4), quoting the sentence. */
export function scoreAgainst(criterion: RubricCriterion, text: string): CriterionScore {
  const ss = sentences(text);
  const hits: CriterionScore["hits"] = [];
  for (const sig of criterion.signals) {
    const quote = ss.find((s) => sig.test.test(s));
    if (quote) hits.push({ signal: sig.label, quote });
  }
  const score = Math.min(4, hits.length);
  return { criterionId: criterion.id, label: criterion.label, score, level: criterion.levels[score]!, hits };
}

/** Skill rubric for an interview answer about a named skill. Signals are plain patterns, shown to HR. */
export function skillCriterion(skill: string): RubricCriterion {
  const esc = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return {
    id: `skill:${skill}`,
    label: `Evidence of ${skill}`,
    levels: [
      "No relevant evidence",
      "Mentions the skill only",
      "Describes using it",
      "Concrete example with a measurable result",
      "Concrete, measured, and explains trade-offs",
    ],
    signals: [
      { id: "mentions", label: `Mentions ${skill}`, test: new RegExp(`\\b${esc}\\b`, "i") },
      { id: "did", label: "Describes what they did (I built / I fixed / I designed…)", test: /\bI (built|fixed|designed|wrote|migrated|led|added|set up|tuned|debugged|reduced|improved)\b/i },
      { id: "measured", label: "Gives a number or measurable result", test: /\d+\s?(%|ms|s\b|x\b|hours|minutes|users|orders|requests|rps|gb|mb)|from \d+ to \d+/i },
      { id: "tradeoff", label: "Explains a trade-off or why", test: /\b(because|trade-?off|instead of|chose|so that|the downside)\b/i },
    ],
  };
}

/**
 * Communication rubric. Used ONLY when the job description lists communication. Stated signals; no accent,
 * voice, face or emotion analysis.
 */
export const COMMUNICATION_CRITERION: RubricCriterion = {
  id: "communication",
  label: "Clear written communication (only because the job description asks for it)",
  levels: ["Not answered", "Hard to follow", "Understandable", "Clear and structured", "Clear, structured and concise"],
  signals: [
    { id: "answered", label: "Answers in full sentences", test: /^[A-Z].{15,}[.!?]$/ },
    { id: "structure", label: "Uses structure words (first, then, finally, because)", test: /\b(first|then|finally|because|so that|as a result)\b/i },
    { id: "specific", label: "Names a specific system, tool or number", test: /\b[A-Z][a-zA-Z]+\b.*\d|\d.*\b[A-Z][a-zA-Z]+\b/ },
    { id: "concise", label: "Sentence of 8–30 words", test: /^(?:\S+\s+){7,29}\S+$/ },
  ],
};

/** Compare what was claimed with what the evidence showed. */
export function verifyClaims(claimed: string[], scores: CriterionScore[]): VerifyFlag[] {
  const flags: VerifyFlag[] = [];
  for (const skill of claimed) {
    const s = scores.find((x) => x.criterionId === `skill:${skill}`);
    if (!s) continue;
    if (s.score <= 1) {
      flags.push({
        id: `mismatch:${skill}`,
        severity: "warning",
        text: `Claimed “${skill}”, but the interview showed ${s.score === 0 ? "no evidence" : "a mention only"} (${s.score}/4).`,
        evidence: s.hits.map((h) => h.quote),
      });
    }
  }
  return flags;
}

/**
 * Build the report. overall = 0.4 × fit + 0.6 × mean rubric score / 4, minus 0.1 per warning flag (min 0).
 * Recommendation bands: ≥ 0.65 high, 0.45–0.65 mid, < 0.45 low (wording per use) — always for a person to decide.
 */
export interface RecommendationBands {
  high: string;
  mid: string;
  low: string;
  thin: string;
}

export const HIRING_BANDS: RecommendationBands = {
  high: "Recommend shortlist",
  mid: "Need more information",
  low: "Recommend reject",
  thin: "Need more information (too little evidence)",
};

export function buildReport(input: { fit?: number; scores: CriterionScore[]; flags: VerifyFlag[]; minEvidence?: number; bands?: RecommendationBands }): PipelineReport {
  const bands = input.bands ?? HIRING_BANDS;
  const mean = input.scores.length ? input.scores.reduce((a, s) => a + s.score, 0) / input.scores.length / 4 : 0;
  const fit = input.fit ?? mean;
  const warnings = input.flags.filter((f) => f.severity === "warning").length;
  const overall = Math.max(0, Math.round((0.4 * fit + 0.6 * mean - 0.1 * warnings) * 100) / 100);
  const answered = input.scores.filter((s) => s.hits.length > 0).length;
  const thin = answered < (input.minEvidence ?? 3);
  const confidence = Math.round(Math.max(0.2, Math.min(0.9, 0.5 + 0.08 * answered - 0.15 * warnings - (thin ? 0.2 : 0))) * 100) / 100;
  const recommendation = thin ? bands.thin : overall >= 0.65 ? bands.high : overall >= 0.45 ? bands.mid : bands.low;
  return {
    strengths: input.scores.filter((s) => s.score >= 3).map((s) => `${s.label}: ${s.level}`),
    gaps: input.scores.filter((s) => s.score <= 1).map((s) => `${s.label}: ${s.level}`),
    flags: input.flags,
    scores: input.scores,
    overall,
    formula: `0.4 × fit ${fit.toFixed(2)} + 0.6 × rubric ${mean.toFixed(2)} − 0.1 × ${warnings} flag(s) = ${overall.toFixed(2)}`,
    recommendation,
    confidence,
    needsHumanSignOff: true,
  };
}

export const SIGN_OFF_LABELS: Record<SignOffDecision, string> = {
  shortlist: "Shortlisted",
  reject: "Rejected",
  need_more_info: "Needs more information",
  approve: "Approved",
  request_changes: "Changes requested",
};

/** Fixed statement shown in the UI and README. */
export const NO_FACE_STATEMENT = "Face, expression, emotion, voice tone and accent are never used in any score. Scores come only from what the person says or writes, against the visible rubric.";

/** The five stages, in order, shown as a stepper wherever the pipeline is used. */
export const PIPELINE_STAGES = ["Evidence", "Rubric", "Verify", "Report", "Human sign-off"] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

/** Who may sign off which kind of report. */
export const SIGN_OFF_ROLES: Record<string, string[]> = {
  candidate_report: ["hr", "admin"],
  doc_check: ["hr", "admin"],
  /** Only the employee's own manager signs off a review (checked against the draft's managerId too). */
  review: ["manager"],
};

const STATUS_FOR: Record<SignOffDecision, "approved" | "rejected" | "needs_info"> = {
  shortlist: "approved",
  approve: "approved",
  reject: "rejected",
  need_more_info: "needs_info",
  request_changes: "needs_info",
};

export function signOffStatus(decision: SignOffDecision) {
  return STATUS_FOR[decision];
}
