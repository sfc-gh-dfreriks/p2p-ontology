/**
 * Recovery plan: move lost material-group lines to contracted alternates, inside
 * their real headroom, block payments where the law or the situation demands it,
 * and say plainly what cannot be saved.
 *
 * The output is the MitigationPlan in docs/build/PLAN_CONTRACT.md — the S/4HANA
 * writeback consumes it (Create Purchase Order + Flag PO Item for Deletion per
 * reroute, Set Supplier Payment Block per payment block). Change both or neither.
 *
 * Allocation is greedy by value at risk: the most valuable lost line picks first.
 * For each line the alternates for the same material group are ranked — same
 * company code contract first (no new legal entity onboarding), then lowest risk,
 * highest OTIF, cheapest contract price — and filled up to the headroom each has
 * left (headroom is consumed across lines, so two lines cannot both spend it).
 * A line may split over at most two alternates.
 *
 * Two kinds of "cannot be saved":
 *   - NO CONTRACTED ALTERNATE: nobody else holds a contract for the material group
 *     (or the only ones are sanctioned / caught in the same event): source a new one.
 *   - NO HEADROOM: alternates exist but are full: expand the contract or spot-buy.
 */
import {
  loadNetwork, disruptedSuppliers, round, type ScenarioResult, type AffectedLine, type Alternate,
} from "./scenario.js";

export interface Reroute {
  line_id: string;
  flow_id: string;
  fromSupplierId: string; fromSupplierName: string;
  toSupplierId: string; toSupplierName: string;
  plant: string; companyCode: string; materialGroup: string; materialGroupText: string; category: string;
  contractId: string; renewalNeeded: boolean;
  monthlyValueMoved: number;
  openCommitmentMoved: number;
  share: number;
  // display extras
  toCountry: string; toRiskLevel: string; toOtif: number;
  sameCompanyCode: boolean;
  headroomBefore: number; headroomAfter: number;
  valueProtected: number;
  /** price kind: cost increase avoided by moving to a contracted price */
  savings?: number;
  note?: string;
}

export interface PaymentBlock {
  supplierId: string; supplierName: string;
  reason: "SANCTIONS" | "SUPPLIER_FAILURE";
  openApUsd: number; companyCodes: string[];
}

export interface Unmitigable {
  line_id: string;
  supplierId: string; supplierName: string;
  plant: string; companyCode: string; materialGroup: string; materialGroupText: string;
  valueAtRisk: number;
  monthlyValueUncovered: number;
  reason: "NO CONTRACTED ALTERNATE" | "NO HEADROOM" | "ADVICE";
  detail: string;
  candidatesTried?: { supplier: string; headroomLeft: number }[];
}

export interface MitigationPlan {
  reroutes: Reroute[];
  paymentBlocks: PaymentBlock[];
  unmitigable: Unmitigable[];
  summary: {
    kind: string;
    valueAtRisk: number; valueProtected: number; valueUnprotected: number; protectedPct: number;
    monthlyValueMoved: number; openCommitmentMoved: number;
    alternatesUsed: number; renewalsNeeded: number;
    paymentBlocks: number; apBlockedUsd: number;
    savings: number;
  };
  /** alternates that took volume, and the headroom they keep */
  headroomAfter: { supplierId: string; supplierName: string; materialGroup: string; companyCode: string;
                   contractId: string; headroomBefore: number; moved: number; headroomLeft: number }[];
  actions: string[];
  caveats: string[];
}

const RISK_RANK: Record<string, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 };
const MIN_MOVE = 500; // USD/month; below this a reroute is noise

export function mitigate(res: ScenarioResult): MitigationPlan {
  const d = res.disruption;
  if (d.kind === "capture") return capturePlan(res);

  const net = loadNetwork();
  const down = d.kind === "price" ? new Set<string>() : disruptedSuppliers(d);
  const ledger = new Map<string, { alt: Alternate; left: number; moved: number }>();
  const key = (a: Alternate) => `${a.golden_supplier_id}|${a.material_group}|${a.company_code}`;
  for (const a of net.alternates) ledger.set(key(a), { alt: a, left: a.headroom_usd_month, moved: 0 });

  // Price shocks: only lines exposed off-contract can be helped by moving them onto
  // a contracted price; on-contract lines are already protected.
  const candidates: AffectedLine[] = res.lines
    .filter((l) => d.kind === "price" ? !l.onContract && l.costIncrease > 0
                                      : l.monthly_value * l.impactFactor >= MIN_MOVE &&
                                        (l.valueAtRisk > 0 || d.kind === "sanctions"))
    .sort((a, b) => b.valueAtRisk - a.valueAtRisk || b.monthly_value - a.monthly_value);

  const reroutes: Reroute[] = [];
  const unmitigable: Unmitigable[] = [];

  for (const l of candidates) {
    const need = l.monthly_value * (d.kind === "price" ? 1 : l.impactFactor);
    const options = [...ledger.values()]
      .filter((x) => x.alt.material_group === l.materialGroup)
      .filter((x) => x.alt.golden_supplier_id !== l.supplierId)
      .filter((x) => !truthy(x.alt.sanctions_hit) && !down.has(x.alt.golden_supplier_id));
    if (!options.length) {
      unmitigable.push(unmit(l, need, "NO CONTRACTED ALTERNATE",
        `No other contracted supplier for ${l.materialGroupText} outside the disruption; run a sourcing event.`));
      continue;
    }
    const ranked = options
      .filter((x) => x.left >= MIN_MOVE)
      .sort((a, b) =>
        Number(b.alt.company_code === l.companyCode) - Number(a.alt.company_code === l.companyCode) ||
        (RISK_RANK[a.alt.risk_level] ?? 9) - (RISK_RANK[b.alt.risk_level] ?? 9) ||
        b.alt.otif_rate - a.alt.otif_rate ||
        a.alt.avg_contract_price - b.alt.avg_contract_price);
    let remaining = need;
    for (const x of ranked.slice(0, 2)) {
      if (remaining < MIN_MOVE) break;
      const move = Math.min(remaining, x.left);
      const share = move / Math.max(need, 1);
      const before = x.left;
      x.left -= move; x.moved += move; remaining -= move;
      reroutes.push({
        line_id: l.line_id, flow_id: l.flow_id,
        fromSupplierId: l.supplierId, fromSupplierName: l.supplierName,
        toSupplierId: x.alt.golden_supplier_id, toSupplierName: x.alt.supplier_name,
        plant: l.plant, companyCode: l.companyCode,
        materialGroup: l.materialGroup, materialGroupText: l.materialGroupText, category: l.category,
        contractId: x.alt.contract_id, renewalNeeded: truthy(x.alt.renewal_needed),
        monthlyValueMoved: round(move),
        openCommitmentMoved: round(l.open_commitment_usd * share),
        share: round(share, 3),
        toCountry: x.alt.country, toRiskLevel: x.alt.risk_level, toOtif: x.alt.otif_rate,
        sameCompanyCode: x.alt.company_code === l.companyCode,
        headroomBefore: round(before), headroomAfter: round(x.left),
        valueProtected: round(l.valueAtRisk * share),
        savings: d.kind === "price" ? round(l.costIncrease * share) : undefined,
        note: x.left < MIN_MOVE ? "uses the last of this contract's headroom" : undefined,
      });
    }
    if (remaining >= MIN_MOVE) {
      unmitigable.push(unmit(l, remaining, "NO HEADROOM",
        `Contracted alternates for ${l.materialGroupText} are full; expand a contract or spot-buy.`,
        options.map((x) => ({ supplier: x.alt.supplier_name, headroomLeft: round(x.left) }))));
    }
  }

  // ---- payment blocks --------------------------------------------------------
  const paymentBlocks: PaymentBlock[] = [];
  if (d.kind === "sanctions" || d.kind === "supplier") {
    const bySup = new Map<string, PaymentBlock>();
    // open AP per supplier comes from every flow, not only the lines that were at risk
    for (const f of net.flows) for (const l of f.lines ?? []) {
      if (!down.has(l.golden_supplier_id)) continue;
      const cc = net.nodes.find((n) => n.node_id === f.target_id)?.company_code ?? "";
      const b = bySup.get(l.golden_supplier_id) ?? {
        supplierId: l.golden_supplier_id, supplierName: l.supplier_name,
        reason: d.kind === "sanctions" ? "SANCTIONS" as const : "SUPPLIER_FAILURE" as const,
        openApUsd: 0, companyCodes: [] as string[],
      };
      b.openApUsd += l.unpaid_usd;
      if (cc && !b.companyCodes.includes(cc)) b.companyCodes.push(cc);
      bySup.set(l.golden_supplier_id, b);
    }
    for (const b of bySup.values()) {
      b.openApUsd = round(b.openApUsd);
      // a failed supplier's AP is only held when there is AP to hold; sanctions always block
      if (d.kind === "sanctions" || b.openApUsd > 0) paymentBlocks.push(b);
    }
    paymentBlocks.sort((a, b) => b.openApUsd - a.openApUsd);
  }

  const valueAtRisk = d.kind === "price" ? res.totals.costIncrease : res.totals.supplyAtRisk;
  const valueProtected = d.kind === "price"
    ? reroutes.reduce((s, r) => s + (r.savings ?? 0), 0)
    : reroutes.reduce((s, r) => s + r.valueProtected, 0);
  const headroomAfter = [...ledger.values()].filter((x) => x.moved > 0).map((x) => ({
    supplierId: x.alt.golden_supplier_id, supplierName: x.alt.supplier_name,
    materialGroup: x.alt.material_group, companyCode: x.alt.company_code, contractId: x.alt.contract_id,
    headroomBefore: round(x.alt.headroom_usd_month), moved: round(x.moved), headroomLeft: round(x.left),
  }));

  const plan: MitigationPlan = {
    reroutes, paymentBlocks, unmitigable,
    summary: {
      kind: d.kind,
      valueAtRisk: round(valueAtRisk),
      valueProtected: round(valueProtected),
      valueUnprotected: round(Math.max(0, valueAtRisk - valueProtected)),
      protectedPct: round(100 * valueProtected / Math.max(valueAtRisk, 1), 1),
      monthlyValueMoved: round(reroutes.reduce((s, r) => s + r.monthlyValueMoved, 0)),
      openCommitmentMoved: round(reroutes.reduce((s, r) => s + r.openCommitmentMoved, 0)),
      alternatesUsed: new Set(reroutes.map((r) => r.toSupplierId)).size,
      renewalsNeeded: new Set(reroutes.filter((r) => r.renewalNeeded).map((r) => r.contractId)).size,
      paymentBlocks: paymentBlocks.length,
      apBlockedUsd: round(paymentBlocks.reduce((s, b) => s + b.openApUsd, 0)),
      savings: d.kind === "price" ? round(valueProtected) : 0,
    },
    headroomAfter,
    actions: [],
    caveats: [
      "Allocation is greedy by value at risk, not a proven optimum.",
      "Alternate headroom = 1.3 x the supplier's peak month in 24 months, less its run rate.",
      "Part qualification and lead time at the alternate are not modelled.",
      ...(d.kind === "price" ? ["Moving off-contract volume onto a contracted price avoids the increase only while the contract price holds."] : []),
    ],
  };
  plan.actions = buildActions(plan);
  return plan;
}

function unmit(l: AffectedLine, monthly: number, reason: Unmitigable["reason"], detail: string,
               tried?: Unmitigable["candidatesTried"]): Unmitigable {
  const share = monthly / Math.max(l.monthly_value * (l.impactFactor || 1), 1);
  return {
    line_id: l.line_id, supplierId: l.supplierId, supplierName: l.supplierName,
    plant: l.plant, companyCode: l.companyCode, materialGroup: l.materialGroup, materialGroupText: l.materialGroupText,
    valueAtRisk: round(l.valueAtRisk * Math.min(1, share)), monthlyValueUncovered: round(monthly),
    reason, detail, candidatesTried: tried,
  };
}

const usd = (n: number) => "$" + Math.round(n).toLocaleString("en-US");

function buildActions(p: MitigationPlan): string[] {
  const a: string[] = [];
  for (const b of p.paymentBlocks) {
    a.push(`Set payment block on ${b.supplierName} (${b.reason === "SANCTIONS" ? "sanctions" : "supplier failure"})` +
      ` — ${usd(b.openApUsd)} open AP in company code${b.companyCodes.length === 1 ? "" : "s"} ${b.companyCodes.join(", ") || "n/a"}.`);
  }
  for (const r of p.reroutes) {
    a.push(`Move ${usd(r.monthlyValueMoved)}/month of ${r.materialGroupText} for plant ${r.plant} from ` +
      `${r.fromSupplierName} to ${r.toSupplierName} on contract ${r.contractId}` +
      (r.openCommitmentMoved > 0 ? `; re-place ${usd(r.openCommitmentMoved)} of open POs` : "") +
      (r.renewalNeeded ? " (contract needs renewal)" : "") + (r.note ? ` — ${r.note}` : "") + ".");
  }
  for (const u of p.unmitigable) {
    a.push(`${u.materialGroupText} for plant ${u.plant} from ${u.supplierName}: ${usd(u.monthlyValueUncovered)}/month ` +
      `uncovered — ${u.reason}. ${u.detail}`);
  }
  return a;
}

/** Invoice-capture outage: nothing to reroute or write back; the response is operational. */
function capturePlan(res: ScenarioResult): MitigationPlan {
  const t = res.totals, d = res.disruption;
  const ccs = res.origin.map((o) => o.node_name).join(", ");
  const advice = (detail: string, value: number): Unmitigable => ({
    line_id: "", supplierId: "", supplierName: "", plant: "", companyCode: "", materialGroup: "", materialGroupText: "",
    valueAtRisk: round(value), monthlyValueUncovered: 0, reason: "ADVICE", detail,
  });
  const unmitigable = [
    advice(`Route ${ccs} invoices to the manual AP queue / shared-service centre for the ${d.durationDays}-day outage; ` +
           `${usd(t.invoiceBacklogUsd)} of invoices would otherwise back up.`, t.invoiceBacklogUsd),
    advice(`Prioritise invoices carrying early-payment discounts: ${usd(t.discountsLost)} of discounts is at risk.`, t.discountsLost),
    advice(`Pre-approve a payment run on goods-received, matched POs (evaluated receipt settlement) to keep ` +
           `${usd(t.latePaymentsUsd)} from going late.`, t.latePaymentsUsd),
    advice(`Tell the ${t.suppliersOnHoldRisk} suppliers most exposed to late payment before they place Meridian on credit hold.`, 0),
    advice("Hold duplicate-invoice checks after recovery: backlogs are when duplicates slip through.", 0),
  ];
  return {
    reroutes: [], paymentBlocks: [], unmitigable,
    summary: {
      kind: "capture", valueAtRisk: t.valueAtRisk, valueProtected: 0, valueUnprotected: t.valueAtRisk,
      protectedPct: 0, monthlyValueMoved: 0, openCommitmentMoved: 0, alternatesUsed: 0, renewalsNeeded: 0,
      paymentBlocks: 0, apBlockedUsd: 0, savings: 0,
    },
    headroomAfter: [],
    actions: unmitigable.map((u) => u.detail),
    caveats: [
      "An invoice-capture outage is an AP operations problem: there is nothing to reroute or write back to S/4HANA.",
      "Discount and late-payment figures use the typical discount share of spend from the operations pulse.",
    ],
  };
}

function truthy(v: unknown): boolean {
  return v === true || v === 1 || v === "1" || v === "true";
}
