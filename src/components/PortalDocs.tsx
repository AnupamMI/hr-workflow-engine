// /how-it-works: the portal route map and "who sees what", from the same data as the README.
import { ROUTE_MAP, VISIBILITY, VISIBILITY_COLUMNS, VISIBILITY_NOTES } from "@/data/portalDocs";
import { Card } from "./ui";

/** README-style text: `code` and **bold**. */
function Md({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((part, i) =>
        part.startsWith("`") ? (
          <code key={i} className="rounded bg-slate-900/5 px-1 font-mono text-[12px] text-slate-800">
            {part.slice(1, -1)}
          </code>
        ) : part.startsWith("**") ? (
          <strong key={i}>{part.slice(2, -2)}</strong>
        ) : (
          part
        ),
      )}
    </>
  );
}

export function PortalDocs() {
  return (
    <>
      <Card title="Portals and routes">
        <p className="mb-3 text-sm text-slate-600">
          The landing page is public. Each portal has its own colour, navigation and profile menu (Switch portal, Back to home, Demo actions); the URL decides the role. Old addresses forward to the
          same page in the right portal.
        </p>
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[40rem] text-left text-sm" data-testid="route-map">
            <thead className="text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium sm:pl-0">Portal</th>
                <th className="px-2 py-2 font-medium">Route</th>
                <th className="px-4 py-2 font-medium sm:pr-0">What it shows</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/5 align-top">
              {ROUTE_MAP.map((r) => (
                <tr key={r.route}>
                  <td className="whitespace-nowrap px-4 py-2 font-medium text-slate-900 sm:pl-0">{r.portal}</td>
                  <td className="px-2 py-2">
                    <Md text={r.route} />
                  </td>
                  <td className="px-4 py-2 text-slate-700 sm:pr-0">{r.what}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Who sees what">
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[44rem] text-left text-sm" data-testid="visibility">
            <thead className="text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium sm:pl-0">
                  <span className="sr-only">What</span>
                </th>
                {VISIBILITY_COLUMNS.map((c) => (
                  <th key={c} className="px-2 py-2 font-medium">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/5 align-top">
              {VISIBILITY.map((v) => (
                <tr key={v.what}>
                  <th scope="row" className="px-4 py-2 font-medium text-slate-900 sm:pl-0">
                    {v.what}
                  </th>
                  {v.cells.map((c, i) => (
                    <td key={i} className="px-2 py-2 text-slate-700">
                      <Md text={c} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">
          {VISIBILITY_NOTES.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </Card>
    </>
  );
}
