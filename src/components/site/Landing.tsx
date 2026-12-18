// The public landing page: what Pravah is, which portal to enter, every service and who can use it, how a
// decision flows, and why it can be trusted. Server-rendered; only the flow teaser animates in the browser.
import NextLink from "next/link";
import { BRAND } from "@/data/brand";
import { SERVICE_GROUPS, TRUST, type Service } from "@/data/services";
import { PORTALS, landingTarget, portalOf } from "@/lib/portals";
import { Icon } from "../icons";
import { cx } from "../ui";
import { FlowTeaser } from "./FlowTeaser";
import { PortalChooser } from "./PortalChooser";

export function Landing() {
  return (
    <main className="flex-1">
      <Hero />
      <TrustStrip />
      <Section id="portals" kicker="Five portals" title="Choose your portal" line="Each role gets its own home, navigation and colour. Switch any time from the profile menu.">
        <PortalChooser />
      </Section>
      <Section id="services" kicker="Services" title="Everything it runs" line="Click a service to open it in the right portal. The chips show who can use it.">
        <div className="space-y-10">
          {SERVICE_GROUPS.map((g) => (
            <div key={g.name}>
              <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h3 className="text-base font-semibold text-slate-900">{g.name}</h3>
                <p className="text-sm text-slate-500">{g.line}</p>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5" data-testid={`services-${g.name}`}>
                {g.services.map((s) => (
                  <ServiceCard key={s.name} s={s} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>
      <Section id="how" kicker="How it works" title="People only where they matter" line="Rules decide the routine. Agents do the legwork. A person decides anything risky, disputed or sensitive.">
        <div className="glass-card p-5 sm:p-8">
          <FlowTeaser />
        </div>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <NextLink href="/how-it-works" className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-white/80 px-4 py-2 text-sm font-medium text-slate-800 ring-1 ring-inset ring-slate-900/10 hover:bg-white">
            <Icon name="flow" /> How it works, in full
          </NextLink>
          <NextLink href="/about" className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-white/80 px-4 py-2 text-sm font-medium text-slate-800 ring-1 ring-inset ring-slate-900/10 hover:bg-white">
            <Icon name="book" /> About this demo
          </NextLink>
        </div>
      </Section>
    </main>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden">
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-10 pt-14 sm:pt-20 lg:grid-cols-[1.15fr_1fr]">
        <div className="hero-in">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1 text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-900/10">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" aria-hidden />
            Live demo · synthetic data · runs in your browser
          </p>
          <h1 className="mt-5 text-5xl font-semibold tracking-tight text-slate-900 sm:text-6xl">
            <span className="bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-500 bg-clip-text text-transparent">{BRAND.name}</span>
          </h1>
          <p className="mt-3 text-2xl font-medium tracking-tight text-slate-800 sm:text-3xl">{BRAND.tagline}</p>
          <p className="mt-4 max-w-xl text-base text-slate-600">
            Leave, documents, attendance, pay, hiring, policy and compliance, decided by rules you can read and agents that explain themselves. People step in only when it matters.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <NextLink href="#portals" className="btn-press inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-base font-semibold text-white shadow-lg shadow-indigo-600/30 hover:bg-indigo-500" data-testid="enter-demo">
              Enter the demo <Icon name="arrow" className="h-5 w-5" />
            </NextLink>
            <NextLink href="#services" className="btn-press inline-flex items-center gap-2 rounded-xl bg-white/80 px-5 py-3 text-base font-medium text-slate-800 ring-1 ring-inset ring-slate-900/10 hover:bg-white">
              See the services
            </NextLink>
          </div>
        </div>
        <HeroVisual />
      </div>
    </section>
  );
}

/** An illustration of what people see: outcomes with reasons (example data). */
function HeroVisual() {
  const rows = [
    { icon: "calendar", what: "Annual leave · 1 day", outcome: "Approved automatically", why: "Within the auto-approve limit and your balance.", tone: "indigo" },
    { icon: "doc", what: "Employment letter", outcome: "Issued", why: "Generated from your record, with a verify link.", tone: "emerald" },
    { icon: "user", what: "Annual leave · 6 days", outcome: "Sent to your manager", why: "Longer than the auto-approve limit.", tone: "amber" },
  ] as const;
  const tones = { indigo: "bg-indigo-500/10 text-indigo-700", emerald: "bg-emerald-500/10 text-emerald-700", amber: "bg-amber-500/15 text-amber-800" };
  return (
    <div className="relative" aria-label="Example of what employees see" role="img">
      <div aria-hidden className="absolute -inset-6 -z-10 rounded-[2rem] bg-gradient-to-br from-indigo-400/25 via-violet-400/20 to-emerald-300/25 blur-2xl" />
      <div className="glass-card space-y-3 p-4 sm:p-5">
        <p className="flex items-center justify-between text-xs font-medium text-slate-500">
          <span>My requests</span>
          <span className="rounded-full bg-slate-900/5 px-2 py-0.5">Example</span>
        </p>
        {rows.map((r, i) => (
          <div key={r.what} className="hero-row flex items-start gap-3 rounded-2xl bg-white/70 p-3 ring-1 ring-slate-900/5" style={{ animationDelay: `${200 + i * 160}ms` }}>
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-900/5 text-slate-700">
              <Icon name={r.icon} className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-900">{r.what}</span>
                <span className={cx("rounded-full px-2 py-0.5 text-xs font-medium", tones[r.tone])}>{r.outcome}</span>
              </span>
              <span className="mt-1 block text-xs text-slate-500">
                <span className="font-medium text-slate-600">Why?</span> {r.why}
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function TrustStrip() {
  return (
    <div className="border-y border-white/60 bg-white/40 backdrop-blur">
      <ul className="mx-auto grid max-w-6xl grid-cols-2 gap-x-4 gap-y-2 px-4 py-4 text-sm font-medium text-slate-700 md:grid-cols-4" data-testid="trust-strip" aria-label="Why you can trust it">
        {TRUST.map((t) => (
          <li key={t.text} className="flex items-center gap-2 md:justify-center">
            <Icon name={t.icon} className="h-4 w-4 text-indigo-600" />
            {t.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Section({ id, kicker, title, line, children }: { id: string; kicker: string; title: string; line: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14">
      <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">{kicker}</p>
      <h2 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">{title}</h2>
      <p className="mb-7 mt-2 max-w-2xl text-slate-600">{line}</p>
      {children}
    </section>
  );
}

function ServiceCard({ s }: { s: Service }) {
  const href = s.to.startsWith("/app/") ? s.to : landingTarget(s.to).href;
  const portal = portalOf(href)!;
  return (
    <li>
      <NextLink href={href} className="glass-card lift group flex h-full flex-col p-4 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500" data-testid={`service-${s.name}`}>
        <span className="flex items-start justify-between gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-indigo-500/10 text-indigo-700 transition-transform group-hover:-rotate-6 group-hover:scale-110">
            <Icon name={s.icon} className="h-4 w-4" />
          </span>
          <span className="translate-x-1 text-xs font-medium text-slate-500 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:opacity-100">
            Open in {PORTALS[portal].label} →
          </span>
        </span>
        <span className="mt-3 text-sm font-semibold text-slate-900">{s.name}</span>
        <span className="mt-1 flex-1 text-sm text-slate-600">{s.line}</span>
        <span className="mt-3 flex flex-wrap gap-1" aria-label={`Available to ${s.who.map((w) => PORTALS[w].label).join(", ")}`}>
          {s.who.map((w) => (
            <span key={w} className={cx("inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset", PORTALS[w].accent.soft, PORTALS[w].accent.text, PORTALS[w].accent.ring)}>
              <span className={cx("h-1.5 w-1.5 rounded-full", PORTALS[w].accent.dot)} aria-hidden />
              {PORTALS[w].label}
            </span>
          ))}
        </span>
      </NextLink>
    </li>
  );
}
