// Extra A3: policy gap detector — masked questions, TF-IDF clusters, draft clauses, HR approval → version → bot answers.
import { describe, expect, it } from "vitest";
import { runScenario } from "@/lib/agents/scenarios";
import { sendChatMessage, startConversation } from "@/lib/engine/bot";
import { NOW, asAdmin, asEmployee, asHR } from "@/lib/engine/__tests__/helpers";
import { createSeedState } from "@/lib/engine/seed";
import type { AppState } from "@/lib/engine/types";
import { activeVersion, approveClause, cosine, detectGaps, recordGapQuestionInto, rollbackPolicy, tfidf, tokens } from "..";

const withGaps = () => runScenario(createSeedState(NOW), 8, NOW);
const fill = (g: ReturnType<typeof detectGaps>[number], n = "10", m = "6") => ({ title: g.draft.title, text: g.draft.text.replace("[N]", n).replace("[M]", m), keywords: g.draft.keywords });
const ask = (s: AppState, text: string) => {
  const c = startConversation(s, "e04", asEmployee(s, "e04"));
  const out = sendChatMessage(c.state, { conversationId: c.conversationId, text }, asEmployee(c.state, "e04"));
  return out.conversations.find((x) => x.id === c.conversationId)!.messages.at(-1)!;
};

describe("policy gap detector", () => {
  it("tokens use the visible synonym list; similar questions score higher", () => {
    expect(tokens("Can I do a workation from Goa?")).toEqual(["remote", "city", "goa"]);
    const v = tfidf([tokens("paternity leave for fathers"), tokens("new dads paternity leave"), tokens("where do visitors park")]);
    expect(cosine(v[0]!, v[1]!)).toBeGreaterThan(cosine(v[0]!, v[2]!));
  });

  it("Scenario 8: two gaps of 3 questions with template drafts; singletons are not gaps; a review card for HR", () => {
    const s = withGaps();
    const gaps = detectGaps(s);
    expect(gaps.map((g) => [g.draft.title, g.questions.length])).toEqual([
      ["Working from another city", 3],
      ["Paternity leave", 3],
    ]);
    expect(gaps[1]!.draft.text).toMatch(/\[N\] working days/);
    const card = s.agentos.artifacts.find((a) => a.kind === "policy_gap")!;
    expect(card.status).toBe("human_review");
    expect(s.agentos.flags).toEqual([]);
    // Re-running the scenario stores nothing twice
    expect(runScenario(s, 8, NOW, "r2").policyBook.gaps!.questions).toHaveLength(8);
  });

  it("stored questions are masked and never say who asked", () => {
    const s = createSeedState(NOW);
    recordGapQuestionInto(s, "Kavya Iyer here, can I get ₹50,000 advance? call 9876543210", NOW, "bot");
    const q = s.policyBook.gaps!.questions[0]!;
    expect(q.text).not.toMatch(/Kavya|Iyer|50,000|9876543210/);
    expect(Object.keys(q).sort()).toEqual(["at", "id", "source", "text"]);
  });

  it("HR approves a filled-in clause: new version with the clause, gap closed, the bot answers with the citation", () => {
    let s = withGaps();
    expect(ask(s, "How many days of paternity leave do fathers get?").text).not.toMatch(/Paternity leave/);
    const g = detectGaps(s).find((x) => x.draft.templateId === "paternity")!;
    expect(() => approveClause(s, g.id, { ...fill(g), text: g.draft.text }, asHR())).toThrow(/bracket/);
    expect(() => approveClause(s, g.id, fill(g), asEmployee(s, "e04"))).toThrow(/HR or Admin/);
    s = approveClause(s, g.id, fill(g), asHR());
    const v = activeVersion(s);
    expect(v).toMatchObject({ id: "v2", clauses: ["C1"], golden: { passed: 10, total: 10 } });
    expect(detectGaps(s).map((x) => x.draft.title)).toEqual(["Working from another city"]);
    expect(s.agentos.artifacts.find((a) => a.kind === "policy_gap")!.status).toBe("approved");
    const reply = ask(s, "How many days of paternity leave do fathers get?");
    expect(reply.text).toMatch(/Fathers get 10 working days of paid paternity leave/);
    expect(reply.text).toMatch(/Source: Policy v2, clause C1: Paternity leave/);
    // Rollback to v1 removes the clause from the bot; the question is answered by a person again
    s = rollbackPolicy(s, "v1", asAdmin());
    expect(activeVersion(s).clauses).toBeUndefined();
    expect(ask(s, "How many days of paternity leave do fathers get?").text).not.toMatch(/Fathers get 10/);
  });

  it("the help bot records what it can't answer", () => {
    const s = createSeedState(NOW);
    const c = startConversation(s, "e04", asEmployee(s, "e04"));
    const out = sendChatMessage(c.state, { conversationId: c.conversationId, text: "Is there a policy on bringing pets to the office?" }, asEmployee(c.state, "e04"));
    expect(out.policyBook.gaps?.questions.map((q) => q.text)).toEqual(["Is there a policy on bringing pets to the office?"]);
  });
});
