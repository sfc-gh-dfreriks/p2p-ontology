import { useState } from "react";
import { ExternalLink, PencilLine, PlusCircle, Loader2 } from "lucide-react";
import { useQuery } from "../hooks/useQuery";
import { sense, senseViz, type SenseDraft } from "../lib/api";
import { ProposalGraph } from "../components/ProposalGraph";
import { Card, Stat, SenseUnavailable, SnapshotBanner } from "../components/SenseCards";
import type { PageId } from "../components/Sidebar";

// What Cortex Sense proposed to the governed Procure to Pay domain. Nothing here approves or publishes: a Business
// Ontology steward reviews each draft in Snowsight.

const KIND_STYLE: Record<string, string> = {
  METRIC: "bg-violet-50 text-violet-700", ENTITY: "bg-sky-50 text-sky-700", DIMENSION: "bg-emerald-50 text-emerald-700",
  ACTION: "bg-amber-50 text-amber-700",
};

function DraftCard({ d }: { d: SenseDraft }) {
  return (
    <div className="rounded-md border border-gray-200 p-3">
      <div className="flex items-center gap-2">
        {d.edit ? <PencilLine size={14} className="text-amber-600" /> : <PlusCircle size={14} className="text-emerald-600" />}
        <span className="text-sm font-semibold text-slate-800">{d.name}</span>
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${KIND_STYLE[d.kind] ?? "bg-slate-100 text-slate-600"}`}>{d.kind}</span>
        <span className="ml-auto rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">{d.by.replace("_", " ")}</span>
      </div>
      {d.description && <p className="mt-1 line-clamp-4 text-xs text-slate-600">{d.description}</p>}
    </div>
  );
}

export default function SenseDrafts({ onNavigate }: { onNavigate: (p: PageId) => void }) {
  const q = useQuery(() => Promise.all([sense.drafts(), sense.status()]), []);
  const [kind, setKind] = useState("ALL");
  const graph = useQuery(() => senseViz.graph(), []);
  if (q.loading) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" /> Reading drafts in the domain…</div>;
  if (q.error) return <SenseUnavailable error={q.error} />;
  const [d, s] = q.data!;
  const created = d.terms.filter((t) => !t.edit);
  const edits = d.terms.filter((t) => t.edit);
  const kinds = ["ALL", ...Array.from(new Set(created.map((t) => t.kind)))];
  const shown = created.filter((t) => kind === "ALL" || t.kind === kind);
  const none = d.counts.terms + d.counts.relationships + d.counts.associations === 0;

  return (
    <div className="space-y-5">
      <SnapshotBanner bakedAt={s.bakedAt} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Published concepts" value={d.published.nodes} sub={`${d.published.relationships} relationships · ${d.published.representations} representations`} />
        <Stat label="New concepts proposed" value={created.length} sub="CREATE drafts waiting for a steward" />
        <Stat label="Edits to existing concepts" value={edits.length} sub="open edit cards on published concepts" />
        <Stat label="From Cortex Sense" value={d.counts.fromSense} sub={`of ${d.counts.terms + d.counts.relationships + d.counts.associations} pending items listed`} />
      </div>

      {!none && (
        <Card title="Before and after" subtitle="The governed domain, then the same graph with what Sense proposed">
          {graph.loading ? <div className="flex items-center gap-2 text-xs text-slate-500"><Loader2 size={14} className="animate-spin" /> Building the graph…</div>
            : graph.error ? <p className="text-xs text-rose-600">{graph.error}</p>
            : graph.data && <ProposalGraph data={graph.data} />}
        </Card>
      )}

      {none ? (
        <Card title="No drafts yet" subtitle={s.verdict}>
          <p className="text-sm text-slate-600">Either the build is still running, or it finished and proposed nothing for the domain. A build can
            propose nothing when the governed domain already covers its sources. <button onClick={() => onNavigate("sense")} className="text-sky-700 hover:underline">Check the build</button>.</p>
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-3">
          <Card title="New concepts" subtitle="Proposed by the latest build; not part of the domain until approved" className="lg:col-span-2"
            right={<div className="flex flex-wrap gap-1">{kinds.map((k) => (
              <button key={k} onClick={() => setKind(k)}
                className={`rounded px-2 py-0.5 text-[11px] ${kind === k ? "bg-slate-800 text-white" : "border border-gray-200 text-slate-600"}`}>{k}</button>))}</div>}>
            <div className="grid max-h-[28rem] grid-cols-1 gap-2 overflow-auto md:grid-cols-2">
              {shown.map((t) => <DraftCard key={t.id} d={t} />)}
            </div>
          </Card>
          <div className="space-y-5">
            <Card title="Edits to published concepts" subtitle="The live definition stays in force until a steward accepts the edit">
              {edits.length === 0 ? <p className="text-xs text-slate-500">None.</p> : <div className="space-y-2">{edits.map((t) => <DraftCard key={t.id} d={t} />)}</div>}
            </Card>
            <Card title="Relationships and representations" subtitle="Proposed links between concepts and to views">
              <p className="text-xs text-slate-600">{d.counts.relationships} relationship and {d.counts.associations} representation drafts listed.</p>
              <ul className="mt-2 space-y-1 text-xs">
                {d.relationships.slice(0, 12).map((r) => <li key={r.id}>{r.source} <span className="text-slate-400">{r.label || r.type}</span> {r.target}</li>)}
                {d.associations.slice(0, 12).map((a) => <li key={a.id}>{a.term} → <span className="font-mono">{a.fqn}</span></li>)}
              </ul>
              <p className="mt-2 text-[11px] text-slate-400">Relationship and representation drafts attached to draft concepts are often not returned by the
                draft listing until those concepts are approved, so this can read lower than the build reported. Snowsight shows the full set.</p>
            </Card>
          </div>
        </div>
      )}

      <Card title="How a draft becomes governed meaning" subtitle="Sense proposes, a steward decides">
        <ol className="grid grid-cols-2 gap-3 text-xs lg:grid-cols-4">
          {["Cortex Sense reads the procure-to-pay views and semantic view", "It drafts new concepts, edits, relationships and representations",
            "A Business Ontology steward reviews each draft in Snowsight", "Approved items become governed: every page and the agent walk them"].map((t, i) => (
            <li key={t} className="rounded-md bg-slate-50 p-3"><div className="text-lg font-bold text-sky-700">{i + 1}</div>{t}</li>))}
        </ol>
        {s.draftLink && (
          <a href={s.draftLink} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs text-sky-700 hover:underline">
            Review these drafts in Snowsight <ExternalLink size={12} /></a>
        )}
      </Card>
    </div>
  );
}
