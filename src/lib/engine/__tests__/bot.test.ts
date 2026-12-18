import { describe, expect, it } from "vitest";
import {
  canViewConversation,
  computeBotMetrics,
  confirmChatAction,
  detectIntent,
  removeSensitiveTopic,
  replyInConversation,
  resolveConversation,
  saveSensitiveTopic,
  sendChatMessage,
  startConversation,
  suggestReply,
  updateFaq,
} from "../bot";
import { setHRAvailability } from "../routing";
import type { AppState, ChatCard, ChipId, Conversation, EngineContext } from "../types";
import { ADMIN, HR, NOW, asAdmin, asEmployee, base, req } from "./helpers";

const KAVYA = "e04";
const LATER = "2026-12-17T12:00:00.000Z";

function chat(state = base(), who = KAVYA) {
  const ctx = asEmployee(state, who);
  const started = startConversation(state, who, ctx);
  let s = started.state;
  const id = started.conversationId;
  const conv = () => s.conversations.find((c) => c.id === id)!;
  return {
    id,
    ctx,
    get state() {
      return s;
    },
    set state(v: AppState) {
      s = v;
    },
    conv,
    say(text: string) {
      s = sendChatMessage(s, { conversationId: id, text }, ctx);
      return conv().messages.at(-1)!;
    },
    chip(chip: ChipId) {
      s = sendChatMessage(s, { conversationId: id, chip }, ctx);
      return conv().messages.at(-1)!;
    },
    lastCard<K extends ChatCard["kind"]>(kind: K) {
      const m = [...conv().messages].reverse().find((x) => x.card?.kind === kind);
      return m?.card as Extract<ChatCard, { kind: K }> | undefined;
    },
  };
}

const ticketOf = (s: AppState, c: Conversation) => req(s, c.handoff!.ticketId);

describe("intent detection", () => {
  const faqs = base().bot.faqs;
  it.each([
    ["How many leaves do I have left?", "leave_balance"],
    ["what's my leave balance", "leave_balance"],
    ["I need leave from 22 Dec to 24 Dec", "apply_leave"],
    ["I want to take a day off tomorrow", "apply_leave"],
    ["what is the status of my request", "request_status"],
    ["I need a salary certificate for my visa", "get_document"],
    ["When is the next holiday?", "holiday_list"],
    ["What is the notice period policy?", "policy_question"],
    ["hello", "greeting"],
    ["thanks!", "thanks"],
  ])("%s → %s", (text, intent) => {
    expect(detectIntent(text, faqs).intent).toBe(intent);
  });

  it("returns unknown with zero confidence for gibberish", () => {
    expect(detectIntent("blorp zzz", faqs)).toMatchObject({ intent: "unknown", confidence: 0 });
  });

  it("every chip gets a real answer, not a hand-over (except Talk to a person)", () => {
    const chips: ChipId[] = ["leave_balance", "apply_leave", "request_status", "salary_certificate", "holiday_list", "policy_question"];
    for (const chip of chips) {
      const c = chat();
      c.chip(chip);
      expect(c.conv().status, chip).toBe("bot");
    }
  });
});

describe("answers from the employee's own data and the policy", () => {
  it("shows the employee's own balance", () => {
    const c = chat();
    c.say("what is my leave balance?");
    const card = c.lastCard("balances")!;
    expect(card.available).toEqual(c.state.balances[KAVYA]);
  });

  it("answers policy with a section citation and live numbers", () => {
    const c = chat();
    const reply = c.say("How early do I need to apply for leave? what's the minimum notice?");
    expect(reply.text).toContain("Leave policy §2");
    expect(reply.text).toContain(`${c.state.config.leave.minNoticeDays} days`);
  });

  it("shows upcoming holidays", () => {
    const c = chat();
    c.chip("holiday_list");
    const h = c.lastCard("holidays")!.holidays;
    expect(h.length).toBeGreaterThan(0);
    expect(h.every((x) => x.date >= "2026-12-17")).toBe(true);
  });

  it("only lists the employee's own requests", () => {
    const c = chat();
    c.chip("request_status");
    const ids = c.lastCard("requests")?.requestIds ?? [];
    for (const id of ids) expect(req(c.state, id).employeeId).toBe(KAVYA);
  });
});

describe("actions need a confirm card", () => {
  it("leave: nothing is submitted until the employee confirms", () => {
    const c = chat();
    const before = c.state.requests.length;
    c.say("I need leave from 28 Dec to 29 Dec");
    const card = c.lastCard("confirm_leave")!;
    expect(card).toMatchObject({ status: "pending", input: { startDate: "2026-12-28", endDate: "2026-12-29" }, days: 2 });
    expect(c.state.requests.length).toBe(before);

    c.state = confirmChatAction(c.state, { conversationId: c.id, actionId: card.actionId, confirm: true }, c.ctx);
    const done = c.lastCard("confirm_leave")!;
    expect(done.status).toBe("confirmed");
    expect(c.state.requests.length).toBe(before + 1);
    expect(req(c.state, done.requestId!).type).toBe("leave");
  });

  it("asks for dates when they are missing, then fills them in", () => {
    const c = chat();
    c.chip("apply_leave");
    expect(c.conv().awaiting?.kind).toBe("leave_dates");
    c.say("28 Dec to 29 Dec");
    expect(c.lastCard("confirm_leave")?.input.startDate).toBe("2026-12-28");
  });

  it("cancel leaves state unchanged and cannot be confirmed later", () => {
    const c = chat();
    c.chip("salary_certificate");
    const card = c.lastCard("confirm_document")!;
    c.state = confirmChatAction(c.state, { conversationId: c.id, actionId: card.actionId, confirm: false }, c.ctx);
    expect(c.lastCard("confirm_document")!.status).toBe("cancelled");
    expect(() => confirmChatAction(c.state, { conversationId: c.id, actionId: card.actionId, confirm: true }, c.ctx)).toThrow(/already/);
  });

  it("another person cannot confirm the employee's action", () => {
    const c = chat();
    c.chip("salary_certificate");
    const card = c.lastCard("confirm_document")!;
    expect(() => confirmChatAction(c.state, { conversationId: c.id, actionId: card.actionId, confirm: true }, asEmployee(c.state, "e03"))).toThrow();
  });

  it("document is issued through the engine after confirmation", () => {
    const c = chat();
    c.chip("salary_certificate");
    const card = c.lastCard("confirm_document")!;
    c.state = confirmChatAction(c.state, { conversationId: c.id, actionId: card.actionId, confirm: true }, c.ctx);
    const r = req(c.state, c.lastCard("confirm_document")!.requestId!);
    expect(r).toMatchObject({ type: "document", employeeId: KAVYA });
  });
});

describe("guardrails", () => {
  it("refuses questions about another employee by name", () => {
    const c = chat();
    const reply = c.say("How much leave balance does Arjun have?");
    expect(reply.text).toMatch(/only help with your own/i);
    expect(reply.text).toContain("Arjun Nair");
    expect(c.lastCard("balances")).toBeUndefined();
  });

  it("refuses possessive questions about colleagues", () => {
    const c = chat();
    expect(c.say("what is my manager's salary").text).toMatch(/only help with your own/i);
  });

  it("refuses to show another employee's request by id", () => {
    const arjun = chat(base(), "e03");
    arjun.chip("salary_certificate");
    const card = arjun.lastCard("confirm_document")!;
    const s = confirmChatAction(arjun.state, { conversationId: arjun.id, actionId: card.actionId, confirm: true }, arjun.ctx);
    const otherId = s.requests.find((r) => r.employeeId === "e03")!.id;
    const c = chat(s);
    expect(c.say(`status of ${otherId}`).text).toMatch(/only show your own/i);
  });

  it("says I don't know instead of inventing policy", () => {
    const c = chat();
    const reply = c.say("what is the policy on bringing pets to the office?");
    expect(reply.text).toMatch(/I don't know/);
    expect(reply.card).toBeUndefined();
  });

  it("never promises approvals or exceptions", () => {
    const c = chat();
    const reply = c.say("can you approve my leave anyway and give me extra leave?");
    expect(reply.text).toMatch(/can't approve/i);
    expect(c.state.requests.length).toBe(base().requests.length);
  });

  it("the leave confirm card says the rules decide, not the bot", () => {
    const c = chat();
    expect(c.say("I need leave from 28 Dec to 29 Dec").text).toMatch(/can't promise approval/);
  });

  it("masks salary unless explicitly asked", () => {
    const c = chat();
    const salary = c.state.employees.find((e) => e.id === KAVYA)!.salary;
    const masked = c.say("my salary");
    expect(masked.text).toContain("•");
    expect(masked.text).not.toMatch(/\d/);
    const shown = c.say("show my salary please");
    expect(shown.text).toContain("12,50,000");
    expect(salary).toBe(1_250_000);
  });
});

describe("escalation triggers", () => {
  it("asking for a person", () => {
    const c = chat();
    c.chip("talk_to_person");
    expect(c.conv().handoff?.reason).toBe("user_request");
    expect(c.conv().messages.at(-1)!.text).toMatch(/Connected to Deepak Sinha.*usually replies within 24 h/);
  });

  it("asking for a human in words", () => {
    const c = chat();
    c.say("can I talk to a real person");
    expect(c.conv().handoff?.reason).toBe("user_request");
  });

  it("low confidence", () => {
    const c = chat();
    // "leave" + "certificate" + "balance" evidence is split, so confidence is low.
    c.say("leave certificate balance holiday status");
    expect(c.conv().handoff?.reason).toBe("low_confidence");
  });

  it("fails twice", () => {
    const c = chat();
    c.say("blorp");
    expect(c.conv().status).toBe("bot");
    c.say("zzzz qqq");
    expect(c.conv().handoff?.reason).toBe("repeated_failure");
  });

  it("frustration", () => {
    const c = chat();
    c.say("this bot is useless");
    expect(c.conv().handoff?.reason).toBe("frustration");
  });

  it.each([
    ["I want to resign next month", "resignation", false],
    ["my salary is wrong this month, I was underpaid", "salary_dispute", false],
    ["I have been struggling with anxiety and burnout", "health", true],
    ["I am going to take legal action", "legal", true],
    ["I have a conflict with my manager", "manager_conflict", true],
    ["a colleague keeps harassing me", "harassment", true],
  ])("sensitive topic: %s", (text, topicId, confidential) => {
    const c = chat();
    c.say(text);
    const h = c.conv().handoff!;
    expect(h.reason).toBe("sensitive_topic");
    expect(h.topic).toBe(c.state.bot.sensitiveTopics.find((t) => t.id === topicId)!.label);
    expect(h.confidential).toBe(confidential);
  });

  it("a hand-over is a normal SLA-tracked request", () => {
    const c = chat();
    c.chip("talk_to_person");
    const t = ticketOf(c.state, c.conv());
    expect(t).toMatchObject({ type: "query", status: "pending_approval", assignee: { id: "e27", role: "hr_partner" } });
    expect(t.slaDueAt).toBeTruthy();
  });

  it("routes to the backup when the HR partner is away (reuses HR-unavailable logic)", () => {
    let s = base();
    s = setHRAvailability(s, { hrId: "e27", onLeave: true, backupId: "e29" }, { now: NOW, actor: HR }).state;
    const c = chat(s);
    c.chip("talk_to_person");
    expect(ticketOf(c.state, c.conv()).assignee).toMatchObject({ id: "e29", role: "backup" });
  });

  it("after a hand-over the bot stays quiet", () => {
    const c = chat();
    c.chip("talk_to_person");
    const n = c.conv().messages.length;
    c.say("what is my leave balance?");
    expect(c.conv().messages.length).toBe(n + 1);
    expect(c.conv().messages.at(-1)!.from).toBe("employee");
  });
});

describe("confidential routing", () => {
  it("harassment goes straight to HR with only an acknowledgement", () => {
    const c = chat();
    const reply = c.say("my team lead keeps harassing me and making inappropriate comments");
    expect(reply.text).toMatch(/in confidence/);
    expect(reply.text).not.toMatch(/policy §/);
    const t = ticketOf(c.state, c.conv());
    expect(t.priority).toBe("urgent");
    expect(t.payload.kind === "query" && t.payload.confidential).toBe(true);
    expect(t.assignee?.id).toBe("e27");
  });

  it("never goes to the employee's manager, even when all HR in the chain is away", () => {
    let s = base();
    s = setHRAvailability(s, { hrId: "e27", onLeave: true, backupId: null }, { now: NOW, actor: HR }).state;
    const c = chat(s);
    c.say("I am being bullied at work");
    const t = ticketOf(c.state, c.conv());
    expect(t.assignee).toMatchObject({ id: "e26", role: "hr_lead" });
    const hrIds = new Set(c.state.employees.filter((e) => e.isHR).map((e) => e.id));
    expect(hrIds.has(t.assignee!.id)).toBe(true);
  });

  it("escalates within HR when the SLA passes", async () => {
    const { escalateOverdue } = await import("../routing");
    const c = chat();
    c.say("I am being bullied at work");
    // urgent: due after 4 h, escalates once overdue by a further 4 h
    const later = escalateOverdue(c.state, { now: "2026-12-17T19:00:00.000Z", actor: HR }).state;
    const t = ticketOf(later, c.conv());
    expect(t.assignee?.id).toBe("e26");
    expect(t.assignee?.id).not.toBe("e02");
  });

  it("only the employee and the assigned handler can view messages", () => {
    const c = chat();
    c.say("I am being bullied at work");
    const conv = c.conv();
    expect(canViewConversation(c.state, conv, KAVYA)).toBe(true);
    expect(canViewConversation(c.state, conv, "e27")).toBe(true);
    expect(canViewConversation(c.state, conv, "e02")).toBe(false);
    expect(canViewConversation(c.state, conv, "e26")).toBe(false);
  });

  it("the audit log stores metadata only, never message text", () => {
    const c = chat();
    const secret = "my team lead keeps harassing me at the Gurgaon office";
    c.say(secret);
    const all = JSON.stringify(c.state.audit);
    expect(all).not.toContain("Gurgaon");
    expect(all).not.toContain("harassing");
    expect(c.state.audit.some((a) => a.action === "Help bot handed over to a person")).toBe(true);
  });

  it("the confidential summary leaves out message text and leave details", () => {
    const c = chat();
    c.say("my team lead keeps harassing me at the Gurgaon office");
    const sum = c.conv().handoff!.summary;
    expect(JSON.stringify(sum)).not.toContain("Gurgaon");
    expect(sum.confidential).toBe(true);
  });
});

describe("hand-over summary", () => {
  it("includes the intent, the details and what the bot tried", () => {
    const c = chat();
    c.say("what is my leave balance?");
    c.say("I need leave from 28 Dec to 29 Dec");
    c.chip("talk_to_person");
    const sum = c.conv().handoff!.summary;
    expect(sum.intent).toBe("Apply for leave");
    expect(sum.reason).toBe("Employee asked for a person");
    expect(sum.details.join("\n")).toMatch(/Kavya Iyer/);
    expect(sum.details.join("\n")).toMatch(/Dates mentioned: 28 Dec 2026 – 29 Dec 2026/);
    expect(sum.details.join("\n")).toMatch(/Leave available/);
    expect(sum.botTried).toEqual(expect.arrayContaining(["Showed leave balance", "Prepared a leave request for confirmation"]));
    expect(sum.messageCount).toBe(3);
  });

  it("the ticket carries the summary but not the message text", () => {
    const c = chat();
    c.say("blorp");
    c.say("glorp");
    const t = ticketOf(c.state, c.conv());
    expect(t.payload.kind === "query" && t.payload.text).toBe("");
    expect(t.payload.kind === "query" && t.payload.handoff?.botTried).toContain("Said it could not help");
  });
});

describe("handler replies", () => {
  const handlerCtx = (now = LATER): EngineContext => ({ now, actor: HR });

  it("the assigned handler replies in the same thread and can resolve it", () => {
    const c = chat();
    c.chip("talk_to_person");
    let s = replyInConversation(c.state, { conversationId: c.id, text: "Hi Kavya, how can I help?" }, handlerCtx());
    let conv = s.conversations.find((x) => x.id === c.id)!;
    expect(conv.messages.at(-1)).toMatchObject({ from: "handler", author: "Deepak Sinha" });
    expect(conv.firstHumanReplyAt).toBe(LATER);
    s = resolveConversation(s, { conversationId: c.id }, handlerCtx());
    conv = s.conversations.find((x) => x.id === c.id)!;
    expect(conv.status).toBe("resolved");
    expect(ticketOf(s, conv).status).toBe("completed");
  });

  it("someone else cannot reply", () => {
    const c = chat();
    c.chip("talk_to_person");
    expect(() => replyInConversation(c.state, { conversationId: c.id, text: "hi" }, { now: LATER, actor: { type: "hr", id: "e26", name: "Shalini Kapoor" } })).toThrow(/Only Deepak Sinha/);
  });

  it("suggested reply cites the policy and is never sent automatically", () => {
    const c = chat();
    c.say("what is the notice period?");
    c.chip("talk_to_person");
    const n = c.conv().messages.length;
    const draft = suggestReply(c.state, c.id, "Deepak Sinha", NOW);
    expect(draft.source).toBe("Exit policy §1 — Notice period");
    expect(draft.text).toContain("30 days");
    expect(c.conv().messages.length).toBe(n);
  });

  it("confidential suggested reply offers a private conversation, no policy text", () => {
    const c = chat();
    c.say("I am being bullied at work");
    expect(suggestReply(c.state, c.id, "Deepak Sinha", NOW).text).toMatch(/confidential/);
  });
});

describe("admin and metrics", () => {
  it("edited FAQ answers are used by the bot", () => {
    let s = base();
    s = updateFaq(s, "PAY-1", { answer: "Salary is paid on the 28th." }, asAdmin());
    const c = chat(s);
    expect(c.say("when is salary credited?").text).toContain("28th");
  });

  it("an added sensitive topic escalates; a removed one no longer does", () => {
    let s = base();
    s = saveSensitiveTopic(s, { id: "", label: "Visa trouble", keywords: ["visa rejected"], confidential: false }, asAdmin());
    const c = chat(s);
    c.say("my visa rejected, what now");
    expect(c.conv().handoff?.topic).toBe("Visa trouble");

    s = removeSensitiveTopic(base(), "resignation", { now: NOW, actor: ADMIN });
    const d = chat(s);
    d.say("I want to resign");
    expect(d.conv().handoff?.reason).not.toBe("sensitive_topic");
  });

  it("rejects empty FAQ answers and keyword lists", () => {
    expect(() => updateFaq(base(), "PAY-1", { answer: " " }, asAdmin())).toThrow();
    expect(() => saveSensitiveTopic(base(), { id: "", label: "X", keywords: [" "], confidential: false }, asAdmin())).toThrow();
  });

  it("containment, escalations by reason, first response time, top questions", () => {
    const a = chat();
    a.say("what is my leave balance?");
    const b = chat(a.state, "e03");
    b.chip("talk_to_person");
    let s = replyInConversation(b.state, { conversationId: b.id, text: "Hi" }, { now: "2026-12-17T12:00:00.000Z", actor: HR });
    s = sendChatMessage(s, { conversationId: a.id, chip: "leave_balance" }, a.ctx);
    const m = computeBotMetrics(s);
    expect(m.conversations).toBe(2);
    expect(m.containmentRate).toBe(0.5);
    expect(m.escalationsByReason).toEqual([{ reason: "user_request", label: "Employee asked for a person", count: 1 }]);
    expect(m.avgFirstResponseMs).toBe(2 * 3_600_000);
    expect(m.topQuestions[0]).toMatchObject({ intent: "leave_balance", count: 2 });
  });
});

describe("who can read help-chat text (the README's “who sees what” row)", () => {
  it("employee: own chat; HR: only while assigned; manager: only once a non-confidential chat escalates to them; Admin and Platform: never", async () => {
    const { escalateOverdue } = await import("../routing");
    const { requestSummary } = await import("@/lib/format");
    const c = chat();
    const secret = "can I move my joining bonus to next quarter";
    c.say(secret);
    c.chip("talk_to_person");
    let conv = c.conv();
    const t0 = ticketOf(c.state, conv);
    expect(conv.handoff?.confidential).toBe(false);
    expect(t0.assignee?.id).toBe("e27"); // HR partner first

    const viewers = (s: AppState) => ["e04", "e27", "e26", "e02", "admin", "platform"].filter((v) => canViewConversation(s, s.conversations.find((x) => x.id === c.id)!, v));
    expect(viewers(c.state)).toEqual(["e04", "e27"]);

    // HR misses the deadline more than once: the chat escalates along the chain until it reaches the manager.
    let s = c.state;
    let hour = 0;
    while (ticketOf(s, s.conversations.find((x) => x.id === c.id)!).assignee?.id !== "e02" && hour < 24 * 14) {
      hour += 12;
      s = escalateOverdue(s, { now: new Date(Date.parse(NOW) + hour * 3_600_000).toISOString(), actor: HR }).state;
    }
    conv = s.conversations.find((x) => x.id === c.id)!;
    expect(ticketOf(s, conv).assignee?.id).toBe("e02");
    expect(viewers(s)).toEqual(["e04", "e02"]); // the previous handler loses access

    // Lists (what Admin and Platform see of requests) carry the topic, never the text.
    expect(requestSummary(s, ticketOf(s, conv))).toMatch(/^Help chat · /);
    expect(requestSummary(s, ticketOf(s, conv))).not.toContain("bonus");
    expect(JSON.stringify(computeBotMetrics(s))).not.toContain("bonus");
  });

  it("a confidential chat never reaches the manager, however long it waits", async () => {
    const { escalateOverdue } = await import("../routing");
    const c = chat();
    c.say("I am being bullied at work");
    let s = c.state;
    for (let h = 12; h <= 24 * 14; h += 12) s = escalateOverdue(s, { now: new Date(Date.parse(NOW) + h * 3_600_000).toISOString(), actor: HR }).state;
    const conv = s.conversations.find((x) => x.id === c.id)!;
    const assignee = ticketOf(s, conv).assignee!.id;
    expect(s.employees.find((e) => e.id === assignee)?.isHR).toBe(true);
    expect(canViewConversation(s, conv, "e02")).toBe(false);
    expect(canViewConversation(s, conv, "admin")).toBe(false);
  });
});
