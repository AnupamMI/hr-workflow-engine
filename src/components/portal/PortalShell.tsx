"use client";
// The pieces of a portal's shell (/app/<portal>): its accent, header, nav, profile menu and phone tab bar. The URL
// decides the role: PortalRoleProvider makes every page inside see the portal's role, and saves it to the session.
import NextLink from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { BRAND } from "@/data/brand";
import { PORTALS, PORTAL_ORDER, portalPath, type Portal, type PortalPage } from "@/lib/portals";
import { PortalRoleContext, getSession, setSession, useAppState, useSession } from "@/lib/store/store";
import { useCurrent } from "@/lib/store/hooks";
import { Icon } from "../icons";
import { NotificationBell } from "../NotificationBell";
import { cx, inputClass } from "../ui";
import { useDemoActions } from "./demo";

export const popIn = {
  initial: { opacity: 0, scale: 0.96, y: -4 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.96, y: -4 },
  transition: { type: "spring" as const, stiffness: 500, damping: 32, mass: 0.6 },
};

/** Close a popover on outside click or Escape. */
export function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

/** The URL decides the role inside a portal; this also saves it to the session for event handlers. */
export function PortalRoleProvider({ portal, children }: { portal: Portal; children: ReactNode }) {
  useEffect(() => {
    if (getSession().role !== portal) setSession({ role: portal });
  }, [portal]);
  return <PortalRoleContext value={portal}>{children}</PortalRoleContext>;
}

function useActivePage(portal: Portal): (pg: PortalPage) => boolean {
  const pathname = usePathname() ?? "";
  return (pg) => {
    const href = portalPath(portal, pg.slug);
    return pg.slug === "" ? pathname === href : pathname === href || pathname.startsWith(href + "/");
  };
}

/** Logo, portal chip, notifications, profile menu and the desktop nav. Browser-only (reads the session). */
export function PortalHeader({ portal }: { portal: Portal }) {
  const info = PORTALS[portal];
  return (
    <>
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5">
        <NextLink href={portalPath(portal, "")} className="flex min-w-0 shrink-0 items-center gap-2" aria-label={`${BRAND.name} ${info.label} portal — home`}>
          <span aria-hidden className={cx("grid h-8 w-8 place-items-center rounded-xl bg-gradient-to-br text-sm font-bold text-white shadow-md", info.accent.gradient)}>
            P
          </span>
          <span className="hidden text-sm font-semibold text-slate-900 sm:block">{BRAND.name}</span>
          <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset", info.accent.soft, info.accent.text, info.accent.ring)} data-testid="portal-chip">
            <Icon name={info.icon} className="h-3.5 w-3.5" />
            {info.label}
          </span>
        </NextLink>
        <div className="ml-auto flex items-center gap-2">
          <NotificationBell />
          <ProfileMenu portal={portal} />
        </div>
      </div>
      <DesktopNav portal={portal} />
    </>
  );
}

/** Same height as the header, shown while it loads. */
export function PortalHeaderSkeleton() {
  return (
    <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5 md:pb-[3.25rem]" aria-hidden>
      <span className="h-8 w-8 animate-pulse rounded-xl bg-slate-200" />
      <span className="h-4 w-28 animate-pulse rounded bg-slate-200" />
      <span className="ml-auto h-9 w-24 animate-pulse rounded-full bg-slate-200" />
    </div>
  );
}

function DesktopNav({ portal }: { portal: Portal }) {
  const info = PORTALS[portal];
  const isActive = useActivePage(portal);
  return (
    <nav aria-label={`${info.label} portal`} className="no-scrollbar mx-auto hidden max-w-6xl gap-1 overflow-x-auto px-4 pb-2 md:flex">
      {info.pages
        .filter((pg) => pg.nav)
        .map((pg) => {
          const active = isActive(pg);
          return (
            <NextLink
              key={pg.slug}
              href={portalPath(portal, pg.slug)}
              aria-current={active ? "page" : undefined}
              className={cx("relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-sm font-medium transition-colors", active ? info.accent.text : "text-slate-600 hover:bg-white/60 hover:text-slate-900")}
            >
              {active && <motion.span layoutId={`nav-pill-${portal}`} className={cx("absolute inset-0 rounded-full ring-1 ring-inset", info.accent.soft, info.accent.ring)} transition={{ type: "spring", stiffness: 500, damping: 35 }} />}
              <Icon name={pg.icon} className="relative h-4 w-4" />
              <span className="relative">{pg.label}</span>
            </NextLink>
          );
        })}
    </nav>
  );
}

/** Phones: up to four main pages in a bottom bar, the rest under "More". */
export function MobileTabBar({ portal }: { portal: Portal }) {
  const info = PORTALS[portal];
  const isActive = useActivePage(portal);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const ref = useDismiss(open, close);
  const sheetId = useId();
  const navPages = info.pages.filter((pg) => pg.nav);
  const main = navPages.filter((pg) => pg.primary).slice(0, 4);
  const rest = navPages.filter((pg) => !main.includes(pg));
  const tab = (pg: PortalPage, onClick?: () => void) => {
    const active = isActive(pg);
    return (
      <NextLink
        key={pg.slug}
        href={portalPath(portal, pg.slug)}
        onClick={onClick}
        aria-current={active ? "page" : undefined}
        className={cx("flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-medium", active ? cx(info.accent.text, info.accent.soft) : "text-slate-600")}
      >
        <Icon name={pg.icon} className="h-5 w-5" />
        <span className="max-w-full truncate">{shortLabel(pg.label)}</span>
      </NextLink>
    );
  };
  return (
    <div ref={ref} className="md:hidden">
      <nav aria-label={`${info.label} portal`} className="glass-bar fixed inset-x-0 bottom-0 z-40 flex gap-1 border-t border-white/60 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5" data-testid="tab-bar">
        {main.map((pg) => tab(pg))}
        {rest.length > 0 && (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={sheetId}
            onClick={() => setOpen((o) => !o)}
            className={cx("flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-medium", rest.some(isActive) || open ? info.accent.text : "text-slate-600")}
          >
            <Icon name="more" className="h-5 w-5" />
            More
          </button>
        )}
      </nav>
      <AnimatePresence>
        {open && (
          <motion.div {...popIn} id={sheetId} style={{ transformOrigin: "bottom right" }} className="glass-panel fixed inset-x-2 bottom-20 z-50 p-2" role="dialog" aria-label="More pages">
            <div className="grid grid-cols-3 gap-1">{rest.map((pg) => tab(pg, close))}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** "My requests" → "Requests" for the narrow tab bar. */
const shortLabel = (label: string) => label.replace(/^My (\w)/, (_, c: string) => c.toUpperCase());

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function ProfileMenu({ portal }: { portal: Portal }) {
  const { actor } = useCurrent();
  const info = PORTALS[portal];
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const ref = useDismiss(open, close);
  const router = useRouter();
  const menuId = useId();
  const demo = useDemoActions();
  const item = "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-800 hover:bg-white/80";
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label="Profile, portals and demo"
        data-testid="profile-menu"
        onClick={() => setOpen((o) => !o)}
        className="btn-press inline-flex h-9 items-center gap-2 rounded-full bg-white/70 py-1 pl-1 pr-2.5 ring-1 ring-inset ring-slate-900/10 hover:bg-white"
      >
        <span aria-hidden className={cx("grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br text-[11px] font-bold text-white", info.accent.gradient)}>
          {initials(actor.name)}
        </span>
        <span className="hidden max-w-[10rem] truncate text-sm font-medium text-slate-800 sm:block">{actor.name}</span>
        <Icon name="more" className="h-4 w-4 rotate-90 text-slate-500" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div {...popIn} id={menuId} role="menu" aria-label="Profile, portals and demo" style={{ transformOrigin: "top right" }} className="glass-panel absolute right-0 top-11 z-50 max-h-[calc(100dvh-5rem)] w-[min(20rem,calc(100vw-1rem))] overflow-y-auto p-2">
            <div className="px-3 pb-2 pt-1">
              <p className="truncate text-sm font-semibold text-slate-900">{actor.name}</p>
              <p className="text-xs text-slate-500">{info.label} portal</p>
              <div className="mt-2">
                <ActingAs portal={portal} />
              </div>
            </div>
            <p className="mt-1 border-t border-slate-900/10 px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Switch portal</p>
            {PORTAL_ORDER.map((pt) => (
              <button
                key={pt}
                type="button"
                role="menuitem"
                aria-current={pt === portal ? "true" : undefined}
                onClick={() => {
                  close();
                  if (pt !== portal) router.push(portalPath(pt, ""));
                }}
                className={cx(item, pt === portal && cx(PORTALS[pt].accent.soft, PORTALS[pt].accent.text))}
                data-testid={`switch-${pt}`}
              >
                <span className={cx("h-2 w-2 rounded-full", PORTALS[pt].accent.dot)} aria-hidden />
                <Icon name={PORTALS[pt].icon} />
                {PORTALS[pt].label}
                {pt === portal && <span className="ml-auto text-xs">current</span>}
              </button>
            ))}
            <button type="button" role="menuitem" onClick={() => (close(), router.push("/"))} className={item} data-testid="back-home">
              <Icon name="exit" />
              Back to home
            </button>
            <p className="mt-1 border-t border-slate-900/10 px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Demo</p>
            {demo.map((d) => (
              <button
                key={d.id}
                type="button"
                role="menuitem"
                data-testid={`demo-${d.id}`}
                onClick={() => {
                  close();
                  d.run();
                }}
                className={cx(item, d.tone, d.divider && "mt-1")}
              >
                {d.icon}
                {d.label}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Who you are acting as in this portal (synthetic people). */
function ActingAs({ portal }: { portal: Portal }) {
  const session = useSession();
  const state = useAppState();
  const id = useId();
  if (portal === "admin" || portal === "platform") return <p className="text-xs text-slate-500">Acting as {portal === "admin" ? "Admin" : "Platform engineer"}</p>;
  const managerIds = new Set(state.employees.flatMap((e) => (e.managerId && e.status !== "left" ? [e.managerId] : [])));
  const people = state.employees.filter((e) => e.status !== "left" && (portal === "hr" ? e.isHR : portal === "manager" ? managerIds.has(e.id) : true));
  const value = portal === "hr" ? session.hrId : portal === "manager" ? session.managerId : session.employeeId;
  const set = (v: string) => setSession(portal === "hr" ? { hrId: v } : portal === "manager" ? { managerId: v } : { employeeId: v });
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-xs text-slate-500">
        Acting as
      </label>
      <select id={id} className={cx(inputClass, "py-1.5 text-xs")} value={value} onChange={(e) => set(e.target.value)} data-testid="acting-as">
        {state.companies.map((c) => {
          const inCo = people.filter((e) => e.companyId === c.id);
          return inCo.length ? (
            <optgroup key={c.id} label={c.name}>
              {inCo.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} — {e.title}
                </option>
              ))}
            </optgroup>
          ) : null;
        })}
      </select>
    </div>
  );
}
