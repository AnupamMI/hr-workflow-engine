// "AI assist — demo": a transparent keyword classifier + date extractor. No model, no API key.
// It is deliberately simple and explains itself; low confidence always goes to a human.
import { addDays, addWorkingDays, isValidISODate, parseDate } from "./dates";
import type { AIClassification, DocumentType, Holiday, ISODate, LeaveType, WorkflowId } from "./types";

type Keyword = [pattern: string, weight: number];

const KEYWORDS: Record<Exclude<WorkflowId, "query">, Keyword[]> = {
  leave: [
    ["leave", 2], ["day off", 2], ["days off", 2], ["time off", 3], ["vacation", 3], ["holiday", 1], ["pto", 3],
    ["sick", 3], ["unwell", 2], ["fever", 2], ["doctor", 1], ["not feeling well", 3], ["trip", 1], ["wedding", 1],
    ["take off", 2], ["annual leave", 2], ["casual leave", 2], ["family function", 1], ["out of office", 2],
  ],
  document: [
    ["certificate", 3], ["letter", 2], ["experience letter", 3], ["salary certificate", 3], ["salary slip", 2],
    ["proof of employment", 3], ["employment proof", 3], ["document", 2], ["visa", 1], ["loan", 1], ["bank", 1],
  ],
  leaver: [
    ["resign", 4], ["quit", 3], ["last day", 2], ["leave the company", 5], ["leaving the company", 5],
    ["notice period", 2], ["relieving", 2], ["moving on", 2], ["exit", 1],
  ],
  mover: [
    ["transfer", 3], ["promotion", 4], ["promote", 3], ["change team", 3], ["switch team", 3], ["move to", 2],
    ["relocate", 2], ["new manager", 2], ["internal move", 3],
  ],
  joiner: [
    ["new joiner", 4], ["new hire", 4], ["onboard", 3], ["joining date", 3], ["offer letter", 3], ["joining", 2],
  ],
};

const SICK_WORDS = ["sick", "unwell", "fever", "doctor", "not feeling well", "hospital", "ill"];
const CASUAL_WORDS = ["casual", "personal work", "personal reason", "errand"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Prefix match on a word boundary, so "resign" matches "resigning" but "leave" does not match "leaving". */
export function has(text: string, phrase: string): boolean {
  return new RegExp(`\\b${escapeRe(phrase)}`, "i").test(text);
}

interface FoundDate {
  date: ISODate;
  index: number;
}

function inferYear(month: number, day: number, today: ISODate, explicitYear?: string): ISODate | undefined {
  const todayYear = parseDate(today).getUTCFullYear();
  let year = explicitYear ? Number(explicitYear.length === 2 ? `20${explicitYear}` : explicitYear) : todayYear;
  const make = (y: number) => `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  let iso = make(year);
  if (!isValidISODate(iso)) return undefined;
  // No year given and the date is well in the past: assume next year ("5 Jan" said in December).
  if (!explicitYear && iso < addDays(today, -30)) {
    year += 1;
    iso = make(year);
  }
  return isValidISODate(iso) ? iso : undefined;
}

const MONTH_RE = `(${MONTHS.join("|")})[a-z]*\\.?`;

/** Extract calendar dates mentioned in free text, in order of appearance. */
export function extractDates(text: string, today: ISODate): FoundDate[] {
  const lower = text.toLowerCase();
  const found: FoundDate[] = [];
  const taken: Array<[number, number]> = [];
  const free = (s: number, e: number) => taken.every(([a, b]) => e <= a || s >= b);

  const scan = (re: RegExp, toDates: (m: RegExpExecArray) => Array<ISODate | undefined>) => {
    for (const m of lower.matchAll(new RegExp(re.source, "g"))) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      if (!free(start, end)) continue;
      const dates = toDates(m as RegExpExecArray).filter((d): d is ISODate => !!d);
      if (!dates.length) continue;
      taken.push([start, end]);
      dates.forEach((date, i) => found.push({ date, index: start + i }));
    }
  };

  // "22 to 24 Dec", "22-24 december 2026"
  scan(
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|–|to|till|until)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}(?:,?\\s+(\\d{4}))?`),
    (m) => {
      const month = MONTHS.indexOf(m[3]) + 1;
      return [inferYear(month, Number(m[1]), today, m[4]), inferYear(month, Number(m[2]), today, m[4])];
    },
  );
  // ISO 2026-12-22
  scan(/\b(\d{4})-(\d{2})-(\d{2})\b/, (m) => [isValidISODate(m[0]) ? m[0] : undefined]);
  // 22 Dec, 22nd of December 2026
  scan(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}(?:,?\\s+(\\d{4}))?`), (m) => [
    inferYear(MONTHS.indexOf(m[2]) + 1, Number(m[1]), today, m[3]),
  ]);
  // Dec 22, December 22nd, 2026
  scan(new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`), (m) => [
    inferYear(MONTHS.indexOf(m[1]) + 1, Number(m[2]), today, m[3]),
  ]);
  // 22/12, 22/12/2026 (day first, Indian format)
  scan(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b/, (m) => [inferYear(Number(m[2]), Number(m[1]), today, m[3])]);
  // relative words
  scan(/\bday after tomorrow\b/, () => [addDays(today, 2)]);
  scan(/\btomorrow\b/, () => [addDays(today, 1)]);
  scan(/\btoday\b/, () => [today]);
  scan(new RegExp(`\\b(?:next\\s+|this\\s+|on\\s+)?(${WEEKDAYS.join("|")})\\b`), (m) => {
    const target = WEEKDAYS.indexOf(m[1]);
    const current = parseDate(today).getUTCDay();
    const ahead = ((target - current + 7) % 7) || 7;
    return [addDays(today, ahead)];
  });

  return found.sort((a, b) => a.index - b.index);
}

/** "for 3 days", "two days" → 3 / 2. */
export function extractDuration(text: string): number | undefined {
  const m = text.toLowerCase().match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:working\s+)?days?\b/);
  if (!m) return undefined;
  return NUMBER_WORDS[m[1]] ?? Number(m[1]);
}

export function classifyQuery(text: string, today: ISODate, holidays: Holiday[] = []): AIClassification {
  const scores = (Object.keys(KEYWORDS) as Array<keyof typeof KEYWORDS>).map((wf) => {
    const matched = KEYWORDS[wf].filter(([p]) => has(text, p));
    return { wf, score: matched.reduce((s, [, w]) => s + w, 0), matched: matched.map(([p]) => p) };
  });
  scores.sort((a, b) => b.score - a.score);
  const [top, second] = scores;

  if (!text.trim() || top.score === 0) {
    return {
      workflow: "unknown",
      confidence: 0.1,
      matchedKeywords: [],
      explanation: "No HR keywords recognised, so this needs a person to read it.",
    };
  }

  // Share of the evidence for the top workflow × strength of that evidence.
  const share = top.score / (top.score + second.score);
  const strength = Math.min(1, 0.55 + 0.1 * top.score);
  const confidence = Math.round(Math.min(0.97, share * strength) * 100) / 100;

  const out: AIClassification = {
    workflow: top.wf,
    confidence,
    matchedKeywords: top.matched,
    explanation:
      `Matched ${top.matched.map((k) => `"${k}"`).join(", ")} → ${top.wf}` +
      (second.score > 0 ? `; also saw ${second.matched.map((k) => `"${k}"`).join(", ")} (${second.wf}).` : "."),
  };

  if (top.wf === "leave") {
    out.leaveType = guessLeaveType(text);
    const dates = extractDates(text, today);
    const duration = extractDuration(text);
    if (dates.length) {
      out.startDate = dates[0].date;
      const second = dates.find((d) => d.date >= dates[0].date && d.index > dates[0].index);
      out.endDate = second ? second.date : duration ? addWorkingDays(out.startDate, duration, holidays) : out.startDate;
    }
  }
  if (top.wf === "document") out.documentType = guessDocumentType(text);
  return out;
}

export function guessLeaveType(text: string): LeaveType {
  if (SICK_WORDS.some((w) => has(text, w))) return "sick";
  if (CASUAL_WORDS.some((w) => has(text, w))) return "casual";
  return "annual";
}

function guessDocumentType(text: string): DocumentType | undefined {
  if (has(text, "experience") || has(text, "relieving")) return "experience_letter";
  if (["salary", "income", "visa", "loan", "bank", "employment proof", "proof of employment"].some((w) => has(text, w)))
    return "salary_certificate";
  return undefined;
}

