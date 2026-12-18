// Header and footer for the public pages (landing, How it works, About, Verify). Portals have their own shell.
import NextLink from "next/link";
import { BRAND } from "@/data/brand";
import { Mark } from "../portal/PortalShell";
import { ThemeToggle } from "../ThemeToggle";

export function SiteHeader() {
  return (
    <header className="glass-bar sticky top-0 z-40">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
        <NextLink href="/" className="flex items-center gap-2.5" aria-label={`${BRAND.name} — home`}>
          <Mark />
          <span className="text-[15px] font-semibold tracking-[-0.02em] text-slate-900">{BRAND.name}</span>
        </NextLink>
        <ThemeToggle />
        <nav aria-label="Site" className="ml-auto flex items-center gap-1 text-sm">
          <NextLink href="/how-it-works" className="hidden rounded-full px-3 py-1.5 text-slate-500 transition-colors duration-200 hover:text-slate-900 sm:inline-block">
            How it works
          </NextLink>
          <NextLink href="/about" className="hidden rounded-full px-3 py-1.5 text-slate-500 transition-colors duration-200 hover:text-slate-900 sm:inline-block">
            About
          </NextLink>
          <NextLink href="/#portals" className="btn-press ml-1 rounded-full px-4 py-1.5 font-medium text-slate-900 ring-1 ring-inset ring-slate-900/15 transition-colors duration-200 hover:bg-slate-900/5" data-testid="enter-demo-header">
            Enter a portal
          </NextLink>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-slate-900/[0.07]">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-10 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p className="flex items-center gap-2.5">
          <Mark className="h-5 w-5" />
          <span className="text-slate-800">{BRAND.name}</span>
          <span>· Demo with synthetic data</span>
        </p>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">
          <NextLink href="/how-it-works" className="transition-colors duration-200 hover:text-slate-900">How it works</NextLink>
          <NextLink href="/about" className="transition-colors duration-200 hover:text-slate-900">About</NextLink>
          <NextLink href="/verify" className="transition-colors duration-200 hover:text-slate-900">Verify a document</NextLink>
        </nav>
      </div>
    </footer>
  );
}
