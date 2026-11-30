import type { Kpi } from "./substeps";
import type { MitigationPlan, Reroute, ScenarioResult, Unmitigable } from "./api";

/**
 * Decompose a mitigation plan into narrated beats — the recovery movie.
 *
 * The ripple answers "what breaks". This answers "what do we do about it", and it
 * needs a different spine: the optimiser's output is a list of decisions, so each
 * decision becomes one beat showing the lane that died, the contracted alternate
 * that replaces it, and how much of that contract's headroom it consumes.
 *
 * Two things are deliberate.
 *
 * Payment blocks come first: a sanctions hit must be blocked before anything is
 * re-sourced. Reroutes are narrated in the optimiser's own order, because it is
 * greedy: the headroom each step consumes is unavailable to later steps.
 * `headroomBefore`/`headroomAfter` are per-decision values, safe to show as deltas.
 */

export interface MitChange {
  /** The lane that no longer works. */
  from: string;
  /** What replaces it. */
  to: string;
}

export interface MitStep {
  /** "base", "b0", "r0", "x0", "sum" */
  id: string;
  kind: "baseline" | "block" | "reroute" | "blocked" | "summary";
  /** Human step number for the rail: 1-based within reroutes/blocked. */
  ordinal?: number;
  title: string;
  subtitle: string;
  what: string;
  why?: string;
  kpis: Kpi[];
  detail: string[];
  change?: MitChange;
  /** Flow ids to draw as broken/at-risk on the map for this beat. */
  brokenFlowIds: string[];
  /** Reroutes revealed up to and including this beat — the green lanes. */
  reroutesUpto: Reroute[];
  focusNodes: string[];
  /** Cumulative value protected after this beat. */
  protectedCum: number;
  /** Exposure still unaddressed after this beat. */
  residual: number;
}

const money = (n: number) => {
  const v = Math.abs(n);
  if (v >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
  return `$${Math.round(n)}`;
};
const exact = (n: number) => `$${Math.round(n).toLocaleString()}`;

const MAX_REROUTE_BEATS = 10;
const MAX_BLOCKED_BEATS = 4;

function blockedWhy(u: Unmitigable): string {
  if (u.reason === "NO CONTRACTED ALTERNATE")
    return `No other supplier outside the disruption holds a contract for ${u.materialGroupText}. ` +
           "Buying more somewhere else needs a sourcing event and a new contract first.";
  if (u.reason === "NO HEADROOM")
    return `Contracted alternates for ${u.materialGroupText} exist but their headroom is used up — ` +
           "earlier reroutes in this plan consumed it. Expanding a contract would fix this one.";
  return u.detail;
}

export function buildMitSteps(res: ScenarioResult | null, plan: MitigationPlan | null): MitStep[] {
  if (!res || !plan) return [];
  const flowOfLine = new Map(res.lines.map((l) => [l.line_id, l.flow_id]));
  const supNode = (supplierId: string) =>
    res.flows.find((f) => f.lines.some((l) => l.supplierId === supplierId))?.source_id;
  const steps: MitStep[] = [];
  const s = plan.summary;
  const atRisk = s.valueAtRisk;
  const broken = res.flows.filter((f) => f.hop === 1).map((f) => f.flow_id);

  steps.push({
    id: "base", kind: "baseline",
    title: "Before mitigation",
    subtitle: `${money(atRisk)} is exposed. Nothing has been done yet.`,
    what: `The ripple leaves ${money(atRisk)} at risk across ${res.totals.linesAffected} material-group lines. ` +
          `The optimiser now works through it, largest first, against contracted alternates.`,
    why: "Only suppliers with a contract for the same material group are candidates (Purchase Order Line " +
         "-is released against-> Contract), ranked same company code first, then risk, OTIF and price.",
    kpis: [
      { label: "Value at risk", value: money(atRisk), tone: "bad", hint: exact(atRisk) },
      { label: "Payment blocks", value: String(plan.paymentBlocks.length), tone: plan.paymentBlocks.length ? "warn" : "neutral" },
      { label: "Reroutes planned", value: String(plan.reroutes.length), tone: "good" },
      { label: "Cannot be covered", value: String(plan.unmitigable.length), tone: "warn" },
    ],
    detail: [`Value at risk: ${exact(atRisk)}`, `Reroutes: ${plan.reroutes.length}`,
             `Payment blocks: ${plan.paymentBlocks.length}`, `Uncovered lines: ${plan.unmitigable.length}`],
    brokenFlowIds: broken, reroutesUpto: [], focusNodes: [], protectedCum: 0, residual: atRisk,
  });

  plan.paymentBlocks.slice(0, 3).forEach((b, i) => {
    const n = supNode(b.supplierId);
    steps.push({
      id: `b${i}`, kind: "block", ordinal: i + 1,
      title: `Payment block: ${b.supplierName}`,
      subtitle: `${b.supplierName}: payments blocked (${b.reason === "SANCTIONS" ? "sanctions" : "supplier failure"}).`,
      what: `Set the payment block on ${b.supplierName} in company code${b.companyCodes.length === 1 ? "" : "s"} ` +
            `${b.companyCodes.join(", ")}. ${money(b.openApUsd)} of open AP is held.`,
      why: b.reason === "SANCTIONS"
        ? "Paying a sanctioned party is a legal breach. AP Open Item -is open for-> Supplier Invoice -bills-> PO line placed with this supplier: every open item is held."
        : "A failed supplier may not deliver what it billed. Holding open AP protects against paying for goods that will never arrive.",
      kpis: [
        { label: "Open AP held", value: money(b.openApUsd), tone: "warn" },
        { label: "Company codes", value: b.companyCodes.join(", ") || "—", tone: "neutral" },
        { label: "Reason", value: b.reason, tone: "bad" },
      ],
      detail: [`Supplier ${b.supplierId} — ${b.supplierName}`, `Open AP: ${exact(b.openApUsd)}`,
               `S/4HANA action: Set Supplier Payment Block`],
      brokenFlowIds: broken, reroutesUpto: [], focusNodes: n ? [n] : [], protectedCum: 0, residual: atRisk,
    });
  });

  let protectedCum = 0;
  const value = (r: Reroute) => (s.kind === "price" ? r.savings ?? 0 : r.valueProtected);
  plan.reroutes.forEach((r, i) => {
    const before = protectedCum;
    protectedCum += value(r);
    if (i >= MAX_REROUTE_BEATS) return;
    steps.push({
      id: `r${i}`, kind: "reroute", ordinal: i + 1,
      title: `${r.materialGroupText} @ plant ${r.plant}: ${r.fromSupplierName} → ${r.toSupplierName}`,
      subtitle: `${r.materialGroupText} for plant ${r.plant} moves to ${r.toSupplierName}. ${money(value(r))} ${s.kind === "price" ? "saved" : "protected"}.`,
      what: `${money(r.monthlyValueMoved)}/month moves to ${r.toSupplierName} on contract ${r.contractId}` +
            (r.openCommitmentMoved > 0 ? `; ${money(r.openCommitmentMoved)} of open POs are re-placed.` : "."),
      why: `${r.toSupplierName} (${r.toCountry}, ${r.toRiskLevel} risk, OTIF ${Math.round(r.toOtif * 100)}%) holds ` +
           `${r.sameCompanyCode ? "a contract in the same company code" : `a contract in another company code`} with ` +
           `${money(r.headroomBefore)}/month of headroom; this move leaves ${money(r.headroomAfter)}.` +
           (r.renewalNeeded ? " The contract needs renewal before it can carry the volume for long." : "") +
           (r.note ? ` ${r.note}.` : ""),
      kpis: [
        { label: s.kind === "price" ? "Cost avoided" : "Value protected", value: money(value(r)), tone: "good" },
        { label: "Total protected", before: money(before), after: money(protectedCum), delta: `+${money(value(r))}`, tone: "good" },
        { label: "Moved / mo", value: money(r.monthlyValueMoved), tone: "neutral" },
        { label: "Contract headroom", before: money(r.headroomBefore), after: money(r.headroomAfter),
          delta: `−${money(r.monthlyValueMoved)}`, tone: r.headroomAfter < 5000 ? "bad" : "good" },
        { label: "Share of line", value: `${Math.round(r.share * 100)}%`, tone: r.share < 0.99 ? "warn" : "good" },
      ],
      detail: [
        `Line ${r.line_id}`, `From ${r.fromSupplierName} (${r.fromSupplierId}) to ${r.toSupplierName} (${r.toSupplierId})`,
        `Contract ${r.contractId}${r.renewalNeeded ? " (renewal needed)" : ""}`,
        `Monthly value moved: ${exact(r.monthlyValueMoved)}; open commitment re-placed: ${exact(r.openCommitmentMoved)}`,
        "S/4HANA actions: Create Purchase Order + Flag PO Item for Deletion",
      ],
      change: { from: `${r.fromSupplierName} → plant ${r.plant}`, to: `${r.toSupplierName} → plant ${r.plant}` },
      brokenFlowIds: [r.flow_id],
      reroutesUpto: plan.reroutes.slice(0, i + 1),
      focusNodes: [r.flow_id.split(">")[0], `PLT-${r.plant}`],
      protectedCum, residual: atRisk - protectedCum,
    });
  });
  if (plan.reroutes.length > MAX_REROUTE_BEATS) {
    const rest = plan.reroutes.slice(MAX_REROUTE_BEATS);
    steps.push({
      id: "rmore", kind: "reroute", ordinal: MAX_REROUTE_BEATS + 1,
      title: `${rest.length} further reroutes`,
      subtitle: `${rest.length} smaller lines move to contracted alternates.`,
      what: `${rest.length} further lines move ${money(rest.reduce((a, r) => a + r.monthlyValueMoved, 0))}/month to contracted alternates.`,
      kpis: [{ label: "Reroutes", value: String(rest.length), tone: "neutral" },
             { label: "Total protected", value: money(protectedCum), tone: "good" }],
      detail: rest.slice(0, 25).map((r) => `${r.materialGroupText} @${r.plant}: ${r.fromSupplierName} → ${r.toSupplierName}`),
      brokenFlowIds: rest.map((r) => r.flow_id), reroutesUpto: plan.reroutes, focusNodes: [],
      protectedCum, residual: atRisk - protectedCum,
    });
  }

  plan.unmitigable.slice(0, MAX_BLOCKED_BEATS).forEach((u, i) => {
    const fid = flowOfLine.get(u.line_id);
    steps.push({
      id: `x${i}`, kind: "blocked", ordinal: i + 1,
      title: u.reason === "ADVICE" ? `Action ${i + 1}` : `${u.materialGroupText} @ plant ${u.plant}: not covered`,
      subtitle: u.reason === "ADVICE" ? u.detail : `${money(u.monthlyValueUncovered)}/month from ${u.supplierName}: ${u.reason}.`,
      what: u.reason === "ADVICE" ? u.detail
        : `${u.supplierName} supplied ${u.materialGroupText} to plant ${u.plant}. ${money(u.monthlyValueUncovered)}/month could not be placed: ${u.reason}.`,
      why: blockedWhy(u),
      kpis: [
        { label: u.reason === "ADVICE" ? "Value" : "Stranded value", value: money(u.valueAtRisk), tone: "bad" },
        { label: "Reason", value: u.reason, tone: "warn" },
        ...(u.candidatesTried?.length ? [{ label: "Alternates tried", value: String(u.candidatesTried.length), tone: "warn" as const,
          hint: u.candidatesTried.map((c) => `${c.supplier}: ${money(c.headroomLeft)} left`).join(", ") }] : []),
      ],
      detail: [u.detail, ...(u.candidatesTried ?? []).map((c) => `Tried ${c.supplier}: ${exact(c.headroomLeft)} headroom left`)],
      brokenFlowIds: fid ? [fid] : [], reroutesUpto: plan.reroutes, focusNodes: [],
      protectedCum, residual: atRisk - protectedCum,
    });
  });

  steps.push({
    id: "sum", kind: "summary",
    title: "The plan, and what it costs",
    subtitle: `${s.protectedPct}% of the exposure covered by ${plan.reroutes.length} reroute${plan.reroutes.length === 1 ? "" : "s"}` +
              (plan.paymentBlocks.length ? ` and ${plan.paymentBlocks.length} payment block${plan.paymentBlocks.length === 1 ? "" : "s"}.` : "."),
    what: `${plan.reroutes.length} reroutes to ${s.alternatesUsed} contracted alternates protect ${money(s.valueProtected)} of ` +
          `${money(atRisk)} (${s.protectedPct}%). ${money(s.valueUnprotected)} remains exposed.`,
    why: s.renewalsNeeded
      ? `${s.renewalsNeeded} of the contracts used need renewal — the plan holds only if procurement renews them.`
      : "Everything the plan could not place is a structural sourcing gap, not an execution failure.",
    kpis: [
      { label: "Protected", value: money(s.valueProtected), tone: "good" },
      { label: "Protected share", value: `${s.protectedPct}%`, tone: "good" },
      { label: "Still exposed", value: money(s.valueUnprotected), tone: "bad" },
      { label: "Moved / mo", value: money(s.monthlyValueMoved), tone: "neutral" },
      { label: "Open POs re-placed", value: money(s.openCommitmentMoved), tone: "neutral" },
      { label: "AP blocked", value: money(s.apBlockedUsd), tone: s.apBlockedUsd ? "warn" : "neutral" },
    ],
    detail: [...plan.actions.slice(0, 20), ...plan.caveats.map((c) => `Caveat: ${c}`)],
    brokenFlowIds: plan.unmitigable.map((u) => flowOfLine.get(u.line_id)).filter(Boolean) as string[],
    reroutesUpto: plan.reroutes, focusNodes: [], protectedCum, residual: s.valueUnprotected,
  });
  return steps;
}
