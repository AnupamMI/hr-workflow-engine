"use client";
// "Export" on a list or report page: Excel (.xlsx) or CSV, built in the browser (nothing is uploaded), limited to
// what this role may see, with salary and contact details masked unless the role allows them. Every export is
// written to the activity log (who, what, how many rows), without any of the values.
import { AnimatePresence, motion } from "motion/react";
import { useId, useState } from "react";
import { buildTable, canExport, fileName, logExport, ReportAccessError, SOURCES, toCSV, type SourceId, type Table, type Viewer } from "@/lib/reports";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch, nowISO } from "@/lib/store/store";
import { Icon } from "./icons";
import { popIn, useDismiss } from "./portal/PortalShell";
import { toast } from "./Toaster";
import { Button, cx } from "./ui";

/** Save bytes or text as a file (a temporary object URL, released straight after). */
export function saveFile(name: string, data: Uint8Array | string, type: string): void {
  const blob = new Blob([typeof data === "string" ? `\uFEFF${data}` : (data as BlobPart)], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Build, save and log one export. Shared by the menu and Admin → Reports ("Run now"). */
export async function downloadTable(t: Table, format: "xlsx" | "csv"): Promise<void> {
  if (format === "csv") saveFile(fileName(t, "csv"), toCSV(t), "text/csv;charset=utf-8");
  else {
    const { toXLSX } = await import("@/lib/reports/xlsx");
    saveFile(fileName(t, "xlsx"), await toXLSX(t), XLSX_TYPE);
  }
}

export function useViewer(): { viewer: Viewer; exportAs: (source: SourceId, format: "xlsx" | "csv", filter?: { status?: string; type?: string }) => Promise<void> } {
  const { session, actor, state } = useCurrent();
  const viewer: Viewer = { role: session.role, id: actor.id, name: actor.name };
  const exportAs = async (source: SourceId, format: "xlsx" | "csv", filter?: { status?: string; type?: string }) => {
    try {
      const now = nowISO();
      const t = buildTable(state, source, viewer, { now, channel: "download", filter });
      await downloadTable(t, format);
      dispatch((s) => logExport(s, t, format === "xlsx" ? "XLSX" : "CSV", actor, now));
      toast({
        tone: "success",
        title: `${t.title} exported`,
        body: `${t.rows.length} row${t.rows.length === 1 ? "" : "s"} · ${t.scopeLabel.toLowerCase()}${t.masked.length ? ` · masked: ${t.masked.join(", ")}` : ""}. Logged.`,
      });
    } catch (e) {
      toast({ tone: "error", title: "Couldn't export", body: e instanceof ReportAccessError ? e.message : "Something went wrong building the file. Nothing was logged." });
    }
  };
  return { viewer, exportAs };
}

/** The Export button. Lists only what this role may export; renders nothing if that's none of them. */
export function ExportMenu({ sources, filter, label = "Export" }: { sources: SourceId[]; filter?: { status?: string; type?: string }; label?: string }) {
  const { session } = useCurrent();
  const { exportAs } = useViewer();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // Open towards the side with room: a button near the left edge (headers wrap on phones) opens to the right.
  const [alignLeft, setAlignLeft] = useState(false);
  const close = () => setOpen(false);
  const ref = useDismiss(open, close);
  const menuId = useId();
  const allowed = sources.filter((s) => canExport(s, session.role));
  if (allowed.length === 0) return null;
  const run = async (s: SourceId, f: "xlsx" | "csv") => {
    close();
    setBusy(true);
    await exportAs(s, f, s === "requests" ? filter : undefined);
    setBusy(false);
  };
  return (
    <div ref={ref} className="relative">
      <Button
        variant="secondary"
        size="sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        disabled={busy}
        onClick={(e) => {
          setAlignLeft(e.currentTarget.getBoundingClientRect().right < 300);
          setOpen((o) => !o);
        }}
        data-testid="export-menu"
      >
        <Icon name="download" className="h-4 w-4" />
        {busy ? "Exporting…" : label}
      </Button>
      <AnimatePresence>
        {open && (
          <motion.div {...popIn} id={menuId} role="menu" aria-label="Export" style={{ transformOrigin: alignLeft ? "top left" : "top right" }} className={cx("glass-panel absolute top-11 z-50 w-72 max-w-[calc(100vw-1.5rem)] p-1.5", alignLeft ? "left-0" : "right-0")}>
            {allowed.map((s) => (
              <div key={s} className="rounded-lg px-2.5 py-2">
                <p className="text-sm font-medium text-slate-900">{SOURCES[s].title}</p>
                <p className="text-xs text-slate-500">{SOURCES[s].blurb}</p>
                <div className="mt-2 flex gap-2">
                  {(["xlsx", "csv"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      role="menuitem"
                      onClick={() => run(s, f)}
                      className={cx("rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset ring-slate-900/10 transition-colors hover:bg-slate-900/[0.06]", "focus-visible:outline-2 focus-visible:outline-indigo-500")}
                      data-testid={`export-${s}-${f}`}
                    >
                      {f === "xlsx" ? "Excel (.xlsx)" : "CSV"}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <p className="border-t border-slate-900/10 px-2.5 pb-1 pt-2 text-[11px] leading-snug text-slate-500">
              Synthetic data. Built in your browser. Salary and contact details are masked unless your role allows them. Each export is logged (no values).
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
