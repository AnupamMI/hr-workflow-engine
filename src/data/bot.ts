import type { SensitiveTopic } from "@/lib/engine/types";

/** Topics the help bot never answers itself. Confidential ones go only to HR (never to the employee's manager). */
export const defaultSensitiveTopics: SensitiveTopic[] = [
  {
    id: "harassment",
    label: "Harassment or complaint",
    keywords: ["harass", "sexual", "molest", "inappropriate touch", "inappropriately", "bully", "bullied", "abuse", "abusive", "stalk", "complaint against", "unsafe at work", "discriminat"],
    confidential: true,
  },
  {
    id: "resignation",
    label: "Resignation",
    keywords: ["resign", "quit my job", "quitting", "leave the company", "leaving the company", "put in my papers"],
    confidential: false,
  },
  {
    id: "salary_dispute",
    label: "Salary dispute",
    keywords: ["salary is wrong", "wrong salary", "underpaid", "salary not credited", "not paid", "deducted from my salary", "salary deduction", "less salary", "salary dispute", "unfair increment", "short paid"],
    confidential: false,
  },
  {
    id: "health",
    label: "Health",
    keywords: ["mental health", "depress", "anxiety", "panic attack", "burnout", "surgery", "hospitali", "diagnos", "pregnan", "medical condition", "therapy"],
    confidential: true,
  },
  {
    id: "legal",
    label: "Legal",
    keywords: ["lawyer", "legal action", "legal notice", "court case", "go to court", "lawsuit", "sue the company", "police", "police complaint"],
    confidential: true,
  },
  {
    id: "manager_conflict",
    label: "Conflict with manager",
    keywords: ["my manager is unfair", "conflict with my manager", "problem with my manager", "manager shouts", "manager yelled", "toxic manager", "manager is rude", "manager humiliat", "issue with my manager"],
    confidential: true,
  },
];

/** Signs the employee is getting frustrated with the bot (keyword based). */
export const defaultFrustrationKeywords = [
  "useless", "not helpful", "not helping", "frustrat", "annoying", "stupid", "ridiculous", "waste of time", "already told you",
  "doesn't work", "does not work", "fed up", "pathetic", "hopeless", "angry", "!!!",
];
