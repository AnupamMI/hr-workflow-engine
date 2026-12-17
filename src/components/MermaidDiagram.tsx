"use client";
// Renders Mermaid source to SVG in the browser (mermaid is loaded only on the page that needs it).
import { useEffect, useId, useState } from "react";

export function MermaidDiagram({ source, label, inReadme = true }: { source: string; label: string; inReadme?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [svg, setSvg] = useState<string>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    import("mermaid")
      .then(async ({ default: mermaid }) => {
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "neutral", flowchart: { htmlLabels: true } });
        const { svg } = await mermaid.render(`m${id}`, source);
        if (!cancelled) setSvg(svg);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [id, source]);

  return (
    <figure>
      {svg ? (
        <div role="img" aria-label={label} className="overflow-x-auto [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-h-[38rem] [&_svg]:max-w-full" dangerouslySetInnerHTML={{ __html: svg }} />
      ) : failed ? (
        <pre className="overflow-x-auto rounded-lg bg-slate-50 p-3 text-xs">{source}</pre>
      ) : (
        <div className="h-48 animate-pulse rounded-lg bg-slate-100" aria-label="Loading diagram" />
      )}
      <details className="mt-3 text-sm text-slate-600">
        <summary className="cursor-pointer">Mermaid source{inReadme ? " (also in the README)" : ""}</summary>
        <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-50 p-3 text-xs">{source}</pre>
      </details>
    </figure>
  );
}
