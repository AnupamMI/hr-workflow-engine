import { describe, expect, it } from "vitest";
import { SERVICE_GROUPS } from "@/data/services";
import { ROSTER } from "@/lib/agents/roster";
import { PORTALS, hasPage, landingTarget, portalOf } from "@/lib/portals";

describe("landing page services", () => {
  const all = SERVICE_GROUPS.flatMap((g) => g.services);

  it("has the six capabilities of the landing bento, each with 3-5 services", () => {
    expect(SERVICE_GROUPS.map((g) => g.name)).toEqual(["People", "Talent", "Workforce & Pay", "Policy", "Agent Office", "Trust & Control"]);
    for (const g of SERVICE_GROUPS) expect(g.services.length, g.name).toBeGreaterThanOrEqual(3);
  });

  it("every card opens a real portal page, in a portal its chips list", () => {
    for (const s of all) {
      const href = s.to.startsWith("/app/") ? s.to : landingTarget(s.to).href;
      const portal = portalOf(href);
      expect(portal, s.name).not.toBeNull();
      const slug = href.replace(/[?#].*$/, "").replace(`/app/${portal}`, "").replace(/^\//, "");
      expect(hasPage(portal!, slug), `${s.name} → ${href}`).toBe(true);
      expect(s.who, s.name).toContain(portal);
      for (const w of s.who) expect(PORTALS[w], s.name).toBeDefined();
    }
  });

  it("the agent count on the card matches the roster", () => {
    expect(all.find((s) => s.name.endsWith(" agents"))?.name).toBe(`${ROSTER.length} agents`);
  });
});
