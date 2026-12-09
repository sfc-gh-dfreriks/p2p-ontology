import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Loader2, Search, Sparkles, Table2, Network, Database, ArrowRight } from "lucide-react";
import { senseViz, STATIC, type SenseTrace } from "../lib/api";
import { TraceGraph } from "../components/TraceGraph";
import { Card, SenseUnavailable } from "../components/SenseCards";
import { DOMAIN_SUGGESTIONS } from "./AskCortexPage";
import type { PageId } from "../components/Sidebar";

// What the Cortex Sense context hands an agent for a question: tables with their columns and rules, ontology
// concepts and the semantic view. Grounding context, not an answer and not live numbers.

const SAMPLES = [
  "Which suppliers are high risk and what spend is at risk?",
  "How do I find a contracted alternate supplier with headroom?",
  "Where do invoices wait between capture, posting and payment?",
  ...DOMAIN_SUGGESTIONS.slice(0, 3),
];

const TYPE: Record<string, { label: string; icon: any; tone: string }> = {
  table_entity: { label: "Table", icon: Table2, tone: "bg-sky-50 text-sky-700" },
  ontology_node: { label: "Ontology concept", icon: Network, tone: "bg-violet-50 text-violet-700" },
  datamart: { label: "Semantic view / domain", icon: Database, tone: "bg-emerald-50 text-emerald-700" },
  qbe: { label: "Query pattern", icon: Search, tone: "bg-amber-50 text-amber-700" },
};

// ontology documents open with "Name (concept, kind)"; the others carry a markdown heading
const title = (d: { key: string; type: string; markdown: string }) => d.type === "ontology_node"
  ? (d.markdown.split("\n")[0].replace(/\s*\(.*\)\s*$/, "").trim() || d.key)
  : (d.markdown.match(/^#\s+(.+)$/m)?.[1] || d.key);

export default function SenseAsk({ onNavigate }: { onNavigate: (p: PageId) => void }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<SenseTrace | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  if (STATIC) return <SenseUnavailable error="Cortex Sense needs a live Snowflake connection; run the app locally to see it." />;

  const run = async (question: string) => {
    if (!question.trim() || busy) return;
    setBusy(true); setErr(null); setQ(question);
    try { const r = await senseViz.trace(question); setRes(r); setOpen(null); if (r.error) setErr(r.error); }
    catch (e: any) { setErr(String(e.message || e)); }
    finally { setBusy(false); }
  };
  const counts = (res?.documents ?? []).reduce<Record<string, number>>((m, d) => ({ ...m, [d.type]: (m[d.type] ?? 0) + 1 }), {});

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <form onSubmit={(e) => { e.preventDefault(); run(q); }} className="flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask what Cortex Sense knows about procure-to-pay…"
            className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none" />
          <button disabled={busy} className="inline-flex items-center gap-2 rounded-md bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} Look up
          </button>
        </form>
        {err && <div className="rounded-md bg-rose-50 p-3 text-sm text-rose-700">{err}</div>}
        {!res && !busy && (
          <Card title="Grounded context, not an answer" subtitle="Cortex Sense context MFG_PROCURE_TO_PAY.PUBLIC.PROCURE_TO_PAY">
            <p className="text-sm text-slate-600">An agent with the Sense context first retrieves what the procure-to-pay data means: which tables hold the
              answer, their grain, keys, columns and rules, the governed ontology concepts and the semantic view. This page shows that retrieved
              context so you can see why an agent picks the tables it does. Numbers still come from SQL.</p>
          </Card>
        )}
        {res && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500">{res.documents.length} documents{res.scoped ? " from this context" : " (unscoped)"}:</span>
              {Object.entries(counts).map(([t, n]) => <span key={t} className={`rounded px-2 py-0.5 font-semibold ${TYPE[t]?.tone ?? "bg-slate-100"}`}>{n} {TYPE[t]?.label ?? t}</span>)}
              <button onClick={() => onNavigate("ask")} className="ml-auto inline-flex items-center gap-1 text-sky-700 hover:underline">
                Ask Cortex the same question <ArrowRight size={12} /></button>
            </div>
            <TraceGraph trace={res.trace} onOpen={(i) => { setOpen(i); setTimeout(() => document.getElementById(`sense-doc-${i}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 50); }} />
            {res.corrections.length > 0 && (
              <Card title="Standing corrections" subtitle="Instructions recorded for this data; they override the documents">
                {res.corrections.map((c, i) => <div key={i} className="cortex-md"><ReactMarkdown remarkPlugins={[remarkGfm]}>{c}</ReactMarkdown></div>)}
              </Card>
            )}
            <div className="space-y-2">
              {res.documents.map((d, i) => {
                const t = TYPE[d.type] ?? { label: d.type, icon: Search, tone: "bg-slate-100 text-slate-600" };
                const Icon = t.icon;
                return (
                  <div key={i} id={`sense-doc-${i}`} className={`rounded-lg border bg-white ${open === i ? "border-sky-400" : "border-gray-200"}`}>
                    <button onClick={() => setOpen(open === i ? null : i)} className="flex w-full items-center gap-2 p-3 text-left">
                      <Icon size={16} className="text-sky-700" />
                      <span className="text-sm font-semibold text-slate-800">{title(d)}</span>
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${t.tone}`}>{t.label}</span>
                      {d.outside && <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">other context</span>}
                    </button>
                    {open === i && <div className="cortex-md border-t border-gray-100 p-3 text-xs"><ReactMarkdown remarkPlugins={[remarkGfm]}>{d.markdown || "_No content returned._"}</ReactMarkdown></div>}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
      <Card title="Try a lookup" subtitle="Compare what grounds each answer with Ask Cortex">
        <div className="space-y-2">
          {SAMPLES.map((s) => (
            <button key={s} disabled={busy} onClick={() => run(s)}
              className="flex w-full items-start gap-2 rounded-md border border-gray-200 p-2 text-left text-xs hover:bg-slate-50 disabled:opacity-60">
              <Sparkles size={14} className="mt-0.5 shrink-0 text-violet-600" /> {s}
            </button>
          ))}
        </div>
      </Card>
    </div>
  );
}
