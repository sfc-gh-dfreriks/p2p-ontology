import { useEffect, useMemo, useRef, useState } from "react";
import { ActionCenter, Bullet, type StageItem } from "../components/ScenarioCharts";
import {
  DEFAULT_DISRUPTION, KIND_HINT, KIND_LABEL, useNetwork, useScenario,
} from "../hooks/useScenario";
import { money, pct } from "../lib/severity";
import { STATIC } from "../lib/api";
import { AskCortex } from "../components/AskCortex";
import type { Disruption, DisruptionKind } from "../lib/api";
import { BuiltOn } from "../components/SourceBadge";

/**
 * Build a disruption, run it, and read the consequences bucketed by what each
 * one requires you to do about it.
 */
export default function ScenarioStudio() {
  const { net, presets, error: netError } = useNetwork();
  const { disruption, result, plan, running, error, run } = useScenario();

  const [draft, setDraft] = useState<Disruption>(disruption ?? DEFAULT_DISRUPTION);

  // A preset handed over from the Overview operations pulse ("Simulate today's risks").
  // Read once at mount: both effects below must agree on whether a hand-off is pending.
  const handoff = useRef<string | null>(sessionStorage.getItem("sc.preset"));
  useEffect(() => {
    const p = handoff.current && presets?.find((x) => x.id === handoff.current);
    if (p) { sessionStorage.removeItem("sc.preset"); const d = { ...p }; setDraft(d); run(d); }
  }, [presets]);

  // Run the default scenario once so the page never opens empty — an empty studio
  // makes the reader guess what a scenario even looks like here.
  useEffect(() => {
    // Skip when a preset hand-off is pending, or the default would race it and win.
    if (net && !result && !running && !error && !handoff.current) run(draft);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [net]);

  const targetOptions = useMemo(() => {
    if (!net) return [];
    const spend = new Map<string, number>();
    for (const f of net.flows) if (f.flow_type === "Supply") spend.set(f.source_id, (spend.get(f.source_id) ?? 0) + f.monthly_value);
    switch (draft.kind) {
      case "country": {
        const m = new Map<string, { n: number; v: number; name: string }>();
        for (const n of net.nodes.filter((x) => x.node_type === "Supplier")) {
          const c = n.country_code ?? "";
          const cur = m.get(c) ?? { n: 0, v: 0, name: n.country };
          cur.n += (n.suppliers ?? []).length; cur.v += spend.get(n.node_id) ?? 0; m.set(c, cur);
        }
        return [...m.entries()].sort((a, b) => b[1].v - a[1].v)
          .map(([c, x]) => ({ id: c, label: `${c} · ${x.name} · ${x.n} suppliers · ${money(x.v)}/mo` }));
      }
      case "price":
        return [
          ...net.categories.map((c) => ({ id: c.category, label: `Category · ${c.category}` })),
          ...net.material_groups.map((m) => ({ id: m.material_group, label: `${m.material_group} · ${m.material_group_text} (${m.category})` })),
        ];
      case "capture":
        return [{ id: "ALL", label: "All company codes" },
          ...net.nodes.filter((n) => n.node_type === "Company Code").map((n) => ({ id: n.company_code ?? "", label: `${n.company_code} · ${n.node_name}` }))];
      default:
        return net.nodes.filter((n) => n.node_type === "Supplier")
          .sort((a, b) => (spend.get(b.node_id) ?? 0) - (spend.get(a.node_id) ?? 0))
          .map((n) => ({ id: n.node_id, label: `${n.node_name} · ${n.country_code}${n.risk_level ? ` · ${n.risk_level}` : ""}${n.sanctions_hit ? " · SANCTIONS" : ""} · ${money(spend.get(n.node_id) ?? 0)}/mo` }));
    }
  }, [net, draft.kind]);

  // Changing kind invalidates the target list, so reset to a sensible first option
  // rather than leaving an id that the server will reject.
  const setKind = (kind: DisruptionKind) => {
    const first: Record<DisruptionKind, string[]> = {
      supplier: ["SUP-186893310"], sanctions: ["SUP-186893310"], country: ["CN"],
      price: ["RM-COPPER"], capture: ["ALL"],
    };
    setDraft((d) => ({
      ...d, kind, targets: first[kind], suppliers: undefined,
      severity: kind === "price" ? 0.2 : kind === "country" ? 0.5 : 1,
      durationDays: kind === "capture" ? 10 : kind === "price" ? 90 : d.durationDays,
      label: undefined,
    }));
  };

  const stages = useMemo<{ name: string; hint: string; items: StageItem[] }[]>(() => {
    if (!result || !plan) return [];

    const disrupted: StageItem[] = result.origin.map((o) => ({
      key: `o-${o.node_id}`, title: o.node_name,
      subtitle: result.disruption.kind === "price" ? `${money(o.valueAtRisk)} cost increase`
        : `${Math.round(o.impairment * 100)}% down for ${o.daysExposed}d`,
      value: o.valueAtRisk, tone: "bad",
    }));

    // A plant whose category buffer outlasts the event needs monitoring, not action;
    // mixing the two hides the items that are genuinely urgent.
    const buffered: StageItem[] = [];
    const atRisk: StageItem[] = [];
    for (const n of result.impaired) {
      const item: StageItem = {
        key: `i-${n.node_id}`, title: n.node_name,
        subtitle: n.node_type === "Company Code" ? `${money(n.valueAtRisk)} commitments + AP exposed`
          : n.bufferDays != null ? `${n.bufferDays}d buffer, exposed ${n.daysExposed}d` : n.causedBy,
        value: n.valueAtRisk,
        tone: n.valueAtRisk > 0 ? "warn" : "ok",
      };
      (n.valueAtRisk > 0 || n.node_type === "Company Code" ? atRisk : buffered).push(item);
    }
    const blocks: StageItem[] = plan.paymentBlocks.map((b) => ({
      key: `b-${b.supplierId}`, title: `Payment block · ${b.supplierName}`,
      subtitle: `${b.reason} · CC ${b.companyCodes.join(", ")}`, value: b.openApUsd, tone: "warn",
    }));
    const mitigated: StageItem[] = [...blocks, ...plan.reroutes.map((r, i) => ({
      key: `r-${r.line_id}-${i}`, title: `${r.materialGroupText} → ${r.toSupplierName}`,
      subtitle: `plant ${r.plant} · ${money(r.monthlyValueMoved)}/mo · contract ${r.contractId}`,
      value: plan.summary.kind === "price" ? r.savings ?? 0 : r.valueProtected, tone: "ok" as const,
    }))];

    const stuck: StageItem[] = plan.unmitigable.map((u, i) => ({
      key: `u-${u.line_id}-${i}`, title: u.reason === "ADVICE" ? "Operational action" : `${u.materialGroupText} · plant ${u.plant}`,
      subtitle: u.reason === "ADVICE" ? u.detail : `${u.supplierName} · ${u.reason}`, value: u.valueAtRisk, tone: "bad",
    }));

    return [
      { name: "Disrupted", hint: "hit directly by the event", items: disrupted },
      { name: "Exposed", hint: "plants and company codes taking the hit", items: atRisk },
      { name: "Buffered", hint: "category buffer covers the whole event", items: buffered },
      { name: "Mitigated", hint: "payment block or contracted alternate", items: mitigated },
      { name: "Unmitigable", hint: "needs a decision, not a reroute", items: stuck },
    ];
  }, [result, plan, net]);

  const isPrice = draft.kind === "price";

  return (
    <div className="space-y-4">
      <BuiltOn walks="Network found by walking Purchase Order Line -is placed with-> Supplier and -is ordered for-> Plant -belongs to-> Company Code; buffers are Spend Category properties; alternates come from Purchase Order Line -is released against-> Contract." />
      {netError && (
        <div className="rounded border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          Could not load the network: {netError}
          <div className="mt-1 text-xs">Run <code>npm run export-network</code> to rebuild
            <code className="ml-1">data/p2p_network.json</code>.</div>
        </div>
      )}

      {STATIC && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs
                        leading-relaxed text-slate-700">
          <b>Public build.</b> The preset scenarios below are pre-computed and fully
          explorable, including the ripple animation and the mitigation plan. Building a
          custom disruption with the sliders needs the live app — the simulation runs
          server-side.
        </div>
      )}

      {/* presets */}
      {presets && presets.length > 0 && (
        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Start from a scenario
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {presets.map((p) => {
              const active = disruption?.label === p.label;
              return (
                <button key={p.id}
                  onClick={() => { const d = { ...p }; setDraft(d); run(d); }}
                  className={`rounded-lg border p-2.5 text-left transition
                    ${active ? "border-sky-400 bg-sky-50" : "border-gray-200 hover:bg-slate-50"}`}>
                  <div className="text-xs font-semibold text-slate-800">
                    {p.source === "p2p-pulse" && <span className="mr-1.5 rounded bg-sky-600 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">Live · pulse</span>}
                    {p.label}</div>
                  <div className="mt-0.5 text-[11px] leading-tight text-slate-500">{p.blurb}</div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* builder */}
      <div className="rounded-lg border border-gray-200 bg-white p-4">
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex flex-col text-xs text-slate-500">
            Disruption type
            <select value={draft.kind}
              onChange={(e) => setKind(e.target.value as DisruptionKind)}
              className="mt-1 w-52 rounded border border-gray-300 px-2 py-1 text-sm">
              {(net?.kinds ?? []).map((k) => (
                <option key={k} value={k}>{KIND_LABEL[k] ?? k}</option>
              ))}
            </select>
          </label>

          <label className="flex flex-col text-xs text-slate-500">
            {draft.kind === "country" ? "Country" : draft.kind === "price" ? "Material group or category"
              : draft.kind === "capture" ? "Company code" : "Supplier"}
            <select value={draft.targets[0] ?? ""}
              onChange={(e) => setDraft((d) => ({ ...d, targets: [e.target.value], suppliers: undefined, label: undefined }))}
              className="mt-1 w-80 rounded border border-gray-300 px-2 py-1 text-sm">
              {targetOptions.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </select>
          </label>

          <label className="flex flex-col text-xs text-slate-500">
            {isPrice
              ? `Price increase +${Math.round(draft.severity * 100)}%`
              : `Severity ${Math.round(draft.severity * 100)}%`}
            <input type="range" min={5} max={isPrice ? 60 : 100} step={5}
              disabled={draft.kind === "sanctions"}
              value={Math.round(draft.severity * 100)}
              onChange={(e) => setDraft((d) => ({ ...d, severity: Number(e.target.value) / 100 }))}
              className="mt-2 w-36" />
          </label>

          <label className="flex flex-col text-xs text-slate-500">
            Duration {draft.durationDays} days
            <input type="range" min={5} max={180} step={5} value={draft.durationDays}
              onChange={(e) => setDraft((d) => ({ ...d, durationDays: Number(e.target.value) }))}
              className="mt-2 w-40" />
          </label>

          <button onClick={() => run(draft)} disabled={running || !draft.targets.length}
            className="rounded bg-sky-600 px-4 py-1.5 text-sm font-medium text-white
                       hover:bg-sky-700 disabled:opacity-50">
            {running ? "Simulating…" : "Run scenario"}
          </button>
        </div>

        <div className="mt-2 text-[11px] leading-relaxed text-slate-500">
          {KIND_HINT[draft.kind]}
        </div>

        {/* Duration is the control that changes the answer most, because inventory
            absorbs short events entirely. Saying so beats leaving it to be discovered. */}
        {net && draft.kind !== "price" && draft.kind !== "capture" && (
          <div className="mt-2 rounded bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
            Spend-category buffers:{" "}
            {net.categories.map((c) => <span key={c.category} className="mr-2"><b>{c.category}</b> {c.buffer_days}d</span>)}
            — events shorter than a category's buffer never reach production.
          </div>
        )}

        {error && (
          <div className="mt-3 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {error}
          </div>
        )}
      </div>

      {/* headline numbers */}
      {result && plan && disruption && (
        <div className="flex justify-end">
          <AskCortex topic="scenario" args={{ disruption }} label="Ask Cortex: what does this cost us?"
            suggestions={["Which plants and company codes are most exposed?", "Which contracted alternates matter most here?", "How does duration change the cost?"]} />
        </div>
      )}
      {result && plan && (
        <>
          <div className="grid grid-cols-6 gap-3">
            {[
              [result.disruption.kind === "price" ? "Cost increase" : result.disruption.kind === "capture" ? "Discounts lost" : "Supply at risk",
               money(result.totals.valueAtRisk), `${pct(result.totals.pctOfNetwork, 1)} of monthly spend`],
              ...(result.disruption.kind === "capture" ? [
                ["Invoice backlog", money(result.totals.invoiceBacklogUsd), `${result.disruption.durationDays} days unprocessed`],
                ["Paid late", money(result.totals.latePaymentsUsd), `${result.totals.suppliersOnHoldRisk} suppliers at hold risk`],
              ] : [
                ["Open commitments", money(result.totals.openCommitmentAtRisk), `${result.totals.suppliersAffected} suppliers`],
                ["Unpaid AP", money(result.totals.unpaidAtRisk), `${money(result.totals.discountAtRisk)} discounts at risk`],
              ]),
              ["Ripple", `${result.totals.plantsImpaired} plants`,
               `${result.totals.companyCodesAffected} company codes · ${result.totals.linesAffected} lines`],
              [result.disruption.kind === "price" ? "Cost avoided" : "Protected", money(plan.summary.valueProtected),
               `${pct(plan.summary.protectedPct, 1)} · ${plan.reroutes.length} reroutes · ${plan.paymentBlocks.length} blocks`],
              ["Still exposed", money(plan.summary.valueUnprotected),
               `${plan.unmitigable.length} item${plan.unmitigable.length === 1 ? "" : "s"}`],
            ].map(([label, big, sub]) => (
              <div key={label} className="rounded-lg border border-gray-200 bg-white px-4 py-3">
                <div className="text-xl font-bold text-slate-800">{big}</div>
                <div className="text-xs uppercase tracking-wide text-slate-400">{label}</div>
                <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>
              </div>
            ))}
          </div>

          <div>
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              What this means, by what it needs from you
            </div>
            <ActionCenter stages={stages} />
          </div>

          {/* alternate state, as bullet charts rather than gauges */}
          {net && (
            <div className="grid grid-cols-2 gap-4">
              <div className="rounded-lg border border-gray-200 bg-white p-4">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Contract headroom used by the plan
                </div>
                <div className="mt-3">
                  {plan.headroomAfter.length === 0 && <div className="text-xs text-slate-400">No alternate takes volume in this scenario.</div>}
                  {plan.headroomAfter.slice(0, 10).map((h) => (
                    <Bullet key={`${h.supplierId}-${h.materialGroup}-${h.companyCode}`}
                      label={`${h.supplierName} · ${h.materialGroup} · CC ${h.companyCode}`}
                      value={100 * h.moved / Math.max(h.headroomBefore, 1)} max={110} band={[0, 70]} target={100} danger={95}
                      format={(n) => `${n.toFixed(0)}% of ${money(h.headroomBefore)}`} />
                  ))}
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  share of each contract's monthly headroom the reroutes consume · marker = full
                </div>
              </div>

              <div className="rounded-lg border border-gray-200 bg-white p-4">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Category buffer against this event
                </div>
                <div className="mt-3">
                  {net.categories.map((c) => (
                    <Bullet key={c.category} label={c.category} value={c.buffer_days}
                      max={Math.max(60, draft.durationDays)} target={draft.durationDays}
                      format={(n) => `${Math.round(n)}d`} />
                  ))}
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  marker = event duration ({draft.durationDays}d). Bars short of the marker run out before it ends.
                </div>
              </div>
            </div>
          )}

          <div className="rounded-lg border border-gray-200 bg-white p-4 text-[11px] leading-relaxed text-slate-500">
            <span className="font-semibold text-slate-600">How this is calculated.</span>{" "}
            {result.assumptions.join(" ")}
          </div>
        </>
      )}
    </div>
  );
}
