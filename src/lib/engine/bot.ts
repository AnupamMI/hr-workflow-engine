// Instant HR help bot ("AI assist — demo"). Deterministic intent + entity matching, no model, no API key.
//
// Guardrails:  answers only from the employee's own data and the policy text (with a citation); refuses questions
//              about other employees; says "I don't know" instead of inventing policy; never promises approvals,
//              money or exceptions; hides salary unless explicitly asked; every action needs a confirm card.
// Escalation:  low confidence, sensitive topic, asking for a person, failing twice, or frustration → a ticket that
//              goes through the normal routing + SLA (HR → backup → supervisor; confidential topics stay in HR).
// Privacy:     message text lives only in the conversation; the audit log records metadata.
import { RESIGNATION_NOTICE_DAYS } from "@/data/leavePolicy";
import { callTarget, detectEmergency, emergencyLeaveInput } from "./calls";
import { extractDates, extractDuration, guessLeaveType, has } from "./ai";
import { addWorkingDays, dateOf, diffMs, humanDate, isValidISODate, workingDaysBetween } from "./dates";
import { decideException, openTicketInto, submitDocumentInto, submitLeaveInto } from "./engine";
import { AI_ACTOR, audit, clone, getEmployee, nextId, requireEmployee } from "./internal";
import { availableBalances, requestsFor } from "./queries";
import { APPROVER_ROLE_LABELS } from "./routing";
import { evaluateDocument, evaluateLeave } from "./rules";
import { slaHours } from "./risk";
import { recordGapQuestionInto } from "@/lib/policy/gaps";
import type {
  AppState,
  BotIntent,
  ChatCard,
  ChatMessage,
  ChipId,
  Conversation,
  DocumentType,
  EngineContext,
  FaqEntry,
  HandoffReason,
  HandoffSummary,
  HRRequest,
  LeaveBalances,
  LeaveType,
  SensitiveTopic,
} from "./types";

// ------------------------------------------------------------------ labels

export const ALL_CHIPS: ChipId[] = ["leave_balance", "apply_leave", "request_status", "salary_certificate", "holiday_list", "policy_question", "talk_to_person"];

export const CHIP_LABELS: Record<ChipId, string> = {
  leave_balance: "Leave balance",
  apply_leave: "Apply leave",
  request_status: "My request status",
  salary_certificate: "Get salary certificate",
  holiday_list: "Holiday list",
  policy_question: "Policy question",
  talk_to_person: "Talk to a person",
};

export const INTENT_LABELS: Record<BotIntent, string> = {
  greeting: "Greeting",
  thanks: "Thanks",
  leave_balance: "Leave balance",
  apply_leave: "Apply for leave",
  request_status: "Request status",
  get_document: "Get a document",
  holiday_list: "Holiday list",
  policy_question: "Policy question",
  salary_info: "Salary details",
  talk_to_person: "Talk to a person",
  unknown: "Not understood",
};

export const HANDOFF_REASON_LABELS: Record<HandoffReason, string> = {
  low_confidence: "Bot was not confident it understood",
  sensitive_topic: "Sensitive topic",
  user_request: "Employee asked for a person",
  repeated_failure: "Bot could not help twice",
  frustration: "Employee seemed frustrated",
};

// ------------------------------------------------------------ understanding

type Weighted = [phrase: string, weight: number];

const INTENT_KEYWORDS: Record<Exclude<BotIntent, "talk_to_person" | "unknown">, Weighted[]> = {
  greeting: [["hi", 2], ["hello", 2], ["hey", 2], ["namaste", 2], ["good morning", 2], ["good afternoon", 2], ["good evening", 2]],
  thanks: [["thank", 3], ["thanks", 3], ["that's all", 2], ["thats all", 2], ["bye", 2], ["got it", 2]],
  leave_balance: [
    ["balance", 3], ["leave left", 3], ["leaves left", 3], ["days left", 3], ["remaining", 2], ["do i have", 2],
    ["how many leaves do i have", 3], ["how much leave do i have", 3], ["available leave", 2],
    // Common spoken phrasings (Talk to HR).
    ["how many leave", 3], ["how many days", 2], ["leave days", 2], ["kitni chutti", 3], ["chutti kitni", 3],
  ],
  apply_leave: [
    ["apply", 2], ["take leave", 3], ["take a leave", 3], ["need leave", 3], ["need a leave", 3], ["want leave", 3], ["book leave", 3],
    ["day off", 3], ["days off", 3], ["time off", 3], ["vacation", 3], ["leave on", 2], ["leave from", 2], ["leave for", 2],
    ["sick leave", 2], ["not feeling well", 3], ["unwell", 2], ["fever", 2], ["off tomorrow", 2], ["off today", 2], ["leave", 1],
  ],
  request_status: [["status", 3], ["my request", 2], ["track", 2], ["approved yet", 3], ["any update", 2], ["what happened to", 2], ["req-", 3]],
  get_document: [["certificate", 3], ["experience letter", 4], ["salary certificate", 4], ["proof of employment", 4], ["employment letter", 3], ["letter", 2]],
  holiday_list: [["holiday", 3], ["holidays", 3], ["festival", 2], ["next holiday", 3], ["holiday list", 4]],
  salary_info: [["my salary", 3], ["my ctc", 4], ["ctc", 3], ["how much do i earn", 4], ["how much am i paid", 4], ["my pay", 2]],
  policy_question: [["policy", 3], ["rule", 2], ["allowed", 2], ["can i", 1], ["how many", 1], ["what is the", 1], ["how do", 1], ["when is", 1], ["is it ok", 1]],
};

const HUMAN_PHRASES = ["human", "real person", "talk to a person", "talk to someone", "speak to someone", "talk to hr", "speak to hr", "agent", "call me", "connect me", "a person"];
const PERSONAL_DATA = "(leave|leaves|salary|ctc|pay|balance|request|requests|documents?|certificate|address|phone|rating|appraisal|performance|details)";
const EXCEPTION_PHRASES = [
  "make an exception", "special approval", "approve it anyway", "just approve", "can you approve", "guarantee", "promise",
  "extra leave", "more leave", "add leave", "increase my balance", "advance salary", "salary advance", "bonus", "waive",
];
const REVEAL_WORDS = ["show", "reveal", "tell me", "what is", "what's", "exact", "how much"];

export interface Understanding {
  intent: BotIntent;
  confidence: number;
  /** Raw evidence; 0 means nothing recognised at all. */
  score: number;
  faq?: FaqEntry;
}

function faqHits(text: string, faq: FaqEntry): number {
  return faq.keywords.filter((k) => has(text, k)).length;
}

export function bestFaq(text: string, faqs: FaqEntry[]): { faq?: FaqEntry; hits: number } {
  let best: { faq?: FaqEntry; hits: number } = { hits: 0 };
  for (const f of faqs) {
    const hits = faqHits(text, f);
    if (hits > best.hits) best = { faq: f, hits };
  }
  return best;
}

/** Keyword scoring, like the Ask HR classifier: share of the evidence × strength of the evidence. */
export function detectIntent(text: string, faqs: FaqEntry[]): Understanding {
  const scores = (Object.keys(INTENT_KEYWORDS) as Array<keyof typeof INTENT_KEYWORDS>).map((intent) => ({
    intent,
    score: INTENT_KEYWORDS[intent].filter(([p]) => has(text, p)).reduce((s, [, w]) => s + w, 0),
  }));
  const faq = bestFaq(text, faqs);
  const policy = scores.find((s) => s.intent === "policy_question")!;
  policy.score += faq.hits * 3;
  scores.sort((a, b) => b.score - a.score);
  const [top, second] = scores;
  if (top.score === 0) return { intent: "unknown", confidence: 0, score: 0 };
  const share = top.score / (top.score + second.score);
  const confidence = Math.round(Math.min(0.97, share * Math.min(1, 0.5 + 0.15 * top.score)) * 100) / 100;
  return { intent: top.intent, confidence, score: top.score, ...(top.intent === "policy_question" && faq.faq ? { faq: faq.faq } : {}) };
}

export function detectSensitive(text: string, topics: SensitiveTopic[]): SensitiveTopic | undefined {
  const ordered = [...topics].sort((a, b) => Number(b.confidential) - Number(a.confidential));
  return ordered.find((t) => t.keywords.some((k) => k.trim() && has(text, k.trim())));
}

export function isFrustrated(text: string, keywords: string[]): boolean {
  return keywords.some((k) => (/^\W+$/.test(k) ? text.includes(k) : has(text, k)));
}

export function wantsHuman(text: string): boolean {
  return HUMAN_PHRASES.some((p) => has(text, p));
}

export function asksForException(text: string): boolean {
  return EXCEPTION_PHRASES.some((p) => has(text, p));
}

/** Is the employee asking about someone else's data? Returns who (or "someone") — or undefined. */
export function otherPersonAskedAbout(state: AppState, selfId: string, text: string): string | undefined {
  const dataWords = new RegExp(`\\b${PERSONAL_DATA}`, "i");
  const possessive = new RegExp(`\\b(his|her|their|someone else'?s|other employees?'?s?|(?:my )?(?:colleague|teammate|manager|boss|coworker|co-worker)'?s)\\s+${PERSONAL_DATA}`, "i");
  if (possessive.test(text)) return "someone else";
  if (!dataWords.test(text)) return undefined;
  for (const e of state.employees) {
    if (e.id === selfId) continue;
    const first = e.name.split(" ")[0];
    if (new RegExp(`\\b(${e.name}|${first})\\b`, "i").test(text)) return e.name;
  }
  return undefined;
}

export interface LeaveEntities {
  leaveType: LeaveType;
  startDate?: string;
  endDate?: string;
  emergency: boolean;
}

export function extractLeaveEntities(text: string, today: string, state: AppState): LeaveEntities {
  const dates = extractDates(text, today);
  const duration = extractDuration(text);
  const leaveType = guessLeaveType(text);
  const emergency = has(text, "emergency") || has(text, "urgent");
  if (!dates.length) return { leaveType, emergency };
  const start = dates[0].date;
  const second = dates.find((d) => d.date >= start && d.index > dates[0].index);
  const end = second ? second.date : duration ? addWorkingDays(start, duration, state.holidays) : start;
  return { leaveType, startDate: start, endDate: end, emergency };
}

/** Fill {placeholders} from live settings so the bot never quotes a stale number. */
export function renderFaq(faq: FaqEntry, state: AppState, now: string): string {
  const year = dateOf(now).slice(0, 4);
  const values: Record<string, string> = {
    annualDays: String(state.policy.annualEntitlement.annual),
    sickDays: String(state.policy.annualEntitlement.sick),
    casualDays: String(state.policy.annualEntitlement.casual),
    minNoticeDays: String(state.config.leave.minNoticeDays),
    maxDays: String(state.config.leave.autoApproveMaxDays),
    teamClashLimit: String(state.config.leave.teamClashLimit),
    holidaysThisYear: String(state.holidays.filter((h) => h.date.startsWith(year)).length),
    autoIssueText: state.config.documents.autoIssue ? "issued instantly through the HR app" : "checked by HR before they are issued",
    resignationNoticeDays: String(RESIGNATION_NOTICE_DAYS),
  };
  return faq.answer.replace(/\{(\w+)\}/g, (m, key: string) => values[key] ?? m);
}

export function fullINR(amount: number): string {
  return `₹${amount.toLocaleString("en-IN")}`;
}

export function maskSalary(amount: number): string {
  return fullINR(amount).replace(/\d/g, "•");
}

// ------------------------------------------------------------ conversation

function message(state: AppState, at: string, m: Omit<ChatMessage, "id" | "at">): ChatMessage {
  return { id: nextId(state, "MSG"), at, ...m };
}

function botSay(state: AppState, conv: Conversation, at: string, text: string, extra: Partial<ChatMessage> = {}): void {
  conv.messages.push(message(state, at, { from: "bot", text, ...extra }));
  conv.updatedAt = at;
}

function requireConversation(state: AppState, id: string): Conversation {
  const c = state.conversations.find((x) => x.id === id);
  if (!c) throw new Error(`Unknown conversation: ${id}`);
  return c;
}

export function openConversationFor(state: AppState, employeeId: string): Conversation | undefined {
  return state.conversations.filter((c) => c.employeeId === employeeId && c.status !== "resolved").at(-1);
}

/** Open the help chat (or return the one already open). */
export function startConversation(prev: AppState, employeeId: string, ctx: EngineContext): { state: AppState; conversationId: string } {
  const existing = openConversationFor(prev, employeeId);
  if (existing) return { state: prev, conversationId: existing.id };
  const state = clone(prev);
  const e = requireEmployee(state, employeeId);
  const conv: Conversation = {
    id: nextId(state, "CHAT"),
    employeeId,
    startedAt: ctx.now,
    updatedAt: ctx.now,
    status: "bot",
    messages: [],
    failures: 0,
  };
  state.conversations.push(conv);
  botSay(state, conv, ctx.now, `Hi ${e.name.split(" ")[0]}! I'm the HR help bot. I can check your leave, apply for leave, get you a salary certificate, show holidays or answer policy questions. What do you need?`, {
    chips: ALL_CHIPS,
  });
  return { state, conversationId: conv.id };
}

export interface ChatInput {
  conversationId: string;
  text?: string;
  chip?: ChipId;
}

/** The employee sends a message (typed, or a quick-reply chip). The bot answers instantly. */
export function sendChatMessage(prev: AppState, input: ChatInput, ctx: EngineContext): AppState {
  const state = clone(prev);
  const conv = requireConversation(state, input.conversationId);
  if (conv.employeeId !== ctx.actor.id) throw new Error("You can only write in your own conversation.");
  if (conv.status === "resolved") throw new Error("This conversation is closed. Start a new one.");
  const text = (input.chip ? CHIP_LABELS[input.chip] : (input.text ?? "")).trim();
  if (!text) throw new Error("Type a message first.");
  const msg = message(state, ctx.now, { from: "employee", text });
  conv.messages.push(msg);
  conv.updatedAt = ctx.now;

  if (conv.status === "with_human") return state; // the handler answers from their queue
  respond(state, conv, msg, input.chip, ctx);
  return state;
}

function respond(state: AppState, conv: Conversation, msg: ChatMessage, chip: ChipId | undefined, ctx: EngineContext): void {
  const text = msg.text;
  const at = ctx.now;
  const me = requireEmployee(state, conv.employeeId);
  const cfg = state.bot;

  // 0. Emergency: create an urgent leave straight away and show who to call.
  const emergency = chip ? undefined : detectEmergency(text);
  if (emergency) {
    msg.intent = "apply_leave";
    const input = emergencyLeaveInput(state, me.id, emergency, at);
    const requestId = submitLeaveInto(state, input, { ...ctx, actor: { type: "employee", id: me.id, name: me.name } });
    const req = state.requests.find((r) => r.id === requestId)!;
    const target = callTarget(state, me.id, at);
    const outcome =
      req.status === "rejected"
        ? `I couldn't approve leave automatically (${req.exceptionReasons[0] ?? "a rule failed"}), so please call now.`
        : req.outcome === "provisional_approved" || req.status === "approved"
          ? `I've approved ${requestId} (urgent leave for ${humanDate(input.startDate)}) so you're not blocked. HR will check it later.`
          : `I've raised ${requestId} as URGENT (4 h deadline).`;
    botSay(state, conv, at, `I'm sorry — take care first. ${outcome} You can call ${target.name} right now.`, {
      card: { kind: "emergency_call", requestId, toId: target.id, toName: target.name, toRole: target.role, phoneMasked: target.phoneMasked },
      botAction: `created urgent leave ${requestId} and offered a call`,
    });
    return;
  }

  // 1. Sensitive topics: never answered by the bot.
  const topic = chip ? undefined : detectSensitive(text, cfg.sensitiveTopics);
  if (topic) return handoff(state, conv, "sensitive_topic", ctx, topic);

  // 2. Asked for a person.
  if (chip === "talk_to_person" || (!chip && wantsHuman(text))) {
    msg.intent = "talk_to_person";
    return handoff(state, conv, "user_request", ctx);
  }

  // 3. Frustrated.
  if (!chip && isFrustrated(text, cfg.frustrationKeywords)) return handoff(state, conv, "frustration", ctx);

  // 4. Guardrails: other people's data, and requests for exceptions or promises.
  const other = chip ? undefined : otherPersonAskedAbout(state, me.id, text);
  if (other) {
    botSay(state, conv, at, `I can only help with your own information, so I can't share anything about ${other === "someone else" ? "other employees" : other}. Is there something about your own leave or documents I can help with?`, {
      chips: ["leave_balance", "request_status", "talk_to_person"],
      botAction: "Refused: question about another employee",
    });
    return;
  }
  if (!chip && asksForException(text)) {
    botSay(state, conv, at, "I can't approve requests, grant exceptions or promise money — the rules and HR decide those. I can submit a request for you so the rules can check it, or connect you to a person.", {
      chips: ["apply_leave", "talk_to_person"],
      botAction: "Explained it cannot grant exceptions",
    });
    return;
  }

  // 5. A follow-up answer to the bot's question.
  if (conv.awaiting?.kind === "leave_dates" && !chip) {
    if (has(text, "cancel") || has(text, "never mind") || has(text, "nevermind")) {
      conv.awaiting = undefined;
      botSay(state, conv, at, "OK, cancelled. Anything else?", { chips: ALL_CHIPS, botAction: "Cancelled leave request" });
      return;
    }
    const ent = extractLeaveEntities(text, dateOf(at), state);
    if (ent.startDate) {
      const awaiting = conv.awaiting;
      conv.awaiting = undefined;
      msg.intent = "apply_leave";
      return proposeLeave(state, conv, { ...ent, leaveType: has(text, "sick") || has(text, "casual") ? ent.leaveType : awaiting.leaveType, emergency: ent.emergency || awaiting.emergency }, ctx);
    }
    return fail(state, conv, ctx, 'I still need the dates — for example "22 to 24 Dec" or "tomorrow for 2 days". Say "cancel" to stop.');
  }

  // 6. Understand the message.
  const u: Understanding = chip ? { intent: chipIntent(chip), confidence: 1, score: 99 } : detectIntent(text, cfg.faqs);
  msg.intent = u.intent;
  if (u.intent === "unknown") {
    if (!chip) recordGapQuestionInto(state, text, ctx.now, "bot"); // masked, without who asked (policy gap detector)
    return fail(state, conv, ctx, "Sorry, I don't know how to help with that, and I don't want to guess. You can pick an option below or talk to a person.");
  }
  if (u.confidence < cfg.confidenceThreshold) {
    if (!chip) recordGapQuestionInto(state, text, ctx.now, "bot");
    return handoff(state, conv, "low_confidence", ctx);
  }

  switch (u.intent) {
    case "greeting":
      botSay(state, conv, at, `Hi ${me.name.split(" ")[0]}! What can I help you with?`, { chips: ALL_CHIPS, botAction: "Greeted" });
      return;
    case "thanks":
      botSay(state, conv, at, "You're welcome! I'm here if you need anything else.", { chips: ALL_CHIPS, botAction: "Closed politely" });
      return;
    case "leave_balance":
      return showBalance(state, conv, at);
    case "apply_leave": {
      const ent = extractLeaveEntities(text, dateOf(at), state);
      if (!ent.startDate) {
        conv.awaiting = { kind: "leave_dates", leaveType: chip ? "annual" : ent.leaveType, emergency: ent.emergency };
        botSay(state, conv, at, 'Sure. Which dates? For example "22 to 24 Dec", "next Monday" or "tomorrow for 2 days".', { botAction: "Asked for leave dates" });
        return;
      }
      return proposeLeave(state, conv, ent, ctx);
    }
    case "request_status":
      return showStatus(state, conv, text, at);
    case "get_document":
      return proposeDocument(state, conv, chip === "salary_certificate" ? "salary_certificate" : documentFrom(text), at);
    case "holiday_list": {
      const upcoming = state.holidays.filter((h) => h.date >= dateOf(at)).slice(0, 6);
      const faq = state.bot.faqs.find((f) => f.id === "LV-4");
      botSay(state, conv, at, `Here are the next public holidays.${faq ? ` (Source: ${faq.section})` : ""}`, {
        card: { kind: "holidays", holidays: upcoming },
        botAction: "Showed holiday list",
      });
      return;
    }
    case "salary_info":
      return showSalary(state, conv, text, at);
    case "policy_question":
      return answerPolicy(state, conv, text, u.faq, chip !== undefined, ctx);
  }
}

function chipIntent(chip: ChipId): BotIntent {
  return chip === "salary_certificate" ? "get_document" : chip === "holiday_list" ? "holiday_list" : chip;
}

function documentFrom(text: string): DocumentType | undefined {
  if (has(text, "experience") || has(text, "relieving")) return "experience_letter";
  if (has(text, "salary") || has(text, "income") || has(text, "proof of employment") || has(text, "employment letter")) return "salary_certificate";
  return undefined;
}

/** The bot could not help. The second time, it hands over to a person. */
function fail(state: AppState, conv: Conversation, ctx: EngineContext, reply: string): void {
  conv.failures += 1;
  if (conv.failures >= 2) return handoff(state, conv, "repeated_failure", ctx);
  botSay(state, conv, ctx.now, reply, { chips: ALL_CHIPS, botAction: "Said it could not help" });
}

function showBalance(state: AppState, conv: Conversation, at: string): void {
  const bal = state.balances[conv.employeeId] ?? { annual: 0, sick: 0, casual: 0 };
  const available = availableBalances(state, conv.employeeId);
  const pending = Object.fromEntries((Object.keys(bal) as LeaveType[]).map((t) => [t, bal[t] - available[t]])) as LeaveBalances;
  botSay(state, conv, at, "Here's your leave balance. Days in pending requests are already set aside. (Source: Leave policy §1)", {
    card: { kind: "balances", available, pending },
    chips: ["apply_leave", "holiday_list"],
    botAction: "Showed leave balance",
  });
}

function showStatus(state: AppState, conv: Conversation, text: string, at: string): void {
  const id = text.toUpperCase().match(/REQ-\d+/)?.[0];
  if (id) {
    const r = state.requests.find((x) => x.id === id);
    if (r && r.employeeId !== conv.employeeId) {
      botSay(state, conv, at, `I can only show your own requests, and ${id} isn't one of them.`, { botAction: "Refused: another employee's request" });
      return;
    }
    if (!r) {
      botSay(state, conv, at, `I couldn't find ${id}. Here are your latest requests instead.`, {
        card: { kind: "requests", requestIds: requestsFor(state, conv.employeeId).slice(0, 3).map((x) => x.id) },
        botAction: "Showed request status",
      });
      return;
    }
    botSay(state, conv, at, `Here's ${id}.`, { card: { kind: "requests", requestIds: [id] }, botAction: "Showed request status" });
    return;
  }
  const mine = requestsFor(state, conv.employeeId).filter((r) => !(r.type === "query" && r.payload.kind === "query" && r.payload.conversationId)).slice(0, 3);
  botSay(state, conv, at, mine.length ? "Here are your latest requests." : "You don't have any requests yet.", {
    ...(mine.length ? { card: { kind: "requests", requestIds: mine.map((r) => r.id) } as ChatCard } : {}),
    chips: ["apply_leave", "salary_certificate"],
    botAction: "Showed request status",
  });
}

function showSalary(state: AppState, conv: Conversation, text: string, at: string): void {
  const e = requireEmployee(state, conv.employeeId);
  const explicit = REVEAL_WORDS.some((w) => has(text, w));
  if (explicit) {
    botSay(state, conv, at, `Your annual CTC is ${fullINR(e.salary)} (band ${e.bandId}). Only you can see this. For payment dates see Payroll policy §1.`, {
      botAction: "Showed salary (asked explicitly)",
    });
    return;
  }
  botSay(state, conv, at, `Your salary is hidden for privacy: ${maskSalary(e.salary)}. Say "show my salary" if you want to see it.`, {
    botAction: "Showed masked salary",
  });
}

function proposeLeave(state: AppState, conv: Conversation, ent: LeaveEntities, ctx: EngineContext): void {
  const at = ctx.now;
  const me = requireEmployee(state, conv.employeeId);
  const start = ent.startDate!;
  const end = ent.endDate && ent.endDate >= start ? ent.endDate : start;
  if (!isValidISODate(start)) return fail(state, conv, ctx, "Those dates don't look right. Could you try again?");
  const days = workingDaysBetween(start, end, state.holidays);
  const check = evaluateLeave(state, me, { kind: "leave", leaveType: ent.leaveType, startDate: start, endDate: end, days, reason: "", emergency: ent.emergency }, at);
  const reasons = check.results.filter((r) => r.outcome !== "pass").map((r) => r.message);
  const card: ChatCard = {
    kind: "confirm_leave",
    actionId: nextId(state, "ACT"),
    input: { employeeId: me.id, leaveType: ent.leaveType, startDate: start, endDate: end, emergency: ent.emergency, reason: "Requested via help bot" },
    days,
    verdict: check.decision,
    verdictReasons: reasons,
    status: "pending",
  };
  const preview =
    check.decision === "approve"
      ? "By the current rules it would be approved automatically."
      : check.decision === "reject"
        ? "By the current rules it would be declined."
        : "By the current rules it would need a decision from HR.";
  botSay(state, conv, at, `Please check and confirm. I'll only submit it when you tap Confirm — the rules decide the outcome, so I can't promise approval. ${preview}`, {
    card,
    botAction: "Prepared a leave request for confirmation",
  });
}

function proposeDocument(state: AppState, conv: Conversation, type: DocumentType | undefined, at: string): void {
  if (!type) {
    botSay(state, conv, at, 'Which document do you need — a "salary certificate" or an "experience letter"?', { botAction: "Asked which document" });
    return;
  }
  const me = requireEmployee(state, conv.employeeId);
  const check = evaluateDocument(state, me, { kind: "document", documentType: type, purpose: "" }, at);
  const label = type === "salary_certificate" ? "salary certificate" : "experience letter";
  botSay(state, conv, at, `I can request a ${label} for you. ${check.decision === "approve" ? "By the current rules it is issued straight away." : "By the current rules HR checks it first."} Confirm?`, {
    card: { kind: "confirm_document", actionId: nextId(state, "ACT"), documentType: type, maskedSalary: maskSalary(me.salary), status: "pending" },
    botAction: `Prepared a ${label} request for confirmation`,
  });
}

function answerPolicy(state: AppState, conv: Conversation, text: string, faq: FaqEntry | undefined, fromChip: boolean, ctx: EngineContext): void {
  const at = ctx.now;
  if (fromChip) {
    botSay(state, conv, at, `Ask me in your own words. I can answer from these policy sections: ${state.bot.faqs.map((f) => f.title).join(" · ")}`, {
      botAction: "Listed policy topics",
    });
    return;
  }
  const match = faq ?? bestFaq(text, state.bot.faqs).faq;
  if (!match) {
    recordGapQuestionInto(state, text, ctx.now, "bot");
    return fail(state, conv, ctx, "I don't know — I couldn't find that in the HR policy, and I won't guess. Would you like to talk to a person?");
  }
  botSay(state, conv, at, `${renderFaq(match, state, at)}\n\nSource: ${match.section}`, {
    card: { kind: "policy", faqId: match.id, section: match.section },
    botAction: `Answered from policy ${match.id}`,
  });
}

// -------------------------------------------------------------- confirm cards

export interface ConfirmInput {
  conversationId: string;
  actionId: string;
  confirm: boolean;
}

/** Nothing happens until the employee confirms. Then the normal workflow engine runs it. */
export function confirmChatAction(prev: AppState, input: ConfirmInput, ctx: EngineContext): AppState {
  const state = clone(prev);
  const conv = requireConversation(state, input.conversationId);
  if (conv.employeeId !== ctx.actor.id) throw new Error("Only the employee can confirm their own request.");
  const msg = conv.messages.find((m) => m.card && "actionId" in m.card && m.card.actionId === input.actionId);
  const card = msg?.card;
  if (!card || (card.kind !== "confirm_leave" && card.kind !== "confirm_document")) throw new Error("That action is no longer available.");
  if (card.status !== "pending") throw new Error("That action was already handled.");

  if (!input.confirm) {
    card.status = "cancelled";
    botSay(state, conv, ctx.now, "OK, I haven't submitted anything. Anything else?", { chips: ALL_CHIPS, botAction: "Action cancelled by employee" });
    return state;
  }

  card.status = "confirmed";
  const requestId =
    card.kind === "confirm_leave"
      ? submitLeaveInto(state, card.input, ctx)
      : submitDocumentInto(state, { employeeId: conv.employeeId, documentType: card.documentType, purpose: "Requested via help bot" }, ctx);
  card.requestId = requestId;
  const r = state.requests.find((x) => x.id === requestId)!;
  const outcome =
    r.status === "completed"
      ? r.outcome === "provisional_approved"
        ? "approved provisionally (HR will review it)"
        : "approved and completed"
      : r.status === "rejected"
        ? `declined by the rules: ${r.timeline.at(-1)?.note.replace(/^Automatically rejected: /, "")}`
        : `sent to ${r.assignee?.name ?? "HR"} for a decision`;
  botSay(state, conv, ctx.now, `Submitted as ${requestId}. It was ${outcome}.`, {
    card: { kind: "requests", requestIds: [requestId] },
    chips: ["request_status", "leave_balance"],
    botAction: `Submitted ${requestId} after confirmation`,
  });
  audit(state, { at: ctx.now, actor: AI_ACTOR, action: "Help bot submitted a confirmed request", detail: `${requestId} (conversation ${conv.id})`, requestId });
  return state;
}

// ------------------------------------------------------------------ handoff

/** Plain summary for whoever picks up the ticket: what they asked, the details, what the bot already tried. */
export function buildHandoffSummary(state: AppState, conv: Conversation, reason: HandoffReason, topic?: SensitiveTopic): HandoffSummary {
  const e = getEmployee(state, conv.employeeId);
  const confidential = topic?.confidential ?? false;
  const employeeMsgs = conv.messages.filter((m) => m.from === "employee");
  const intents = employeeMsgs.map((m) => m.intent).filter((i): i is BotIntent => !!i && !["greeting", "thanks", "talk_to_person", "unknown"].includes(i));
  const lastIntent = intents.at(-1);
  const dept = e ? state.departments.find((d) => d.id === e.departmentId)?.name : undefined;

  const details: string[] = [];
  if (e) details.push(`${e.name} · ${e.title}${dept ? `, ${dept}` : ""}`);
  if (topic) details.push(`Topic: ${topic.label}${confidential ? " (confidential)" : ""}`);
  if (!confidential) {
    // The last thing they actually typed (not a quick-reply chip like "Talk to a person").
    const chipTexts = new Set(Object.values(CHIP_LABELS));
    const lastText = employeeMsgs.filter((m) => !chipTexts.has(m.text)).at(-1)?.text;
    if (lastText) details.push(`Last message: "${lastText.length > 140 ? `${lastText.slice(0, 137)}…` : lastText}"`);
    for (const m of [...employeeMsgs].reverse()) {
      const ent = extractLeaveEntities(m.text, dateOf(m.at), state);
      if (ent.startDate) {
        details.push(`Dates mentioned: ${humanDate(ent.startDate)}${ent.endDate && ent.endDate !== ent.startDate ? ` – ${humanDate(ent.endDate)}` : ""} (${ent.leaveType})`);
        break;
      }
    }
    const avail = availableBalances(state, conv.employeeId);
    details.push(`Leave available: annual ${avail.annual}, sick ${avail.sick}, casual ${avail.casual}`);
    const open = requestsFor(state, conv.employeeId).filter((r) => r.status === "pending_approval" && r.payload.kind !== "query");
    if (open.length) details.push(`Open requests with HR: ${open.map((r) => r.id).join(", ")}`);
  }

  const botTried = [...new Set(conv.messages.map((m) => m.botAction).filter((a): a is string => !!a))];
  return {
    intent: topic ? topic.label : lastIntent ? INTENT_LABELS[lastIntent] : "Unclear request",
    reason: HANDOFF_REASON_LABELS[reason] + (topic ? `: ${topic.label}` : ""),
    ...(topic ? { topic: topic.label } : {}),
    details,
    botTried: botTried.length ? botTried : ["Nothing yet — handed over straight away"],
    messageCount: employeeMsgs.length,
    confidential,
  };
}

/** "usually replies in about 2 h" from past hand-offs, or the SLA if there is no history yet. */
export function replyEta(state: AppState, priority: "normal" | "urgent"): string {
  const times = state.conversations
    .filter((c) => c.handoff && c.firstHumanReplyAt)
    .map((c) => diffMs(c.handoff!.at, c.firstHumanReplyAt!));
  if (times.length >= 3) {
    const avgH = times.reduce((a, b) => a + b, 0) / times.length / 3_600_000;
    return avgH < 1 ? `usually replies in under an hour` : `usually replies in about ${Math.round(avgH)} h`;
  }
  return `usually replies within ${slaHours(state, priority)} h`;
}

function handoff(state: AppState, conv: Conversation, reason: HandoffReason, ctx: EngineContext, topic?: SensitiveTopic): void {
  const confidential = topic?.confidential ?? false;
  const summary = buildHandoffSummary(state, conv, reason, topic);
  const priority = confidential ? "urgent" : "normal";
  const reasonText = `Help bot handed over — ${HANDOFF_REASON_LABELS[reason]}${topic ? `: ${topic.label}` : ""}${confidential ? " (confidential)" : ""}.`;
  const ticket = openTicketInto(state, { employeeId: conv.employeeId, conversationId: conv.id, summary, reason: reasonText, confidential, priority }, ctx);
  conv.status = "with_human";
  conv.awaiting = undefined;
  conv.handoff = { ticketId: ticket.id, reason, ...(topic ? { topic: topic.label } : {}), confidential, at: ctx.now, summary };

  const who = ticket.assignee;
  const name = who?.name ?? "HR";
  const eta = replyEta(state, priority);
  const text = confidential
    ? `Thank you for telling us. I've passed this to ${name} in HR, in confidence — only you and ${name} can see this conversation. ${name.split(" ")[0]} ${eta}. You can add anything else here.`
    : reason === "user_request"
      ? `Connected to ${name}${who ? ` (${APPROVER_ROLE_LABELS[who.role]})` : ""}, who ${eta}. I've shared a summary so you don't have to repeat yourself.`
      : `I'd rather a person helps with this. Connected to ${name}${who ? ` (${APPROVER_ROLE_LABELS[who.role]})` : ""}, who ${eta}. I've shared a summary so you don't have to repeat yourself.`;
  botSay(state, conv, ctx.now, text, { card: { kind: "handoff", ticketId: ticket.id, confidential } });
  audit(state, {
    at: ctx.now,
    actor: AI_ACTOR,
    action: "Help bot handed over to a person",
    // Metadata only — message text never goes to the audit log.
    detail: `Conversation ${conv.id} → ${ticket.id}. Reason: ${HANDOFF_REASON_LABELS[reason]}${topic ? ` (${topic.label})` : ""}. ${confidential ? "Confidential. " : ""}${summary.messageCount} message(s).`,
    requestId: ticket.id,
  });
}

// ------------------------------------------------------------- handler side

export function ticketFor(state: AppState, conv: Conversation): HRRequest | undefined {
  return conv.handoff ? state.requests.find((r) => r.id === conv.handoff!.ticketId) : undefined;
}

/** Only the employee and the person currently handling the ticket may read the messages. */
export function canViewConversation(state: AppState, conv: Conversation, viewerId: string): boolean {
  if (viewerId === conv.employeeId) return true;
  const ticket = ticketFor(state, conv);
  return !!ticket?.assignee && ticket.assignee.id === viewerId;
}

function requireHandler(state: AppState, conv: Conversation, ctx: EngineContext): HRRequest {
  const ticket = ticketFor(state, conv);
  if (!ticket || conv.status !== "with_human") throw new Error("This conversation is not waiting for a person.");
  if (ticket.assignee?.id !== ctx.actor.id) throw new Error(`Only ${ticket.assignee?.name ?? "the assigned handler"} can reply to this conversation.`);
  return ticket;
}

/** The assigned HR person (or supervisor) replies in the same thread. */
export function replyInConversation(prev: AppState, input: { conversationId: string; text: string }, ctx: EngineContext): AppState {
  const state = clone(prev);
  const conv = requireConversation(state, input.conversationId);
  const ticket = requireHandler(state, conv, ctx);
  const text = input.text.trim();
  if (!text) throw new Error("Write a reply first.");
  conv.messages.push(message(state, ctx.now, { from: "handler", author: ctx.actor.name, text }));
  conv.updatedAt = ctx.now;
  conv.firstHumanReplyAt ??= ctx.now;
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Replied in help chat", detail: `Conversation ${conv.id} (${ticket.id}).`, requestId: ticket.id });
  return state;
}

/** The handler closes the conversation; the ticket is resolved. */
export function resolveConversation(prev: AppState, input: { conversationId: string }, ctx: EngineContext): AppState {
  const conv0 = requireConversation(prev, input.conversationId);
  const ticket0 = requireHandler(prev, conv0, ctx);
  const state = decideException(prev, { requestId: ticket0.id, decision: "approve", comment: "Resolved in the help chat." }, ctx);
  const conv = requireConversation(state, input.conversationId);
  conv.status = "resolved";
  conv.resolvedAt = ctx.now;
  conv.resolvedBy = "human";
  conv.updatedAt = ctx.now;
  botSay(state, conv, ctx.now, `${ctx.actor.name} marked this as resolved. Start a new chat any time.`);
  return state;
}

/** "AI suggested reply (demo)": drafted from the policy text for the handler to edit. Never sent automatically. */
export function suggestReply(state: AppState, conversationId: string, handlerName: string, now: string): { text: string; source?: string } {
  const conv = requireConversation(state, conversationId);
  const e = requireEmployee(state, conv.employeeId);
  const first = e.name.split(" ")[0];
  const me = handlerName.split(" ")[0];
  if (conv.handoff?.confidential) {
    return {
      text: `Hi ${first}, I'm ${me} from HR. Thank you for reaching out — what you share here stays confidential. Could we talk privately today? Let me know a time that suits you, or call me directly.`,
    };
  }
  const allText = conv.messages.filter((m) => m.from === "employee").map((m) => m.text).join(" \n ");
  const { faq } = bestFaq(allText, state.bot.faqs);
  if (faq) {
    return {
      text: `Hi ${first}, I'm ${me} from HR. ${renderFaq(faq, state, now)} (Source: ${faq.section}.) Let me know if anything is still unclear.`,
      source: faq.section,
    };
  }
  return { text: `Hi ${first}, I'm ${me} from HR and I've picked this up. Could you tell me a little more about what you need so I can help?` };
}

// ------------------------------------------------------------------ admin

export function updateFaq(prev: AppState, faqId: string, patch: Partial<Pick<FaqEntry, "title" | "answer" | "keywords">>, ctx: EngineContext): AppState {
  const state = clone(prev);
  const faq = state.bot.faqs.find((f) => f.id === faqId);
  if (!faq) throw new Error(`Unknown policy section ${faqId}`);
  if (patch.answer !== undefined && !patch.answer.trim()) throw new Error("The answer cannot be empty.");
  if (patch.keywords !== undefined && !patch.keywords.some((k) => k.trim())) throw new Error("Add at least one keyword.");
  if (patch.title !== undefined) faq.title = patch.title.trim();
  if (patch.answer !== undefined) faq.answer = patch.answer.trim();
  if (patch.keywords !== undefined) faq.keywords = patch.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  audit(state, { at: ctx.now, actor: ctx.actor, action: "FAQ answer edited", detail: `${faq.id} — ${faq.title}` });
  return state;
}

export function saveSensitiveTopic(prev: AppState, topic: SensitiveTopic, ctx: EngineContext): AppState {
  const state = clone(prev);
  const label = topic.label.trim();
  const keywords = topic.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (!label) throw new Error("Give the topic a name.");
  if (!keywords.length) throw new Error("Add at least one keyword.");
  const id = topic.id || label.toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const existing = state.bot.sensitiveTopics.find((t) => t.id === id);
  const next: SensitiveTopic = { id, label, keywords, confidential: topic.confidential };
  if (existing) Object.assign(existing, next);
  else state.bot.sensitiveTopics.push(next);
  audit(state, { at: ctx.now, actor: ctx.actor, action: existing ? "Sensitive topic edited" : "Sensitive topic added", detail: `${label}${topic.confidential ? " (confidential)" : ""}: ${keywords.length} keyword(s)` });
  return state;
}

export function removeSensitiveTopic(prev: AppState, topicId: string, ctx: EngineContext): AppState {
  const state = clone(prev);
  const t = state.bot.sensitiveTopics.find((x) => x.id === topicId);
  if (!t) throw new Error(`Unknown topic ${topicId}`);
  state.bot.sensitiveTopics = state.bot.sensitiveTopics.filter((x) => x.id !== topicId);
  audit(state, { at: ctx.now, actor: ctx.actor, action: "Sensitive topic removed", detail: t.label });
  return state;
}

// ---------------------------------------------------------------- metrics

export interface BotMetrics {
  conversations: number;
  contained: number;
  /** Share of conversations resolved with no human (0..1). */
  containmentRate: number;
  escalationsByReason: Array<{ reason: HandoffReason; label: string; count: number }>;
  avgFirstResponseMs: number | null;
  topQuestions: Array<{ intent: BotIntent; label: string; count: number }>;
}

export function computeBotMetrics(state: AppState): BotMetrics {
  const convs = state.conversations.filter((c) => c.messages.some((m) => m.from === "employee"));
  const contained = convs.filter((c) => !c.handoff).length;
  const byReason = new Map<HandoffReason, number>();
  for (const c of convs) if (c.handoff) byReason.set(c.handoff.reason, (byReason.get(c.handoff.reason) ?? 0) + 1);
  const firsts = convs.filter((c) => c.handoff && c.firstHumanReplyAt).map((c) => diffMs(c.handoff!.at, c.firstHumanReplyAt!));
  const intents = new Map<BotIntent, number>();
  for (const c of convs) {
    for (const m of c.messages) {
      if (m.from === "employee" && m.intent && !["greeting", "thanks", "unknown"].includes(m.intent)) intents.set(m.intent, (intents.get(m.intent) ?? 0) + 1);
    }
  }
  return {
    conversations: convs.length,
    contained,
    containmentRate: convs.length ? contained / convs.length : 0,
    escalationsByReason: [...byReason.entries()].map(([reason, count]) => ({ reason, label: HANDOFF_REASON_LABELS[reason], count })).sort((a, b) => b.count - a.count),
    avgFirstResponseMs: firsts.length ? firsts.reduce((a, b) => a + b, 0) / firsts.length : null,
    topQuestions: [...intents.entries()].map(([intent, count]) => ({ intent, label: INTENT_LABELS[intent], count })).sort((a, b) => b.count - a.count).slice(0, 6),
  };
}

