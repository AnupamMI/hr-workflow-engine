// Extra A2: compliance calendar (filings, certificates, acknowledgements), agent reminders, audit pack.
import { describe, expect, it } from "vitest";
import { raise } from "@/lib/agents/external";
import { NOW, asAdmin, asEmployee, asHR } from "@/lib/engine/__tests__/helpers";
import { createSeedState } from "@/lib/engine/seed";
import { loadState } from "@/lib/engine/migrate";
import { runScenario } from "@/lib/agents/scenarios";
import { addDays, dateOf } from "@/lib/engine/dates";
import { acknowledgePolicy, complianceCalendar, markComplianceDone, missingAcknowledgements } from "../calendar";
import { auditPackHtml, buildAuditPack } from "../auditPack";

const today = dateOf(NOW);
const s0 = () => createSeedState(NOW);

describe("compliance calendar", () => {
  it("has one overdue filing, an expired and an expiring certificate, and acknowledgements per company", () => {
    const items = complianceCalendar(s0(), NOW);
    const overdue = items.filter((i) => i.status === "overdue");
    expect(overdue.map((i) => i.title).sort()).toEqual(["ESI contribution · Stellaro", "Fire warden training · Meera Pillai"].sort());
    expect(items.find((i) => i.title.startsWith("Forklift"))).toMatchObject({ status: "due_soon", due: addDays(today, 5), owner: "e17" });
    const acks = items.filter((i) => i.kind === "acknowledgement");
    expect(acks).toHaveLength(3);
    expect(acks.find((a) => a.companyId === "snapdeal")!.detail).toMatch(/^\d+ of \d+$/);
    expect(missingAcknowledgements(s0()).sort()).toEqual(["e04", "e09", "e19"]);
  });

  it("HR marks items done (late is recorded); employees acknowledge for themselves only", () => {
    let s = s0();
    const esi = complianceCalendar(s, NOW).find((i) => i.status === "overdue" && i.kind === "filing")!;
    expect(() => markComplianceDone(s, esi.id, asEmployee(s, "e04"))).toThrow(/HR or Admin/);
    s = markComplianceDone(s, esi.id, asHR());
    expect(s.audit.at(-1)!.detail).toMatch(/ESI contribution · Stellaro \(due .+, late\)/);
    expect(complianceCalendar(s, NOW).find((i) => i.id === esi.id)!.status).toBe("done");
    expect(() => markComplianceDone(s, esi.id, asHR())).toThrow(/Already/);
    s = acknowledgePolicy(s, asEmployee(s, "e04"));
    expect(missingAcknowledgements(s)).not.toContain("e04");
    expect(() => acknowledgePolicy(s, asEmployee(s, "e04"))).toThrow(/Already/);
  });

  it("the Workflow agent sends reminders and turns overdue items into tasks, once", () => {
    const ev = { type: "compliance.check", incidentId: "INC-COMP", payload: {}, actor: { type: "external" as const, id: "t", name: "t" } };
    let s = raise(s0(), { ...ev, idempotencyKey: "c1" }, NOW);
    const tasks = s.tasks.filter((t) => t.title.startsWith("Overdue since"));
    expect(tasks.map((t) => t.assignee).sort()).toEqual(["e13", "e26"]);
    expect(s.notifications.some((n) => n.to === "e17" && /Forklift/.test(n.title))).toBe(true);
    // Acknowledgements are not yet due (14 days after the version), so no nudges
    expect(s.notifications.some((n) => /acknowledge/.test(n.title))).toBe(false);
    // The next day's check (its own incident) does not repeat tasks: actions are idempotent per item
    s = raise(s, { ...ev, incidentId: "INC-COMP-2", idempotencyKey: "c2" }, NOW);
    expect(s.tasks.filter((t) => t.title.startsWith("Overdue since"))).toHaveLength(2);
    expect(s.agentos.flags).toEqual([]);
  });
});

describe("audit pack", () => {
  it("lists decisions with who, role and policy version; checks the hash chain; carries no reasons", () => {
    let s = runScenario(s0(), 1, NOW);
    const p = buildAuditPack(s, addDays(today, -60), today, NOW);
    expect(p.integrity).toMatchObject({ ok: true, brokenAt: -1 });
    expect(p.integrity.events).toBe(s.agentos.events.length);
    expect(p.decisions.length).toBeGreaterThan(0);
    for (const d of p.decisions) expect(d).toMatchObject({ policyVersion: expect.stringMatching(/^v\d+$/), by: expect.any(String), role: expect.any(String) });
    const html = auditPackHtml(p, (id) => s.employees.find((e) => e.id === id)?.name ?? id);
    expect(html).toMatch(/Hash chain intact/);
    expect(html).not.toMatch(/<script/i);
    // Tampering is detected
    s = structuredClone(s);
    s.agentos.events[2]!.payload = { tampered: true };
    expect(buildAuditPack(s, addDays(today, -60), today, NOW).integrity).toMatchObject({ ok: false, brokenAt: 2 });
    expect(() => buildAuditPack(s, today, addDays(today, -1), NOW)).toThrow(/start date/);
  });

  it("exceptions appear without their reasons; HTML is escaped", async () => {
    const { grantException } = await import("@/lib/policy");
    let s = s0();
    s = grantException(s, { employeeId: "e04", ruleId: "leave.maxDays", reason: "Secret <b>medical</b> reason here", days: 30 }, asAdmin());
    const p = buildAuditPack(s, today, today, NOW);
    expect(p.exceptions).toHaveLength(1);
    const html = auditPackHtml(p, () => "<x>");
    expect(html).not.toMatch(/Secret|medical/);
    expect(html).toContain("&lt;x&gt;");
  });

  it("older saves get a compliance calendar on load", () => {
    const old = createSeedState(NOW) as unknown as Record<string, unknown>;
    delete old.compliance;
    const r = loadState(JSON.stringify(old), NOW);
    expect(r.state.compliance.certificates).toHaveLength(3);
  });
});
