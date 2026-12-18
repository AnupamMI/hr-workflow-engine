import { PortalChooser } from "@/components/site/PortalChooser";
import { BRAND } from "@/data/brand";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10">
      <h1 className="text-3xl font-semibold tracking-tight text-slate-900">{BRAND.name}</h1>
      <p className="mt-1 text-slate-600">{BRAND.tagline}</p>
      <section id="portals" className="mt-8 scroll-mt-24">
        <h2 className="mb-4 text-lg font-semibold text-slate-900">Choose your portal</h2>
        <PortalChooser />
      </section>
    </main>
  );
}
