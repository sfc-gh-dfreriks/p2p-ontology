/**
 * AI reasoning over a simulated scenario.
 *
 * ---------------------------------------------------------------------------
 * Why COMPLETE and not Cortex Analyst
 * ---------------------------------------------------------------------------
 * Analyst answers questions about data that exists in tables. A scenario is a
 * hypothetical the engine has just computed in memory — the ripple, the reroutes
 * and the residual exposure are nowhere in Snowflake to be queried. Analyst would
 * dutifully query the undisrupted network and answer the wrong question.
 *
 * So the computed scenario is passed to AI_COMPLETE as facts, and
 * the model is asked to interpret rather than to calculate. Every number in the
 * prompt comes from the deterministic engine; the model contributes judgement,
 * ranking and prose. That split is deliberate and worth preserving: if the model
 * were asked to do arithmetic the figures would stop being auditable.
 */
import { runSql } from "./snowflake.js";
import type { ScenarioResult } from "./scenario.js";
import type { MitigationPlan } from "./mitigate.js";

const MODEL = process.env.SCENARIO_LLM_MODEL ?? "claude-opus-5-5";

export function reasoningConfigured(): { ok: boolean; missing: string[] } {
  const missing = ["SNOWFLAKE_ACCOUNT", "SNOWFLAKE_USER", "SNOWFLAKE_PRIVATE_KEY_PATH"]
    .filter((k) => !process.env[k]);
  return { ok: missing.length === 0, missing };
}

const money = (n: number) => "$" + Math.round(n).toLocaleString();

/**
 * Compact, factual summary of the scenario. Kept tight on purpose — a long dump
 * of every line buries the few figures that drive the decision.
 */
function brief(res: ScenarioResult, plan: MitigationPlan): string {
  const d = res.disruption, t = res.totals;
  const L: string[] = [];
  L.push(`DISRUPTION: ${d.label ?? d.kind}`);
  L.push(`  type ${d.kind}, ${d.kind === "price" ? "price increase" : "severity"} ${Math.round(d.severity * 100)}%, ` +
         `duration ${d.durationDays} days, targets ${d.targets.join(", ")}`);
  L.push(`  origin: ${res.origin.slice(0, 10).map((o) => o.node_name).join(", ") || "n/a"}`);
  L.push(`\nIMPACT (USD)`);
  L.push(`  value at risk ${money(t.valueAtRisk)} (${t.pctOfNetwork}% of ${money(t.monthlyNetworkValue)} monthly spend)`);
  if (d.kind === "price") L.push(`  cost increase ${money(t.costIncrease)}`);
  else if (d.kind === "capture") L.push(`  invoice backlog ${money(t.invoiceBacklogUsd)}, discounts lost ${money(t.discountsLost)}, ` +
    `late payments ${money(t.latePaymentsUsd)}, ${t.suppliersOnHoldRisk} suppliers at credit-hold risk`);
  else L.push(`  supply at risk ${money(t.supplyAtRisk)}; open commitments ${money(t.openCommitmentAtRisk)}, ` +
    `unpaid AP ${money(t.unpaidAtRisk)}, discounts ${money(t.discountAtRisk)}`);
  L.push(`  ${t.suppliersAffected} suppliers, ${t.linesAffected} material-group lines, ${t.plantsImpaired} plants, ` +
         `${t.companyCodesAffected} company codes`);
  if (res.impaired.length) {
    L.push(`\nDOWNSTREAM NODES`);
    for (const n of res.impaired.slice(0, 10)) {
      L.push(`  hop ${n.hop} ${n.node_name}: ${Math.round(n.impairment * 100)}% of supply, ${money(n.valueAtRisk)}` +
             (n.causedBy ? ` (via ${n.causedBy})` : ""));
    }
  }
  if (res.lines.length) {
    L.push(`\nLINES AT RISK (top by value)`);
    for (const l of res.lines.slice(0, 10)) {
      L.push(`  ${l.supplierName} -> plant ${l.plant} [${l.materialGroupText}] ${money(l.monthly_value)}/month, ` +
             `buffer ${l.bufferDays}d, ${l.daysAtRisk}d at risk, ${money(l.valueAtRisk)}${l.onContract ? ", on contract" : ""}`);
    }
  }
  if (plan.paymentBlocks.length) {
    L.push(`\nPAYMENT BLOCKS`);
    for (const b of plan.paymentBlocks) L.push(`  ${b.supplierName}: ${b.reason}, ${money(b.openApUsd)} open AP in ${b.companyCodes.join(", ")}`);
  }
  if (plan.reroutes.length) {
    L.push(`\nREROUTES TO CONTRACTED ALTERNATES (from the optimizer)`);
    for (const r of plan.reroutes.slice(0, 15)) {
      L.push(`  ${r.materialGroupText} @plant ${r.plant}: ${r.fromSupplierName} -> ${r.toSupplierName} on ${r.contractId}, ` +
             `${money(r.monthlyValueMoved)}/month, ${money(r.openCommitmentMoved)} open POs re-placed, ` +
             `headroom left ${money(r.headroomAfter)}${r.renewalNeeded ? ", contract needs renewal" : ""}`);
    }
  }
  if (plan.unmitigable.length) {
    L.push(`\nCANNOT BE COVERED / ADVICE`);
    for (const u of plan.unmitigable.slice(0, 10)) L.push(`  ${u.materialGroupText || "AP"} ${u.supplierName}: ${u.reason} — ${u.detail}`);
  }
  const s = plan.summary;
  L.push(`\nOUTCOME: ${money(s.valueProtected)} protected of ${money(s.valueAtRisk)} (${s.protectedPct}%), ` +
         `${money(s.monthlyValueMoved)}/month moved, ${s.paymentBlocks} payment blocks`);
  L.push(`\nMODEL CAVEATS (do not contradict these)`);
  for (const c of [...res.assumptions, ...plan.caveats]) L.push(`  - ${c}`);
  return L.join("\n");
}

const SYSTEM = `
You are a procure-to-pay resilience analyst briefing the CPO and the controller of
Meridian Industrial. The network comes from the governed Snowflake Business Ontology
"Procure to Pay" domain (Supplier <-is placed with- Purchase Order Line -is ordered for->
Plant -belongs to-> Company Code; Supplier Invoice -bills-> Purchase Order Line;
Payment -settles-> Supplier Invoice).

The figures below were produced by a deterministic simulation. Treat them as
given. Do not recompute them, do not invent new numbers, and do not contradict
the stated caveats. Amounts are USD. If something needed is absent, say so.

Write for someone who has to act this week. Be specific and concrete. Prefer
short paragraphs and tight bullets over headings. No preamble, no closing summary.
`.trim();

/**
 * Run COMPLETE. The prompt is single-quote escaped rather than bound: the
 * connector's bind support does not cover this function call shape, and the
 * prompt contains scenario labels that originate from the client.
 */
async function completeBound(prompt: string): Promise<string> {
  const escaped = prompt.replace(/'/g, "''");
  const { rows } = await runSql(
    `SELECT AI_COMPLETE('${MODEL}', '${escaped}') AS RESPONSE`);
  const text = String(rows?.[0]?.[0] ?? "").trim();
  if (!text) throw new Error("AI_COMPLETE returned no text");
  return text;
}

export async function explain(res: ScenarioResult, plan: MitigationPlan): Promise<string> {
  const prompt = `${SYSTEM}

${brief(res, plan)}

Brief the director in four short sections, using these exact labels:

WHAT HAPPENS — the ripple from suppliers to plants to company codes in plain
language. Make clear which effects are immediate and which are deferred by the
spend-category buffers.

WHAT IT COSTS — supply value, open commitments and AP exposure, and which single
line matters most.

WHAT TO DO NOW — payment blocks first, then the reroutes to contracted alternates
in priority order, and the headroom each consumes. Flag contracts needing renewal.

WHAT IS STILL EXPOSED — the residual risk and the specific action it needs.
Distinguish "no contracted alternate" from "no headroom".`;

  return completeBound(prompt);
}

/** Follow-up what-if against the same computed scenario. */
export async function interrogate(
  res: ScenarioResult, plan: MitigationPlan,
  question: string, history: { role: string; text: string }[] = [],
): Promise<string> {
  const convo = history.length
    ? "\nEARLIER IN THIS CONVERSATION\n" +
      history.slice(-6).map((h) => `  ${h.role}: ${h.text}`).join("\n")
    : "";

  const prompt = `${SYSTEM}

${brief(res, plan)}
${convo}

QUESTION: ${question}

Answer only this question, grounded in the figures above. If the question asks
about a change the simulation has not modelled — a different supplier, a longer
event, more contract headroom — reason from the numbers given and say explicitly which
part is inference rather than simulated output. If answering properly would need
a re-run with different inputs, say which inputs to change.`;

  return completeBound(prompt);
}
