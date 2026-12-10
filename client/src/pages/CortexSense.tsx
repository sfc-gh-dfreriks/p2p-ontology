import { useState } from "react";
import { RefreshCw, ExternalLink, CheckCircle2, XCircle, Clock, Loader2 } from "lucide-react";
import { useQuery } from "../hooks/useQuery";
import { sense, senseViz } from "../lib/api";
import { SenseFlow } from "../components/SenseFlow";
import { CoverageHeatmap } from "../components/CoverageHeatmap";
import { Card, Stat, SenseUnavailable, SnapshotBanner } from "../components/SenseCards";
import type { PageId } from "../components/Sidebar";

// The Cortex Sense context that indexes procure-to-pay and drafts into the governed domain. Read-only: building,
// approving and publishing happen in Snowsight or Cortex Code, never from this app.

const STATE_STYLE: Record<string, string> = {
  ready: "bg-emerald-50 text-emerald-700", failed: "bg-rose-50 text-rose-700",
  queued: "bg-amber-50 text-amber-700", building: "bg-sky-50 text-sky-700", finalizing: "bg-sky-50 text-sky-700",
};

function SourceIcon({ status }: { status: string }) {
  if (status === "succeeded") return <CheckCircle2 size={16} className="text-emerald-600" />;
  if (status === "failed") return <XCircle size={16} className="text-rose-600" />;
  return <Clock size={16} className="text-slate-400" />;
}

export default function CortexSense({ onNavigate }: { onNavigate: (p: PageId) => void }) {
  const [tick, setTick] = useState(0);
  const s = useQuery(() => sense.status(tick > 0), [tick]);
  const drafts = useQuery(() => sense.drafts(), []);
  const coverage = useQuery(() => senseViz.coverage(), []);
  const [focus, setFocus] = useState<string | null>(null);
  if (s.loading && !s.data) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" /> Reading the Cortex Sense context…</div>;
  if (s.error) return <SenseUnavailable error={s.error} />;
  const d = s.data!;
  const objects = d.scope?.sources ?? [];
  const views = objects.filter((o) => o.source === "catalog_objects").length;
  const svs = objects.filter((o) => o.source === "semantic_views").length;

  return (
    <div className="space-y-5">
      <SnapshotBanner bakedAt={d.bakedAt} />
      <SenseFlow status={d} drafts={drafts.data} onDrafts={() => onNavigate("sense-drafts")}
        onSource={(fqn) => { setFocus(fqn); document.getElementById("sense-coverage")?.scrollIntoView({ behavior: "smooth" }); }} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Two layers, one meaning" subtitle="How Cortex Sense and the Business Ontology divide the work">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-md bg-slate-50 p-3">
              <div className="font-semibold text-slate-800">Business Ontology</div>
              <p className="mt-1 text-xs text-slate-600">Owns meaning: the governed concepts, metrics, relationships, representations and Action nodes
                of the {d.domain} domain that every page here walks. Stewards approve every change.</p>
            </div>
            <div className="rounded-md bg-sky-50 p-3">
              <div className="font-semibold text-slate-800">Cortex Sense</div>
              <p className="mt-1 text-xs text-slate-600">Owns sources and retrieval: it reads the procure-to-pay views and the semantic view, builds
                grounded context for agents, and proposes new meaning back to the ontology as drafts.</p>
            </div>
          </div>
          <div className="mt-3 flex gap-2 text-xs">
            <button onClick={() => onNavigate("sense-drafts")} className="rounded-md border border-gray-200 px-3 py-1.5 hover:bg-slate-50">See what Sense proposed →</button>
            <button onClick={() => onNavigate("sense-ask")} className="rounded-md border border-gray-200 px-3 py-1.5 hover:bg-slate-50">Try a grounded lookup →</button>
          </div>
        </Card>
        <Card title="Workspace" subtitle={d.fqn}
          right={<button onClick={() => setTick((t) => t + 1)} disabled={s.loading}
            className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-2 py-1 text-xs hover:bg-slate-50">
            {s.loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Refresh</button>}>
          <dl className="grid grid-cols-[140px_1fr] gap-y-1.5 text-xs">
            <dt className="text-slate-500">Managing Domain</dt>
            <dd className="font-medium">{d.domain} <span className="text-slate-400">({d.scope?.managingDomainId || "not linked"})</span></dd>
            <dt className="text-slate-500">Compute</dt><dd>{d.scope?.warehouse ?? "—"}</dd>
            <dt className="text-slate-500">Scope version</dt><dd className="font-mono">{d.scope?.versionId ?? "—"}</dd>
            <dt className="text-slate-500">Last processing start</dt><dd>{d.lastProcessedAt && Date.parse(d.lastProcessedAt) > 0 ? new Date(d.lastProcessedAt).toLocaleString() : "never"}</dd>
            <dt className="text-slate-500">Description</dt><dd className="text-slate-600">{d.description ?? "—"}</dd>
          </dl>
          {d.draftLink && (
            <a href={d.draftLink} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs text-sky-700 hover:underline">
              Open the Domain's drafts in Snowsight <ExternalLink size={12} /></a>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Build" value={<span className={`rounded-md px-2 py-0.5 text-lg ${STATE_STYLE[d.state] ?? "bg-slate-100 text-slate-600"}`}>{d.state.replace("_", " ")}</span>} sub={d.verdict} />
        <Stat label="Sources indexed" value={`${d.progress.done}${d.progress.total ? ` / ${d.progress.total}` : ""}`} sub="source groups finished in the latest build" />
        <Stat label="Ontology views" value={views} sub="VW_ONT_* and V_* views in scope" />
        <Stat label="Semantic views" value={svs} sub="governed metrics and dimensions in scope" />
      </div>
      {d.startedBeforeSave && <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">This build started before your last save, so it won't include it.</div>}
      {d.state === "failed" && d.message && <div className="rounded-md bg-rose-50 p-3 text-sm text-rose-700">{d.message}</div>}

      <div id="sense-coverage">
        <Card title="What an agent will find" subtitle="Grounding Sense holds for each view, read back from the context">
          {coverage.loading ? <div className="flex items-center gap-2 text-xs text-slate-500"><Loader2 size={14} className="animate-spin" /> Reading one page per view…</div>
            : coverage.error ? <p className="text-xs text-rose-600">{coverage.error}</p>
            : coverage.data && <CoverageHeatmap data={coverage.data} focus={focus} />}
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Latest build" subtitle="Per source group, from the build's own status file">
          {d.sources.length === 0 && d.inProgress.length === 0 && <p className="text-xs text-slate-500">No build status has been written yet.</p>}
          <ul className="space-y-2">
            {d.sources.map((x) => (
              <li key={x.name} className="flex items-start gap-2 text-sm">
                <SourceIcon status={x.status} />
                <div><div className="font-medium">{x.name.replace(/_/g, " ")}</div>
                  <div className="text-xs text-slate-500">{x.status}{x.message ? ` · ${x.message}` : ""}</div></div>
              </li>
            ))}
            {d.inProgress.map((n) => <li key={n} className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" /> {n.replace(/_/g, " ")}</li>)}
          </ul>
          <p className="mt-3 text-[11px] text-slate-400">A finished build is not proof that every object was indexed; check Ask with Sense for what it retrieves.</p>
        </Card>
        <Card title="Sources in scope" subtitle={`${objects.length} objects, each named exactly`} className="lg:col-span-2">
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-white text-left text-slate-500"><tr><th className="py-1">Object</th><th>Kind</th></tr></thead>
              <tbody>
                {objects.map((o) => (
                  <tr key={o.pattern} className="border-t border-gray-100">
                    <td className="py-1 font-mono">{o.pattern}</td>
                    <td>{o.source === "semantic_views" ? "Semantic view" : "Ontology view"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
