// "Choose your portal": five quiet cards. Hover or focus reveals what you can do inside; the whole card enters.
import NextLink from "next/link";
import { PORTALS, PORTAL_ORDER, portalPath } from "@/lib/portals";
import { Icon } from "../icons";

export function PortalChooser() {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5" data-testid="portal-cards">
      {PORTAL_ORDER.map((id) => {
        const pt = PORTALS[id];
        return (
          <li key={id}>
            <NextLink
              href={portalPath(id, "")}
              className="glass-card lift group flex h-full flex-col p-6 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              data-testid={`enter-${id}`}
              aria-label={`Enter the ${pt.label} portal`}
            >
              <span className="flex items-center justify-between">
                <Icon name={pt.icon} className="h-5 w-5 text-slate-600 transition-colors duration-300 group-hover:text-accent" />
                <Icon name="arrow" className="h-4 w-4 -translate-x-1 text-slate-400 opacity-0 transition-all duration-300 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
              </span>
              <span className="mt-8 text-lg font-semibold tracking-[-0.02em] text-slate-900">{pt.label}</span>
              <span className="mt-1 text-sm text-slate-500">{pt.line}</span>
              <ul className="mt-4 space-y-1.5 text-[13px] text-slate-600 transition-all duration-300 lg:max-h-0 lg:overflow-hidden lg:opacity-0 lg:group-hover:max-h-56 lg:group-hover:opacity-100 lg:group-focus-visible:max-h-56 lg:group-focus-visible:opacity-100">
                {pt.can.map((c) => (
                  <li key={c} className="flex gap-2">
                    <span aria-hidden className="mt-2 h-px w-2 shrink-0 bg-slate-400" />
                    <span>{c}</span>
                  </li>
                ))}
              </ul>
            </NextLink>
          </li>
        );
      })}
    </ul>
  );
}
