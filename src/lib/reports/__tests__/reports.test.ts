import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { createSeedState } from "@/lib/engine";
import {
  ACCESS,
  FOOTER,
  MASKED,
  MIN_GROUP,
  REPORT_IDS,
  ReportAccessError,
  SOURCES,
  buildTable,
  deliverDueReports,
  exportSummary,
  initials,
  logExport,
  neutralise,
  nextRun,
  nextRunAfter,
  reportsState,
  toCSV,
  updateSchedule,
  type SourceId,
  type Viewer,
} from "@/lib/reports";
import { toXLSX } from "@/lib/reports/xlsx";

const NOW = "2026-12-18T06:30:00.000Z"; // 12:00 IST, a Friday
const state = createSeedState(NOW);
const hr: Viewer = { role: "hr", id: "e27", name: "HR person" };
const admin: Viewer = { role: "admin", id: "admin", name: "Admin" };
const managerId = state.employees.find((e) => state.employees.some((x) => x.managerId === e.id))!.id;
const manager: Viewer = { role: "manager", id: managerId, name: "Manager" };
const employee: Viewer = { role: "employee", id: "e04", name: "Employee" };
const dl = { now: NOW, channel: "download" as const };
const col = (t: ReturnType<typeof buildTable>, header: string) => t.columns.findIndex((c) => c.header === header);

describe("role scoping", () => {
  it("employee gets only their own rows, manager their team, HR everyone", () => {
    const own = buildTable(state, "employees", employee, dl);
    expect(own.rows.map((r) => r[0])).toEqual(["e04"]);

    const team = new Set([managerId, ...state.employees.filter((e) => e.managerId === managerId).map((e) => e.id)]);
    const t = buildTable(state, "employees", manager, dl);
    expect(t.rows.length).toBe(team.size);
    expect(t.rows.every((r) => team.has(r[0] as string))).toBe(true);

    expect(buildTable(state, "employees", hr, dl).rows.length).toBe(state.employees.length);
  });

  it("requests in an export match the role's request list", () => {
    const mine = buildTable(state, "requests", employee, dl);
    const empCol = col(mine, "Employee ID");
    expect(mine.rows.every((r) => r[empCol] === "e04")).toBe(true);
    expect(buildTable(state, "requests", hr, dl).rows.length).toBe(state.requests.length);
  });

  it("refuses what a role may not export", () => {
    expect(() => buildTable(state, "payroll", manager, dl)).toThrow(ReportAccessError);
    expect(() => buildTable(state, "audit", hr, dl)).toThrow(ReportAccessError);
    expect(() => buildTable(state, "hiring", employee, dl)).toThrow(ReportAccessError);
    for (const id of Object.keys(SOURCES) as SourceId[]) expect(() => buildTable(state, id, { role: "platform", id: "platform", name: "P" }, dl)).toThrow(ReportAccessError);
  });

  it("every source has an access rule", () => {
    expect(Object.keys(ACCESS).sort()).toEqual(Object.keys(SOURCES).sort());
  });

  it("applies the on-screen filter and says so", () => {
    const t = buildTable(state, "requests", hr, { ...dl, filter: { status: "completed" } });
    expect(t.rows.every((r) => r[col(t, "Status")] === "Completed")).toBe(true);
    expect(t.filters).toEqual(["Status = Completed"]);
  });
});

describe("masking", () => {
  const salaryOf = (id: string) => state.payroll.find((p) => p.employeeId === id)!.salary;

  it("HR sees salaries; Admin gets them masked", () => {
    const h = buildTable(state, "payroll", hr, dl);
    expect(h.rows.some((r) => r[col(h, "Annual CTC")] === salaryOf(h.rows[0]![0] as string))).toBe(true);
    expect(h.masked).toEqual([]);
    const a = buildTable(state, "payroll", admin, dl);
    expect(a.rows.every((r) => r[col(a, "Annual CTC")] === MASKED && r[col(a, "Monthly gross")] === MASKED)).toBe(true);
    expect(a.masked).toEqual(["Annual CTC", "Monthly gross"]);
  });

  it("an employee sees their own salary", () => {
    const t = buildTable(state, "payroll", employee, dl);
    expect(t.rows[0]![col(t, "Annual CTC")]).toBe(salaryOf("e04"));
  });

  it("emails are masked for a manager, shown to HR and to the person themselves", () => {
    const t = buildTable(state, "employees", manager, dl);
    const email = col(t, "Email");
    for (const r of t.rows) {
      if (r[0] === managerId) expect(r[email]).toContain("@");
      else expect(r[email]).toMatch(/^.•••@/);
    }
    expect(buildTable(state, "employees", hr, dl).rows[0]![email]).not.toContain("•••");
  });

  it("outside the app (Sheets, MCP): initials, no salary, no email", () => {
    for (const channel of ["sheets", "mcp"] as const) {
      const t = buildTable(state, "employees", hr, { now: NOW, channel });
      const names = new Set(state.employees.map((e) => e.name));
      const csv = toCSV(t);
      for (const n of names) expect(csv).not.toContain(n);
      expect(csv).not.toMatch(/[a-z]+\.[a-z]+@/i);
      const p = buildTable(state, "payroll", hr, { now: NOW, channel });
      expect(p.rows.every((r) => r[col(p, "Annual CTC")] === MASKED)).toBe(true);
    }
    expect(initials("Kavya Sharma")).toBe("K.S.");
  });

  it("scheduled attachments mask salary even when HR is a recipient", () => {
    const t = buildTable(state, "payroll", hr, { now: NOW, channel: "schedule" });
    expect(t.rows.every((r) => r[col(t, "Annual CTC")] === MASKED)).toBe(true);
  });

  it("leave liability hides the amount for departments under the minimum size", () => {
    const t = buildTable(state, "leave_liability", hr, dl);
    for (const r of t.rows) {
      if ((r[col(t, "People")] as number) < MIN_GROUP) expect(r[col(t, "Estimated annual-leave liability")]).toBeNull();
      else expect(typeof r[col(t, "Estimated annual-leave liability")]).toBe("number");
    }
  });

  it("never exports what people typed (help-chat text, leave reasons)", () => {
    const s = structuredClone(state);
    s.requests.push({ ...s.requests[0]!, id: "REQ-X", type: "query", payload: { kind: "query", text: "my private question about my health" } } as never);
    expect(toCSV(buildTable(s, "requests", hr, dl))).not.toContain("private question");
  });
});

describe("CSV", () => {
  it("has a header row, quoted fields and the footer row", () => {
    const t = buildTable(state, "employees", hr, dl);
    const lines = toCSV(t).split("\r\n");
    expect(lines[0]).toBe(t.columns.map((c) => c.header).join(","));
    expect(lines.at(-2)).toMatch(new RegExp(`^${FOOTER},2026-12-18 12:00 IST,Everyone,`));
  });

  it("neutralises values that a spreadsheet would run as a formula", () => {
    expect(neutralise("=HYPERLINK(\"x\")")).toBe("'=HYPERLINK(\"x\")");
    expect(neutralise("+1")).toBe("'+1");
    expect(neutralise("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(neutralise("Plain")).toBe("Plain");
    const s = structuredClone(state);
    s.employees[0]!.title = '=IMPORTXML("http://x.example","//a")';
    const csv = toCSV(buildTable(s, "employees", hr, dl));
    expect(csv).toContain(`"'=IMPORTXML(""http://x.example"",""//a"")"`);
  });

  it("writes times in India time", () => {
    const t = buildTable(state, "requests", hr, dl);
    expect(toCSV(t)).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
  });
});

describe("XLSX", () => {
  it("frozen header, filter, real dates, footer row and an About sheet", async () => {
    const t = buildTable(state, "requests", hr, dl);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await toXLSX(t)) as unknown as ArrayBuffer);
    const ws = wb.worksheets[0]!;
    expect(ws.name).toBe("Requests");
    expect(ws.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
    expect(ws.autoFilter).toBeTruthy();
    expect(ws.getRow(1).getCell(1).value).toBe("Request ID");
    const submitted = col(t, "Submitted (IST)") + 1;
    expect(ws.getRow(2).getCell(submitted).value).toBeInstanceOf(Date);
    expect(ws.getRow(2).getCell(submitted).numFmt).toBe("yyyy-mm-dd hh:mm");
    expect(ws.getRow(ws.rowCount).getCell(1).value).toBe(FOOTER);
    expect(ws.rowCount).toBe(t.rows.length + 3);
    const about = wb.getWorksheet("About")!;
    const facts = new Map<string, string>();
    about.eachRow((r) => facts.set(String(r.getCell(1).value), String(r.getCell(2).value)));
    expect(facts.get("Scope")).toBe("Everyone");
    expect(facts.get("Rows")).toBe(String(t.rows.length));
  });

  it("rupee amounts are numbers with a rupee format; masked ones are text", async () => {
    const load = async (v: Viewer) => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load((await toXLSX(buildTable(state, "payroll", v, dl))) as unknown as ArrayBuffer);
      return wb.worksheets[0]!.getRow(2).getCell(6);
    };
    const shown = await load(hr);
    expect(typeof shown.value).toBe("number");
    expect(shown.numFmt).toContain("₹");
    expect((await load(admin)).value).toBe(MASKED);
  });
});

describe("export log", () => {
  it("records who, what and how many rows, with no values", () => {
    const t = buildTable(state, "payroll", hr, dl);
    const s = logExport(state, t, "XLSX", { type: "hr", id: "e27", name: "HR person" }, NOW);
    const entry = s.audit.at(-1)!;
    expect(entry).toMatchObject({ action: "Exported data", actor: { id: "e27" }, at: NOW });
    expect(entry.detail).toBe(exportSummary(t, "XLSX"));
    expect(entry.detail).toContain(`${t.rows.length} rows`);
    for (const p of state.payroll) expect(entry.detail).not.toContain(String(p.salary));
    for (const e of state.employees) expect(entry.detail).not.toContain(e.name);
  });
});

describe("scheduled reports", () => {
  const actor = { type: "admin" as const, id: "admin", name: "Admin" };

  it("start off, sent to the HR team", () => {
    const r = reportsState(state);
    expect(REPORT_IDS.every((id) => !r.schedules[id].enabled)).toBe(true);
    expect(r.schedules.headcount.recipients.length).toBeGreaterThan(0);
    expect(nextRun(r.schedules.headcount, NOW)).toBeNull();
  });

  it("works out the next slot in India time", () => {
    // Friday 12:00 IST → daily 10:00 is Saturday 10:00 IST = 04:30Z.
    expect(nextRunAfter({ cadence: "daily", time: "10:00", weekday: 1, monthDay: 1 }, NOW)).toBe("2026-12-19T04:30:00.000Z");
    expect(nextRunAfter({ cadence: "daily", time: "13:00", weekday: 1, monthDay: 1 }, NOW)).toBe("2026-12-18T07:30:00.000Z");
    // Weekly Monday 09:00 IST → 21 Dec 03:30Z.
    expect(nextRunAfter({ cadence: "weekly", time: "09:00", weekday: 1, monthDay: 1 }, NOW)).toBe("2026-12-21T03:30:00.000Z");
    // Monthly on the 1st → 1 Jan 2027.
    expect(nextRunAfter({ cadence: "monthly", time: "09:00", weekday: 1, monthDay: 1 }, NOW)).toBe("2027-01-01T03:30:00.000Z");
  });

  it("validates changes and logs them", () => {
    expect(() => updateSchedule(state, "headcount", { time: "25:00" }, actor, NOW)).toThrow();
    expect(() => updateSchedule(state, "headcount", { recipients: ["nobody"] }, actor, NOW)).toThrow();
    expect(() => updateSchedule(state, "headcount", { enabled: true, recipients: [] }, actor, NOW)).toThrow();
    const s = updateSchedule(state, "headcount", { enabled: true }, actor, NOW);
    expect(reportsState(s).schedules.headcount).toMatchObject({ enabled: true, since: NOW });
    expect(s.audit.at(-1)!.action).toBe("Report schedule changed");
  });

  it("delivers due reports once as a SIMULATED email and logs it without data", () => {
    let s = updateSchedule(state, "attendance_exceptions", { enabled: true }, actor, NOW);
    expect(deliverDueReports(s, NOW).sent).toBe(0);
    const later = "2026-12-21T06:00:00.000Z"; // three daily slots later
    const out = deliverDueReports(s, later);
    expect(out.sent).toBe(1);
    s = out.state;
    const mail = reportsState(s).outbox[0]!;
    expect(mail).toMatchObject({ report: "attendance_exceptions", simulated: true, slots: 3 });
    expect(mail.attachment).toMatch(/^pravah-attendance-exceptions-2026-12-21\.xlsx$/);
    const log = s.audit.at(-1)!;
    expect(log.action).toBe("Report emailed (SIMULATED)");
    for (const e of state.employees) expect(log.detail).not.toContain(e.name);
    // Nothing more is due until the next slot.
    expect(deliverDueReports(s, later).sent).toBe(0);
  });
});
