import { useEffect, useRef } from "react";
import cytoscape from "cytoscape";
import type { SenseTrace } from "../lib/api";

// The path a question takes through the Sense context, left to right: the question, the governed concepts it
// matched, the tables and semantic view that hold the answer, and the columns whose names or descriptions match the
// question's words. Click a node to open the document it came from.

const STYLE: Record<string, { color: string; shape: string }> = {
  question: { color: "#0f172a", shape: "round-rectangle" },
  ontology_node: { color: "#7c3aed", shape: "ellipse" },
  table_entity: { color: "#0369a1", shape: "round-rectangle" },
  datamart: { color: "#059669", shape: "round-rectangle" },
  qbe: { color: "#d97706", shape: "round-rectangle" },
  column: { color: "#64748b", shape: "round-rectangle" },
};
const LAYER_X = [0, 260, 560, 860];
const HEADERS = ["Question", "Governed concepts", "Tables · semantic view", "Matching columns"];

export function TraceGraph({ trace, onOpen, height = 460 }: { trace: SenseTrace["trace"]; onOpen?: (doc: number) => void; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  // the handler changes every render; the graph must not be rebuilt (and re-animated) on each click
  const open = useRef(onOpen);
  open.current = onOpen;

  useEffect(() => {
    if (!box.current) return;
    // fixed columns, rows spread evenly per layer; columns sit beside their table
    const byLayer = new Map<number, typeof trace.nodes>();
    for (const n of trace.nodes) byLayer.set(n.layer, [...(byLayer.get(n.layer) ?? []), n]);
    const pos = new Map<string, { x: number; y: number }>();
    for (const [layer, ns] of byLayer) {
      const gap = layer === 3 ? 30 : 64;
      ns.forEach((n, i) => pos.set(n.id, { x: LAYER_X[layer] ?? layer * 280, y: (i - (ns.length - 1) / 2) * gap }));
    }
    const cy = cytoscape({
      container: box.current, userZoomingEnabled: true, wheelSensitivity: 0.2, autoungrabify: true,
      elements: [
        ...trace.nodes.map((n) => ({ data: { id: n.id, label: n.label, doc: n.doc, color: STYLE[n.type]?.color ?? "#64748b",
          shape: STYLE[n.type]?.shape ?? "round-rectangle", type: n.type }, position: pos.get(n.id) })),
        ...trace.edges.map((e, i) => ({ data: { id: `t${i}`, source: e.source, target: e.target }, classes: e.bound ? "bound" : "" })),
      ],
      style: [
        { selector: "node", style: { label: "data(label)", "background-color": "data(color)", shape: "data(shape)" as any, color: "#fff",
            "font-size": 10, "text-valign": "center", "text-halign": "center", "text-wrap": "wrap", "text-max-width": "170px",
            width: 190, height: 34, padding: "4px" } },
        { selector: "node[type = 'question']", style: { width: 200, height: 70, "font-size": 11, "font-weight": 700 } },
        { selector: "node[type = 'column']", style: { width: 170, height: 22, "font-size": 9, "font-family": "ui-monospace, monospace",
            "background-color": "#f1f5f9", color: "#334155", "border-width": 1, "border-color": "#cbd5e1" } },
        { selector: "edge", style: { width: 1.4, "line-color": "#cbd5e1", "curve-style": "unbundled-bezier", "target-arrow-shape": "triangle",
            "target-arrow-color": "#cbd5e1", "arrow-scale": 0.7 } },
        { selector: "edge.bound", style: { "line-color": "#a78bfa", "target-arrow-color": "#a78bfa", "line-style": "dashed" } },
      ],
      layout: { name: "preset", fit: true, padding: 30 } as any,
    });
    // reveal layer by layer, so the path reads as it is retrieved
    cy.elements().style("opacity", 0);
    [0, 1, 2, 3].forEach((layer, i) => setTimeout(() => {
      const ns = cy.nodes().filter((n) => trace.nodes.find((t) => t.id === n.id())?.layer === layer);
      ns.union(ns.connectedEdges().filter((e) => e.source().style("opacity") !== "0" || layer === 0))
        .animate({ style: { opacity: 1 } } as any, { duration: 350 });
    }, i * 380));
    setTimeout(() => cy.elements().style("opacity", 1), 1800);
    cy.on("tap", "node", (e) => { const d = e.target.data("doc"); if (d != null) open.current?.(d); });
    return () => cy.destroy();
  }, [trace]);

  return (
    <div className="rounded-lg border border-gray-200 bg-white">
      <div className="grid grid-cols-4 border-b border-gray-100 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        {HEADERS.map((h) => <div key={h}>{h}</div>)}
      </div>
      <div ref={box} style={{ height }} />
      <div className="flex flex-wrap gap-3 border-t border-gray-100 px-4 py-2 text-[11px] text-slate-500">
        <span>Matched on: {trace.words.map((w) => <b key={w} className="mr-1 text-slate-700">{w}</b>)}</span>
        <span className="ml-auto"><span className="mr-1 inline-block w-5 border-t-2 border-dashed border-violet-400 align-middle" /> concept bound to the table</span>
      </div>
    </div>
  );
}
