// Deck screenshots. Run against a production server (`npm run build && npx next start -p 3300`), so there is no dev indicator:
//   node docs/deck/tools/shots.mjs http://localhost:3300 docs/deck/screenshots
// Every shot starts from fresh demo data (new browser context, empty localStorage) in the dark theme.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright-core");

const [BASE = "http://localhost:3300", OUT = "docs/deck/screenshots", ONLY] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const DESKTOP = { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const NAV = 110; // room left above a scrolled-to element for the fixed glass header

const browser = await chromium.launch({ channel: "chrome" });
const problems = [];

async function fresh(device) {
  const ctx = await browser.newContext({ ...device, reducedMotion: "no-preference", colorScheme: "dark" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => problems.push(e.message));
  p.on("console", (m) => m.type() === "error" && problems.push(m.text().slice(0, 200)));
  await p.goto(BASE + "/");
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("hr-demo:demo-banner", "dismissed");
    localStorage.setItem("pravah:theme", "dark");
  });
  return { ctx, p };
}
async function open(p, path) {
  await p.goto(BASE + path);
  await p.waitForLoadState("networkidle");
  await p.waitForTimeout(900);
}
/** Scroll so `sel` sits just under the header, then let reveal animations finish. */
async function bring(p, sel, offset = NAV) {
  await p.locator(sel).first().evaluate((el, off) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - off), offset);
  await p.waitForTimeout(1200);
}
async function shot(p, name) {
  // Close leftover toasts ("Scenario finished", "Simulated 20 events") so the corners stay clean.
  for (const b of await p.getByRole("button", { name: "Dismiss" }).all()) await b.click().catch(() => {});
  await p.mouse.move(1, 1); // no stray hover states
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log("saved", name);
}

const SHOTS = {
  async "01-landing-hero"() {
    const { ctx, p } = await fresh(DESKTOP);
    await open(p, "/");
    await p.waitForTimeout(1200);
    await shot(p, "01-landing-hero");
    await ctx.close();
  },
  async "02-landing-capability-open"() {
    const { ctx, p } = await fresh(DESKTOP);
    await open(p, "/");
    await bring(p, "#capabilities", 80);
    await p.locator('[data-testid="capability-Agent Office"] button').first().click();
    await p.waitForTimeout(1000);
    await bring(p, "#capabilities", 72); // section heading, then the grid with Agent Office open
    await shot(p, "02-landing-capability-open");
    await ctx.close();
  },
  async "03-office-scenario1-vote"() {
    const { ctx, p } = await fresh(DESKTOP);
    await open(p, "/app/admin/office");
    await p.getByTestId("run-1").click();
    // Three steps, 1.1 s apart; the third one crosses the threshold, raising the review card and the call.
    await p.getByTestId("call-widget").waitFor({ timeout: 10_000 });
    await p.getByTestId("review-card").first().waitFor();
    await p.waitForTimeout(700); // message lines mid-draw, votes in
    await bring(p, '[data-testid="call-widget"]', 96);
    await shot(p, "03-office-scenario1-vote");
    await ctx.close();
  },
  async "04-hiring-candidate-report"() {
    const { ctx, p } = await fresh(DESKTOP);
    await open(p, "/app/admin/office");
    await p.getByTestId("run-6").click(); // interview → report for CAND-01 (Rhea Kapoor)
    await p.waitForTimeout(4 * 1100 + 1500);
    await open(p, "/app/hr/hiring/report?c=CAND-01");
    await p.getByTestId("recommendation").waitFor({ timeout: 10_000 });
    await shot(p, "04-hiring-candidate-report");
    await ctx.close();
  },
  async "05-policy-simulator"() {
    const { ctx, p } = await fresh(DESKTOP);
    await open(p, "/app/hr/policy");
    await p.getByTestId("profile-menu").click();
    await p.getByTestId("demo-simulate-events").click(); // more history to replay
    await p.waitForTimeout(1500);
    await p.keyboard.press("Escape");
    const field = p.getByTestId("pf-leave.autoApproveMaxDays");
    await field.fill("1");
    await field.blur();
    await p.waitForTimeout(1200);
    await bring(p, '[data-testid="sim-chart"]', 330);
    await shot(p, "05-policy-simulator");
    await ctx.close();
  },
  async "06-why-leave-balance"() {
    const { ctx, p } = await fresh(DESKTOP);
    await open(p, "/app/employee");
    await p.getByTestId("why-balance-annual").click();
    await p.waitForTimeout(900);
    await shot(p, "06-why-leave-balance");
    await ctx.close();
  },
  async "07-employee-home"() {
    const { ctx, p } = await fresh(DESKTOP);
    await open(p, "/app/employee");
    await shot(p, "07-employee-home");
    await ctx.close();
  },
  async "08-admin-overview"() {
    const { ctx, p } = await fresh(DESKTOP);
    await open(p, "/app/admin");
    await p.getByTestId("more").locator(":scope > summary").click(); // show the charts under the KPIs
    await p.waitForTimeout(1200);
    await shot(p, "08-admin-overview");
    await ctx.close();
  },
  async "09-platform-red-team"() {
    const { ctx, p } = await fresh(DESKTOP);
    await open(p, "/app/platform");
    await bring(p, "#red-team", 96);
    await shot(p, "09-platform-red-team");
    await ctx.close();
  },
  async "10-phone-landing"() {
    const { ctx, p } = await fresh(PHONE);
    await open(p, "/");
    await p.waitForTimeout(1200);
    await shot(p, "10-phone-landing");
    await ctx.close();
  },
  async "11-phone-call-now"() {
    const { ctx, p } = await fresh(PHONE);
    await open(p, "/app/employee/leave");
    await p.getByTestId("urgent-toggle").evaluate((el) => el.closest("label").click());
    await p.getByTestId("call-now").waitFor();
    await bring(p, '[data-testid="urgent-toggle"]', 260);
    await shot(p, "11-phone-call-now");
    await ctx.close();
  },
};

for (const [name, run] of Object.entries(SHOTS)) {
  if (ONLY && !name.includes(ONLY)) continue;
  await run();
}
await browser.close();
console.log(problems.length ? `page problems:\n${problems.join("\n")}` : "page problems: none");
