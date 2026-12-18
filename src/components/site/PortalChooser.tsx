// "Choose your portal": one card per role. Entering a portal sets the role (the portal layout does it).
import NextLink from "next/link";
import { PORTALS, PORTAL_ORDER, portalPath } from "@/lib/portals";
import { Icon } from "../icons";
import { cx } from "../ui";

export function PortalChooser() {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5" data-testid="portal-cards">
      {PORTAL_ORDER.map((id) => {
        const pt = PORTALS[id];
        return (
          <li key={id} className="glass-card lift group relative flex flex-col overflow-hidden p-5">
            <span aria-hidden className={cx("absolute inset-x-0 top-0 h-1 bg-gradient-to-r", pt.accent.gradient)} />
            <span className={cx("mb-3 grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br text-white shadow-md transition-transform group-hover:-rotate-6 group-hover:scale-110", pt.accent.gradient)}>
              <Icon name={pt.icon} className="h-5 w-5" />
            </span>
            <h3 className="text-base font-semibold text-slate-900">{pt.label}</h3>
            <p className="mt-1 text-sm text-slate-600">{pt.line}</p>
            <ul className="mt-3 flex-1 space-y-1.5 text-sm text-slate-700">
              {pt.can.map((c) => (
                <li key={c} className="flex gap-2">
                  <Icon name="check" className={cx("mt-0.5 h-4 w-4", pt.accent.text)} />
                  <span>{c}</span>
                </li>
              ))}
            </ul>
            <NextLink
              href={portalPath(id, "")}
              className={cx("btn-press mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium text-white shadow-md", pt.accent.solid)}
              data-testid={`enter-${id}`}
            >
              Enter {pt.label}
              <Icon name="arrow" className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </NextLink>
          </li>
        );
      })}
    </ul>
  );
}
