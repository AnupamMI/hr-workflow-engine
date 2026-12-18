import { describe, expect, it } from "vitest";
import { createSeedState } from "@/lib/engine/seed";
import { filterRequests, requestsVisibleTo } from "../list";

const state = createSeedState("2026-12-18T04:00:00.000Z");

describe("/requests list scope", () => {
  it("employee sees only their own requests", () => {
    const own = requestsVisibleTo(state, "employee", "e04");
    expect(own.every((r) => r.employeeId === "e04")).toBe(true);
    expect(own.length).toBe(state.requests.filter((r) => r.employeeId === "e04").length);
  });
  it("manager sees own + direct reports only; HR and Admin see all, newest first", () => {
    const mgr = "e02";
    const team = new Set(state.employees.filter((e) => e.managerId === mgr).map((e) => e.id));
    const seen = requestsVisibleTo(state, "manager", mgr);
    expect(seen.every((r) => r.employeeId === mgr || team.has(r.employeeId))).toBe(true);
    const all = requestsVisibleTo(state, "hr", "e29");
    expect(all.length).toBe(state.requests.length);
    expect(all[0]?.id).toBe(state.requests.at(-1)?.id);
    expect(requestsVisibleTo(state, "admin", "e30").length).toBe(state.requests.length);
  });
  it("filters by status and type", () => {
    const all = requestsVisibleTo(state, "hr", "e29");
    const f = filterRequests(all, "completed", "document");
    expect(f.every((r) => r.status === "completed" && r.type === "document")).toBe(true);
    expect(filterRequests(all, "all", "all")).toHaveLength(all.length);
  });
});
