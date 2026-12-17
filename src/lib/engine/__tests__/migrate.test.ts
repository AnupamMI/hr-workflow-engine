import { describe, expect, it } from "vitest";
import { loadState } from "../migrate";
import { SCHEMA_VERSION, createSeedState } from "../seed";
import { NOW } from "./helpers";

const saved = () => createSeedState(NOW);

describe("loading saved demo data", () => {
  it("nothing saved → fresh seed data", () => {
    expect(loadState(null, NOW).status).toBe("fresh");
  });

  it("current version loads as-is", () => {
    const s = saved();
    const r = loadState(JSON.stringify(s), NOW);
    expect(r.status).toBe("ok");
    expect(r.state.requests.length).toBe(s.requests.length);
  });

  it("migrates v2 data (adds the help bot, renames statuses) and keeps the requests", () => {
    const s = saved() as unknown as Record<string, unknown>;
    const v2: Record<string, unknown> = { ...s, schemaVersion: 2 };
    delete v2.bot;
    delete v2.conversations;
    delete v2.notifications;
    v2.requests = (v2.requests as Array<Record<string, unknown>>).map((r) => ({ ...r, status: r.status === "pending_approval" ? "pending_hr" : r.status }));
    const r = loadState(JSON.stringify(v2), NOW);
    expect(r).toMatchObject({ status: "migrated", from: 2 });
    expect(r.state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(r.state.bot.faqs.length).toBeGreaterThan(0);
    expect(r.state.conversations).toEqual([]);
    expect(r.state.requests.length).toBe((s.requests as unknown[]).length);
    expect(r.state.requests.some((x) => x.status === "pending_approval")).toBe(true);
    expect(r.state.notifications).toEqual([]);
  });

  it.each([
    ["not JSON", "{oops", /damaged/],
    ["an array", "[]", /expected format/],
    ["no version", JSON.stringify({ hello: 1 }), /no version/],
    ["too old", JSON.stringify({ schemaVersion: 1 }), /old version/],
    ["newer", JSON.stringify({ schemaVersion: 99 }), /newer version/],
  ])("resets safely when the data is %s", (_, raw, reason) => {
    const r = loadState(raw, NOW);
    expect(r.status).toBe("reset");
    if (r.status === "reset") expect(r.reason).toMatch(reason);
    expect(r.state.employees.length).toBe(30);
  });

  it("resets when a field the app relies on is damaged, and says where", () => {
    const s = saved();
    const broken = { ...s, requests: [{ ...s.requests[0], status: "banana" }] };
    const r = loadState(JSON.stringify(broken), NOW);
    expect(r.status).toBe("reset");
    if (r.status === "reset") expect(r.reason).toContain("requests.0.status");
  });

  it("resets when employees are missing", () => {
    const r = loadState(JSON.stringify({ ...saved(), employees: [] }), NOW);
    expect(r.status).toBe("reset");
  });
});
