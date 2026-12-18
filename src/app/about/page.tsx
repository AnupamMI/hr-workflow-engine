import type { Metadata } from "next";
import { AgentOSAbout } from "@/components/AgentOSDocs";
import { Card, PageHeader, SimulatedTag } from "@/components/ui";
import { BOT_NOTES, COST_NOTE, DATA_NOTES, DEV_TOOLS, REFERENCES, RUNTIME_TOOLS, type Tool } from "@/data/about";
import { SIMULATED } from "@/data/howItWorks";
import { BRAND } from "@/data/brand";

export const metadata: Metadata = { title: "About" };

function ToolTable({ tools }: { tools: Tool[] }) {
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[32rem] text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-2 font-medium sm:pl-0">Tool</th>
            <th className="px-2 py-2 font-medium">Used for</th>
            <th className="px-4 py-2 font-medium sm:pr-0">Licence</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-900/5">
          {tools.map((t) => (
            <tr key={t.name}>
              <td className="whitespace-nowrap px-4 py-2 font-medium text-slate-900 sm:pl-0">{t.name}</td>
              <td className="px-2 py-2 text-slate-700">{t.use}</td>
              <td className="whitespace-nowrap px-4 py-2 text-slate-600 sm:pr-0">{t.licence}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const List = ({ items }: { items: string[] }) => (
  <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
    {items.map((t) => (
      <li key={t}>{t}</li>
    ))}
  </ul>
);

export default function Page() {
  return (
    <>
      <PageHeader title="About this demo" subtitle={`${BRAND.name}: ${BRAND.tagline}. How it was built, what it costs, and what is simulated.`} />
      <p className="-mt-4 mb-6 text-sm text-slate-600">{BRAND.origin}</p>
      <div className="space-y-4">
        <Card title="Cost: ₹0">
          <p className="text-sm text-slate-700">{COST_NOTE}</p>
        </Card>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Built with">
            <ToolTable tools={RUNTIME_TOOLS} />
          </Card>
          <Card title="Development tools">
            <ToolTable tools={DEV_TOOLS} />
          </Card>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title={<span className="flex items-center gap-2">Data <SimulatedTag>synthetic</SimulatedTag></span>}>
            <List items={DATA_NOTES} />
          </Card>
          <Card title={<span className="flex items-center gap-2">Help bot <SimulatedTag>demo</SimulatedTag></span>}>
            <List items={BOT_NOTES} />
          </Card>
        </div>
        <Card title="What is simulated">
          <List items={SIMULATED} />
        </Card>
        <AgentOSAbout />
        <Card title="References">
          <List items={REFERENCES} />
        </Card>
      </div>
    </>
  );
}
