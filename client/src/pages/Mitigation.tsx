import { useMemo, useRef, useState } from "react";
import { Bullet, FlowComparison } from "../components/ScenarioCharts";
import { useNetwork, useScenario } from "../hooks/useScenario";
import { money, pct } from "../lib/severity";
import { STATIC, api } from "../lib/api";
import { AskCortex } from "../components/AskCortex";

/**
 * The mitigation plan: what the optimizer proposes, what it cannot save, and an
 * agent you can interrogate about both.
 *
 * The split is deliberate. Every number on this page comes from the deterministic
 * optimizer, so it is auditable. The agent reasons over those numbers and answers
 * follow-ups, but it is never the source of a figure.
 */
export default function Mitigation({ onNavigate }: { onNavigate?: (p: "execute") => void } = {}) {
  const { net } = useNetwork();
  const { disruption, result, plan } = useScenario();

  const [brief, setBrief] = useState<string | null>(null);
  const [briefing, setBriefing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [turns, setTurns] = useState<{ role: "user" | "agent"; text: string }[]>([]);
  const [q, setQ] = useState("");
  const [asking, setAsking] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const comparison = useMemo(() => {
    if (!result || !plan || result.disruption.kind === "price" || result.disruption.kind === "capture") return [];
    const protectedByFlow = new Map<string, number>();
    for (const r of plan.reroutes) protectedByFlow.set(r.flow_id, (protectedByFlow.get(r.flow_id) ?? 0) + r.valueProtected);
    return result.flows
      .filter((f) => f.hop === 1 && f.valueAtRisk > 0)
      .map((f) => {
        // baseline is the spend that would have flowed over the same exposed window,
        // so the three bars are commensurate
        const baseline = f.monthly_value * f.daysAtRisk / 30;
        const disrupted = Math.max(0, baseline - f.valueAtRisk);
        const recovered = protectedByFlow.get(f.flow_id) ?? 0;
        return {
          key: f.flow_id,
          label: `${f.source_name} → ${f.target_name}`,
          sub: `${f.material_category} · ${f.daysAtRisk}d exposed`,
          baseline, disrupted, mitigated: disrupted + recovered,
        };
      })
      .sort((a, b) => b.baseline - a.baseline).slice(0, 12);
  }, [result, plan]);

  const runBrief = async () => {
    if (!disruption) return;
    setBriefing(true); setAiError(null);
    try { setBrief((await api.scExplain(disruption)).text); }
    catch (e: any) { setAiError(String(e?.message || e)); }
    finally { setBriefing(false); }
  };

  const ask = async () => {
    const question = q.trim();
    if (!question || !disruption) return;
    setQ(""); setAsking(true); setAiError(null);
    const history = turns.map((t) => ({ role: t.role, text: t.text }));
    setTurns((t) => [...t, { role: "user", text: question }]);
    try {
      const { text } = await api.scAsk(disruption, question, history);
      setTurns((t) => [...t, { role: "agent", text }]);
    } catch (e: any) {
      setAiError(String(e?.message || e));
    } finally {
      setAsking(false);
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: "smooth" }), 60);
    }
  };

  const SUGGESTED = [
    "Which single action protects the most spend?",
    "What if the main alternate had half the headroom?",
    "How much would a second contracted source for the uncovered groups be worth?",
    "If the event ran twice as long, what changes?",
    "What should AP and procurement do this week?",
  ];

  if (!result || !plan || !disruption) {
    return (
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <div className="text-sm font-semibold text-slate-800">No scenario has been run yet</div>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
          Run a disruption in <b>Scenario Studio</b> first. This page then shows the reroutes to
          contracted alternates that fit inside real contract headroom, the payment blocks, what
          cannot be covered and why, and lets you interrogate the plan.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {disruption && (
        <div className="flex justify-end">
          <AskCortex topic="mitigation" args={{ disruption }} label="Ask Cortex: should we approve this plan?"
            suggestions={["What should be escalated as unmitigable?", "Which reroute protects the most spend?", "Are the payment blocks complete?"]} />
        </div>
      )}
      {/* outcome */}
      <div className="grid grid-cols-5 gap-3">
        {[
          ["At risk", money(plan.summary.valueAtRisk), plan.summary.kind === "price" ? "cost increase" : plan.summary.kind === "capture" ? "discounts lost" : "supply value"],
          [plan.summary.kind === "price" ? "Cost avoided" : "Protected", money(plan.summary.valueProtected), pct(plan.summary.protectedPct, 1)],
          ["Still exposed", money(plan.summary.valueUnprotected),
           `${plan.unmitigable.length} item${plan.unmitigable.length === 1 ? "" : "s"}`],
          ["Reroutes", String(plan.reroutes.length),
           `${money(plan.summary.monthlyValueMoved)}/mo to ${plan.summary.alternatesUsed} alternate${plan.summary.alternatesUsed === 1 ? "" : "s"}`],
          ["Payment blocks", String(plan.paymentBlocks.length), `${money(plan.summary.apBlockedUsd)} open AP held`],
        ].map(([l, big, sub]) => (
          <div key={l} className="rounded-lg border border-gray-200 bg-white px-4 py-3">
            <div className="text-xl font-bold text-slate-800">{big}</div>
            <div className="text-xs uppercase tracking-wide text-slate-400">{l}</div>
            <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>
          </div>
        ))}
      </div>

      {/* payment blocks */}
      {plan.paymentBlocks.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-amber-800">
            Payment blocks — set before anything is re-sourced
          </div>
          <table className="mt-2 w-full text-xs">
            <thead className="text-left text-slate-500"><tr className="border-b border-amber-200">
              <th className="py-1.5">Supplier</th><th>Reason</th><th>Company codes</th><th className="text-right">Open AP held</th></tr></thead>
            <tbody>{plan.paymentBlocks.map((b) => (
              <tr key={b.supplierId} className="border-b border-amber-100">
                <td className="py-1.5 font-medium text-slate-800">{b.supplierName} <span className="font-mono text-[10px] text-slate-400">{b.supplierId}</span></td>
                <td className="font-semibold text-amber-800">{b.reason}</td>
                <td className="text-slate-600">{b.companyCodes.join(", ") || "—"}</td>
                <td className="text-right font-semibold text-slate-800">{money(b.openApUsd)}</td>
              </tr>))}
            </tbody>
          </table>
        </div>
      )}

      {/* reroutes */}
      <div className="rounded-lg border border-gray-200 bg-white p-4">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Reroutes to contracted alternates
        </div>
        {plan.reroutes.length === 0 ? (
          <div className="mt-2 rounded border border-dashed border-gray-200 px-3 py-4 text-center text-xs text-slate-500">
            {plan.summary.kind === "capture" ? "An invoice-capture outage is not a sourcing problem: nothing is rerouted." : "Nothing can be rerouted for this scenario."}
          </div>
        ) : (
          <div className="mt-2 max-h-[420px] overflow-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-white text-left text-slate-500">
              <tr className="border-b border-gray-200">
                <th className="py-1.5">Material group</th><th>Plant</th><th>From</th><th>To</th><th>Contract</th>
                <th className="text-right">Moved / mo</th><th className="text-right">Open POs</th>
                <th className="text-right">Headroom after</th>
                <th className="text-right">{plan.summary.kind === "price" ? "Avoids" : "Protects"}</th>
              </tr>
            </thead>
            <tbody>
              {plan.reroutes.map((r) => (
                <tr key={`${r.line_id}-${r.toSupplierId}`} className="border-b border-gray-100">
                  <td className="py-1.5 text-slate-700">{r.materialGroupText}</td>
                  <td className="text-slate-600">{r.plant} <span className="text-slate-400">CC {r.companyCode}</span></td>
                  <td className="text-rose-600">{r.fromSupplierName}</td>
                  <td className="font-medium text-emerald-700">{r.toSupplierName} <span className="text-[10px] text-slate-400">{r.toCountry} · {r.toRiskLevel}</span></td>
                  <td className="text-slate-600">{r.contractId}{r.renewalNeeded && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800">renew</span>}</td>
                  <td className="text-right text-slate-700">{money(r.monthlyValueMoved)}</td>
                  <td className="text-right text-slate-500">{money(r.openCommitmentMoved)}</td>
                  <td className={`text-right font-medium ${r.headroomAfter < 5000 ? "text-rose-600" : "text-slate-700"}`}>
                    {money(r.headroomAfter)}
                  </td>
                  <td className="text-right font-semibold text-emerald-700">{money(plan.summary.kind === "price" ? r.savings ?? 0 : r.valueProtected)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>

      {/* what cannot be covered — separated by reason, because the responses differ */}
      {plan.unmitigable.length > 0 && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-rose-800">
            {plan.summary.kind === "capture" ? "Operational actions" : `Cannot be covered — ${money(plan.unmitigable.reduce((a, u) => a + u.valueAtRisk, 0))} exposed`}
          </div>
          <div className="mt-2 space-y-2">
            {plan.unmitigable.map((u, i) => (
              <div key={`${u.line_id}-${i}`} className="rounded border border-rose-200 bg-white px-3 py-2">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-medium text-slate-800">
                    {u.reason === "ADVICE" ? `Action ${i + 1}` : `${u.materialGroupText} · plant ${u.plant} · ${u.supplierName}`}
                  </span>
                  {u.valueAtRisk > 0 && <span className="text-xs font-semibold text-rose-700">{money(u.valueAtRisk)}</span>}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-600">
                  {u.reason !== "ADVICE" && <b className="mr-1">{u.reason}.</b>}{u.detail}
                </div>
                {u.candidatesTried?.length ? (
                  <div className="mt-1 text-[11px] text-slate-500">
                    tried: {u.candidatesTried.map((c) => `${c.supplier} (${money(c.headroomLeft)} left)`).join(", ")}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* before / after */}
      <div className="grid grid-cols-2 gap-4">
        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Supply lanes — before and after mitigation
          </div>
          <div className="mt-3">
            {comparison.length ? <FlowComparison rows={comparison} />
              : <div className="text-xs text-slate-500">No supply is lost in this scenario.</div>}
          </div>
        </div>

        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Contract headroom on the alternates
          </div>
          <div className="mt-3">
            {plan.headroomAfter.length === 0 && (
              <div className="text-xs text-slate-500">No alternate takes on extra volume.</div>
            )}
            {plan.headroomAfter.slice(0, 10).map((c) => (
              <div key={`${c.supplierId}-${c.materialGroup}-${c.companyCode}`} className="mb-3">
                <Bullet label={`${c.supplierName} · ${c.materialGroup} · CC ${c.companyCode}`}
                  value={100 * c.moved / Math.max(c.headroomBefore, 1)} max={110} band={[0, 70]} target={100} danger={95}
                  format={(n) => `${n.toFixed(0)}%`} />
                <div className="text-[11px] text-slate-500">
                  +{money(c.moved)}/mo on contract {c.contractId} · {money(c.headroomLeft)} headroom left
                  {c.headroomLeft < 0.05 * c.headroomBefore && (
                    <span className="ml-1 font-medium text-rose-600">— no room if anything else slips</span>
                  )}
                </div>
              </div>
            ))}
          </div>
          {net && (
            <div className="mt-1 border-t border-gray-100 pt-2 text-[11px] text-slate-400">
              {net.notes.headroom}
            </div>
          )}
        </div>
      </div>

      {/* actions */}
      <div className="rounded-lg border border-gray-200 bg-white p-4">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Actions, in priority order
        </div>
        <ol className="mt-2 space-y-1.5">
          {plan.actions.map((a, i) => (
            <li key={i} className="flex gap-2 text-xs leading-relaxed text-slate-700">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center
                               rounded-full bg-slate-200 text-[10px] font-semibold text-slate-700">
                {i + 1}
              </span>
              {a}
            </li>
          ))}
        </ol>
      </div>

      {/* execute: the governed writeback lives on its own page */}
      {(plan.reroutes.length > 0 || plan.paymentBlocks.length > 0) && onNavigate && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-indigo-200 bg-white px-4 py-3">
          <div className="text-xs text-slate-600">
            <span className="font-semibold uppercase tracking-wide text-indigo-700">Ready to act? </span>
            Turn these {plan.reroutes.length} reroute{plan.reroutes.length === 1 ? "" : "s"} and {plan.paymentBlocks.length} payment
            block{plan.paymentBlocks.length === 1 ? "" : "s"} into SAP S/4HANA changes,
            governed by Business Ontology Actions and a second-person approval.
          </div>
          <button onClick={() => onNavigate("execute")}
            className="rounded bg-indigo-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-800">
            Execute in S/4HANA →
          </button>
        </div>
      )}

      {/* AI */}
      {STATIC ? (
        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <div className="text-sm font-semibold text-slate-800">
            AI briefing is not available in the public build
          </div>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">
            The briefing and the follow-up agent call Cortex, which needs Snowflake
            credentials. Everything above — the ripple, the reroutes, the payment blocks,
            what cannot be covered — is computed by the optimizer and works here without them.
          </p>
        </div>
      ) : (
        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <div className="flex items-center gap-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              AI briefing
            </div>
            <button onClick={runBrief} disabled={briefing}
              className="rounded bg-slate-800 px-3 py-1 text-xs font-medium text-white
                         hover:bg-slate-900 disabled:opacity-50">
              {briefing ? "Thinking…" : brief ? "Regenerate" : "Brief me"}
            </button>
            <span className="text-[11px] text-slate-400">
              reasons over the figures above — it does not recompute them
            </span>
          </div>

          {aiError && (
            <div className="mt-2 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {aiError}
            </div>
          )}

          {brief && (
            <div className="mt-3 space-y-2 text-sm leading-relaxed text-slate-700">
              {brief.split("\n").filter(Boolean).map((line, i) => {
                const head = /^\*\*(.+?)\*\*$/.exec(line.trim());
                if (head) {
                  return <div key={i} className="pt-1 text-xs font-semibold uppercase
                                                 tracking-wide text-sky-700">{head[1]}</div>;
                }
                return <p key={i}>{line.replace(/\*\*/g, "")}</p>;
              })}
            </div>
          )}

          {/* what-if */}
          <div className="mt-4 border-t border-gray-100 pt-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Interrogate this scenario
            </div>

            {turns.length > 0 && (
              <div className="mt-2 max-h-80 space-y-2 overflow-auto pr-1">
                {turns.map((t, i) => (
                  <div key={i} className={t.role === "user"
                    ? "ml-auto max-w-[75%] rounded-lg bg-sky-600 px-3 py-1.5 text-xs text-white"
                    : "max-w-[85%] rounded-lg bg-slate-100 px-3 py-2 text-xs leading-relaxed text-slate-800"}>
                    {t.text.split("\n").filter(Boolean).map((l, j) => (
                      <p key={j} className={j ? "mt-1.5" : ""}>{l.replace(/\*\*/g, "")}</p>
                    ))}
                  </div>
                ))}
                <div ref={endRef} />
              </div>
            )}

            <div className="mt-2 flex gap-2">
              <input value={q} onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") ask(); }}
                placeholder="What if the main alternate supplier also failed?"
                className="flex-1 rounded border border-gray-300 px-2.5 py-1.5 text-xs" />
              <button onClick={ask} disabled={asking || !q.trim()}
                className="rounded bg-sky-600 px-3 py-1.5 text-xs font-medium text-white
                           hover:bg-sky-700 disabled:opacity-50">
                {asking ? "…" : "Ask"}
              </button>
            </div>

            <div className="mt-2 flex flex-wrap gap-1.5">
              {SUGGESTED.map((s) => (
                <button key={s} onClick={() => setQ(s)}
                  className="rounded-full border border-gray-300 px-2 py-0.5 text-[11px]
                             text-slate-600 hover:bg-slate-50">
                  {s}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-gray-200 bg-white p-4 text-[11px] leading-relaxed text-slate-500">
        <span className="font-semibold text-slate-600">Limits of this plan.</span>{" "}
        {plan.caveats.join(" ")}
      </div>
    </div>
  );
}
