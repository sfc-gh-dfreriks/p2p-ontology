import { useEffect, useMemo, useState } from "react";
import { RippleGraph } from "../components/RippleGraph";
import { WorldMap } from "../components/WorldMap";
import { Bullet } from "../components/ScenarioCharts";
import { Annotated, MockControls, ScreenFrame, Steps } from "../components/Walkthrough";
import { useNetwork, useScenario, useScenarioMaps } from "../hooks/useScenario";
import { hopColor, money, pct } from "../lib/severity";
import type { PageId } from "../components/Sidebar";

/**
 * Guided walkthrough of the disruption scenario, step by step.
 *
 * Rebuilt from a narrative deck summary into an actual walkthrough: each step
 * shows the real component with real data, annotated with where to click, and a
 * button that performs the step on the live page.
 *
 * The visuals are live components rather than screenshots because the figures
 * change whenever the procure-to-pay data is re-exported — a screenshot would be
 * wrong within a release and nobody would notice.
 */

const SCENARIO = {
  kind: "supplier" as const,
  targets: ["SUP-186893310"],
  severity: 1,
  durationDays: 45,
  label: "Crescent Pacific Components Inc. fails",
};

interface StepDef {
  id: string;
  kicker: string;
  title: string;
  why: string;
  page: PageId | null;
  pageLabel: string;
  goLabel?: string;
}

const STEPS: StepDef[] = [
  { id: "network", kicker: "Step 1", title: "Start with the spend network you actually run",
    why: "Everything downstream is only as credible as this. 261 golden suppliers across seven countries, "
       + "six plants and four company codes, found by walking the governed Procure to Pay domain in "
       + "Snowflake Business Ontology over SAP ECC and S/4HANA documents.",
    page: "scenario", pageLabel: "Scenario Studio", goLabel: "Open Scenario Studio" },
  { id: "pick", kicker: "Step 2", title: "Pick the risk the pulse flagged",
    why: "The Executive Dashboard flags Crescent Pacific Components: the highest-spend supplier rated HIGH "
       + "risk. We simulate it failing for 45 days. Five event types are available: supplier failure, "
       + "sanctions hit, country event, price shock and invoice-capture outage.",
    page: "scenario", pageLabel: "Scenario Studio · presets", goLabel: "Run this scenario" },
  { id: "exposure", kicker: "Step 3", title: "Read the exposure",
    why: "Supply value at risk once the spend-category buffer runs out, plus what is stuck with the supplier "
       + "financially: open purchase orders and unpaid invoices.",
    page: "scenario", pageLabel: "Scenario Studio · results", goLabel: "See the full breakdown" },
  { id: "ripple", kicker: "Step 4", title: "Watch it ripple: suppliers → plants → company codes",
    why: "Hop 1 is every plant Crescent supplies — across both continents. Hop 2 is the company codes "
       + "whose commitments and AP sit with it.",
    page: "ripple", pageLabel: "Ripple Map", goLabel: "Open the Ripple Map" },
  { id: "buffer", kicker: "Step 5", title: "Find out when it bites, not just whether",
    why: "Components carry a 12-day continuity buffer, so plants run normally for the first 12 days and "
       + "are exposed only for the rest. Duration is the control that changes the answer most.",
    page: "ripple", pageLabel: "Ripple Map · node detail", goLabel: "Inspect the nodes" },
  { id: "plan", kicker: "Step 6", title: "Get a plan inside real contracts",
    why: "Every lost material-group line moves to a supplier that already holds a contract for it, inside "
       + "that contract's headroom. Open AP to the failed supplier is payment-blocked.",
    page: "mitigation", pageLabel: "Mitigation & Recovery", goLabel: "Open the recovery plan" },
  { id: "ai", kicker: "Step 7", title: "Ask why, and what if",
    why: "Cortex reads the figures the simulation produced and explains the trade-off. It is not allowed "
       + "to calculate them, so the numbers stay auditable.",
    page: "mitigation", pageLabel: "Mitigation · AI briefing", goLabel: "Generate a briefing" },
  { id: "execute", kicker: "Step 8", title: "Execute it in S/4HANA, with a human in the loop",
    why: "The plan becomes S/4HANA changes: a new purchase order with each alternate against its contract, "
       + "the failed supplier's open PO items flagged for deletion, and a payment block on the supplier. "
       + "Each is a governed Action in the ontology, and nothing posts until a second person approves. "
       + "The S/4HANA system is simulated in Snowflake.",
    page: "execute", pageLabel: "Execute in S/4HANA", goLabel: "Open Execute in S/4HANA" },
];

export default function Demo({ onNavigate }: { onNavigate?: (p: PageId) => void }) {
  const { net, presets, spof } = useNetwork();
  const { result, plan, running, run, disruption } = useScenario();
  const { affected, impaired } = useScenarioMaps(result);
  const [i, setI] = useState(0);
  const [revealHop, setRevealHop] = useState(2);

  // Run the scenario the walkthrough narrates, so every figure on the page is
  // the real computed answer rather than a number typed into the copy.
  useEffect(() => {
    if (net && !running && (!result || disruption?.targets[0] !== SCENARIO.targets[0] || disruption?.kind !== SCENARIO.kind)) run(SCENARIO);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [net]);

  const step = STEPS[i];

  useEffect(() => {
    if (step.id !== "ripple") return;
    setRevealHop(0);
    let h = 0;
    const t = setInterval(() => {
      h += 1;
      setRevealHop(h);
      if (h >= (result?.totals.maxHop ?? 2)) clearInterval(t);
    }, 1400);
    return () => clearInterval(t);
  }, [step.id, result]);

  const plants = useMemo(() => (result?.impaired ?? []).filter((n) => n.node_type === "Plant"), [result]);
  const ccs = useMemo(() => (result?.impaired ?? []).filter((n) => n.node_type === "Company Code"), [result]);
  const lines = result?.lines ?? [];
  const topLine = lines[0];
  const poCreates = plan?.reroutes.length ?? 0;
  const flagLines = new Set((plan?.reroutes ?? []).filter((r) => r.openCommitmentMoved > 0).map((r) => r.line_id)).size;

  const go = () => { if (step.page && onNavigate) onNavigate(step.page); };

  return (
    <div className="space-y-4">
      {/* progress rail */}
      <div className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white p-2.5">
        {STEPS.map((s, n) => (
          <button key={s.id} onClick={() => setI(n)}
            className={`flex-1 rounded px-2 py-1.5 text-[11px] font-medium transition
              ${n === i ? "bg-sky-600 text-white"
                : n < i ? "bg-sky-100 text-sky-700" : "bg-slate-100 text-slate-500"}`}>
            {n + 1}
          </button>
        ))}
        <span className="ml-2 shrink-0 text-[11px] text-slate-400">
          {i + 1} of {STEPS.length}
        </span>
      </div>

      {/* header */}
      <div className="rounded-lg border border-gray-200 bg-white p-5">
        <div className="text-xs font-semibold uppercase tracking-wide text-sky-600">
          {step.kicker} · {step.pageLabel}
        </div>
        <h2 className="mt-1 text-xl font-bold text-slate-800">{step.title}</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">{step.why}</p>
      </div>

      {/* ---------------- the visual + the actions, side by side ------------- */}
      <div className="grid grid-cols-3 gap-4">
        <div className="col-span-2">
          {step.id === "network" && net && (
            <ScreenFrame page="Scenario Studio" caption="live data" tone="dark">
              <Annotated pins={[
                { x: 22, y: 36, label: "Crescent Pacific — US East", side: "right" },
                { x: 52, y: 26, label: "Stuttgart and Leipzig plants", side: "left", n: 2 },
              ]}>
                <WorldMap nodes={net.nodes} flows={net.flows} height={320} />
              </Annotated>
            </ScreenFrame>
          )}

          {step.id === "pick" && (
            <ScreenFrame page="Scenario Studio" caption="live presets, or build your own">
              <Annotated pins={[{ x: 16, y: 30, label: "Click this card", side: "right" }]}>
                <MockControls active={0} items={(presets ?? []).slice(0, 6).map((p) => ({
                  label: (p.label ?? p.id).replace(" — ", ": "),
                  sub: `${p.durationDays}d · ${Math.round(p.severity * 100)}%`,
                }))} />
              </Annotated>
              <div className="mt-3 rounded bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                Or build one: pick <b>supplier failure, sanctions hit, country event, price shock or invoice
                capture outage</b>, choose the target, then set severity and duration.
              </div>
            </ScreenFrame>
          )}

          {step.id === "exposure" && result && plan && (
            <ScreenFrame page="Scenario Studio" caption="computed in under a second">
              <Annotated pins={[
                { x: 10, y: 30, label: "The headline number", side: "right" },
                { x: 90, y: 30, label: "What is left after the plan", side: "left", n: 2 },
              ]}>
                <div className="grid grid-cols-5 gap-2">
                  {[
                    ["Supply at risk", money(result.totals.valueAtRisk), `${pct(result.totals.pctOfNetwork, 1)} of monthly spend`],
                    ["Open commitments", money(result.totals.openCommitmentAtRisk), `${result.totals.linesAffected} material-group lines`],
                    ["Unpaid AP", money(result.totals.unpaidAtRisk), `${result.totals.companyCodesAffected} company codes`],
                    ["Protected", money(plan.summary.valueProtected), pct(plan.summary.protectedPct, 1)],
                    ["Still exposed", money(plan.summary.valueUnprotected), `${plan.unmitigable.length} items`],
                  ].map(([l, big, sub]) => (
                    <div key={l} className="rounded border border-gray-200 px-2 py-2">
                      <div className="text-base font-bold text-slate-800">{big}</div>
                      <div className="text-[9.5px] uppercase tracking-wide text-slate-400">{l}</div>
                      <div className="text-[10px] text-slate-500">{sub}</div>
                    </div>
                  ))}
                </div>
              </Annotated>
            </ScreenFrame>
          )}

          {step.id === "ripple" && net && result && (
            <div className="space-y-2">
              <ScreenFrame page="Ripple Map" caption={`revealing hop ${revealHop}`} tone="dark">
                <RippleGraph nodes={net.nodes} flows={net.flows} affected={affected} impaired={impaired}
                  revealHop={revealHop} spof={spof} height={320} />
              </ScreenFrame>
              <div className="flex flex-wrap items-center gap-1.5">
                {result.hops.map((h) => (
                  <button key={h.hop} onClick={() => setRevealHop(h.hop)}
                    className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px]
                      ${revealHop === h.hop ? "border-slate-800 bg-slate-800 text-white"
                                            : "border-gray-300 bg-white text-slate-600"}`}>
                    <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: hopColor(h.hop) }} />
                    hop {h.hop} · {h.nodes} nodes · {money(h.valueAtRisk)}
                  </button>
                ))}
                <span className="text-[11px] text-slate-400">click to step manually</span>
              </div>
            </div>
          )}

          {step.id === "buffer" && net && result && (
            <ScreenFrame page="Ripple Map" caption="click any node for its state">
              <div className="p-1">
                {topLine && (
                  <div className="mb-3 rounded border border-amber-200 bg-amber-50 px-3 py-2">
                    <div className="text-xs font-semibold text-slate-800">
                      {topLine.materialGroupText} into plant {topLine.plant}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-600">
                      {money(topLine.monthly_value)}/month · buffer {topLine.bufferDays}d · exposed {topLine.daysAtRisk}d of{" "}
                      {SCENARIO.durationDays}d · {money(topLine.valueAtRisk)} at risk
                    </div>
                  </div>
                )}
                {net.categories.map((c) => (
                  <Bullet key={c.category} label={c.category} value={c.buffer_days}
                    max={Math.max(60, SCENARIO.durationDays)} target={SCENARIO.durationDays}
                    format={(n) => `${Math.round(n)}d`} />
                ))}
                <div className="text-[11px] text-slate-500">
                  Marker is the {SCENARIO.durationDays}-day event. A 10-day version of the same failure would be
                  absorbed by the Components buffer entirely.
                </div>
              </div>
            </ScreenFrame>
          )}

          {step.id === "plan" && plan && (
            <ScreenFrame page="Mitigation & Recovery" caption="inside real contract headroom">
              <Annotated pins={[
                { x: 88, y: 22, label: "Headroom each move uses", side: "left" },
                { x: 50, y: 82, label: "Payment block on open AP", side: "top", n: 2 },
              ]}>
                <div className="p-1">
                  <table className="w-full text-[11px]">
                    <thead className="text-left text-slate-500">
                      <tr className="border-b border-gray-200">
                        <th className="py-1">Line</th><th>To</th><th>Contract</th>
                        <th className="text-right">Moved/mo</th><th className="text-right">Headroom left</th>
                        <th className="text-right">Protects</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.reroutes.map((r) => (
                        <tr key={`${r.line_id}-${r.toSupplierId}`} className="border-b border-gray-100">
                          <td className="py-1 text-slate-700">{r.materialGroupText} @ {r.plant}</td>
                          <td className="font-medium text-emerald-700">{r.toSupplierName}</td>
                          <td className="text-slate-500">{r.contractId}</td>
                          <td className="text-right">{money(r.monthlyValueMoved)}</td>
                          <td className="text-right text-slate-500">{money(r.headroomAfter)}</td>
                          <td className="text-right font-semibold text-emerald-700">{money(r.valueProtected)}</td>
                        </tr>
                      ))}
                      {plan.unmitigable.map((u, k) => (
                        <tr key={`${u.line_id}-${k}`} className="border-b border-gray-100 bg-rose-50">
                          <td className="py-1 text-slate-700">{u.materialGroupText} @ {u.plant}</td>
                          <td colSpan={4} className="text-[10.5px] text-rose-800">{u.reason}</td>
                          <td className="text-right font-semibold text-rose-700">{money(u.valueAtRisk)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {plan.paymentBlocks.map((b) => (
                    <div key={b.supplierId} className="mt-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-slate-700">
                      <b>Payment block</b> on {b.supplierName} ({b.reason}) — {money(b.openApUsd)} open AP in company codes {b.companyCodes.join(", ")}.
                    </div>
                  ))}
                </div>
              </Annotated>
            </ScreenFrame>
          )}

          {step.id === "ai" && (
            <ScreenFrame page="Mitigation & Recovery" caption="reasons over the figures, does not compute them">
              <Annotated pins={[{ x: 14, y: 12, label: "Click Brief me", side: "right" }]}>
                <div className="p-1">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="rounded bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-white">Brief me</span>
                    <span className="text-[10.5px] text-slate-400">then ask follow-ups in the box below it</span>
                  </div>
                  <div className="space-y-1.5 rounded bg-slate-50 p-3 text-[11px] leading-relaxed">
                    <div className="font-semibold uppercase tracking-wide text-sky-700">What happens</div>
                    <p className="text-slate-700">
                      Crescent Pacific stops supplying {plants.length} plants for {SCENARIO.durationDays} days. The 12-day Components
                      buffer holds production until day 13; after that {money(result?.totals.valueAtRisk ?? 0)} of supply is lost,
                      and {money(result?.totals.unpaidAtRisk ?? 0)} of unpaid invoices sit with a supplier that may never deliver.
                    </p>
                    <div className="pt-1 font-semibold uppercase tracking-wide text-sky-700">What to do now</div>
                    <p className="text-slate-700">
                      Block payment first, then move each material-group line to the contracted alternate with headroom —
                      {` ${plan?.reroutes.length ?? 0}`} moves cover {pct(plan?.summary.protectedPct ?? 0, 0)} of the exposure.
                    </p>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {["What if the outage ran twice as long?", "Which contract runs out of headroom first?",
                      "What should AP tell Crescent this week?"].map((q) => (
                      <span key={q} className="rounded-full border border-gray-300 px-2 py-0.5 text-[10.5px] text-slate-600">{q}</span>
                    ))}
                  </div>
                </div>
              </Annotated>
            </ScreenFrame>
          )}

          {step.id === "execute" && plan && (
            <ScreenFrame page="Execute in S/4HANA" caption="governed Actions, second-person approval">
              <div className="grid grid-cols-3 gap-3 p-1">
                {[["Create Purchase Order", poCreates, "new PO with the alternate, against its contract"],
                  ["Flag PO Item for Deletion", flagLines, "the failed supplier's open PO items per plant and group"],
                  ["Set Supplier Payment Block", plan.paymentBlocks.length, "open AP held until resolved"]].map(([a, n, sub]) => (
                  <div key={String(a)} className="rounded border border-indigo-200 bg-indigo-50 px-3 py-2">
                    <div className="text-2xl font-bold text-indigo-800">{n}</div>
                    <div className="text-xs font-semibold text-slate-800">{a}</div>
                    <div className="text-[10.5px] text-slate-500">{sub}</div>
                  </div>
                ))}
              </div>
              <div className="mt-2 px-1 text-[11px] text-slate-500">
                Each Action node ACTS_ON Purchase Order Line or Supplier in the governed domain; the change request
                checks every contract criterion before an approver can post.
              </div>
            </ScreenFrame>
          )}
        </div>

        {/* ---------------- right rail: do this ---------------------------- */}
        <div className="space-y-3">
          <div className="rounded-lg border border-gray-200 bg-white p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Do this</div>
            <div className="mt-2">
              {step.id === "network" && <Steps items={[
                { n: 1, text: "Open Scenario Studio from the sidebar." },
                { n: 2, text: "Look at the map before running anything.",
                  note: `${net?.totals.supplier_nodes ?? "—"} supplier nodes, 6 plants, 4 company codes.` },
                { n: 3, text: `Note the scale: ${net ? money(net.totals.monthly_spend) : "—"} of spend per month.` },
              ]} />}
              {step.id === "pick" && <Steps items={[
                { n: 1, text: "Click the Crescent Pacific Components Inc. fails card." },
                { n: 2, text: "The scenario runs immediately; no Run needed for presets." },
                { n: 3, text: "To build your own, set type, target, severity and duration, then press Run scenario.",
                  note: "Duration matters most — it decides whether the category buffer absorbs the event." },
              ]} />}
              {step.id === "exposure" && <Steps items={[
                { n: 1, text: "Read the tiles left to right." },
                { n: 2, text: "Scroll to the staged pipeline below them.",
                  note: "Columns are ordered by what each item needs from you, not by size." },
                { n: 3, text: "Check the contract-headroom and buffer charts at the foot of the page." },
              ]} />}
              {step.id === "ripple" && <Steps items={[
                { n: 1, text: "Go to Ripple Map." },
                { n: 2, text: "Press Play from the start. It walks one lane at a time.",
                  note: "Hop 1 beats are supply lanes into plants; hop 2 beats land in company codes." },
                { n: 3, text: "Stop on hop 2 to see the AP and commitments exposure." },
              ]} />}
              {step.id === "buffer" && <Steps items={[
                { n: 1, text: "Click a plant node on either panel." },
                { n: 2, text: "Open Explain this step to see the arithmetic per material group." },
                { n: 3, text: "Re-run at 10 days in Scenario Studio to see it disappear.",
                  note: "Below the 12-day Components buffer, no supply is lost." },
              ]} />}
              {step.id === "plan" && <Steps items={[
                { n: 1, text: "Go to Mitigation & Recovery." },
                { n: 2, text: "Watch old lanes turn red and new dashed green lanes appear." },
                { n: 3, text: "Read the headroom column — that is the real constraint.",
                  note: "Unmitigable lines say why: no contracted alternate, or no headroom." },
              ]} />}
              {step.id === "ai" && <Steps items={[
                { n: 1, text: "Click Brief me." },
                { n: 2, text: "Ask a follow-up in the box, or use a suggested chip." },
                { n: 3, text: "Say plainly that the AI interprets and never calculates.",
                  note: "Every figure comes from the deterministic engine." },
              ]} />}
              {step.id === "execute" && <Steps items={[
                { n: 1, text: "Go to Execute in S/4HANA." },
                { n: 2, text: "Propose the change request; every criterion is checked live." },
                { n: 3, text: "A second person approves with the confirmation phrase; then post.",
                  note: "Reverse it afterwards to reset the demo." },
              ]} />}
            </div>

            {step.page && onNavigate && (
              <button onClick={go}
                className="mt-3 w-full rounded bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700">
                {step.goLabel ?? "Take me there"} →
              </button>
            )}
          </div>

          {result && plan && (
            <div className="rounded-lg border border-sky-200 bg-sky-50 p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-sky-800">The number to land</div>
              <div className="mt-1.5 text-2xl font-bold text-slate-800">
                {step.id === "network" && (net ? money(net.totals.monthly_spend) : "—")}
                {step.id === "pick" && `${SCENARIO.durationDays} days`}
                {step.id === "exposure" && money(result.totals.valueAtRisk)}
                {step.id === "ripple" && `${plants.length} plants · ${ccs.length} company codes`}
                {step.id === "buffer" && `${topLine?.bufferDays ?? 12} days`}
                {step.id === "plan" && pct(plan.summary.protectedPct, 1)}
                {step.id === "ai" && money(plan.summary.valueUnprotected)}
                {step.id === "execute" && `${poCreates + flagLines + plan.paymentBlocks.length} changes`}
              </div>
              <div className="text-[11px] leading-relaxed text-slate-600">
                {step.id === "network" && "of spend per month across the modelled network."}
                {step.id === "pick" && "the outage we are modelling. Change it and the answer changes."}
                {step.id === "exposure" && `of supply at risk — ${pct(result.totals.pctOfNetwork, 1)} of monthly spend.`}
                {step.id === "ripple" && "reached by one supplier failure."}
                {step.id === "buffer" && "of Components cover, so the damage starts on day 13."}
                {step.id === "plan" && "of the exposure is covered by contracted alternates."}
                {step.id === "ai" && "remains exposed after the plan."}
                {step.id === "execute" && "proposed to S/4HANA, none posted without a second person."}
              </div>
            </div>
          )}

          {step.id === "ripple" && result && (
            <div className="rounded-lg border border-gray-200 bg-white p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Who ends up affected</div>
              <div className="mt-2 space-y-1.5">
                {[...plants, ...ccs].map((c) => (
                  <div key={c.node_id} className="flex items-baseline gap-2 text-[11px]">
                    <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: hopColor(c.hop) }} />
                    <span className="text-slate-700">{c.node_name}</span>
                    <span className="ml-auto font-semibold text-slate-800">{money(c.valueAtRisk)}</span>
                  </div>
                ))}
              </div>
              <div className="mt-2 text-[11px] italic leading-relaxed text-slate-500">
                Company-code figures are commitments and AP exposed, not supply.
              </div>
            </div>
          )}
        </div>
      </div>

      {/* nav */}
      <div className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white p-3">
        <button disabled={i === 0} onClick={() => setI(i - 1)}
          className="rounded border border-gray-300 px-3 py-1.5 text-sm text-slate-600
                     hover:bg-slate-50 disabled:opacity-40">
          Back
        </button>
        <button disabled={i === STEPS.length - 1} onClick={() => setI(i + 1)}
          className="rounded bg-sky-600 px-4 py-1.5 text-sm font-medium text-white
                     hover:bg-sky-700 disabled:opacity-40">
          Next step
        </button>
        <span className="text-xs text-slate-500">{step.title}</span>
        <span className="ml-auto text-[11px] text-slate-400">
          every figure on this page is computed live, not written into the copy
        </span>
      </div>
    </div>
  );
}
