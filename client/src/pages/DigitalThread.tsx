import { useEffect, useMemo, useState } from "react";
import { useQuery } from "../hooks/useQuery";
import { thread } from "../lib/api";
import { money } from "../lib/severity";
import { AskCortex } from "../components/AskCortex";
import { ArrowDown } from "lucide-react";
import { BuiltOn } from "../components/SourceBadge";

const WHY_TONE: Record<string, string> = {
  "Sanctioned supplier": "bg-red-100 text-red-700",
  "Duplicate invoice": "bg-rose-100 text-rose-700",
  "Invoice exception": "bg-amber-100 text-amber-700",
  "High-risk supplier": "bg-orange-100 text-orange-700",
  "Open commitment": "bg-sky-100 text-sky-700",
  Completed: "bg-emerald-100 text-emerald-700",
};
const RISK_TONE: Record<string, string> = {
  CRITICAL: "bg-red-100 text-red-700", HIGH: "bg-orange-100 text-orange-700",
  MEDIUM: "bg-amber-100 text-amber-700", LOW: "bg-emerald-100 text-emerald-700",
};
const pill = (v: string, tone?: string) =>
  <span className={`rounded px-2 py-0.5 text-xs font-semibold ${tone ?? "bg-slate-100 text-slate-600"}`}>{v}</span>;
const pc = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(100 * v)}%`);

/** One step of the chain: the governed concept, the instance, and the relationship that led here. */
function Step({ cls, rel, title, sub, children, tone = "border-sky-200" }: {
  cls: string; rel?: string; title: string; sub?: string; children?: React.ReactNode; tone?: string;
}) {
  return (
    <>
      {rel && (
        <div className="flex items-center gap-2 py-1 pl-6 font-mono text-[11px] text-indigo-500">
          <ArrowDown className="h-4 w-4" /> {rel}
        </div>
      )}
      <div className={`rounded-lg border ${tone} bg-white px-4 py-2 shadow-sm`}>
        <p className="text-[10px] font-semibold uppercase tracking-wide text-sky-600">{cls}</p>
        <p className="font-semibold text-slate-800">{title}</p>
        {sub && <p className="text-xs text-slate-500">{sub}</p>}
        {children}
      </div>
    </>
  );
}

function Trace({ tr }: { tr: any }) {
  const p = tr.po_line;
  return (
    <div className="max-w-3xl">
      {tr.requisition && (
        <Step cls="Requisition" title={tr.requisition.entity_id}
          sub={`${tr.requisition.requester} · ${tr.requisition.channel} · created ${tr.requisition.created_date}, approved in ${tr.requisition.approval_days} d · ${tr.requisition.status}`} />
      )}
      {tr.sourcing_event && (
        <Step cls="Sourcing Event" rel={tr.requisition ? "Requisition … Sourcing Event -awards-> Contract" : undefined}
          title={`${tr.sourcing_event.entity_id} · ${tr.sourcing_event.event_type}`}
          sub={`awarded ${tr.sourcing_event.awarded_date} · ${tr.sourcing_event.bidders} bidders · ${money(tr.sourcing_event.savings_usd)} saved (${tr.sourcing_event.savings_pct}%)`} />
      )}
      {tr.contract && (
        <Step cls="Contract" rel={tr.sourcing_event ? "Sourcing Event -awards-> Contract" : undefined}
          title={tr.contract.entity_id}
          sub={`${tr.contract.supplier_name} · valid ${tr.contract.valid_from} → ${tr.contract.valid_to} · ${tr.contract.is_active ? "active" : "inactive"} · target ${money(tr.contract.target_value)}`} />
      )}
      <Step cls="Purchase Order Line" tone="border-indigo-300"
        rel={tr.contract ? "Purchase Order Line -is released against-> Contract" : tr.requisition ? "Requisition -is converted to-> Purchase Order Line" : undefined}
        title={`${p.entity_id} · ${p.description}`}
        sub={`${p.source_system} · ${p.quantity} ${p.uom} × $${Number(p.net_price).toFixed(2)} = ${money(p.net_value_usd)} · ordered ${p.po_date}, due ${p.delivery_date}`}>
        <div className="mt-1 flex flex-wrap gap-1 text-[11px]">
          {pill(`-is placed with-> ${p.supplier_name}`, "bg-violet-100 text-violet-700")}
          {pill(`-is ordered for-> plant ${p.plant} (CC ${p.company_code})`, "bg-slate-100 text-slate-700")}
          {pill(`${p.material_group} · ${p.category}`)}
          {pill(p.on_contract ? "on contract" : "maverick", p.on_contract ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700")}
          {p.open_commitment_usd > 0 && pill(`${money(p.open_commitment_usd)} open`, "bg-sky-100 text-sky-700")}
          {!p.is_otif && p.days_late_delivery > 0 && pill(`${p.days_late_delivery} d late`, "bg-rose-100 text-rose-700")}
        </div>
      </Step>
      {(tr.goods_receipts ?? []).length > 0 && (
        <Step cls={`Goods Receipt × ${tr.goods_receipts.length}`} rel="Goods Receipt -receives-> Purchase Order Line"
          title={tr.goods_receipts.map((g: any) => g.entity_id).join(", ")}
          sub={tr.goods_receipts.map((g: any) => `${g.posting_date}: ${g.quantity} (mvt ${g.movement_type})`).join(" · ")} />
      )}
      {(tr.invoices ?? []).map((inv: any) => (
        <div key={inv.entity_id}>
          {inv.capture && (
            <Step cls="Invoice Capture" rel="Invoice Capture -is posted as-> Supplier Invoice"
              title={`${inv.capture.entity_id} · ${inv.capture.channel}`}
              sub={`received ${inv.capture.received_date} · ${inv.capture.status} · ${inv.capture.touchless ? "touchless" : "manual touch"}` +
                   (inv.capture.primary_exception ? ` · exception ${inv.capture.primary_exception} (${inv.capture.exception_days} d)` : "") +
                   (inv.capture.duplicate_prevented ? " · duplicate prevented" : "")} />
          )}
          <Step cls="Supplier Invoice" rel="Supplier Invoice -bills-> Purchase Order Line"
            tone={inv.is_duplicate ? "border-rose-300" : "border-sky-200"}
            title={`${inv.entity_id} · ${inv.supplier_invoice_ref} · ${money(inv.amount_usd)}`}
            sub={`invoiced ${inv.invoice_date}, posted ${inv.posting_date}, due ${inv.due_date} · ${inv.match_status}` +
                 (inv.first_pass_match ? " · first-pass match" : "") + (inv.payment_block ? ` · payment block ${inv.payment_block}` : "")}>
            <div className="mt-1 flex flex-wrap gap-1 text-[11px]">
              {inv.is_duplicate && pill("DUPLICATE", "bg-rose-100 text-rose-700")}
              {inv.discount_captured_usd > 0 && pill(`${money(inv.discount_captured_usd)} discount captured`, "bg-emerald-100 text-emerald-700")}
              {inv.discount_lost_usd > 0 && pill(`${money(inv.discount_lost_usd)} discount lost`, "bg-rose-100 text-rose-700")}
            </div>
          </Step>
          {(inv.ap_items ?? []).map((a: any) => (
            <Step key={a.entity_id} cls="AP Open Item" rel="AP Open Item -is open for-> Supplier Invoice" tone="border-amber-300"
              title={`${a.entity_id} · ${money(a.amount_usd ?? a.open_amount_usd ?? 0)}`}
              sub={Object.entries(a).filter(([k]) => !["entity_id"].includes(k)).slice(0, 6).map(([k, v]) => `${k} ${v}`).join(" · ")} />
          ))}
          {(inv.payments ?? []).map((pm: any) => (
            <Step key={pm.entity_id} cls="Payment" rel="Payment -settles-> Supplier Invoice" tone="border-emerald-300"
              title={`${pm.entity_id} · ${money(pm.amount_usd)} · ${pm.method}`}
              sub={`run ${pm.run_date}, value ${pm.value_date} · ${pm.bank_reference} · seen in ${pm.seen_in}` +
                   (inv.paid_on_time === false ? " · paid late" : "")} />
          ))}
        </div>
      ))}
      {!(tr.invoices ?? []).length && (
        <p className="mt-3 rounded bg-slate-50 p-2 text-xs text-slate-500">No supplier invoice bills this PO line yet.</p>
      )}
    </div>
  );
}

export default function DigitalThread() {
  const s = useQuery(() => thread.summary(), []);
  const sup = useQuery(() => thread.suppliers(), []);
  const [tab, setTab] = useState<"thread" | "suppliers">("thread");
  const [why, setWhy] = useState<string>("Sanctioned supplier");
  const [po, setPo] = useState("");
  const [tr, setTr] = useState<any>(null);

  const chains = useMemo(() => (s.data?.chains ?? []).filter((c: any) => !why || c.why === why), [s.data, why]);
  useEffect(() => { if (chains.length && !chains.some((c: any) => c.po_line_id === po)) setPo(chains[0].po_line_id); }, [chains]);
  useEffect(() => { if (po) thread.po(po).then(setTr).catch(() => setTr(null)); }, [po]);

  if (s.loading) return <div className="h-64 animate-pulse rounded-xl bg-slate-100" />;
  if (s.error) return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">{s.error}</div>;
  const d = s.data;
  const whys: Record<string, number> = d.kpis.chains_by_why;

  return (
    <div className="space-y-6">
      <BuiltOn walks="Walks Requisition -is converted to-> Purchase Order Line -is released against-> Contract <-awards- Sourcing Event; Goods Receipt -receives-> and Supplier Invoice -bills-> PO Line; Invoice Capture -is posted as->, AP Open Item -is open for-> and Payment -settles-> Supplier Invoice." />
      <div className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <div className="text-sm text-slate-600">
          <p>The procure-to-pay digital thread is the governed domain, not a report: every requisition, contract, PO line,
            goods receipt, captured invoice, AP item and payment is an instance of a governed concept, and the chain
            between them is the governed relationships. <i>"Which payment settled this PO, and was it billed twice?"</i> is
            answered by traversal across SAP ECC and S/4HANA documents.</p>
          <p className="mt-1 text-xs text-slate-400">{d.note}</p>
        </div>
        <AskCortex topic="thread" label="Ask Cortex: assess the thread"
          suggestions={["Where does the thread break most often, and what does it cost?", "Is there a supplier pattern behind duplicate invoices?", "Which open commitments are most at risk?"]} />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {[["PO lines indexed", d.kpis.po_lines_indexed], ["Spend", money(d.kpis.spend_usd)],
          ["Open commitments", money(d.kpis.open_commitment_usd)], ["Sanctioned suppliers", d.kpis.sanctioned_suppliers],
          ["Duplicate invoices", d.kpis.duplicate_invoices], ["Open exceptions", d.kpis.open_exceptions]].map(([k, v]) => (
          <div key={k as string} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{k}</p>
            <p className="mt-1 text-2xl font-extrabold text-slate-900">{v}</p>
          </div>
        ))}
      </div>

      <div className="flex gap-2">
        {([["thread", "PO line thread"], ["suppliers", "Supplier 360 watchlist"]] as const).map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)}
            className={`rounded-lg px-4 py-1.5 text-sm font-medium ${tab === id ? "bg-slate-800 text-white" : "border border-slate-300 bg-white text-slate-600"}`}>
            {label}</button>
        ))}
      </div>

      {tab === "thread" && (
        <section className="grid gap-5 rounded-xl border border-slate-200 bg-white p-5 xl:grid-cols-[2fr_3fr]">
          <div>
            <h3 className="font-bold text-slate-900">Pick a PO line</h3>
            <div className="my-2 flex flex-wrap gap-1">
              {Object.entries(whys).map(([w, n]) => (
                <button key={w} onClick={() => setWhy(w)}
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${why === w ? "ring-2 ring-slate-700 " : ""}${WHY_TONE[w] ?? "bg-slate-100"}`}>
                  {w} · {n}</button>
              ))}
            </div>
            <div className="max-h-[560px] overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-800 text-left text-xs text-white"><tr>
                  {["PO line", "Supplier", "Plant", "Value", "Stage"].map((h) => <th key={h} className="px-2 py-1.5 font-medium">{h}</th>)}</tr></thead>
                <tbody>{chains.map((c: any, i: number) => (
                  <tr key={c.po_line_id} onClick={() => setPo(c.po_line_id)}
                    className={`cursor-pointer ${c.po_line_id === po ? "bg-sky-100" : i % 2 ? "bg-slate-50" : ""} hover:bg-sky-50`}>
                    <td className="px-2 py-1 font-mono text-xs">{c.po_line_id}</td>
                    <td className="px-2 text-xs">{c.supplier_name}</td>
                    <td className="px-2 text-xs">{c.plant}</td>
                    <td className="px-2 text-xs font-semibold">{money(c.net_value_usd)}</td>
                    <td className="px-2 text-xs">{c.chain_stage}</td>
                  </tr>))}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <h3 className="font-bold text-slate-900">Thread for {po}</h3>
              {po && <AskCortex compact topic="po" args={{ po }} label="Analyse this PO line" />}
            </div>
            {tr ? <Trace tr={tr} /> : <p className="text-sm text-slate-500">Loading trace…</p>}
          </div>
        </section>
      )}

      {tab === "suppliers" && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="font-bold text-slate-900">Supplier 360 watchlist</h3>
              <p className="text-xs text-slate-500">Golden Supplier records with risk, performance and exposure rolled up across ERPs: Purchase Order Line -is placed with-&gt; Supplier, AP Open Item -is open for-&gt; Supplier Invoice.</p>
            </div>
            <AskCortex compact topic="supplier" label="Ask Cortex about the watchlist" />
          </div>
          <div className="max-h-[640px] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-800 text-left text-xs text-white"><tr>
                {["Supplier", "Country", "Risk", "Sanctions", "Spend", "On contract", "OTIF", "First pass", "Paid on time", "ERP records", "Open commitments", "Open AP", ""].map((h) =>
                  <th key={h} className="px-2 py-1.5 font-medium">{h}</th>)}</tr></thead>
              <tbody>{(sup.data ?? []).map((x: any, i: number) => (
                <tr key={x.entity_id} className={i % 2 ? "bg-slate-50" : ""}>
                  <td className="px-2 py-1 font-medium">{x.entity_name}<div className="font-mono text-[10px] text-slate-400">{x.entity_id}</div></td>
                  <td className="px-2">{x.country}</td>
                  <td className="px-2">{pill(x.risk_level, RISK_TONE[x.risk_level])}</td>
                  <td className="px-2">{x.sanctions_hit ? pill("HIT", "bg-red-600 text-white") : "—"}</td>
                  <td className="px-2 font-semibold">{money(x.spend_usd)}</td>
                  <td className="px-2">{pc(x.on_contract_usd / Math.max(x.spend_usd, 1))}</td>
                  <td className="px-2">{pc(x.otif_rate)}</td>
                  <td className="px-2">{pc(x.first_pass_rate)}</td>
                  <td className="px-2">{pc(x.paid_on_time_rate)}</td>
                  <td className="px-2">{x.erp_vendor_records}</td>
                  <td className="px-2">{money(x.open_commitment_usd)}</td>
                  <td className="px-2">{money(x.open_ap_usd)}</td>
                  <td className="px-2"><AskCortex compact topic="supplier" args={{ supplier: x.entity_id }} label="Analyse" /></td>
                </tr>))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 font-bold text-slate-900">Governed concepts on the thread</h3>
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-xs uppercase text-slate-500"><th className="py-1">Concept</th><th>Parent</th><th>Instances</th></tr></thead>
            <tbody>{d.classes.map((c: any) => (
              <tr key={c.class_name} className="border-b border-slate-100">
                <td className="py-1.5 font-medium">{c.class_name}</td>
                <td>{c.parent_class_name ?? "—"}</td><td>{Number(c.instances ?? 0).toLocaleString("en-US")}</td></tr>))}
            </tbody>
          </table>
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 font-bold text-slate-900">Governed relationships</h3>
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-xs uppercase text-slate-500"><th className="py-1">Relationship</th><th>Domain → Range</th><th>Edges</th></tr></thead>
            <tbody>{d.relations.map((r: any) => (
              <tr key={r.rel_name + r.domain_class} className="border-b border-slate-100">
                <td className="py-1.5 font-mono text-xs">{r.rel_name}</td><td>{r.domain_class} → {r.range_class}</td>
                <td>{Number(r.edges).toLocaleString("en-US")}</td></tr>))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
