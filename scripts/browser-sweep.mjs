// Browser sweep: every public and portal page, desktop (1280 px) and phone (390 px), plus old-route redirects.
// Fails on any console error, React warning (hydration, invalid DOM nesting, keys…), uncaught page error,
// non-200 response, horizontal overflow or content cut off at the right edge, and walks the navigation (logo,
// portal switcher, Back/Forward). Starts its own server:
//   npm run qa:sweep          → next dev (React's development warnings are on)
//   npm run qa:sweep:prod     → next start (run `npm run build` first)
//   add --pages=/,/app/admin/office to sweep only some pages; --base=http://localhost:3000 to use a server that is already running
// Next allows one `next dev` per folder: if one is already running, the sweep uses it and leaves it running.
// Uses the locally installed Chrome (set CHROME_PATH to use another Chromium-based browser).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { chromium } from "playwright-core";

const mode = process.argv.includes("--prod") ? "prod" : "dev";
const PORT = mode === "dev" ? 3200 : 3100;
const baseArg = process.argv.find((a) => a.startsWith("--base="))?.slice(7);
let BASE = baseArg ?? `http://localhost:${PORT}`;

// Every portal page (found under src/app/app), the public pages, and old addresses that must redirect.
function portalPages(dir = "src/app/app", base = "/app") {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const sub = `${dir}/${e.name}`;
    if (existsSync(`${sub}/page.tsx`)) out.push(`${base}/${e.name}`);
    out.push(...portalPages(sub, `${base}/${e.name}`));
  }
  return out;
}
const PUBLIC = ["/", "/how-it-works", "/about", "/verify"];
const PAGES = [...PUBLIC, ...portalPages()];
const LEGACY = { "/employee/leave": "/app/employee/leave", "/office": "/app/admin/office", "/hiring": "/app/hr/hiring", "/brief": "/app/manager/brief", "/api-docs": "/app/platform/api", "/requests": "/app/employee/requests" };
const only = process.argv.find((a) => a.startsWith("--pages="))?.slice(8).split(",");
if (only) PAGES.splice(0, PAGES.length, ...only);
const VIEWPORTS = [
  { name: "1280", options: { viewport: { width: 1280, height: 900 } } },
  { name: "390", options: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
];
// Employees and managers never see agent internals.
const AGENT_NAME = /\b(Chief|Workflow|Policy|Helpdesk|Pulse|Meetings|Org|Performance|Recruiter|Scheduler|Interviewer|Identity check|Verifier|Onboarding|Learning|Auditor|Analyst|Ops liaison) agent\b|Agent Office/;
// Console warnings that mean broken markup or React misuse. Other warnings are reported too.
const REACT_WARNING = /hydrat|cannot be a descendant|cannot contain a nested|validateDOMNesting|unique "key"|Warning:/i;

function startServer() {
  const nextBin = "node_modules/next/dist/bin/next";
  const args = mode === "dev" ? [nextBin, "dev", "-p", String(PORT)] : [nextBin, "start", "-p", String(PORT)];
  const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" } });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  return { child, log: () => log };
}

function stopServer(child) {
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}

async function waitUp(server, timeoutMs = 120_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const existing = server?.log().match(/access the existing server at (http:\/\/[^\s,]+)/)?.[1];
    if (existing && !BASE.startsWith(existing)) {
      BASE = existing.replace(/\/$/, "");
      console.log(`Another next dev server is already running for this folder: using ${BASE} (left running).`);
    }
    try {
      const r = await fetch(BASE + "/api/health");
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`server on ${BASE} did not start`);
}

const failures = [];
const fail = (where, what) => failures.push(`${where}: ${what}`);

async function sweep(browser) {
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({ ...vp.options, acceptDownloads: true });
    const page = await ctx.newPage();
    let problems = [];
    page.on("console", (m) => {
      if (m.type() === "error") problems.push(`console.error: ${m.text()}`);
      else if (m.type() === "warning" && REACT_WARNING.test(m.text())) problems.push(`console.warn: ${m.text()}`);
    });
    page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
    page.on("dialog", (d) => d.accept());

    // Fresh demo data plus simulated history (Demo actions live in the portal's profile menu).
    await page.goto(BASE + "/app/admin", { timeout: 120_000 });
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.getByTestId("profile-menu").click();
    await page.getByTestId("demo-simulate-events").click();
    await page.waitForTimeout(800);
    problems = [];

    for (const path of PAGES) {
      const where = `${mode} ${vp.name}px ${path}`;
      problems = [];
      const resp = await page.goto(BASE + path, { timeout: 120_000 });
      if (resp?.status() !== 200) fail(where, `HTTP ${resp?.status()}`);
      await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
      await page.waitForTimeout(400);
      const portal = /^\/app\/([a-z]+)/.exec(path)?.[1];
      if (portal) {
        const role = await page.evaluate(() => JSON.parse(localStorage.getItem("hr-demo:session") ?? "{}").role);
        if (role !== portal) fail(where, `session role is ${role}, expected ${portal}`);
        if ((await page.locator("main").count()) !== 1) fail(where, "expected exactly one <main>");
      }
      await interact(page, path);
      if (portal === "employee" || portal === "manager") {
        const text = await page.locator("body").innerText();
        const m = AGENT_NAME.exec(text);
        if (m) fail(where, `agent internals shown to ${portal}: "${m[0]}"`);
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (overflow > 0) fail(where, `horizontal overflow ${overflow}px`);
      // html/body use overflow-x: clip, so scrollWidth can't see content cut off at the right edge. Find visible
      // elements that end past the viewport and are not inside a scroll container (those scroll; they aren't lost).
      const clipped = await page.evaluate(() => {
        const vw = innerWidth;
        const inScroller = (el) => {
          for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) if (["auto", "scroll", "hidden"].includes(getComputedStyle(n).overflowX)) return true;
          return false;
        };
        const el = [...document.querySelectorAll("body *")].find((e) => {
          const r = e.getBoundingClientRect();
          const cs = getComputedStyle(e);
          return r.width > 0 && r.right > vw + 1 && cs.position !== "fixed" && cs.visibility !== "hidden" && e.offsetParent !== null && !inScroller(e);
        });
        return el ? `${el.tagName.toLowerCase()}.${String(el.className?.baseVal ?? el.className).split(" ").slice(0, 3).join(".")} ends at ${Math.round(el.getBoundingClientRect().right)}px` : null;
      });
      if (clipped) fail(where, `content cut off at the right edge: ${clipped}`);
      for (const p of new Set(problems)) fail(where, p.slice(0, 400));
      process.stdout.write(problems.length || overflow > 0 || clipped || resp?.status() !== 200 ? "✗" : ".");
    }

    if (!only) {
      // Old addresses forward into a portal (from the landing page, so the owner portal is used where needed).
      for (const [from, to] of Object.entries(LEGACY)) {
        await page.goto(BASE + "/app/employee");
        await page.waitForTimeout(300);
        await page.goto(BASE + from);
        const ok = await page.waitForURL((u) => u.pathname === to, { timeout: 15_000 }).then(() => true, () => false);
        if (!ok) fail(`${mode} ${vp.name}px redirect ${from}`, `ended at ${new URL(page.url()).pathname}, expected ${to}`);
        process.stdout.write(ok ? "." : "✗");
      }
      navChecks += await navigation(page, vp, () => problems, () => (problems = []));
      exportChecks += await exports(page, vp, () => problems, () => (problems = []));
    }
    await ctx.close();
  }
  process.stdout.write("\n");
}

// Getting around: landing → portal cards; the logo back to the landing page (demo data kept); the header switcher
// (desktop) or the "More" sheet (phones) to every other portal; the profile menu's "Switch portal" and "Back to
// home"; browser Back and Forward land where they should and stay there (no redirect loop between "/" and a portal).
const PORTAL_IDS = ["employee", "manager", "hr", "admin", "platform"];
let navChecks = 0;

// Export: each portal's Export menu downloads a file with the right name, and the download is logged.
const EXPORTS = [
  ["/app/employee/pay", "payroll", "xlsx"],
  ["/app/employee/requests", "requests", "csv"],
  ["/app/manager/attendance", "attendance", "xlsx"],
  ["/app/hr/workforce", "leave_balances", "csv"],
  ["/app/hr/hiring", "hiring", "xlsx"],
  ["/app/admin/log", "audit", "xlsx"],
];
let exportChecks = 0;
async function exports(page, vp, getProblems, resetProblems) {
  let n = 0;
  for (const [path, source, format] of EXPORTS) {
    const at = `${mode} ${vp.name}px export: ${path} ${source}.${format}`;
    resetProblems();
    await page.goto(BASE + path);
    await page.waitForLoadState("networkidle").catch(() => {});
    const before = await page.evaluate(() => JSON.parse(localStorage.getItem("hr-demo:state") ?? "{}").audit?.length ?? 0);
    await page.locator('[data-testid="export-menu"]:visible').first().click();
    const download = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), page.getByTestId(`export-${source}-${format}`).click()]).then(([d]) => d, () => null);
    const want = new RegExp(`^pravah-${source.replace(/_/g, "-")}-\\d{4}-\\d{2}-\\d{2}\\.${format}$`);
    if (!download) fail(at, "no download");
    else if (!want.test(download.suggestedFilename())) fail(at, `file name ${download.suggestedFilename()}`);
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem("hr-demo:state") ?? "{}").audit?.at(-1));
    if (after?.action !== "Exported data") fail(at, "the export was not logged");
    else if (before === 0) fail(at, "no activity log before the export");
    for (const p of new Set(getProblems())) fail(at, p.slice(0, 400));
    n++;
    process.stdout.write(download ? "." : "✗");
  }
  return n;
}
async function navigation(page, vp, getProblems, resetProblems) {
  const phone = vp.name === "390";
  let n = 0;
  const step = async (where, expectPath, run) => {
    const at = `${mode} ${vp.name}px nav: ${where}`;
    resetProblems();
    await run();
    const ok = await page.waitForURL((u) => u.pathname === expectPath, { timeout: 15_000 }).then(() => true, () => false);
    // Stay put: a redirect loop would move the URL again after it first matched.
    await page.waitForTimeout(600);
    const now = new URL(page.url()).pathname;
    if (!ok || now !== expectPath) fail(at, `ended at ${now}, expected ${expectPath}`);
    if (expectPath.startsWith("/app/")) {
      const role = await page.evaluate(() => JSON.parse(localStorage.getItem("hr-demo:session") ?? "{}").role);
      const want = expectPath.split("/")[2];
      if (role !== want) fail(at, `session role is ${role}, expected ${want}`);
    }
    for (const p of new Set(getProblems())) fail(at, p.slice(0, 400));
    n++;
    process.stdout.write(ok && now === expectPath ? "." : "✗");
  };
  const data = () => page.evaluate(() => localStorage.getItem("hr-demo:state"));
  // Next keeps the previous route's layout mounted but hidden (display:none) after a client-side move, so the
  // page can hold two portal headers; only the visible one is the user's.
  const vis = (id) => page.locator(`[data-testid="${id}"]:visible`).first();

  for (const from of PORTAL_IDS) {
    const home = `/app/${from}`;
    // Landing → this portal's card, then the logo back to the landing page.
    await page.goto(BASE + "/");
    await page.waitForLoadState("networkidle").catch(() => {});
    await step(`landing card → ${from}`, home, () => vis(`enter-${from}`).click());
    const before = await data();
    await step(`${from} logo → /`, "/", () => vis("logo-home").click());
    if ((await data()) !== before) fail(`${mode} ${vp.name}px nav: ${from} logo`, "demo data changed on the way to the landing page");
    await step(`${from} Back from landing`, home, () => page.goBack());
    await step(`${from} Forward to landing`, "/", () => page.goForward());

    // The switcher to every other portal, each time followed by Back.
    for (const to of PORTAL_IDS.filter((p) => p !== from)) {
      await page.goto(BASE + home);
      await page.waitForLoadState("networkidle").catch(() => {});
      await step(`${from} switcher → ${to}`, `/app/${to}`, async () => {
        if (phone) {
          await vis("more-sheet").click();
          await vis(`sheet-go-${to}`).click();
        } else {
          await vis("portal-switcher").click();
          await vis(`go-${to}`).click();
        }
      });
      await step(`${from} → ${to} then Back`, home, () => page.goBack());
    }
  }

  // The profile menu keeps "Switch portal" and "Back to home".
  await page.goto(BASE + "/app/hr");
  await step("profile menu Switch portal → admin", "/app/admin", async () => {
    await vis("profile-menu").click();
    await vis("switch-admin").click();
  });
  await step("profile menu Back to home", "/", async () => {
    await vis("profile-menu").click();
    await vis("back-home").click();
  });
  // The landing page's own "Enter a portal" still scrolls to the portal cards (an in-page link, no navigation).
  await vis("enter-demo").click();
  await page.waitForTimeout(800);
  if (!(await vis("enter-employee").isVisible())) fail(`${mode} ${vp.name}px nav: landing`, '"Enter a portal" did not reveal the portal cards');
  return n;
}

// Things that only render after a click: "Why?" dialogs and the document dialog.
async function interact(page, path) {
  const open = async (selector) => {
    const el = page.locator(selector).first();
    if (!(await el.count()) || !(await el.isVisible())) return;
    await el.click();
    await page.locator("dialog[open]").first().waitFor({ timeout: 5_000 }).catch(() => {});
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
  };
  if (path === "/app/employee") await open("[data-testid^=why-balance-]");
  if (path === "/app/admin") await open("[data-testid=why-no-touch]");
  if (path === "/app/admin/office") await open("[data-testid=why-agents]");
  if (path.endsWith("/workforce")) await open("[data-testid^=why-budget-]");
  if (path.includes("/app/")) {
    // The profile menu opens and closes cleanly on every portal page.
    await page.getByTestId("profile-menu").click();
    await page.getByRole("menu").waitFor({ timeout: 5_000 }).catch(() => {});
    await page.keyboard.press("Escape");
  }
  // The new talent pages: run their main action once and let the result render.
  const press = async (testId) => {
    const b = page.getByTestId(testId);
    if ((await b.count()) && (await b.isEnabled())) {
      await b.click();
      await page.waitForTimeout(500);
    }
  };
  if (path === "/app/hr/onboarding") await press("start-onboarding");
  if (path === "/app/hr/learning") await press("assign-module");
  if (path === "/app/manager/performance") await press("start-review-cycle");
  // Off switches: turn shift offers off (gaps become HR cards) and back on; the change log renders.
  if (path === "/app/admin/settings") {
    await press("switch-shift_offers");
    await press("switch-shift_offers");
    if (!(await page.getByTestId("switch-log").count())) throw new Error("switch change log did not render");
  }
  if (path === "/app/employee/documents") {
    const get = page.getByRole("button", { name: "Get it now" }).first();
    if (await get.count()) {
      await get.click();
      await page.waitForTimeout(600);
      await page.keyboard.press("Escape");
    }
  }
}

const server = baseArg ? null : startServer();
let browser;
try {
  await waitUp(server);
  // Compile every page once before measuring, so dev-mode compile time doesn't cause timeouts.
  if (mode === "dev") for (const p of PAGES) await fetch(BASE + p).catch(() => {});
  browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });
  console.log(`Sweeping ${PAGES.length} pages × ${VIEWPORTS.length} sizes in ${mode} mode (${BASE})`);
  await sweep(browser);
} catch (e) {
  fail("sweep", e instanceof Error ? e.message : String(e));
  if (server) console.error("--- server log (last 2000 chars) ---\n" + server.log().slice(-2000));
} finally {
  await browser?.close();
  if (server) stopServer(server.child);
}
if (failures.length) {
  console.error(`\n${failures.length} problem(s):`);
  for (const f of failures) console.error("  " + f);
  process.exit(1);
}
console.log(`OK: ${PAGES.length * VIEWPORTS.length} page views${only ? "" : ` + ${Object.keys(LEGACY).length * VIEWPORTS.length} redirects + ${navChecks} navigation steps + ${exportChecks} exports`}, no console errors, React warnings, page errors, agent names for employees/managers, or overflow.`);
