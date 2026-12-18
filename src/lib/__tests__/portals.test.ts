import { describe, expect, it } from "vitest";
import { LOGICAL, PORTALS, PORTAL_ORDER, availableTo, hasPage, landingTarget, portalOf, resolveHref } from "@/lib/portals";

describe("portals", () => {
  it("every logical mapping points at a page the portal has", () => {
    for (const l of LOGICAL) for (const [portal, slug] of Object.entries(l.in)) expect(hasPage(portal as keyof typeof PORTALS, slug!), `${l.path} → ${portal}/${slug}`).toBe(true);
  });
  it("resolves to the current portal when it has the page, keeping query and hash", () => {
    expect(resolveHref("/requests?id=REQ-1", "manager")).toBe("/app/manager/requests?id=REQ-1");
    expect(resolveHref("/policy#gaps", "hr")).toBe("/app/hr/policy#gaps");
    expect(resolveHref("/pay", "manager")).toBe("/app/manager/expenses");
    expect(resolveHref("/", "platform")).toBe("/app/platform");
  });
  it("falls back to the owner portal, and leaves public, app and external links alone", () => {
    expect(resolveHref("/employee/leave", "hr")).toBe("/app/employee/leave");
    expect(resolveHref("/office", "employee")).toBe("/app/admin/office");
    expect(resolveHref("/office", "hr")).toBe("/app/hr/reviews");
    expect(resolveHref("/requests?id=X", "platform")).toBe("/app/admin/requests?id=X"); // engineers fall back to Admin
    expect(resolveHref("/hiring", "platform")).toBe("/app/hr/hiring");
    expect(resolveHref("/how-it-works", "admin")).toBe("/how-it-works");
    expect(resolveHref("/verify?ref=1", "hr")).toBe("/verify?ref=1");
    expect(resolveHref("/app/hr", "employee")).toBe("/app/hr");
    expect(resolveHref("https://example.com", "hr")).toBe("https://example.com");
    expect(resolveHref("/", null)).toBe("/");
  });
  it("reads the portal from a path, and lists who can open a page", () => {
    expect(portalOf("/app/hr/hiring/report")).toBe("hr");
    expect(portalOf("/about")).toBeNull();
    expect(portalOf("/app/nope")).toBeNull();
    expect(availableTo("/policy")).toEqual(["hr", "admin"]);
    expect(landingTarget("/brief")).toEqual({ portal: "manager", href: "/app/manager/brief" });
    expect(PORTAL_ORDER.every((pt) => PORTALS[pt].pages[0].slug === "")).toBe(true);
  });
});

describe("what employees and managers see", () => {
  it("agents appear as Pravah (automatic) in Employee and Manager portals, by name elsewhere", async () => {
    const { actorForViewer } = await import("@/lib/portals");
    const agent = { type: "ai", id: "agent:workflow", name: "Workflow agent" };
    expect(actorForViewer(agent, "employee")).toMatchObject({ name: "Pravah (automatic)", type: "automatic" });
    expect(actorForViewer(agent, "manager").name).toBe("Pravah (automatic)");
    expect(actorForViewer(agent, "hr").name).toBe("Workflow agent");
    expect(actorForViewer(agent, "platform").name).toBe("Workflow agent");
    const person = { type: "manager", id: "e02", name: "Priya Sharma" };
    expect(actorForViewer(person, "employee")).toBe(person);
  });
});
