// SYNTHETIC unanswered questions and clause templates for the policy gap detector. No names, no ids.

/** Questions the bot couldn't answer (Scenario 8 replays them). */
export const GAP_QUESTIONS = [
  "Can I work remotely from my hometown for two weeks?",
  "Is working from another city allowed during Diwali?",
  "Can I do a workation from Goa for a month?",
  "How many days of paternity leave do fathers get?",
  "Is there paternity leave when my baby is born?",
  "Paternity leave for new dads, what is the rule?",
  "Where do visitors park their cars?",
  "Do unused leaves carry forward to next year?",
];

/** Visible synonym lexicon applied before TF-IDF, so different words for one idea meet. */
export const GAP_SYNONYMS: Record<string, string> = {
  workation: "remote city",
  hometown: "city",
  remotely: "remote",
  wfh: "remote",
  dads: "father",
  dad: "father",
  fathers: "father",
  baby: "birth",
  born: "birth",
  unused: "carry",
  lapse: "carry",
  encash: "carry",
};

/** Clause drafts by topic. [Brackets] must be filled in by HR before the clause can be approved. */
export const CLAUSE_TEMPLATES: Array<{ id: string; match: string[]; title: string; text: string; keywords: string[] }> = [
  {
    id: "remote-city",
    match: ["remote", "city"],
    title: "Working from another city",
    text: "You may work from another city in India for up to [N] working days a year, with your manager's approval in advance. Your working hours, data security rules and availability stay the same.",
    keywords: ["work from another city", "remote from", "workation", "work remotely", "hometown", "another city"],
  },
  {
    id: "paternity",
    match: ["paternity", "father", "birth"],
    title: "Paternity leave",
    text: "Fathers get [N] working days of paid paternity leave, to be taken within [M] months of the birth or adoption. Apply in the app like other leave.",
    keywords: ["paternity", "new father", "fathers get", "new dads", "baby is born"],
  },
  {
    id: "carry-forward",
    match: ["carry", "forward"],
    title: "Carrying leave forward",
    text: "Up to [N] days of unused annual leave carry forward to the next year; the rest lapses on 31 December.",
    keywords: ["carry forward", "unused leave", "lapse", "encash"],
  },
];

/** A cluster needs this many questions to count as a gap. */
export const GAP_MIN_QUESTIONS = 3;
/** Cosine similarity (TF-IDF) needed to join a cluster. */
export const GAP_SIMILARITY = 0.2;
