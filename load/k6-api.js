// k6 load test for the demo API: ramp to 100 requests/second, hold for 2 minutes.
//   npm run build && npm run start            (production server on :3000)
//   k6 run load/k6-api.js                     (or BASE=http://host:port k6 run load/k6-api.js)
// Mix per iteration (one HTTP call each): 60% POST /api/requests (leave), 20% POST /api/events (document),
// 10% POST /api/events (expense), 10% GET /api/health. Every POST carries a fresh Idempotency-Key.
// Calls send no `state`, so the server builds the synthetic demo data for each call (the heaviest path).
import http from "k6/http";
import { check } from "k6";

const BASE = __ENV.BASE || "http://localhost:3000";
const KEY = __ENV.API_KEY || "demo-webhook-key";

export const options = {
  scenarios: {
    api: {
      executor: "ramping-arrival-rate",
      startRate: 5,
      timeUnit: "1s",
      preAllocatedVUs: 50,
      maxVUs: 300,
      stages: [
        { target: 100, duration: "30s" }, // ramp
        { target: 100, duration: "2m" }, // hold at 100 req/s
      ],
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<1000"],
  },
  summaryTrendStats: ["avg", "med", "p(95)", "p(99)", "max"],
};

const employees = ["e04", "e05", "e06", "e07", "e08", "e11", "e12", "e14"];
const randomString = (n) => Array.from({ length: n }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const json = (body, extra = {}) => ({ headers: { "content-type": "application/json", "idempotency-key": `k6-${randomString(20)}`, ...extra } });

export default function () {
  const r = Math.random();
  let res;
  if (r < 0.6) {
    res = http.post(`${BASE}/api/requests`, JSON.stringify({ type: "leave", employeeId: pick(employees), leaveType: "casual", startDate: "2027-02-01", endDate: "2027-02-02", reason: "k6" }), json());
    check(res, { "request 201": (x) => x.status === 201 });
  } else if (r < 0.8) {
    res = http.post(`${BASE}/api/events`, JSON.stringify({ event: "document.requested", data: { employeeId: pick(employees), documentType: "salary_certificate" } }), json({}, { "x-api-key": KEY }));
    check(res, { "document event 202": (x) => x.status === 202 });
  } else if (r < 0.9) {
    res = http.post(`${BASE}/api/events`, JSON.stringify({ event: "expense.submitted", data: { employeeId: pick(employees), amount: 500 + Math.floor(Math.random() * 3000), category: "travel", spentOn: "2026-12-10", receipt: "cab.pdf" } }), json({}, { "x-api-key": KEY }));
    check(res, { "expense event 202": (x) => x.status === 202 });
  } else {
    res = http.get(`${BASE}/api/health`);
    check(res, { "health 200": (x) => x.status === 200 });
  }
}

export function handleSummary(data) {
  const d = data.metrics.http_req_duration.values;
  const out = {
    requests: data.metrics.http_reqs.values.count,
    rate: data.metrics.http_reqs.values.rate,
    p50: d.med,
    p95: d["p(95)"],
    p99: d["p(99)"],
    max: d.max,
    errorRate: data.metrics.http_req_failed.values.rate,
    dropped: data.metrics.dropped_iterations ? data.metrics.dropped_iterations.values.count : 0,
  };
  return { stdout: `\n${JSON.stringify(out, null, 2)}\n`, [__ENV.SUMMARY || "load/k6-summary.json"]: JSON.stringify(out, null, 2) };
}
