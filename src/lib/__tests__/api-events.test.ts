// Phase 8: POST /api/events (x-api-key) and the Idempotency-Key header.
import { beforeEach, describe, expect, it } from "vitest";
import { createRequest, DEMO_WEBHOOK_KEY, postEvent } from "../api/handlers";
import { IDEMPOTENCY_TTL_MS, resetIdempotency, withIdempotency } from "../api/idempotency";

const NOW = "2026-12-17T10:00:00.000Z";
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const key = { "x-api-key": DEMO_WEBHOOK_KEY };
const leave = { type: "leave", employeeId: "e04", leaveType: "annual", startDate: "2027-01-18", endDate: "2027-01-26", reason: "Family trip", now: NOW };

beforeEach(() => resetIdempotency());

describe("POST /api/events", () => {
  it("needs the key; accepts leave, document and expense events", async () => {
    expect((await postEvent(post({ event: "leave.requested", data: {} }))).status).toBe(401);
    const l = await postEvent(post({ event: "leave.requested", data: { employeeId: "e04", leaveType: "casual", startDate: "2027-01-04", endDate: "2027-01-04" }, now: NOW }, key));
    expect(l.status).toBe(202);
    expect((await l.json()).request.statusName).toBe("Approved");
    const x = await postEvent(post({ event: "expense.submitted", data: { employeeId: "e04", amount: 900, category: "meals", spentOn: "2026-12-15", receipt: "bill.jpg" }, now: NOW }, key));
    expect(x.status).toBe(202);
    expect((await x.json()).expense).toMatchObject({ status: "approved" });
    const big = await (await postEvent(post({ event: "expense.submitted", data: { employeeId: "e04", amount: 4_500, category: "travel", spentOn: "2026-12-15", receipt: "flight.pdf" }, now: NOW }, key))).json();
    expect(big.expense.status).toBe("pending_manager");
  });

  it("names what is wrong (400)", async () => {
    const bad = await postEvent(post({ event: "expense.submitted", data: { employeeId: "e04", amount: -5, category: "toys", spentOn: "x", receipt: "" } }, key));
    expect(bad.status).toBe(400);
    expect((await bad.json()).details.map((d: { path: string }) => d.path)).toEqual(expect.arrayContaining(["amount", "category", "spentOn", "receipt"]));
    expect((await postEvent(post({ event: "payroll.run", data: {} }, key))).status).toBe(400);
  });
});

describe("Idempotency-Key", () => {
  it("a retry with the same key and body returns the first response, not a second request", async () => {
    const h = { "idempotency-key": "6f1c2a9e-retry-0001" };
    const a = await createRequest(post(leave, h));
    const b = await createRequest(post(leave, h));
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(b.headers.get("idempotent-replayed")).toBe("true");
    expect(a.headers.get("idempotent-replayed")).toBeNull();
    const [ja, jb] = [await a.json(), await b.json()];
    expect(jb.request.id).toBe(ja.request.id);
    expect(jb.state.requests.length).toBe(ja.state.requests.length);
  });

  it("same key, different body → 422; bad key → 400; no key → runs every time", async () => {
    const h = { "idempotency-key": "order-2026-12-17-a" };
    await createRequest(post(leave, h));
    expect((await createRequest(post({ ...leave, reason: "Other" }, h))).status).toBe(422);
    expect((await createRequest(post(leave, { "idempotency-key": "short" }))).status).toBe(400);
    const r1 = await createRequest(post(leave));
    const r2 = await createRequest(post(leave));
    expect(r2.headers.get("idempotent-replayed")).toBeNull();
    expect(r1.status).toBe(201);
  });

  it("a validation error is replayed too; keys are scoped per endpoint; entries expire", async () => {
    const h = { "idempotency-key": "bad-input-000001" };
    const bad = { ...leave, leaveType: "holiday" };
    expect((await createRequest(post(bad, h))).status).toBe(400);
    expect((await createRequest(post(bad, h))).headers.get("idempotent-replayed")).toBe("true");
    // Same key on another endpoint is a different key
    expect((await postEvent(post({ event: "leave.requested", data: { employeeId: "e04", leaveType: "casual", startDate: "2027-01-04", endDate: "2027-01-04" }, now: NOW }, { ...key, ...h }))).status).toBe(202);
    // Expiry
    let runs = 0;
    const run = () => {
      runs++;
      return Promise.resolve(Response.json({ ok: true }, { status: 201 }));
    };
    const r = () => new Request("http://x", { method: "POST", headers: { "idempotency-key": "expiry-test-0001" } });
    await withIdempotency("t", r(), "{}", run, 0);
    await withIdempotency("t", r(), "{}", run, IDEMPOTENCY_TTL_MS - 1);
    expect(runs).toBe(1);
    await withIdempotency("t", r(), "{}", run, IDEMPOTENCY_TTL_MS + 1);
    expect(runs).toBe(2);
  });

  it("a concurrent retry while the first is running gets 409; server errors are not cached", async () => {
    let release!: () => void;
    const slow = () => new Promise<Response>((res) => (release = () => res(Response.json({ ok: 1 }, { status: 201 }))));
    const r = () => new Request("http://x", { method: "POST", headers: { "idempotency-key": "concurrent-0001" } });
    const first = withIdempotency("c", r(), "{}", slow, 1);
    await new Promise((x) => setTimeout(x, 5));
    expect((await withIdempotency("c", r(), "{}", slow, 2)).status).toBe(409);
    release();
    expect((await first).status).toBe(201);
    let n = 0;
    const fail = () => (n++, Promise.resolve(Response.json({ error: "x" }, { status: 500 })));
    const r5 = () => new Request("http://x", { method: "POST", headers: { "idempotency-key": "server-error-01" } });
    await withIdempotency("e", r5(), "{}", fail, 1);
    await withIdempotency("e", r5(), "{}", fail, 2);
    expect(n).toBe(2);
  });
});
