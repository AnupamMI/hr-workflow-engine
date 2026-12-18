import { describe, expect, it } from "vitest";
import { SAMPLE_JOINERS } from "@/data/agentos/joiners";
import { raise } from "@/lib/agents/external";
import { completeTask } from "@/lib/engine/engine";
import { base } from "@/lib/engine/__tests__/helpers";
import type { AppState } from "@/lib/engine/types";
import { cycleName, learningModules, moduleTask, modulesFor, onboardingTrackers, reviewDrafts } from "../views";

const T = "2026-12-17T11:00:00.000Z";
const TODAY = "2026-12-17";
let n = 0;
const ev = (type: string, payload: Record<string, unknown>, incidentId: string, actorId?: string) => ({
  type,
  payload,
  incidentId,
  idempotencyKey: `${type}:${n++}`,
  ...(actorId ? { actor: { type: "human" as const, id: actorId, name: actorId } } : {}),
});

describe("HR → Onboarding tracker", () => {
  it("Start onboarding builds a tracker: checklist with owners and due dates, readiness, documents, blockers", () => {
    const zoya = SAMPLE_JOINERS[0]!;
    let s: AppState = raise(base(), ev("employee.hired", { ...zoya, startDate: "2026-12-21" }, "INC-HIRE-ZOYA"), T);
    let [t] = onboardingTrackers(s, TODAY);
    expect(t).toMatchObject({ name: "Zoya Khan", startDate: "2026-12-21", readiness: 0 });
    expect(t!.items.length).toBeGreaterThanOrEqual(6);
    expect(t!.items.every((i) => i.owner && i.due && i.task)).toBe(true);
    expect(t!.documents.status).toBe("not_received");
    expect(t!.blockers.some((b) => b.includes("Overdue"))).toBe(true); // welcome pack was due 5 days before the start
    expect(t!.blockers.some((b) => b.startsWith("Documents not received"))).toBe(true);

    for (const it of t!.items) s = completeTask(s, it.task!.id, { now: T, actor: { type: "hr", id: "e27", name: "HR" } });
    s = raise(s, ev("onboarding.documents", { joinerName: "Zoya Khan" }, "INC-HIRE-ZOYA"), T);
    [t] = onboardingTrackers(s, TODAY);
    expect(t!.documents.status).toBe("to_check");
    s = raise(s, ev("pipeline.signoff", { artifactId: t!.documents.artifactId, decision: "approve", role: "hr" }, "INC-HIRE-ZOYA", "e27"), T);
    [t] = onboardingTrackers(s, TODAY);
    expect(t).toMatchObject({ readiness: 100, documents: { status: "approved" }, blockers: [] });
  });
});

describe("Learning", () => {
  it("HR assigns a module; the employee sees it, answers the quiz, and progress is recorded", () => {
    let s = raise(base(), ev("learning.source", { title: "Sale rules", text: "", assignees: ["e04", "e05"] }, "INC-LRN"), T);
    const [m] = learningModules(s);
    expect(m).toMatchObject({ title: "Sale rules", assignees: ["e04", "e05"] });
    expect(m!.mcqs.length).toBe(5);
    expect(modulesFor(s, "e04").map((x) => x.id)).toEqual([m!.id]);
    expect(modulesFor(s, "e03")).toEqual([]);
    expect(moduleTask(s, "e04", "Sale rules")).toBeDefined();
    s = raise(s, ev("learning.answer", { moduleId: m!.id, employeeId: "e04", answers: m!.mcqs.map((q) => q.answer) }, "INC-LRN", "e04"), T);
    expect(learningModules(s)[0]!.progress.e04).toEqual({ correct: 5, total: 5, passed: true });
  });
});

describe("Manager → Performance", () => {
  it("the cycle drafts reviews for the team, tells the manager where to go, and only that manager can sign off", () => {
    const cycle = cycleName(TODAY);
    expect(cycle).toBe("2026-Q4");
    let s = raise(base(), ev("review.cycle", { employeeId: "e04", cycle }, "INC-REV"), T);
    const [d] = reviewDrafts(s, "e02");
    expect(d).toMatchObject({ employeeId: "e04", managerId: "e02", cycle, status: "draft" });
    expect(d!.sentences.every((x) => x.evidence.length > 0)).toBe(true);
    const note = s.notifications.find((x) => x.title === "Review draft ready: Kavya Iyer")!;
    expect(note).toMatchObject({ to: "e02", link: "/app/manager/performance" });
    expect(note.body).not.toMatch(/Office/);

    // HR and another manager are refused; the employee's manager signs off.
    s = raise(s, ev("pipeline.signoff", { artifactId: d!.id, decision: "approve", role: "hr" }, "INC-REV", "e27"), T);
    s = raise(s, ev("pipeline.signoff", { artifactId: d!.id, decision: "approve", role: "manager" }, "INC-REV", "e06"), T);
    expect(reviewDrafts(s)[0]!.status).toBe("draft");
    s = raise(s, ev("pipeline.signoff", { artifactId: d!.id, decision: "approve", role: "manager" }, "INC-REV", "e02"), T);
    expect(reviewDrafts(s)[0]).toMatchObject({ status: "approved", signOffs: [{ label: "Approved", by: "e02" }] });

    // Thin evidence (Vikram: 1 item) cannot be approved, only sent back for more.
    s = raise(s, ev("review.cycle", { employeeId: "e05", cycle }, "INC-REV"), T);
    const thin = reviewDrafts(s, "e02").find((x) => x.employeeId === "e05")!;
    expect(thin.insufficient).toBe(true);
    s = raise(s, ev("pipeline.signoff", { artifactId: thin.id, decision: "approve", role: "manager" }, "INC-REV", "e02"), T);
    expect(reviewDrafts(s).find((x) => x.employeeId === "e05")!.status).toBe("draft");
    s = raise(s, ev("pipeline.signoff", { artifactId: thin.id, decision: "request_changes", role: "manager" }, "INC-REV", "e02"), T);
    expect(reviewDrafts(s).find((x) => x.employeeId === "e05")!.status).toBe("needs_info");
  });
});
