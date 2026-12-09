import { useEffect, useRef, useState } from "react";
import cytoscape from "cytoscape";
import fcose from "cytoscape-fcose";
import type { SenseGraph } from "../lib/api";

cytoscape.use(fcose);

// Before / after: the governed domain, then the same graph with what Cortex Sense proposed faded in. A proposal is
// placed next to the published concept built on the table its definition names ("same table") or next to the
// semantic view it was drafted from; both links are inferred placement, not relationships Sense drafted.

const KIND: Record<string, string> = { ENTITY: "#0369a1", METRIC: "#7c3aed", DIMENSION: "#059669", ACTION: "#d97706", POLICY: "#be185d", SOURCE: "#475569" };

export function ProposalGraph({ data, height = 560 }: { data: SenseGraph; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);
  const [after, setAfter] = useState(true);
  const [sel, setSel] = useState<SenseGraph["nodes"][number] | null>(null);

  useEffect(() => {
    if (!box.current) return;
    // proposals with nothing to place them by are listed beside the graph rather than floated in it
    const els: cytoscape.ElementDefinition[] = [
      ...data.nodes.filter((n) => !(n.draft && !n.anchor)).map((n) => ({
        data: { id: n.id, label: n.name, color: KIND[n.kind] ?? "#475569" },
        classes: [n.draft ? "draft" : "published", n.edited ? "edited" : "", n.kind === "SOURCE" ? "source" : ""].join(" "),
      })),
      ...data.edges.filter((e) => data.nodes.some((n) => n.id === e.source) && data.nodes.some((n) => n.id === e.target))
        .map((e, i) => ({ data: { id: `e${i}`, source: e.source, target: e.target, label: e.inferred ? "" : e.label }, classes: e.inferred ? "inferred" : "" })),
    ];
    const cy = cytoscape({
      container: box.current, elements: els, wheelSensitivity: 0.2,
      style: [
        { selector: "node", style: { label: "data(label)", "font-size": 10, "text-valign": "bottom", "text-margin-y": 4, color: "#334155",
            width: 18, height: 18, "background-color": "data(color)", "text-wrap": "wrap", "text-max-width": "110px" } },
        { selector: "node.published", style: { width: 24, height: 24, "border-width": 2, "border-color": "#fff" } },
        { selector: "node.edited", style: { "border-color": "#f59e0b", "border-width": 4 } },
        { selector: "node.source", style: { shape: "round-rectangle", width: 34, height: 20 } },
        { selector: "node.draft", style: { "background-opacity": 0.25, "border-width": 2, "border-style": "dashed", "border-color": "data(color)", color: "#0369a1" } },
        { selector: "node.group", style: { "background-color": "#f8fafc", "background-opacity": 1, "border-width": 1, "border-style": "dashed",
            "border-color": "#cbd5e1", label: "data(label)", "text-valign": "top", color: "#64748b", "font-size": 10 } },
        { selector: "edge", style: { width: 1.2, "line-color": "#cbd5e1", "curve-style": "bezier", label: "data(label)", "font-size": 7, color: "#94a3b8",
            "target-arrow-shape": "triangle", "target-arrow-color": "#cbd5e1", "arrow-scale": 0.6 } },
        { selector: "edge.inferred", style: { "line-style": "dotted", "line-color": "#7dd3fc", "target-arrow-color": "#7dd3fc" } },
        { selector: ".hidden", style: { display: "none" } },
        { selector: "node:selected", style: { "border-color": "#0ea5e9", "border-width": 4 } },
      ],
      layout: { name: "fcose", animate: false, nodeRepulsion: 9000, idealEdgeLength: 90, randomize: true } as any,
    });
    cy.on("tap", "node", (e) => setSel(data.nodes.find((n) => n.id === e.target.id()) ?? null));
    cy.on("tap", (e) => { if (e.target === cy) setSel(null); });
    cyRef.current = cy;
    return () => cy.destroy();
  }, [data]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    const drafts = cy.nodes(".draft, .source").union(cy.edges(".inferred"));
    if (after) {
      drafts.removeClass("hidden");
      drafts.style("opacity", 0);
      drafts.animate({ style: { opacity: 1 } } as any, { duration: 700 });
    } else drafts.addClass("hidden");
  }, [after, data]);

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
      <div className="relative rounded-md border border-gray-200 bg-white">
        <div className="absolute left-3 top-3 z-10 flex overflow-hidden rounded-md border border-gray-200 bg-white text-xs shadow-sm">
          <button onClick={() => setAfter(false)} className={`px-3 py-1.5 ${!after ? "bg-slate-800 text-white" : "text-slate-600"}`}>Published</button>
          <button onClick={() => setAfter(true)} className={`px-3 py-1.5 ${after ? "bg-sky-600 text-white" : "text-slate-600"}`}>With Sense proposals</button>
        </div>
        <div ref={box} style={{ height }} />
      </div>
      <div className="space-y-3 text-xs">
        <div className="rounded-md border border-gray-200 bg-white p-3">
          <div className="font-semibold text-slate-800">{after ? `${data.counts.published} governed + ${data.counts.proposals} proposed` : `${data.counts.published} governed concepts`}</div>
          <ul className="mt-2 space-y-1 text-slate-600">
            <li><span className="mr-1 inline-block h-3 w-3 rounded-full bg-sky-700 align-middle" /> published concept</li>
            <li><span className="mr-1 inline-block h-3 w-3 rounded-full border-2 border-dashed border-sky-600 align-middle" /> Sense proposal (draft)</li>
            <li><span className="mr-1 inline-block h-3 w-3 rounded-full border-4 border-amber-400 align-middle" /> published concept with a proposed edit</li>
            <li><span className="mr-1 inline-block w-5 border-t-2 border-dotted border-sky-300 align-middle" /> placement: same table or semantic view (inferred)</li>
          </ul>
          <p className="mt-2 text-slate-500">{data.counts.placed} placed by table, {data.counts.fromSemanticView} by the semantic view,
            {" "}{data.counts.proposals - data.counts.placed - data.counts.fromSemanticView} with no table reference.</p>
        </div>
        {after && data.nodes.some((n) => n.draft && !n.anchor) && (
          <div className="rounded-md border border-dashed border-gray-300 bg-white p-3">
            <div className="font-semibold text-slate-700">Not placed: no table named</div>
            <div className="mt-2 flex flex-wrap gap-1">
              {data.nodes.filter((n) => n.draft && !n.anchor).map((n) => (
                <button key={n.id} onClick={() => setSel(n)}
                  className="rounded-full border border-dashed border-sky-400 px-2 py-0.5 text-[11px] text-sky-700 hover:bg-sky-50">{n.name}</button>))}
            </div>
          </div>
        )}
        <div className="rounded-md border border-gray-200 bg-white p-3">
          {sel ? (
            <>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-800">{sel.name}</span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">{sel.kind}</span>
                {sel.draft && <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">DRAFT</span>}
              </div>
              <p className="mt-1 text-slate-600">{sel.description || "No description."}</p>
              {sel.draft && <p className="mt-2 text-slate-400">{sel.anchor ? `Placed next to ${sel.anchor.startsWith("source::") ? "the semantic view" : sel.anchor}.` : "No table named in its definition."} Not governed until a steward approves it.</p>}
            </>
          ) : <p className="text-slate-500">Click a concept to read its definition.</p>}
        </div>
      </div>
    </div>
  );
}
