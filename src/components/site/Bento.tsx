"use client";
// Six capabilities as a bento grid. Each tile shows one line; selecting it expands the tile in place (a shared
// layout animation) to the services inside, who can use them, and an "Open" button into the right portal.
import NextLink from "next/link";
import { LayoutGroup, motion } from "motion/react";
import { useState } from "react";
import { SERVICE_GROUPS, type ServiceGroup } from "@/data/services";
import { PORTALS, PORTAL_ORDER, landingTarget, type Portal } from "@/lib/portals";
import { Icon } from "../icons";
import { cx } from "../ui";

const EASE = [0.22, 1, 0.36, 1] as const;
/** Bento shape on large screens (3 columns): wide + narrow, narrow + wide, wide + narrow. */
const SPAN = ["lg:col-span-2", "", "", "lg:col-span-2", "lg:col-span-2", ""];

/**
 * With one tile open (full width), the tiles before it and after it form two runs. The last tile of each run
 * stretches to finish its row, so the grid never shows a hole (2 columns on tablets, 3 on desktops).
 */
function fillSpan(i: number, openAt: number): string {
  const n = SERVICE_GROUPS.length;
  const [start, end] = i < openAt ? [0, openAt] : [openAt + 1, n];
  if (i !== end - 1) return "";
  const len = end - start;
  const sm = len % 2 === 1 ? "sm:col-span-2" : "";
  const lg = len % 3 === 1 ? "lg:col-span-3" : len % 3 === 2 ? "lg:col-span-2" : "lg:col-span-1";
  return cx(sm, lg);
}

const hrefOf = (to: string) => (to.startsWith("/app/") ? to : landingTarget(to).href);

export function Bento() {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <LayoutGroup>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="bento">
        {SERVICE_GROUPS.map((g, i) => (
          <Tile key={g.name} g={g} open={open === g.name} span={open ? fillSpan(i, SERVICE_GROUPS.findIndex((x) => x.name === open)) : (SPAN[i] ?? "")} onToggle={() => setOpen(open === g.name ? null : g.name)} />
        ))}
      </ul>
    </LayoutGroup>
  );
}

function Tile({ g, open, span, onToggle }: { g: ServiceGroup; open: boolean; span: string; onToggle: () => void }) {
  const id = `cap-${g.name.replace(/\W+/g, "-").toLowerCase()}`;
  const who = PORTAL_ORDER.filter((p) => g.services.some((s) => s.who.includes(p)));
  const first = hrefOf(g.services[0]!.to);
  return (
    <motion.li
      layout
      transition={{ duration: 0.45, ease: EASE }}
      className={cx("glass-card lift relative overflow-hidden", open ? "sm:col-span-2 lg:col-span-3" : span)}
      data-testid={`capability-${g.name}`}
    >
      <motion.button
        layout="position"
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={id}
        className="flex w-full items-start gap-4 p-6 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 sm:p-7"
      >
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-slate-700 ring-1 ring-inset ring-slate-900/10">
          <Icon name={g.icon} className="h-[18px] w-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-lg font-semibold tracking-[-0.02em] text-slate-900">{g.name}</span>
          <span className="mt-1 block text-sm text-slate-500">{g.line}</span>
        </span>
        <Icon name="arrow" className={cx("mt-1 h-4 w-4 text-slate-400 transition-transform duration-300", open ? "rotate-90 text-accent" : "")} />
      </motion.button>
      {open && (
        <motion.div
          id={id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: EASE, delay: 0.12 }}
          className="border-t border-slate-900/[0.07] px-6 pb-6 pt-5 sm:px-7 sm:pb-7"
        >
          <ul className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            {g.services.map((s) => (
              <li key={s.name}>
                <NextLink href={hrefOf(s.to)} className="group/s block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-indigo-500" data-testid={`service-${s.name}`}>
                  <span className="flex items-center gap-2 text-sm font-medium text-slate-900">
                    <Icon name={s.icon} className="h-3.5 w-3.5 text-slate-500" />
                    {s.name}
                    <Icon name="arrow" className="h-3 w-3 text-slate-400 opacity-0 transition-opacity duration-300 group-hover/s:opacity-100" />
                  </span>
                  <span className="mt-1 block pl-[1.375rem] text-sm text-slate-500">{s.line}</span>
                </NextLink>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
            <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="eyebrow !text-[10px]">Available to</span>
              {who.map((w: Portal) => (
                <span key={w} className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-slate-700 ring-1 ring-inset ring-slate-900/10">
                  <Icon name={PORTALS[w].icon} className="h-3 w-3" />
                  {PORTALS[w].label}
                </span>
              ))}
            </p>
            <NextLink href={first} className="bg-accent inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition-opacity duration-200 hover:opacity-90" data-testid={`open-${g.name}`}>
              Open <Icon name="arrow" className="h-3.5 w-3.5" />
            </NextLink>
          </div>
        </motion.div>
      )}
    </motion.li>
  );
}
