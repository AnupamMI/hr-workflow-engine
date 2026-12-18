// Optional LLM phrasing: off by default, masks personal data before any call, rejects invented facts.
import { describe, expect, it } from "vitest";
import { maskPersonalData, phrase, providerName, unmask } from "../provider";

const TEMPLATE = "Kavya Iyer (e04), your claim EXP-12 for ₹3,400 is with Priya Sharma. Call +91-90000-00012 or mail kavya.iyer@snapdeal.example.";
const NAMES = ["Kavya Iyer", "Priya Sharma"];

function fakeFetch(reply: (sent: string) => string, seen: string[] = []) {
  return (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const user = body.messages[1].content as string;
    seen.push(String(init.body));
    return Response.json({ choices: [{ message: { content: reply(user) } }] });
  }) as unknown as typeof fetch;
}

describe("LLM provider", () => {
  it("defaults to none and returns the template without any call", async () => {
    expect(providerName({})).toBe("none");
    expect(providerName({ LLM_PROVIDER: "openai" })).toBe("none");
    let called = false;
    const r = await phrase(TEMPLATE, { env: {}, fetchImpl: (async () => ((called = true), Response.json({}))) as unknown as typeof fetch });
    expect(r).toEqual({ text: TEMPLATE, provider: "none", template: true });
    expect(called).toBe(false);
  });

  it("masks names, ids, amounts, phones and emails; unmask restores them", () => {
    const { masked, map } = maskPersonalData(TEMPLATE, NAMES);
    for (const s of ["Kavya", "Iyer", "Priya", "e04", "EXP-12", "3,400", "90000", "snapdeal"]) expect(masked).not.toContain(s);
    expect(masked).toMatch(/\[NAME_\d\] \(\[ID_\d\]\)/);
    expect(unmask(masked, map)).toBe(TEMPLATE);
  });

  it("the provider sees only masked text; a good rewrite is unmasked", async () => {
    const seen: string[] = [];
    const r = await phrase(TEMPLATE, { names: NAMES, env: { LLM_PROVIDER: "local", LLM_LOCAL_URL: "http://llm.test" }, fetchImpl: fakeFetch((u) => `Hi! ${u}`, seen) });
    expect(r.template).toBe(false);
    expect(r.text).toBe(`Hi! ${TEMPLATE}`);
    expect(seen[0]).not.toMatch(/Kavya|Priya|e04|3,400|90000|snapdeal/);
  });

  it("falls back to the template if a placeholder is dropped, a number is invented, or the call fails", async () => {
    const env = { LLM_PROVIDER: "local" };
    expect((await phrase(TEMPLATE, { names: NAMES, env, fetchImpl: fakeFetch(() => "Your claim is with your manager.") })).template).toBe(true);
    expect((await phrase(TEMPLATE, { names: NAMES, env, fetchImpl: fakeFetch((u) => `${u} It will be paid in 3 days.`) })).template).toBe(true);
    expect((await phrase(TEMPLATE, { names: NAMES, env, fetchImpl: (async () => new Response("no", { status: 500 })) as unknown as typeof fetch })).template).toBe(true);
    expect((await phrase(TEMPLATE, { env: { LLM_PROVIDER: "groq" } })).template).toBe(true); // no key → no call
  });
});
