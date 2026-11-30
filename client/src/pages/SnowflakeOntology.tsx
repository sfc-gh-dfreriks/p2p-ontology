import { useEffect, useState } from "react";
import { SourceBadge } from "../components/SourceBadge";
import { AgentSearch } from "../components/AgentSearch";
import { useQuery } from "../hooks/useQuery";
import { api } from "../lib/api";

/**
 * Where the governed Procure to Pay domain lives inside Snowflake itself.
 *
 * Screenshots of the domain in Snowsight are captured by tools/shoot_snowsight.py
 * into client/public/snowsight/, with a manifest (shots.json). Until they exist the
 * page shows the domain's counts from the export instead of borrowing images from
 * another domain.
 */
interface Shot { file: string; title: string; where: string; points: string[]; why: string }
const PLANNED = [
  { where: "Business Ontology → Graph", title: "The Procure to Pay domain graph",
    what: "Concepts and governed relationships: Requisition -is converted to-> Purchase Order Line, Supplier Invoice -bills-> Purchase Order Line, Payment -settles-> Supplier Invoice." },
  { where: "Business Ontology → List", title: "Every concept, in one governed list",
    what: "Each concept with its approved definition, type and state." },
  { where: "Supplier node", title: "Supplier: where a scenario starts",
    what: "Definition, relationships and the representation VW_ONT_SUPPLIER the app reads." },
  { where: "Purchase Order Line node", title: "Purchase Order Line: the spine of the thread",
    what: "Placed with Supplier, ordered for Plant, released against Contract; billed by Supplier Invoice." },
  { where: "History", title: "The audit trail",
    what: "Who created each node, changed its status and added each relationship and representation." },
];

export default function SnowflakeOntology() {
  const bo = useQuery(() => api.boSummary(), []);
  const s = bo.data && bo.data.available ? bo.data : null;
  const [shots, setShots] = useState<{ captured: string; shots: Shot[] } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const src = (f: string) => `${import.meta.env.BASE_URL}snowsight/${f}`;
  useEffect(() => {
    fetch(src("shots.json")).then((r) => (r.ok ? r.json() : null)).then((j) => j?.shots?.length && setShots(j))
      .catch(() => undefined);
  }, []);
  if (shots) return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-200 bg-sky-50/60 px-4 py-3 text-sm text-slate-600">
        <SourceBadge source="native" />
        <span>
          Screenshots from <b>Snowsight → Horizon Catalog → Business Ontology</b>, the native Snowflake feature.
          The Ontology page renders the same Procure to Pay domain inside the app; this page shows where it is
          defined, approved and audited. Click any image to enlarge it.
        </span>
      </div>
      {shots.shots.map((x, i) => (
        <section key={x.file} className="grid gap-4 rounded-lg border border-gray-200 bg-white p-4 lg:grid-cols-[3fr_2fr]">
          <button className="overflow-hidden rounded-md border border-gray-200" onClick={() => setOpen(x.file)}>
            <img src={src(x.file)} alt={x.title} className="w-full" loading="lazy" />
          </button>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-sky-700">{i + 1}. {x.where}</div>
            <h2 className="mt-1 text-base font-bold text-slate-800">{x.title}</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">
              {x.points.map((p) => <li key={p}>{p}</li>)}
            </ul>
            <p className="mt-3 text-sm text-slate-700"><b>Why it matters:</b> {x.why}</p>
          </div>
        </section>
      ))}
      <AgentSearch />
      <p className="text-xs text-slate-500">
        Business Ontology is in private preview and enabled on the US demo account. Captured {shots.captured}.
      </p>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6" onClick={() => setOpen(null)}>
          <img src={src(open)} alt="" className="max-h-full max-w-full rounded-md shadow-2xl" />
        </div>
      )}
    </div>
  );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-200 bg-sky-50/60 px-4 py-3 text-sm text-slate-600">
        <SourceBadge source="native" />
        <span>
          <b>Snowsight → Horizon Catalog → Business Ontology</b> is where the Procure to Pay domain is defined,
          approved and audited. The Ontology page renders the same domain inside the app.
        </span>
      </div>

      <section className="rounded-lg border border-dashed border-sky-300 bg-white p-5">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-sky-700">Placeholder</div>
        <h2 className="mt-1 text-base font-bold text-slate-800">Screenshots of the Procure to Pay domain in Snowsight</h2>
        <p className="mt-1 text-sm text-slate-600">Not captured yet. What the export reads from the domain today:</p>
        {s ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-4">
            {[["Domain", s.domain], ["Concepts", s.counts.nodes], ["Relationships", s.counts.relationships],
              ["Representations", s.counts.representations]].map(([k, v]) => (
              <div key={String(k)} className="rounded border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] uppercase text-slate-500">{k}</div>
                <div className="text-lg font-bold text-slate-800">{v}</div>
              </div>
            ))}
          </div>
        ) : <p className="mt-3 text-sm text-slate-500">{bo.error ?? "Loading…"}</p>}
        {s && (
          <div className="mt-3 flex flex-wrap gap-2 text-[12px]">
            {Object.entries(s.kinds).map(([k, n]) => (
              <span key={k} className="rounded bg-slate-100 px-2 py-0.5 text-slate-600">{k}: {n}</span>))}
            {Object.entries(s.relationshipTypes).map(([k, n]) => (
              <span key={k} className="rounded bg-sky-100 px-2 py-0.5 text-sky-800">{k}: {n}</span>))}
          </div>
        )}
        <ol className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {PLANNED.map((p, i) => (
            <li key={p.title} className="rounded border border-slate-200 p-3 text-sm">
              <div className="text-[11px] font-semibold uppercase text-sky-700">{i + 1}. {p.where}</div>
              <div className="font-semibold text-slate-800">{p.title}</div>
              <div className="mt-1 text-slate-600">{p.what}</div>
            </li>
          ))}
        </ol>
        {s && <p className="mt-3 text-[11px] text-slate-500">Exported {s.exportedAt}{s.account ? ` from account ${s.account}` : ""}.</p>}
      </section>

      <AgentSearch />
    </div>
  );
}
