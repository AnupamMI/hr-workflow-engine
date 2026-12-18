// Browser sweep: every page, every role, desktop (1280 px) and phone (390 px).
// Fails on any console error, React warning (hydration, invalid DOM nesting, keys…), uncaught page error,
// non-200 response or horizontal overflow. Starts its own server:
//   npm run qa:sweep          → next dev (React's development warnings are on)
//   npm run qa:sweep:prod     → next start (run `npm run build` first)
//   add --pages=/,/office to sweep only some pages; --base=http://localhost:3000 to use a server that is already running
// Next allows one `next dev` per folder: if one is already running, the sweep uses it and leaves it running.
// Uses the locally installed Chrome (set CHROME_PATH to use another Chromium-based browser).
import { spawn, spawnSync } from "node:child_process";
import { chromium } from "playwright-core";

const mode = process.argv.includes("--prod") ? "prod" : "dev";
const PORT = mode === "dev" ? 3200 : 3100;
const baseArg = process.argv.find((a) => a.startsWith("--base="))?.slice(7);
let BASE = baseArg ?? `http://localhost:${PORT}`;

const PAGES = [
  "/", "/requests", "/employee/leave", "/employee/document", "/employee/ask", "/attendance", "/pay", "/brief",
  "/hiring", "/hiring/interview", "/hiring/report", "/office", "/policy", "/workforce", "/compliance",
  "/admin/log", "/admin/bot", "/admin/templates", "/verify", "/about", "/how-it-works", "/api-docs",
];
const only = process.argv.find((a) => a.startsWith("--pages="))?.slice(8).split(",");
if (only) PAGES.splice(0, PAGES.length, ...only);
const ROLES = ["employee", "manager", "hr", "admin"];
const VIEWPORTS = [
  { name: "1280", options: { viewport: { width: 1280, height: 900 } } },
  { name: "390", options: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
];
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
    const ctx = await browser.newContext(vp.options);
    const page = await ctx.newPage();
    let problems = [];
    page.on("console", (m) => {
      if (m.type() === "error") problems.push(`console.error: ${m.text()}`);
      else if (m.type() === "warning" && REACT_WARNING.test(m.text())) problems.push(`console.warn: ${m.text()}`);
    });
    page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
    page.on("dialog", (d) => d.accept());

    // Fresh demo data plus simulated history, so lists, charts and dialogs have something to render.
    await page.goto(BASE + "/", { timeout: 120_000 });
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.getByRole("button", { name: "Demo", exact: true }).click();
    await page.getByText("Simulate events").click();
    await page.waitForTimeout(800);
    problems = [];

    for (const role of ROLES) {
      await page.evaluate((role) => {
        localStorage.setItem("hr-demo:session", JSON.stringify({ role, employeeId: "e04", hrId: "e27", managerId: "e02" }));
      }, role);
      for (const path of PAGES) {
        const where = `${mode} ${vp.name}px ${role} ${path}`;
        problems = [];
        const resp = await page.goto(BASE + path, { timeout: 120_000 });
        if (resp?.status() !== 200) fail(where, `HTTP ${resp?.status()}`);
        await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
        await page.waitForTimeout(400);
        await interact(page, role, path);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (overflow > 0) fail(where, `horizontal overflow ${overflow}px`);
        for (const p of new Set(problems)) fail(where, p.slice(0, 400));
        process.stdout.write(problems.length || overflow > 0 || resp?.status() !== 200 ? "✗" : ".");
      }
    }
    await ctx.close();
  }
  process.stdout.write("\n");
}

// Things that only render after a click: "Why?" dialogs and the document dialog.
async function interact(page, role, path) {
  const open = async (selector) => {
    const el = page.locator(selector).first();
    if (!(await el.count()) || !(await el.isVisible())) return;
    await el.click();
    await page.locator("dialog[open]").first().waitFor({ timeout: 5_000 }).catch(() => {});
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
  };
  if (path === "/" && role === "employee") await open("[data-testid^=why-balance-]");
  if (path === "/" && role === "admin") await open("[data-testid=why-no-touch]");
  if (path === "/office") await open("[data-testid=why-agents]");
  if (path === "/workforce") await open("[data-testid^=why-budget-]");
  if (path === "/employee/document" && role === "employee") {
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
  console.log(`Sweeping ${PAGES.length} pages × ${ROLES.length} roles × ${VIEWPORTS.length} sizes in ${mode} mode (${BASE})`);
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
console.log(`OK: ${PAGES.length * ROLES.length * VIEWPORTS.length} page views, no console errors, React warnings, page errors or overflow.`);
