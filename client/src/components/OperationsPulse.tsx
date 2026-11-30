import { useQuery } from "../hooks/useQuery";
import { ops } from "../lib/api";
import { money } from "../lib/severity";
import { AskCortex } from "./AskCortex";

const pc = (v: number) => `${(100 * v).toFixed(1)}%`;
const EXC: Record<string, string> = {
  NO_GR: "No goods receipt", QTY: "Quantity mismatch", PRICE: "Price mismatch",
  DUPLICATE: "Duplicate suspected", TAX: "Tax mismatch", NO_PO: "No PO reference",
};

/**
 * The procure-to-pay pulse, read through the governed concepts (Purchase Order Line,
 * Supplier Invoice, Invoice Capture, AP Open Item, Payment). Each live preset links
 * to the scenario it most needs, so the pulse is a starting point for decisions.
 */
export function OperationsPulse({ onNavigate }: { onNavigate?: (page: string) => void }) {
  const q = useQuery(() => ops.pulse(), []);
  if (q.loading || q.error || !q.data) return null;
  const { totals: t, by_company, by_exception, presets } = q.data;
  const maxExc = Math.max(...by_exception.map((c: any) => c.amount_usd), 1);
  const tiles: [string, string, string?, boolean?][] = [
    ["Spend (24 mo)", money(t.spend_usd), `${t.suppliers} golden suppliers`],
    ["On contract", pc(t.on_contract_pct), `${money(t.maverick_usd)} maverick`, t.on_contract_pct < 0.7],
    ["Supplier OTIF", pc(t.otif_pct), `${t.past_due_lines} PO lines past due`, t.otif_pct < 0.85],
    ["Touchless invoices", pc(t.touchless_pct), `${t.invoices.toLocaleString("en-US")} invoices`],
    ["First-pass match", pc(t.first_pass_pct), `${t.open_exceptions} open exceptions`],
    ["Open commitments", money(t.open_commitment_usd), "open PO value"],
    ["Open AP", money(t.open_ap_usd), `${money(t.overdue_ap_usd)} overdue · ${t.blocked_items} blocked`, t.overdue_ap_usd > 0],
    ["Discounts", `${money(t.discount_captured_usd)} / ${money(t.discount_lost_usd)}`, "captured / lost", t.discount_lost_usd > t.discount_captured_usd],
    ["Duplicates", String(t.duplicate_invoices), `${money(t.duplicate_usd)} billed twice`, t.duplicate_invoices > 0],
    ["Sanctioned suppliers", String(t.sanctioned), "screening hits", t.sanctioned > 0],
    ["High-risk spend", money(t.high_risk_spend_usd), `${pc(t.high_risk_spend_usd / t.spend_usd)} of spend`, true],
    ["On-time payment", pc(t.on_time_pay_pct), "of paid invoices"],
  ];

  return (
    <section className="rounded-xl border border-sky-200 bg-gradient-to-br from-sky-50/60 via-white to-indigo-50/40 p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Procure-to-pay pulse — Meridian Industrial</h2>
          <p className="text-xs text-slate-500">
            Read from the Purchase Order Line, Supplier Invoice, Invoice Capture, AP Open Item and Payment representations
            in Business Ontology. Four company codes on SAP ECC and S/4HANA; all data is synthetic.
          </p>
        </div>
        <AskCortex topic="pulse" label="Ask Cortex: where should we act first?"
          suggestions={["Where are we losing the most money in procure-to-pay?", "Which company code needs attention first, and why?", "Which of today's risks should we simulate first?"]} />
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        {tiles.map(([k, v, sub, bad]) => (
          <div key={k} className="rounded-lg border border-slate-200 bg-white p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{k}</p>
            <p className={`mt-0.5 text-xl font-extrabold ${bad ? "text-rose-600" : "text-slate-900"}`}>{v}</p>
            {sub && <p className="text-[11px] text-slate-500">{sub}</p>}
          </div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Invoice exceptions by cause</p>
          {by_exception.map((c: any) => (
            <div key={c.exception} className="mb-1.5">
              <div className="flex justify-between text-xs"><span>{EXC[c.exception] ?? c.exception} · {c.invoices}</span>
                <span className="font-semibold">{money(c.amount_usd)}</span></div>
              <div className="h-2 rounded bg-slate-100"><div className="h-2 rounded bg-amber-500" style={{ width: `${(100 * c.amount_usd) / maxExc}%` }} /></div>
              <div className="text-[10px] text-slate-400">avg {Number(c.avg_days).toFixed(1)} days to resolve</div>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white xl:col-span-2">
          <table className="w-full text-sm">
            <thead><tr className="bg-slate-800 text-left text-xs text-white">
              {["Company code", "Spend", "On contract", "OTIF", "Open commitments", "Open AP", "Overdue", "Blocked"].map((h) =>
                <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>{by_company.map((c: any, i: number) => (
              <tr key={c.company_code} className={i % 2 ? "bg-slate-50" : ""}>
                <td className="px-3 py-1.5 font-medium">{c.company_code} {c.company_name}</td>
                <td className="px-3">{money(c.spend_usd)}</td>
                <td className={`px-3 ${c.on_contract_pct < 0.55 ? "font-semibold text-rose-600" : ""}`}>{pc(c.on_contract_pct)}</td>
                <td className="px-3">{pc(c.otif_pct)}</td>
                <td className="px-3">{money(c.open_commitment_usd)}</td>
                <td className="px-3 font-semibold">{money(c.open_ap_usd)}</td>
                <td className="px-3 text-rose-600">{money(c.overdue_ap_usd)}</td>
                <td className="px-3">{c.blocked_items}</td>
              </tr>))}
            </tbody>
          </table>
        </div>
      </div>

      {onNavigate && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-600">Simulate today's risks:</span>
          {presets.map((p: any) => (
            <button key={p.id} onClick={() => { sessionStorage.setItem("sc.preset", p.id); onNavigate("scenario"); }}
              className="rounded-full border border-sky-300 bg-white px-3 py-1 text-sky-700 hover:bg-sky-50" title={p.why}>{p.label}</button>
          ))}
        </div>
      )}
    </section>
  );
}
