import type { SenseCoverage } from "../lib/api";

// How much grounding the Sense context holds for each object in scope, read back from the context itself
// (one full table page per object). It shows what an agent will find, not how good the data is.

const COLS: { key: string; label: string; hint: string }[] = [
  { key: "purpose", label: "Purpose", hint: "What the object is for, in business terms" },
  { key: "grain", label: "Grain", hint: "What one row is" },
  { key: "keys", label: "Keys", hint: "Primary key columns" },
  { key: "questions", label: "Example questions", hint: "Questions the object can answer (3 or more)" },
  { key: "described", label: "Columns described", hint: "Share of columns with a description" },
  { key: "aliases", label: "Synonyms", hint: "Business aliases for columns" },
];

function cell(o: SenseCoverage["objects"][number], key: string): { level: number; text: string } {
  const s = o.signals;
  if (!s) return { level: -1, text: "" };
  switch (key) {
    case "purpose": return { level: s.purpose ? 1 : 0, text: s.purpose ? "✓" : "—" };
    case "grain": return { level: s.grain ? 1 : 0, text: s.grain ? "✓" : "—" };
    case "keys": return { level: s.keys ? 1 : 0, text: s.keys ? "✓" : "—" };
    case "questions": return { level: Math.min(1, s.questions / 5), text: String(s.questions) };
    case "described": { const r = s.columns ? s.described / s.columns : 0; return { level: r, text: `${Math.round(r * 100)}%` }; }
    case "aliases": return { level: Math.min(1, s.aliases / 5), text: String(s.aliases) };
  }
  return { level: 0, text: "" };
}

const shade = (l: number) => l < 0 ? "bg-slate-100 text-slate-300"
  : l >= 0.99 ? "bg-sky-600 text-white" : l >= 0.6 ? "bg-sky-400 text-white" : l > 0 ? "bg-sky-200 text-sky-900" : "bg-rose-50 text-rose-400";

export function CoverageHeatmap({ data, focus }: { data: SenseCoverage; focus?: string | null }) {
  const gaps = COLS.map((c) => ({ ...c, missing: data.objects.filter((o) => o.indexed && cell(o, c.key).level === 0).length }))
    .filter((c) => c.missing > 0).sort((a, b) => b.missing - a.missing);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-xs">
        <div className="flex items-center gap-2">
          <div className="h-2 w-40 overflow-hidden rounded bg-slate-100">
            <div className="h-2 bg-sky-600" style={{ width: `${(data.indexed / Math.max(data.total, 1)) * 100}%` }} />
          </div>
          <span className="font-semibold text-slate-700">{data.indexed} of {data.total} views indexed</span>
        </div>
        {gaps.length > 0 && <span className="text-slate-500">Biggest gap: <b className="text-slate-700">{gaps[0].label.toLowerCase()}</b> missing on {gaps[0].missing} views — add it in the source and rebuild</span>}
      </div>
      <div className="overflow-auto">
        <table className="w-full border-separate border-spacing-0.5 text-xs">
          <thead>
            <tr>
              <th className="py-1 pr-2 text-left font-semibold text-slate-500">Object</th>
              {COLS.map((c) => <th key={c.key} title={c.hint} className="px-1 font-semibold text-slate-500">{c.label}</th>)}
              <th className="px-1 font-semibold text-slate-500">Grounding</th>
            </tr>
          </thead>
          <tbody>
            {[...data.objects].sort((a, b) => b.score - a.score || a.object.localeCompare(b.object)).map((o) => (
              <tr key={o.fqn} className={focus && focus.toUpperCase() === o.fqn ? "outline outline-2 outline-sky-500" : ""}>
                <td className="whitespace-nowrap py-0.5 pr-2 font-mono text-slate-700">{o.object}</td>
                {COLS.map((c) => { const v = cell(o, c.key); return (
                  <td key={c.key} title={o.indexed ? c.hint : "Not indexed by the latest build"}
                    className={`h-7 min-w-[64px] rounded text-center font-semibold ${shade(v.level)}`}>{o.indexed ? v.text : ""}</td>); })}
                <td className="min-w-[90px] px-1">
                  {o.indexed ? (
                    <div className="flex items-center gap-1">
                      <div className="h-1.5 flex-1 overflow-hidden rounded bg-slate-100"><div className="h-1.5 bg-sky-600" style={{ width: `${o.score * 100}%` }} /></div>
                      <span className="w-8 text-right text-slate-600">{Math.round(o.score * 100)}%</span>
                    </div>
                  ) : <span className="text-slate-400">not indexed</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-slate-400">Read back from the context ({data.semanticViews.length} semantic view also in scope). Gaps are where an agent has
        to guess: a column description or a primary key added to the view, then a rebuild, closes them.</p>
    </div>
  );
}
