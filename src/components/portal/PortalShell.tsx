"use client";
// The pieces of a portal's shell (/app/<portal>): its accent, header, nav, profile menu and phone tab bar. The URL
// decides the role: PortalRoleProvider makes every page inside see the portal's role, and saves it to the session.
import NextLink from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { BRAND } from "@/data/brand";
import { PORTALS, PORTAL_ORDER, portalPath, type Portal, type PortalPage } from "@/lib/portals";
import { PortalRoleContext, getSession, setSession, useAppState, useSession } from "@/lib/store/store";
import { useCurrent } from "@/lib/store/hooks";
import { Icon } from "../icons";
import { NotificationBell } from "../NotificationBell";
import { cx, inputClass } from "../ui";
import { useDemoActions } from "./demo";
import { setTheme, useTheme } from "@/lib/theme";

/** The Pravah mark: a thin gold ring with a flowing line. Used in the portal bar and on public pages. */
export function Mark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 28 28" className={className} fill="none">
      <rect x="0.5" y="0.5" width="27" height="27" rx="8" stroke="var(--hairline-strong)" />
      <path d="M7 17c3-6 5-6 7 0s4 6 7 0" stroke="var(--accent)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export const popIn = {
  initial: { opacity: 0, y: -4 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -4 },
  transition: { duration: 0.3, ease: [0.22, 1, 0.36, 1] as const },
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
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
        {/* Plain NextLink on purpose: AppLink maps "/" to the portal's own home (old addresses), but the logo means the landing page. */}
        <NextLink href="/" className="flex min-w-0 shrink-0 items-center gap-2.5 rounded-lg outline-offset-4" aria-label={`${BRAND.name}: home page`} data-testid="logo-home">
          <Mark />
          <span className="hidden text-[15px] font-semibold tracking-[-0.02em] text-slate-900 sm:block">{BRAND.name}</span>
        </NextLink>
        <span aria-hidden className="hidden h-4 w-px bg-slate-900/15 sm:block" />
        <PortalSwitcher portal={portal} />
        {/* Phones: the current portal as a label; switching lives at the top of the "More" sheet. */}
        <span className="inline-flex items-center gap-1.5 text-sm text-slate-600 md:hidden" data-testid="portal-chip">
          <Icon name={info.icon} className="h-3.5 w-3.5" />
          {info.label}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <NotificationBell />
          <ProfileMenu portal={portal} />
        </div>
      </div>
      <DesktopNav portal={portal} />
    </>
  );
}

/** Desktop: the current portal as a compact dropdown; choosing another goes to its home (a normal history entry). */
function PortalSwitcher({ portal }: { portal: Portal }) {
  const info = PORTALS[portal];
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const ref = useDismiss(open, close);
  const router = useRouter();
  const menuId = useId();
  const list = useRef<HTMLDivElement>(null);
  // Menu keyboard: focus the current portal on open; arrows move, Home/End jump; Escape closes (useDismiss).
  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>("[aria-current=true]")?.focus();
  }, [open]);
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [...(list.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const keys: Record<string, number> = { ArrowDown: (i + 1) % items.length, ArrowUp: (i - 1 + items.length) % items.length, Home: 0, End: items.length - 1 };
    const to = keys[e.key];
    if (to !== undefined) {
      e.preventDefault();
      items[to]?.focus();
    }
  };
  return (
    <div ref={ref} className="relative hidden md:block">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Portal: ${info.label}. Switch portal`}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-sm text-slate-600 ring-1 ring-inset ring-transparent transition-colors duration-200 hover:text-slate-900 hover:ring-slate-900/10 aria-expanded:text-slate-900 aria-expanded:ring-slate-900/10"
        data-testid="portal-switcher"
      >
        <Icon name={info.icon} className="h-3.5 w-3.5" />
        {info.label}
        <svg aria-hidden viewBox="0 0 12 12" className={cx("h-3 w-3 text-slate-500 transition-transform duration-300", open && "rotate-180")} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 4.5 6 7.5 9 4.5" />
        </svg>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div {...popIn} ref={list} id={menuId} role="menu" aria-label="Switch portal" onKeyDown={onKey} style={{ transformOrigin: "top left" }} className="glass-panel absolute left-0 top-10 z-50 w-56 p-1.5" data-testid="portal-switcher-menu">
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
                className={cx("flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors duration-200 hover:bg-slate-900/[0.06] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-500", pt === portal ? "text-slate-900" : "text-slate-600 hover:text-slate-900")}
                data-testid={`go-${pt}`}
              >
                <Icon name={PORTALS[pt].icon} />
                {PORTALS[pt].label}
                {pt === portal && <span className="ml-auto text-xs text-accent">current</span>}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Same height as the header, shown while it loads. */
export function PortalHeaderSkeleton() {
  return (
    <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6 md:pb-[3.4rem]" aria-hidden>
      <span className="skeleton h-7 w-7 !rounded-lg" />
      <span className="skeleton h-4 w-28" />
      <span className="skeleton ml-auto h-9 w-24 !rounded-full" />
    </div>
  );
}

function DesktopNav({ portal }: { portal: Portal }) {
  const info = PORTALS[portal];
  const isActive = useActivePage(portal);
  return (
    <nav aria-label={`${info.label} portal`} className="no-scrollbar mx-auto hidden max-w-6xl gap-1 overflow-x-auto px-4 sm:px-6 md:flex">
      {info.pages
        .filter((pg) => pg.nav)
        .map((pg) => {
          const active = isActive(pg);
          return (
            <NextLink
              key={pg.slug}
              href={portalPath(portal, pg.slug)}
              aria-current={active ? "page" : undefined}
              className={cx("relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 pb-3 pt-1.5 text-[13px] transition-colors duration-300", active ? "text-slate-900" : "text-slate-500 hover:text-slate-900")}
            >
              {active && <motion.span layoutId={`nav-line-${portal}`} className="absolute inset-x-2.5 bottom-0 h-px bg-indigo-500" transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }} />}
              <Icon name={pg.icon} className="relative h-3.5 w-3.5" />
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
  const router = useRouter();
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
        className={cx("flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[11px] transition-colors duration-300", active ? "text-accent" : "text-slate-500")}
      >
        <Icon name={pg.icon} className="h-5 w-5" />
        <span className="max-w-full truncate">{shortLabel(pg.label)}</span>
      </NextLink>
    );
  };
  return (
    <div ref={ref} className="md:hidden">
      <nav aria-label={`${info.label} portal`} className="glass-bar fixed inset-x-0 bottom-0 z-40 flex gap-1 !border-b-0 border-t border-[var(--hairline)] px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5" data-testid="tab-bar">
        {main.map((pg) => tab(pg))}
        {/* Always present (even with no extra pages): the sheet starts with the portal switcher. */}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={sheetId}
          onClick={() => setOpen((o) => !o)}
          className={cx("flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[11px]", rest.some(isActive) || open ? "text-accent" : "text-slate-500")}
          data-testid="more-sheet"
        >
          <Icon name="more" className="h-5 w-5" />
          More
        </button>
      </nav>
      <AnimatePresence>
        {open && (
          <motion.div {...popIn} id={sheetId} style={{ transformOrigin: "bottom right" }} className="glass-panel fixed inset-x-2 bottom-20 z-50 p-2" role="dialog" aria-label="Portals and more pages">
            <p className="eyebrow px-2 pb-1.5 pt-1">Portal</p>
            <div className="grid grid-cols-5 gap-1" role="group" aria-label="Switch portal" data-testid="sheet-portals">
              {PORTAL_ORDER.map((pt) => (
                <button
                  key={pt}
                  type="button"
                  aria-current={pt === portal ? "true" : undefined}
                  onClick={() => {
                    close();
                    if (pt !== portal) router.push(portalPath(pt, ""));
                  }}
                  className={cx("flex min-w-0 flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[11px] ring-1 ring-inset transition-colors duration-200", pt === portal ? "text-accent ring-slate-900/10" : "text-slate-500 ring-transparent")}
                  data-testid={`sheet-go-${pt}`}
                >
                  <Icon name={PORTALS[pt].icon} className="h-5 w-5" />
                  <span className="max-w-full truncate">{PORTALS[pt].label}</span>
                </button>
              ))}
            </div>
            {rest.length > 0 && (
              <>
                <p className="eyebrow mt-1 border-t border-slate-900/10 px-2 pb-1.5 pt-2.5">More pages</p>
                <div className="grid grid-cols-3 gap-1">{rest.map((pg) => tab(pg, close))}</div>
              </>
            )}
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
  const item = "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-slate-700 transition-colors duration-200 hover:bg-slate-900/[0.06] hover:text-slate-900";
  const theme = useTheme();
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
        className="btn-press inline-flex h-9 items-center gap-2 rounded-full py-1 pl-1 pr-2.5 ring-1 ring-inset ring-slate-900/10 hover:bg-slate-900/5"
      >
        <span aria-hidden className="grid h-7 w-7 place-items-center rounded-full bg-slate-900/[0.08] text-[11px] font-medium text-slate-800">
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
            <button type="button" role="menuitemcheckbox" aria-checked={theme === "light"} onClick={() => setTheme(theme === "light" ? "dark" : "light")} className={item} data-testid="theme-toggle">
              <Icon name={theme === "light" ? "moon" : "sun"} />
              {theme === "light" ? "Dark mode" : "Light mode"}
            </button>
            <p className="eyebrow mt-1 border-t border-slate-900/10 px-3 pb-1 pt-3">Switch portal</p>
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
                className={cx(item, pt === portal && "text-slate-900")}
                data-testid={`switch-${pt}`}
              >
                <Icon name={PORTALS[pt].icon} />
                {PORTALS[pt].label}
                {pt === portal && <span className="ml-auto text-xs text-accent">current</span>}
              </button>
            ))}
            <button type="button" role="menuitem" onClick={() => (close(), router.push("/"))} className={item} data-testid="back-home">
              <Icon name="exit" />
              Back to home
            </button>
            <p className="eyebrow mt-1 border-t border-slate-900/10 px-3 pb-1 pt-3">Demo</p>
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
