// The public landing page, by progressive disclosure: name and one line, a live example of a request being
// decided, six capabilities that open in place, the five portals, and a one-line trust strip.
import NextLink from "next/link";
import { BRAND } from "@/data/brand";
import { TRUST } from "@/data/services";
import { Icon } from "../icons";
import { Bento } from "./Bento";
import { PortalChooser } from "./PortalChooser";
import { Reveal } from "./Reveal";
import { WorkflowLive } from "./WorkflowLive";

export function Landing() {
  return (
    <main className="flex-1">
      <Hero />
      <Section id="flow" title="One request, start to finish" line="Rules and agents check it, weigh the risk, and settle it, or hand it to a person with the reasons.">
        <div className="glass-card px-4 py-8 sm:px-10 sm:py-12">
          <WorkflowLive />
        </div>
      </Section>
      <Section id="capabilities" title="What it runs" line="Six areas. Open one to see what is inside and who can use it.">
        <Bento />
      </Section>
      <Section id="portals" title="Choose your portal" line="Each role has its own home. Switch any time from the profile menu.">
        <PortalChooser />
      </Section>
      <TrustStrip />
    </main>
  );
}

function Hero() {
  return (
    <section className="mx-auto max-w-6xl px-4 pb-8 pt-20 sm:px-6 sm:pb-12 sm:pt-32">
      <div className="hero-in max-w-3xl">
        <p className="eyebrow">Live demo · synthetic data</p>
        <h1 className="mt-6 text-6xl font-semibold tracking-[-0.045em] text-slate-900 sm:text-8xl">{BRAND.name}</h1>
        <p className="mt-6 max-w-xl text-xl leading-relaxed text-slate-600 sm:text-2xl">{BRAND.tagline}</p>
        <div className="mt-10 flex flex-wrap gap-3">
          <NextLink href="#flow" className="bg-accent btn-press inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-medium transition-opacity duration-200 hover:opacity-90" data-testid="explore">
            Explore <Icon name="arrow" className="h-4 w-4" />
          </NextLink>
          <NextLink href="#portals" className="btn-press inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-medium text-slate-800 ring-1 ring-inset ring-slate-900/15 transition-colors duration-200 hover:bg-slate-900/5" data-testid="enter-demo">
            Enter a portal
          </NextLink>
        </div>
      </div>
    </section>
  );
}

function TrustStrip() {
  return (
    <div className="border-t border-slate-900/[0.07]">
      <p className="mx-auto max-w-6xl px-4 py-8 text-center text-[11px] font-medium uppercase tracking-[0.18em] text-slate-500 sm:px-6" data-testid="trust-strip">
        {TRUST.map((t) => t.text).join("  ·  ")}
      </p>
    </div>
  );
}

function Section({ id, title, line, children }: { id: string; title: string; line: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24">
      <Reveal>
        <h2 className="text-3xl font-semibold tracking-[-0.03em] text-slate-900 sm:text-4xl">{title}</h2>
        <p className="mb-10 mt-3 max-w-2xl text-base text-slate-500">{line}</p>
      </Reveal>
      <Reveal delay={0.08}>{children}</Reveal>
    </section>
  );
}
