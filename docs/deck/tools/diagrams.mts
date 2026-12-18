// Exports the deck's Mermaid diagrams as SVG (transparent background) and PNG (2×, on #0A0A0B), in a dark theme
// built from the app's design tokens. The sources are the same strings the app renders on /how-it-works.
//   npx tsx docs/deck/tools/diagrams.mts docs/deck/diagrams
import { mkdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ARCH_MERMAID, ER_CORE_MERMAID, HIRING_MERMAID, INCIDENT_MERMAID } from "../../../src/data/agentosDocs";
import { WORKFLOW_MERMAID } from "../../../src/data/howItWorks";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core") as typeof import("playwright-core");
type Nudge = { text: string; dx: number; dy: number };

const OUT = resolve(process.argv[2] ?? "docs/deck/diagrams");
mkdirSync(OUT, { recursive: true });

/**
 * Layout-only nudges after Mermaid's layout: dagre draws the "overdue" self-loop label on top of
 * "rejects with comment", so it is moved into the empty space below the loop. Text and edges are unchanged.
 */
const NUDGES: Record<string, Nudge[]> = {
  "request-lifecycle": [{ text: "overdue", dx: 24, dy: 32 }],
};

const DIAGRAMS: Array<[string, string]> = [
  ["architecture", ARCH_MERMAID],
  ["incident-flow", INCIDENT_MERMAID],
  ["request-lifecycle", WORKFLOW_MERMAID],
  ["hiring-pipeline", HIRING_MERMAID],
  ["er-core", ER_CORE_MERMAID],
];

// App tokens (src/app/globals.css, dark): bg #0A0A0B, surfaces #111113 / #17171A, text #F5F5F4 / #A1A1AA / #71717A.
const FONT = "Inter, 'Inter Variable', Helvetica, Arial, sans-serif";
const THEME = {
  theme: "base",
  themeVariables: {
    darkMode: true,
    background: "#0A0A0B",
    fontFamily: FONT,
    fontSize: "15px",
    primaryColor: "#17171A",
    primaryTextColor: "#F5F5F4",
    primaryBorderColor: "#3A3A40",
    secondaryColor: "#111113",
    secondaryTextColor: "#F5F5F4",
    secondaryBorderColor: "#3A3A40",
    tertiaryColor: "#111113",
    tertiaryTextColor: "#F5F5F4",
    tertiaryBorderColor: "#2A2A2E",
    mainBkg: "#17171A",
    nodeBorder: "#3A3A40",
    nodeTextColor: "#F5F5F4",
    textColor: "#F5F5F4",
    titleColor: "#F5F5F4",
    lineColor: "#8A8A93",
    clusterBkg: "#111113",
    clusterBorder: "#2A2A2E",
    edgeLabelBackground: "#111113",
    labelBackground: "#111113",
    attributeBackgroundColorOdd: "#111113",
    attributeBackgroundColorEven: "#17171A",
    rowOdd: "#111113", // Mermaid 11 ER rows read these
    rowEven: "#17171A",
  },
  htmlLabels: false, // Mermaid 11 reads the top-level key; labels become plain SVG <text>, no foreignObject
  flowchart: { htmlLabels: false, curve: "basis", padding: 14, nodeSpacing: 70, rankSpacing: 64 },
  er: { useMaxWidth: false },
  securityLevel: "strict",
  startOnLoad: false,
};

const fontUrl = pathToFileURL(require.resolve("@fontsource-variable/inter/files/inter-latin-wght-normal.woff2")).href;
const mermaidUrl = pathToFileURL(require.resolve("mermaid/dist/mermaid.min.js")).href;
const dir = mkdtempSync(join(tmpdir(), "deck-mmd-"));
const html = join(dir, "render.html");
writeFileSync(
  html,
  `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:"Inter";src:url("${fontUrl}") format("woff2");font-weight:100 900}
html,body{margin:0;background:#0A0A0B;font-family:${FONT}}
#stage{display:inline-block;padding:48px;background:#0A0A0B}
#stage svg{display:block}
</style><div id="stage"></div><script src="${mermaidUrl}"></script>`,
);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 2400, height: 1600 } });
await page.goto(pathToFileURL(html).href);
await page.evaluate(() => document.fonts.load('15px "Inter"'));

for (const [name, source] of DIAGRAMS) {
  const svg: string = await page.evaluate(
    async ({ source, theme, name }: { source: string; theme: typeof THEME; name: string }) => {
      const m = (window as unknown as { mermaid: { initialize: (c: unknown) => void; render: (id: string, s: string) => Promise<{ svg: string }> } }).mermaid;
      m.initialize(theme);
      const { svg } = await m.render(`d-${name}`, source);
      document.getElementById("stage")!.innerHTML = svg;
      return svg;
    },
    { source, theme: THEME, name },
  );
  await page.evaluate((nudges: Nudge[]) => {
    for (const n of nudges) {
      const label = [...document.querySelectorAll("#stage .edgeLabel")].find((el) => el.textContent?.includes(n.text));
      const g = label?.closest("g.edgeLabel, g.label") ?? label;
      if (!g) throw new Error(`nudge target not found: ${n.text}`);
      const t = g.getAttribute("transform") ?? "";
      g.setAttribute("transform", `translate(${n.dx}, ${n.dy}) ${t}`.trim());
    }
  }, NUDGES[name] ?? []);
  // Mermaid sizes to max-width:100%; pin the natural size so the PNG is the diagram at 2×, not the viewport.
  await page.evaluate(() => {
    const el = document.querySelector("#stage svg") as SVGSVGElement;
    const vb = el.viewBox.baseVal;
    el.style.maxWidth = "none";
    el.setAttribute("width", String(vb.width));
    el.setAttribute("height", String(vb.height));
  });
  await page.waitForTimeout(150);
  // SVG: transparent, with a font stack that falls back cleanly where Inter is not installed.
  const finalSvg: string = await page.evaluate(() => new XMLSerializer().serializeToString(document.querySelector("#stage svg")!)); // well-formed XML, unlike outerHTML
  void svg;
  writeFileSync(join(OUT, `${name}.svg`), `<?xml version="1.0" encoding="UTF-8"?>\n${finalSvg.replace(/background-color:\s*[^;"]+;?/g, "")}`);
  await page.locator("#stage").screenshot({ path: join(OUT, `${name}.png`) });
  console.log("exported", name);
}
await browser.close();
