// Header and footer for the public pages (landing, How it works, About, Verify). Portals have their own shell.
import NextLink from "next/link";
import { BRAND } from "@/data/brand";

export function SiteHeader() {
  return (
    <header className="glass-bar sticky top-0 z-40">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5">
        <NextLink href="/" className="flex items-center gap-2" aria-label={`${BRAND.name} — home`}>
          <span aria-hidden className="grid h-8 w-8 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-sm font-bold text-white shadow-md shadow-indigo-500/30">
            P
          </span>
          <span className="text-sm font-semibold text-slate-900">{BRAND.name}</span>
        </NextLink>
        <nav aria-label="Site" className="ml-auto flex items-center gap-1 text-sm">
          <NextLink href="/how-it-works" className="hidden rounded-full px-3 py-1.5 font-medium text-slate-600 hover:bg-white/60 hover:text-slate-900 sm:inline-block">
            How it works
          </NextLink>
          <NextLink href="/about" className="hidden rounded-full px-3 py-1.5 font-medium text-slate-600 hover:bg-white/60 hover:text-slate-900 sm:inline-block">
            About
          </NextLink>
          <NextLink href="/#portals" className="btn-press rounded-full bg-indigo-600 px-3.5 py-1.5 font-medium text-white shadow-md shadow-indigo-600/25 hover:bg-indigo-500" data-testid="enter-demo-header">
            Enter the demo
          </NextLink>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-white/60 bg-white/40 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-6 text-sm text-slate-600 sm:flex-row sm:items-center sm:justify-between">
        <p>
          <span className="font-semibold text-slate-900">{BRAND.name}</span> · {BRAND.tagline}. Demo with synthetic data.
        </p>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-4 gap-y-1">
          <NextLink href="/how-it-works" className="hover:text-slate-900 hover:underline">How it works</NextLink>
          <NextLink href="/about" className="hover:text-slate-900 hover:underline">About</NextLink>
          <NextLink href="/verify" className="hover:text-slate-900 hover:underline">Verify a document</NextLink>
          <NextLink href="/#portals" className="hover:text-slate-900 hover:underline">Portals</NextLink>
        </nav>
      </div>
    </footer>
  );
}
