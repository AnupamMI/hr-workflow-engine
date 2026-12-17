// Stateless API: valid request, invalid input → 400, reject without a comment → 400, bad API key → 401.
import { describe, expect, it } from "vitest";
import { createRequest, decideRequest, DEMO_WEBHOOK_KEY, health, inboundWebhook } from "../api/handlers";

const NOW = "2026-12-17T10:00:00.000Z";
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

// 7-day annual leave a month out: too long for auto-approval, so it waits for Kavya's manager (Priya, e02).
const longLeave = { type: "leave", employeeId: "e04", leaveType: "annual", startDate: "2027-01-18", endDate: "2027-01-26", reason: "Family trip", now: NOW };

describe("stateless API", () => {
  it("creates a request, then the manager approves it using the returned state", async () => {
    const res = await createRequest(post(longLeave));
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created.request.statusName).toBe("Pending Approval");
    expect(created.request.nextTask.ownerId).toBe("e02");

    const dec = await decideRequest(post({ requestId: created.request.id, decision: "approve", state: created.state, now: NOW }));
    expect(dec.status).toBe(200);
    const decided = await dec.json();
    expect(decided.request.statusName).toBe("Approved");
    expect(decided.request.nextTask.ownerId).toBe("e27"); // HR records it next
    expect((await health().json()).ok).toBe(true);
  });

  it("rejects invalid input with 400 and says what is wrong", async () => {
    const res = await createRequest(post({ ...longLeave, leaveType: "holiday", endDate: "26-01-2027" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.details.map((d: { path: string }) => d.path)).toEqual(expect.arrayContaining(["leaveType", "endDate"]));
    expect((await createRequest(post({ ...longLeave, employeeId: "e999" }))).status).toBe(400);
    expect((await createRequest(new Request("http://localhost/api", { method: "POST", body: "not json" }))).status).toBe(400);
  });

  it("refuses to reject without a comment (400)", async () => {
    const created = await (await createRequest(post(longLeave))).json();
    const res = await decideRequest(post({ requestId: created.request.id, decision: "reject", comment: "  ", state: created.state, now: NOW }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain("comment");
    // Stateless: a decision without the state from an earlier call is refused too.
    expect((await decideRequest(post({ requestId: created.request.id, decision: "approve", now: NOW }))).status).toBe(400);
  });

  it("webhook needs the right x-api-key (401 otherwise)", async () => {
    const event = { event: "document.requested", data: { employeeId: "e04", documentType: "salary_certificate" }, now: NOW };
    expect((await inboundWebhook(post(event))).status).toBe(401);
    expect((await inboundWebhook(post(event, { "x-api-key": "wrong" }))).status).toBe(401);
    const ok = await inboundWebhook(post(event, { "x-api-key": DEMO_WEBHOOK_KEY }));
    expect(ok.status).toBe(202);
    expect((await ok.json()).request.type).toBe("document");
  });
});
