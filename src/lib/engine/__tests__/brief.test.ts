// The official brief, item by item: statuses, leave steps with owner + due date, manager approvals with a
// mandatory reject comment, notifications (status change, task assigned, repeating overdue reminders),
// the per-request activity log, and the one-click approval / rejection demo.
import { describe, expect, it } from "vitest";
import { addMs } from "../dates";
import { DEMO_COMMENTS, runDemoScenario } from "../demo";
import { decideException, recordLeave, submitLeave } from "../engine";
import { STATUS_NAMES, markNotificationsRead, notificationsFor } from "../lifecycle";
import { advanceClock, queueFor } from "../routing";
import { nextTask, requestSteps } from "../steps";
import type { AppState, EngineContext } from "../types";
import { NOW, asAdmin, asEmployee, asHR, base, req } from "./helpers";

const H = 3_600_000;
const PRIYA: EngineContext["actor"] = { type: "manager", id: "e02", name: "Priya Sharma" };
const asPriya = (now = addMs(NOW, H)): EngineContext => ({ now, actor: PRIYA });

/** Kavya (e04) asks for 5 days → more than the 3-day auto-approve limit → her manager Priya decides. */
function needsApproval(s: AppState = base()) {
  return submitLeave(s, { employeeId: "e04", leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-08", reason: "Family trip" }, asEmployee(s, "e04"));
}

const statusPath = (s: AppState, id: string) => req(s, id).timeline.filter((t) => t.status).map((t) => STATUS_NAMES[t.status!]);

describe("1. statuses: Submitted → Pending Approval → Approved / Rejected → Completed", () => {
  it("approval path goes through every status in order", () => {
    const { state, requestId } = needsApproval();
    let s = decideException(state, { requestId, decision: "approve", comment: "" }, asPriya());
    s = recordLeave(s, { requestId }, asHR(addMs(NOW, 2 * H)));
    expect(statusPath(s, requestId)).toEqual(["Submitted", "Pending Approval", "Approved", "Completed"]);
  });

  it("rejection path ends at Rejected", () => {
    const { state, requestId } = needsApproval();
    const s = decideException(state, { requestId, decision: "reject", comment: "Release week" }, asPriya());
    expect(statusPath(s, requestId)).toEqual(["Submitted", "Pending Approval", "Rejected"]);
  });

  it("rules can approve directly (Pending Approval is skipped) or reject directly", () => {
    const ok = submitLeave(base(), { employeeId: "e04", leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-04" }, asEmployee(base(), "e04"));
    expect(statusPath(ok.state, ok.requestId)).toEqual(["Submitted", "Approved"]);
    const no = submitLeave(base(), { employeeId: "e05", leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-05" }, asEmployee(base(), "e05"));
    expect(statusPath(no.state, no.requestId)).toEqual(["Submitted", "Rejected"]);
  });

  it("refuses a move the lifecycle does not allow", () => {
    const { state, requestId } = needsApproval();
    const s = decideException(state, { requestId, decision: "reject", comment: "No" }, asPriya());
    expect(() => recordLeave(s, { requestId }, asHR())).toThrow(/not waiting to be recorded/);
    expect(() => decideException(s, { requestId, decision: "approve", comment: "" }, asHR())).toThrow(/not waiting for approval/);
  });
});

describe("2–3. leave steps, each with an owner and a due date", () => {
  it("Pending Approval: manager owns step 3, due within the SLA; HR's step 4 is upcoming", () => {
    const { state, requestId } = needsApproval();
    const r = req(state, requestId);
    const steps = requestSteps(state, r, NOW);
    expect(steps.map((x) => [x.key, x.owner, x.state])).toEqual([
      ["submitted", "Kavya Iyer", "done"],
      ["rules", "System", "done"],
      ["approval", "Priya Sharma", "current"],
      ["record", "Deepak Sinha", "upcoming"],
    ]);
    expect(steps[2]).toMatchObject({ name: "Manager approval", ownerRole: "manager", dueAt: addMs(r.timeline[1].at, 24 * H) });
    expect(nextTask(state, r, NOW)).toMatchObject({ owner: "Priya Sharma", ownerRole: "manager", step: "Manager approval", dueAt: r.slaDueAt, overdue: false });
  });

  it("Approved: HR owns 'records it (update balance + notify)', with its own due date", () => {
    const { state, requestId } = needsApproval();
    const s = decideException(state, { requestId, decision: "approve", comment: "OK" }, asPriya());
    const r = req(s, requestId);
    const steps = requestSteps(s, r, NOW);
    expect(steps[2]).toMatchObject({ state: "done", owner: "Priya Sharma", note: 'Approved: "OK"' });
    expect(steps[3]).toMatchObject({ key: "record", state: "current", owner: "Deepak Sinha", dueAt: addMs(NOW, 25 * H) });
    expect(nextTask(s, r)).toMatchObject({ owner: "Deepak Sinha", ownerRole: "HR partner" });
    expect(queueFor(s, "e27").map((x) => x.id)).toContain(requestId);
  });

  it("auto-approved leave skips the manager step, but HR still records it", () => {
    const { state, requestId } = submitLeave(base(), { employeeId: "e04", leaveType: "annual", startDate: "2027-01-04", endDate: "2027-01-04" }, asEmployee(base(), "e04"));
    const steps = requestSteps(state, req(state, requestId));
    expect(steps[2]).toMatchObject({ state: "skipped", note: "Not needed: the rules approved it." });
    expect(steps[3].state).toBe("current");
  });

  it("Completed: every step is done; no next task", () => {
    const { state, requestId } = needsApproval();
    let s = decideException(state, { requestId, decision: "approve", comment: "" }, asPriya());
    s = recordLeave(s, { requestId }, asHR(addMs(NOW, 3 * H)));
    expect(requestSteps(s, req(s, requestId)).every((x) => x.state === "done")).toBe(true);
    expect(nextTask(s, req(s, requestId))).toBeUndefined();
  });

  it("an overdue step is flagged", () => {
    const { state, requestId } = needsApproval();
    expect(nextTask(state, req(state, requestId), addMs(NOW, 30 * H))!.overdue).toBe(true);
  });
});

describe("4. manager approvals", () => {
  it("the request appears in the manager's 'My approvals' queue", () => {
    const { state, requestId } = needsApproval();
    expect(queueFor(state, "e02").map((r) => r.id)).toEqual([requestId]);
  });

  it("rejecting needs a comment; approving doesn't", () => {
    const { state, requestId } = needsApproval();
    expect(() => decideException(state, { requestId, decision: "reject", comment: "  " }, asPriya())).toThrow(/comment/);
    expect(req(decideException(state, { requestId, decision: "approve", comment: "" }, asPriya()), requestId).status).toBe("approved");
  });

  it("only the owner (or HR) can decide", () => {
    const { state, requestId } = needsApproval();
    const otherManager: EngineContext = { now: NOW, actor: { type: "manager", id: "e06", name: "Neha Gupta" } };
    expect(() => decideException(state, { requestId, decision: "approve", comment: "" }, otherManager)).toThrow(/Only Priya Sharma/);
    const byHR = decideException(state, { requestId, decision: "approve", comment: "" }, asHR());
    expect(byHR.audit.find((a) => a.requestId === requestId && a.toStatus === "approved")!.detail).toMatch(/on behalf of Priya Sharma/);
  });
});

describe("5. notifications", () => {
  it("the owner is told about a new task, the employee about every status change", () => {
    const { state, requestId } = needsApproval();
    expect(notificationsFor(state, "e02")).toMatchObject([{ kind: "task", requestId, read: false }]);
    const s = decideException(state, { requestId, decision: "approve", comment: "" }, asPriya());
    const kavya = notificationsFor(s, "e04").map((n) => n.title);
    expect(kavya).toContain(`${requestId}: Pending Approval → Approved`);
    expect(notificationsFor(s, "e27").some((n) => n.kind === "task" && n.requestId === requestId)).toBe(true);
  });

  it("the actor is not notified about their own action (only what the system did next)", () => {
    const { state, requestId } = needsApproval();
    expect(notificationsFor(state, "e04").map((n) => n.title)).toEqual([`${requestId}: Submitted → Pending Approval`]);
  });

  it("overdue reminders repeat on every clock move until the step is done, then stop", () => {
    const { state, requestId } = needsApproval();
    let s = advanceClock(state, 25, asAdmin()).state;
    s = advanceClock(s, 6, asAdmin(addMs(NOW, 25 * H))).state;
    const reminders = () => notificationsFor(s, "e02").filter((n) => n.kind === "overdue");
    expect(reminders()).toHaveLength(2);
    expect(notificationsFor(s, "admin").filter((n) => n.kind === "overdue")).toHaveLength(2);
    s = decideException(s, { requestId, decision: "reject", comment: "Sorry" }, asPriya(addMs(NOW, 32 * H)));
    s = advanceClock(s, 12, asAdmin(addMs(NOW, 32 * H))).state;
    expect(reminders()).toHaveLength(2);
  });

  it("mark as read", () => {
    const { state } = needsApproval();
    const s = markNotificationsRead(state, "e02");
    expect(notificationsFor(s, "e02").every((n) => n.read)).toBe(true);
  });
});

describe("6. activity log", () => {
  it("records who, action, from → to status, time and comment for every change", () => {
    const { state, requestId } = needsApproval();
    let s = decideException(state, { requestId, decision: "approve", comment: "Cover arranged" }, asPriya());
    s = recordLeave(s, { requestId }, asHR(addMs(NOW, 2 * H)));
    const log = s.audit.filter((a) => a.requestId === requestId && a.toStatus);
    expect(log.map((a) => [a.actor.name, a.fromStatus, a.toStatus])).toEqual([
      ["Kavya Iyer", null, "submitted"],
      ["Workflow engine", "submitted", "pending_approval"],
      ["Priya Sharma", "pending_approval", "approved"],
      ["Deepak Sinha", "approved", "completed"],
    ]);
    expect(log[2]).toMatchObject({ action: "Manager approved", comment: "Cover arranged", at: addMs(NOW, H) });
  });
});

describe("7. one-click demo paths", () => {
  it("Try: approval → the manager approves; HR's record task is next", () => {
    const { state, requestId } = runDemoScenario(base(), "e04", "approve", asEmployee(base(), "e04"));
    const r = req(state, requestId);
    expect(r).toMatchObject({ status: "approved", stage: "record", hrDecision: { decision: "approve", by: "Priya Sharma", comment: DEMO_COMMENTS.approve } });
    expect(nextTask(state, r)!.owner).toBe("Deepak Sinha");
  });

  it("Try: rejection → the manager rejects with a comment", () => {
    const { state, requestId } = runDemoScenario(base(), "e04", "reject", asEmployee(base(), "e04"));
    expect(req(state, requestId)).toMatchObject({ status: "rejected", hrDecision: { by: "Priya Sharma", comment: DEMO_COMMENTS.reject } });
    expect(statusPath(state, requestId)).toEqual(["Submitted", "Pending Approval", "Rejected"]);
  });

  it("can be run again and again (finds new free dates each time)", () => {
    let s = base();
    for (let i = 0; i < 3; i++) s = runDemoScenario(s, "e04", "approve", asEmployee(s, "e04")).state;
    expect(s.requests.filter((r) => r.status === "approved")).toHaveLength(3);
  });

  it("explains when it can't run", () => {
    expect(() => runDemoScenario(base(), "e01", "approve", asEmployee(base(), "e01"))).toThrow(/no manager/);
  });
});

describe("9–10. README and How it works share the diagram", () => {
  it("README contains the exact Mermaid diagram and every status", async () => {
    const { readFileSync } = await import("node:fs");
    const { WORKFLOW_MERMAID, STATE_TABLE } = await import("@/data/howItWorks");
    const readme = readFileSync("README.md", "utf8").replace(/\r\n/g, "\n");
    expect(readme).toContain("```mermaid\n" + WORKFLOW_MERMAID + "\n```");
    for (const row of STATE_TABLE) expect(readme).toContain(`| **${row.status}** |`);
    expect(readme).toContain("## Request lifecycle (example: leave)\n\n```mermaid\n" + WORKFLOW_MERMAID + "\n```");
  });

  it("README and /how-it-works show the same AgentOS diagrams", async () => {
    const { readFileSync } = await import("node:fs");
    const D = await import("@/data/agentosDocs");
    const readme = readFileSync("README.md", "utf8").replace(/\r\n/g, "\n");
    const page = readFileSync("src/app/(site)/(docs)/how-it-works/page.tsx", "utf8") + readFileSync("src/components/AgentOSDocs.tsx", "utf8");
    const diagrams = { OVERVIEW_MERMAID: "## Architecture", INCIDENT_MERMAID: "## Incident flow", HIRING_MERMAID: "### Hiring pipeline", ARCH_MERMAID: "### Architecture: three layers", ER_CORE_MERMAID: "### Data model", ER_AGENTS_MERMAID: "### Data model", ER_WORKFORCE_MERMAID: "### Data model" } as const;
    for (const [name, heading] of Object.entries(diagrams)) {
      const src = D[name as keyof typeof diagrams];
      const fence = "```mermaid\n" + src + "\n```";
      expect(readme, name).toContain(fence);
      expect(readme.indexOf(heading), name).toBeLessThan(readme.indexOf(fence));
      expect(page, name).toContain(`source={${name}}`);
    }
    // Architecture and incident flow come before Setup at the top of the README.
    expect(readme.indexOf("## Incident flow")).toBeLessThan(readme.indexOf("## Setup"));
  });

  it("the architecture diagram's agent groups match the roster exactly", async () => {
    const { AGENT_GROUPS, OVERVIEW_MERMAID } = await import("@/data/agentosDocs");
    const { ROSTER } = await import("@/lib/agents/roster");
    const grouped = AGENT_GROUPS.flatMap((g) => g.agents);
    expect(new Set(grouped).size).toBe(grouped.length);
    expect([...grouped].sort()).toEqual(ROSTER.map((a) => a.name).sort());
    expect(grouped).toHaveLength(18);
    expect(AGENT_GROUPS.map((g) => g.name)).toEqual(["Core", "People", "Talent", "System"]);
    for (const n of grouped) expect(OVERVIEW_MERMAID).toContain(n);
  });
});

describe("README and /how-it-works share the portal tables", () => {
  it("the route map and visibility table in the README match src/data/portalDocs.ts", async () => {
    const { readFileSync } = await import("node:fs");
    const { ROUTE_MAP, VISIBILITY } = await import("@/data/portalDocs");
    const readme = readFileSync("README.md", "utf8");
    for (const r of ROUTE_MAP) expect(readme).toContain(`| ${r.portal} | ${r.route} | ${r.what} |`);
    for (const v of VISIBILITY) expect(readme).toContain(`| ${v.what} | ${v.cells.join(" | ")} |`);
    expect(readFileSync("src/app/(site)/(docs)/how-it-works/page.tsx", "utf8")).toContain("<PortalDocs />");
  });
  it("every portal route in the map exists", async () => {
    const { existsSync } = await import("node:fs");
    const { ROUTE_MAP } = await import("@/data/portalDocs");
    for (const r of ROUTE_MAP.filter((x) => x.portal !== "Public")) {
      const base = /`(\/app\/[a-z]+)/.exec(r.route)![1]!;
      for (const [, path] of r.route.matchAll(/`([^`]+)`/g)) {
        const full = path!.startsWith("/app/") ? path! : base + path!;
        expect(existsSync(`src/app${full}/page.tsx`), full).toBe(true);
      }
    }
  });
});
