// Extra B2: describe a process → tested workflow.
import { describe, expect, it } from "vitest";
import { PROCESS_EXAMPLES } from "@/data/agentos/processes";
import { createSeedState } from "@/lib/engine/seed";
import { NOW, asAdmin, asHR } from "@/lib/engine/__tests__/helpers";
import { activeVersion, publishProcess, retireProcess, rollbackPolicy } from "@/lib/policy";
import { describeSpec, parseProcess } from "../parse";
import { evaluate, impactOf, processMermaid, replay, resolveOwner, runProcessGolden } from "../run";
import { tidyProcessText } from "../tidy";

const base = () => createSeedState(NOW);

describe("describe a process", () => {
  it("parses the three examples deterministically, with nothing left unread", () => {
    const [wfh, training, ot] = PROCESS_EXAMPLES.map(parseProcess);
    expect(wfh!.spec).toMatchObject({ id: "PR-wfh-band-B1", trigger: "wfh", audience: { kind: "band", value: "B1" }, steps: [{ owner: "mentor", slaHours: 24 }], limit: { max: 2, per: "week" } });
    expect(wfh!.notUnderstood).toEqual([]);
    expect(wfh!.assumed).toEqual(["Time for each approval: not said, so 24 h."]);
    expect(training!.spec).toMatchObject({ trigger: "training", audience: { kind: "jobFamily", value: "engineering" }, limit: { max: 20000, per: "request" }, autoApproveUpTo: 5000, steps: [{ owner: "manager", slaHours: 48 }, { owner: "finance", slaHours: 48 }] });
    expect(training!.notUnderstood).toEqual([]);
    expect(ot!.spec).toMatchObject({ trigger: "overtime", audience: { kind: "jobFamily", value: "support" }, limit: { max: 4, per: "month" }, noticeDays: 2, steps: [{ owner: "manager" }] });
    // Same input, same output
    expect(parseProcess(PROCESS_EXAMPLES[0]!)).toEqual(wfh);
  });

  it("says what it could not read or had to assume, and refuses without a request type", () => {
    const r = parseProcess("Everyone needs approval for leave, and the moon must be full.");
    expect(r.notUnderstood).toEqual(["and the moon must be full"]);
    expect(r.assumed).toContain("Who approves: not said, so the manager.");
    const none = parseProcess("Interns need mentor approval.");
    expect(none.spec).toBeNull();
    expect(none.missing[0]).toMatch(/^What the request is for/);
  });

  it("runs: owners resolve to real people (mentor falls back visibly); limits go to HR, never auto-reject", () => {
    const s = base();
    const spec = parseProcess(PROCESS_EXAMPLES[0]!).spec!;
    expect(resolveOwner(s, "e08", "mentor")).toEqual({ id: "e10", name: "Pooja Desai" });
    expect(resolveOwner(s, "e19", "mentor")).toMatchObject({ id: "e17", note: expect.stringMatching(/no mentor/) });
    expect(evaluate(s, spec, { employeeId: "e08", amount: 2 })).toMatchObject({ outcome: "needs_approval", route: [{ person: { id: "e10" } }] });
    expect(evaluate(s, spec, { employeeId: "e08", amount: 1, used: 2 }).outcome).toBe("exception_to_hr");
    expect(evaluate(s, spec, { employeeId: "e14", amount: 1 }).outcome).toBe("not_covered");
    const g = runProcessGolden(s, spec);
    expect(g.map((x) => x.id)).toEqual(["P1", "P2", "P3", "P4", "P8"]);
    expect(g.every((x) => x.ok)).toBe(true);
    const t = parseProcess(PROCESS_EXAMPLES[1]!).spec!;
    expect(runProcessGolden(s, t).map((x) => `${x.id}:${x.ok}`)).toEqual(["P1:true", "P2:true", "P3:true", "P6:true", "P7:true", "P8:true"]);
  });

  it("replay + impact use only the data there is", () => {
    const s = base();
    const spec = parseProcess(PROCESS_EXAMPLES[0]!).spec!;
    const r = replay(s, spec);
    expect(r.source).toMatch(/^SIMULATED/);
    expect(r.rows).toHaveLength(10);
    // WFH-02 (3 days, approved before) and WFH-07 (3 days) are now over the limit → HR; e14/e04 are not covered
    expect(r.rows.filter((x) => x.changed).map((x) => x.id)).toEqual(["WFH-02", "WFH-07"]);
    expect(r.rows.find((x) => x.id === "WFH-09")!.now).toBe("not_covered");
    const im = impactOf(s, spec);
    expect(im).toMatchObject({ people: 5, replayed: 10, changed: 2 });
    expect(im.fallbacks).toEqual(["Manish Yadav has no mentor (SIMULATED list), so their manager: Farhan Ali."]);
    expect(replay(s, parseProcess(PROCESS_EXAMPLES[1]!).spec!).rows).toEqual([]);
    expect(describeSpec(spec)).toBe("Mentor approves (24 h) · max 2 days per week");
    expect(processMermaid(spec)).toContain('S0["Mentor approves (24 h)"]');
  });

  it("publishes as a policy version (Admin, golden-gated); retire and rollback restore it", async () => {
    const s0 = base();
    const spec = parseProcess(PROCESS_EXAMPLES[0]!).spec!;
    expect(() => publishProcess(s0, spec, "WFH for interns", asHR())).toThrow(/Only Admin/);
    const s1 = publishProcess(s0, spec, "WFH for interns", asAdmin());
    const v = activeVersion(s1);
    expect(v.processes?.map((p) => p.id)).toEqual(["PR-wfh-band-B1"]);
    expect(v.golden!.total).toBeGreaterThan(activeVersion(s0).golden?.total ?? 0);
    expect(s1.audit.at(-1)!.detail).toMatch(/process:PR-wfh-band-B1 none → in force/);
    expect(() => publishProcess(s1, spec, "again", asAdmin())).toThrow(/already in force/);
    // A broken edit is blocked by its golden cases
    const broken = { ...spec, steps: [] };
    expect(() => publishProcess(s1, broken, "x", asAdmin())).toThrow(/approval step/);
    const s2 = retireProcess(s1, spec.id, asAdmin());
    expect(s2.policyBook.processes).toEqual([]);
    const s3 = rollbackPolicy(s2, v.id, asAdmin());
    expect(s3.policyBook.processes!.map((p) => p.id)).toEqual(["PR-wfh-band-B1"]);
    // Optional LLM: off by default → text unchanged
    expect(await tidyProcessText("Interns need mentor approval for WFH", { LLM_PROVIDER: "none" })).toEqual({ text: "Interns need mentor approval for WFH", provider: "none", changed: false });
  });
});
