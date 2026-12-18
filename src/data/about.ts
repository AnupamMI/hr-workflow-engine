// About this demo: tools, cost, data, what is simulated. Shown on /about and summarised in the README.

export interface Tool {
  name: string;
  use: string;
  licence: string;
}

/** Everything in package.json, plus the tools used while building it. All free and open source. */
export const RUNTIME_TOOLS: Tool[] = [
  { name: "Next.js 16", use: "App framework (App Router, static pages, API routes)", licence: "MIT" },
  { name: "React 19", use: "User interface", licence: "MIT" },
  { name: "TypeScript", use: "Typed code for the engine and UI", licence: "Apache-2.0" },
  { name: "Tailwind CSS 4", use: "Styling, including the frosted-glass look", licence: "MIT" },
  { name: "Motion (framer-motion)", use: "Animations: stepper, toasts, popovers, charts", licence: "MIT" },
  { name: "Zod 4", use: "Form, saved-data and API input validation", licence: "MIT" },
  { name: "Mermaid", use: "Workflow, architecture and data-model diagrams on “How it works”", licence: "MIT" },
  { name: "pdf-lib", use: "Sample letters as PDF, made in your browser (nothing is uploaded)", licence: "MIT" },
  { name: "exceljs", use: "Excel (.xlsx) exports, made in your browser (nothing is uploaded)", licence: "MIT" },
  { name: "MCP TypeScript SDK", use: "The read-only MCP server at /api/mcp", licence: "MIT" },
  { name: "Geist font", use: "Typeface (via next/font)", licence: "SIL OFL 1.1" },
];

export const DEV_TOOLS: Tool[] = [
  { name: "Vitest", use: "Unit tests for the workflow engine", licence: "MIT" },
  { name: "k6", use: "API load test (ramp to 100 requests/second)", licence: "AGPL-3.0" },
  { name: "ESLint", use: "Code checks", licence: "MIT" },
  { name: "Playwright (playwright-core)", use: "Browser checks on desktop and phone sizes during development (not shipped)", licence: "Apache-2.0" },
  { name: "Claude Code", use: "AI coding assistant (Anthropic) used to write and test the code", licence: "Commercial tool" },
];

export const COST_NOTE =
  "Every library the app uses is free and open source. There is no database, no paid API, no API key and no hosting bill: running the demo costs ₹0.";

export const DATA_NOTES: string[] = [
  "All people, salaries, phone numbers and requests are synthetic: 30 made-up employees. The three company names are only labels for the demo; no real company data is used.",
  "Data lives only in your browser (localStorage). Nothing is sent anywhere; “Reset demo data” starts over.",
  "Phone numbers are fake (+91-90000-0xxxx) and shown masked; logs never hold a full number.",
  "The Google Sheets feed and the MCP server answer from the server's own seeded synthetic data, masked; they never see what is in your browser.",
];

export const BOT_NOTES: string[] = [
  "The help bot is rule-based: keyword matching over a small dummy FAQ written for this demo. It is labelled “AI assist — demo”.",
  "There is no large language model behind it and no external AI service is called.",
  "Sensitive topics (e.g. harassment) always go to a person, and the activity log keeps metadata only.",
];

export const REFERENCES: string[] = [
  "Official brief #7: request statuses Submitted → Pending Approval → Approved / Rejected → Completed, step owners and due dates, manager approvals, notifications, reminders and an activity log.",
  "Design: the frosted-glass (“glassmorphism”) style, spring-based motion, and the horizontal status stepper common in workflow and ticketing tools.",
  "Accessibility: WCAG 2.2 AA contrast targets, keyboard focus for every popover, and respect for “reduce motion”.",
  "Charts: one hue per meaning, visible labels and a “View as table” option on every chart.",
];
