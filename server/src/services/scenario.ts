/**
 * Procure-to-pay disruption propagation.
 *
 * Runs in-process over data/p2p_network.json (tools/export_ontology_network.py),
 * which was built by walking the governed "Procure to Pay" Business Ontology
 * domain: Supplier <-is placed with- Purchase Order Line -is ordered for-> Plant
 * -belongs to-> Company Code. 74 nodes and ~300 flows, so a simulation is
 * microseconds and the UI can re-run on every slider movement.
 *
 * ---------------------------------------------------------------------------
 * The model, stated plainly
 * ---------------------------------------------------------------------------
 *  hop 0  the disrupted supplier nodes (or, for an invoice-capture outage, the
 *         company codes whose AP intake stops).
 *  hop 1  plants, via Supply flows. Each flow is split into material-group lines.
 *         A line loses `impactFactor` of its monthly value; the spend category's
 *         continuity buffer defers the hit:
 *            daysAtRisk  = max(0, duration - buffer_days)
 *            valueAtRisk = monthly_value x impactFactor x daysAtRisk / 30
 *  hop 2  company codes, via Payables flows: the financial exposure that lands
 *         in AP — open commitments stuck with the supplier, unpaid invoices,
 *         early-payment discounts at risk.
 *
 * Price shocks lose no supply: their impact is the cost increase on monthly
 * spend for the event plus the repricing of open commitments. On-contract lines
 * are partly protected by contract price (escalation clauses pass through 25%).
 */
import fs from "node:fs";
import path from "node:path";

// ---------------------------------------------------------------- data shapes

export interface Node {
  node_id: string; node_name: string; node_type: "Supplier" | "Plant" | "Company Code";
  city: string | null; country: string; country_code?: string;
  latitude: number; longitude: number;
  plant: string | null; company_code: string | null;
  suppliers?: string[]; risk_level?: string; sanctions_hit?: boolean;
  otif_rate?: number | null; is_tail?: boolean; currency?: string;
}

export interface Line {
  golden_supplier_id: string; supplier_name: string;
  material_group: string; material_group_text: string; category: string;
  monthly_value: number; open_commitment_usd: number; open_po_lines: number;
  unpaid_usd: number; discount_at_risk_usd: number; on_contract: boolean; otif_rate: number | null;
}

export interface Flow {
  flow_id: string; flow_type: "Supply" | "Payables";
  source_id: string; target_id: string;
  monthly_value: number; open_commitment_usd?: number; open_po_lines?: number;
  unpaid_usd?: number; unpaid_invoices?: number; unmatched_invoices?: number;
  discount_at_risk_usd?: number;
  source_name: string; source_type: string; source_country: string; source_lat: number; source_lon: number;
  target_name: string; target_type: string; target_country: string; target_lat: number; target_lon: number;
  lines?: Line[];
}

export interface Alternate {
  material_group: string; company_code: string; golden_supplier_id: string; supplier_name: string;
  country: string; risk_level: string; sanctions_hit: number | boolean; otif_rate: number;
  contract_id: string; renewal_needed: number | boolean; avg_contract_price: number;
  headroom_usd_month: number; run_rate_usd: number;
}

export interface Network {
  nodes: Node[]; flows: Flow[]; alternates: Alternate[];
  categories: { category: string; buffer_days: number; material_groups: number }[];
  material_groups: { material_group: string; material_group_text: string; category: string; contracted_suppliers: number }[];
  payables: { company_code: string; open_items: number; open_ap_usd: number; overdue_usd: number;
              discount_available_usd: number; blocked_items: number }[];
  totals: any; source: string; notes: Record<string, string>; lineage?: Record<string, string>;
}

// ------------------------------------------------------------------ scenario

export type DisruptionKind =
  | "supplier"   // supplier node(s) fail: `severity` of their supply is lost
  | "sanctions"  // a screening hit: buying stops AND payments must be blocked
  | "country"    // trade / port / weather event degrades every supplier in a country
  | "price"      // a commodity price shock on material groups or categories
  | "capture";   // invoice capture / AP automation outage at company codes

export const KINDS: DisruptionKind[] = ["supplier", "sanctions", "country", "price", "capture"];

export interface Disruption {
  kind: DisruptionKind;
  /** supplier/sanctions: supplier node ids; country: ISO codes; price: material groups or
   *  categories; capture: company codes or "ALL". */
  targets: string[];
  /** sanctions only: restrict the hit to these golden supplier ids inside the target node. */
  suppliers?: string[];
  /** 0..1 share of supply lost; for `price`, the price increase (0.25 = +25%). */
  severity: number;
  durationDays: number;
  label?: string;
}

export interface AffectedLine {
  line_id: string; flow_id: string;
  supplierId: string; supplierName: string;
  plant: string; companyCode: string;
  materialGroup: string; materialGroupText: string; category: string;
  onContract: boolean;
  monthly_value: number; impactFactor: number;
  bufferDays: number; daysAtRisk: number;
  valueAtRisk: number;
  open_commitment_usd: number; unpaid_usd: number; discount_at_risk_usd: number;
  /** price kind: cost increase over the event incl. repriced open commitments */
  costIncrease: number;
}

export interface AffectedFlow {
  flow_id: string; flow_type: string;
  /** display label: the main material group on the flow */
  material_category: string;
  source_id: string; source_name: string;
  target_id: string; target_name: string; target_type: string;
  monthly_value: number;
  impactFactor: number; daysAtRisk: number;
  valueAtRisk: number;
  /** hop 2 (Payables): open commitments + unpaid AP + discounts exposed at the company code */
  financialExposure: number;
  openCommitmentAtRisk: number; unpaidAtRisk: number; discountAtRisk: number;
  hop: number; reason: string;
  lines: AffectedLine[];
}

export interface ImpairedNode {
  node_id: string; node_name: string; node_type: string;
  plant: string | null; company_code: string | null; country?: string;
  hop: number;
  /** 0..1 share of this node's monthly supply (or AP intake) degraded */
  impairment: number;
  bufferDays: number | null;
  daysExposed: number;
  valueAtRisk: number;
  causedBy?: string;
}

export interface ScenarioResult {
  disruption: Disruption;
  origin: ImpairedNode[];
  impaired: ImpairedNode[];
  flows: AffectedFlow[];
  lines: AffectedLine[];
  hops: { hop: number; nodes: number; flows: number; valueAtRisk: number }[];
  totals: {
    valueAtRisk: number;            // supply value at risk (or cost increase / capture cost)
    monthlyNetworkValue: number;    // monthly spend through the network
    pctOfNetwork: number;
    supplyAtRisk: number;
    costIncrease: number;
    openCommitmentAtRisk: number;
    unpaidAtRisk: number;
    discountAtRisk: number;
    financialExposure: number;
    invoiceBacklogUsd: number;
    discountsLost: number;
    latePaymentsUsd: number;
    suppliersOnHoldRisk: number;
    costOfDisruption: number;
    suppliersAffected: number;
    linesAffected: number;
    plantsImpaired: number;
    companyCodesAffected: number;
    maxHop: number;
  };
  assumptions: string[];
}

const DAYS_PER_MONTH = 30;
/** share of a contract price increase that escalation clauses pass through */
const CONTRACT_PASS_THROUGH = 0.25;
/** days of invoice backlog AP absorbs before payments start going late */
const AP_SLACK_DAYS = 5;

let _net: Network | null = null;
let _discountShare: number | null = null;

export function loadNetwork(): Network {
  if (_net) return _net;
  const f = path.resolve(import.meta.dirname, "../../../data/p2p_network.json");
  if (!fs.existsSync(f)) {
    throw new Error(`Scenario network not found at ${f}. Run: python3 tools/export_ontology_network.py`);
  }
  _net = JSON.parse(fs.readFileSync(f, "utf-8")) as Network;
  return _net;
}

/** Early-payment discount offered per $ of spend, from the operations pulse (captured + lost). */
function discountShare(): number {
  if (_discountShare !== null) return _discountShare;
  try {
    const t = JSON.parse(fs.readFileSync(
      path.resolve(import.meta.dirname, "../../../data/p2p_thread.json"), "utf-8"));
    const o = t.operations.totals;
    _discountShare = (o.discount_captured_usd + o.discount_lost_usd) / Math.max(o.spend_usd, 1);
  } catch { _discountShare = 0.0026; }
  return _discountShare;
}

export function bufferFor(category: string): number {
  return loadNetwork().categories.find((c) => c.category === category)?.buffer_days ?? 0;
}

export function plantNode(net: Network, plantNodeId: string) {
  return net.nodes.find((n) => n.node_id === plantNodeId);
}

/** Golden supplier ids a disruption takes down (sanctions may name a subset of a tail node). */
export function disruptedSuppliers(d: Disruption): Set<string> {
  const net = loadNetwork();
  const out = new Set<string>();
  if (d.kind === "sanctions" && d.suppliers?.length) { d.suppliers.forEach((s) => out.add(s)); return out; }
  const seeds = d.kind === "country"
    ? net.nodes.filter((n) => n.node_type === "Supplier" && d.targets.includes(n.country_code ?? ""))
    : d.kind === "supplier" || d.kind === "sanctions"
      ? net.nodes.filter((n) => d.targets.includes(n.node_id)) : [];
  for (const n of seeds) for (const s of n.suppliers ?? []) out.add(s);
  return out;
}

// --------------------------------------------------------------- propagation

export function simulate(d: Disruption): ScenarioResult {
  const net = loadNetwork();
  const node = new Map(net.nodes.map((n) => [n.node_id, n]));
  const sev = d.kind === "price" ? Math.max(0, d.severity) : Math.max(0, Math.min(1, d.severity));
  const dur = Math.max(1, d.durationDays);
  const supply = net.flows.filter((f) => f.flow_type === "Supply");
  const payables = net.flows.filter((f) => f.flow_type === "Payables");
  const monthlyNetworkValue = supply.reduce((s, f) => s + f.monthly_value, 0);
  const inbound = new Map<string, number>();
  for (const f of supply) inbound.set(f.target_id, (inbound.get(f.target_id) ?? 0) + f.monthly_value);
  const ccOfPlant = (pid: string) => node.get(pid)?.company_code ?? "";

  const origin = new Map<string, ImpairedNode>();
  const lines: AffectedLine[] = [];
  const flowsOut: AffectedFlow[] = [];
  let invoiceBacklogUsd = 0, discountsLost = 0, latePaymentsUsd = 0, suppliersOnHoldRisk = 0;

  const mkLine = (f: Flow, l: Line, factor: number, reason: "supply" | "price"): AffectedLine => {
    const buf = reason === "price" ? 0 : bufferFor(l.category);
    const days = reason === "price" ? dur : Math.max(0, dur - buf);
    const plant = node.get(f.target_id)?.plant ?? "";
    const costIncrease = reason === "price"
      ? l.monthly_value * factor * dur / DAYS_PER_MONTH + l.open_commitment_usd * factor : 0;
    return {
      line_id: `${l.golden_supplier_id}>${plant}>${l.material_group}`, flow_id: f.flow_id,
      supplierId: l.golden_supplier_id, supplierName: l.supplier_name,
      plant, companyCode: ccOfPlant(f.target_id),
      materialGroup: l.material_group, materialGroupText: l.material_group_text, category: l.category,
      onContract: !!l.on_contract,
      monthly_value: round(l.monthly_value), impactFactor: round(factor, 3),
      bufferDays: buf, daysAtRisk: days,
      valueAtRisk: round(reason === "price" ? costIncrease : l.monthly_value * factor * days / DAYS_PER_MONTH),
      open_commitment_usd: round(l.open_commitment_usd * (reason === "price" ? 1 : factor)),
      unpaid_usd: round(l.unpaid_usd * (reason === "price" ? 0 : factor)),
      discount_at_risk_usd: round(l.discount_at_risk_usd * (reason === "price" ? 0 : factor)),
      costIncrease: round(costIncrease),
    };
  };

  const addOrigin = (n: Node, impairment: number, value = 0) => {
    const cur = origin.get(n.node_id);
    if (cur) { cur.valueAtRisk += value; return; }
    origin.set(n.node_id, {
      node_id: n.node_id, node_name: n.node_name, node_type: n.node_type,
      plant: n.plant, company_code: n.company_code, country: n.country_code ?? n.country,
      hop: 0, impairment, bufferDays: null, daysExposed: dur, valueAtRisk: value,
    });
  };

  if (d.kind === "capture") {
    // AP intake stops: invoices for every supplier billing the company code pile up.
    const all = d.targets.includes("ALL");
    const ccs = net.nodes.filter((n) => n.node_type === "Company Code" && (all || d.targets.includes(n.company_code ?? "")));
    const share = discountShare();
    for (const cc of ccs) {
      const pay = payables.filter((f) => f.target_id === cc.node_id);
      const plantIds = new Set(pay.map((f) => f.source_id));
      const inflows = supply.filter((f) => plantIds.has(f.target_id));
      const monthly = inflows.reduce((s, f) => s + f.monthly_value, 0);
      const backlog = monthly * sev * dur / DAYS_PER_MONTH;
      const discAtRisk = inflows.reduce((s, f) => s + (f.discount_at_risk_usd ?? 0), 0) * sev;
      const lost = discAtRisk + backlog * share;
      const late = backlog * Math.max(0, dur - AP_SLACK_DAYS) / dur;
      const sups = new Set(inflows.flatMap((f) => (f.lines ?? []).map((l) => l.golden_supplier_id)));
      invoiceBacklogUsd += backlog; discountsLost += lost; latePaymentsUsd += late;
      suppliersOnHoldRisk += dur > 30 ? sups.size : Math.round(sups.size * Math.max(0, dur - AP_SLACK_DAYS) / 30);
      addOrigin(cc, sev, round(lost));
      for (const f of pay) {
        const pm = inflows.filter((x) => x.target_id === f.source_id).reduce((s, x) => s + x.monthly_value, 0);
        const b = pm * sev * dur / DAYS_PER_MONTH;
        flowsOut.push(flowRow(f, 0, sev, dur, round(b * share), "AP intake stopped", [],
          { fin: round(b), oc: 0, ap: round(b), disc: round(b * share) }));
      }
      for (const f of inflows) {
        const b = f.monthly_value * sev * dur / DAYS_PER_MONTH;
        flowsOut.push(flowRow(f, 1, sev, dur, round(b * share + (f.discount_at_risk_usd ?? 0) * sev),
          "invoices unprocessed", [], { fin: round(b), oc: 0, ap: round(b), disc: round((f.discount_at_risk_usd ?? 0) * sev) }));
      }
    }
  } else {
    const hit = disruptedSuppliers(d);
    const priceHit = (l: Line) => d.targets.includes(l.material_group) || d.targets.includes(l.category);
    for (const f of supply) {
      const src = node.get(f.source_id);
      if (!src) continue;
      let ls: AffectedLine[] = [];
      if (d.kind === "price") {
        ls = (f.lines ?? []).filter(priceHit)
          .map((l) => mkLine(f, l, sev * (l.on_contract ? CONTRACT_PASS_THROUGH : 1), "price"));
      } else {
        const factor = d.kind === "sanctions" ? 1 : sev;
        ls = (f.lines ?? []).filter((l) => hit.has(l.golden_supplier_id)).map((l) => mkLine(f, l, factor, "supply"));
      }
      if (!ls.length) continue;
      lines.push(...ls);
      const v = ls.reduce((s, l) => s + l.valueAtRisk, 0);
      addOrigin(src, d.kind === "price" ? 0 : (d.kind === "sanctions" ? 1 : sev), v);
      const lostMonthly = ls.reduce((s, l) => s + l.monthly_value * (d.kind === "price" ? 0 : l.impactFactor), 0);
      flowsOut.push(flowRow(f, 1, lostMonthly / Math.max(f.monthly_value, 1), Math.max(...ls.map((l) => l.daysAtRisk)), round(v),
        d.kind === "price" ? `price +${Math.round(sev * 100)}%` :
          d.kind === "sanctions" ? "sanctioned: buying stopped" :
            d.kind === "country" ? `${src.country_code} event` : "supplier failed", ls,
        { fin: 0, oc: sum(ls, "open_commitment_usd"), ap: sum(ls, "unpaid_usd"), disc: sum(ls, "discount_at_risk_usd") }));
    }
    // hop 2: what lands in each company code's AP and commitments
    const byPlant = new Map<string, AffectedLine[]>();
    for (const l of lines) {
      const pid = `PLT-${l.plant}`;
      (byPlant.get(pid) ?? byPlant.set(pid, []).get(pid)!).push(l);
    }
    for (const f of payables) {
      const ls = byPlant.get(f.source_id);
      if (!ls) continue;
      const oc = d.kind === "price" ? 0 : sum(ls, "open_commitment_usd");
      const ap = sum(ls, "unpaid_usd"), disc = sum(ls, "discount_at_risk_usd");
      const fin = d.kind === "price" ? sum(ls, "costIncrease") : oc + ap + disc;
      flowsOut.push(flowRow(f, 2, Math.min(1, fin / Math.max(f.monthly_value, 1)), dur, round(fin),
        d.kind === "price" ? "cost increase booked" : "commitments and AP exposed", [],
        { fin: round(fin), oc: d.kind === "price" ? 0 : round(oc), ap: round(ap), disc: round(disc) }));
    }
  }

  // ---- impaired nodes ------------------------------------------------------
  const impaired = new Map<string, ImpairedNode>();
  for (const f of flowsOut) {
    if (f.hop === 0) continue;
    const t = node.get(f.target_id);
    if (!t) continue;
    const cur = impaired.get(t.node_id);
    const val = f.hop === 2 ? f.financialExposure : f.valueAtRisk;
    const share = f.hop === 1 && d.kind !== "price" && d.kind !== "capture"
      ? (f.monthly_value * f.impactFactor) / Math.max(inbound.get(t.node_id) ?? 1, 1) : f.impactFactor;
    if (cur) {
      cur.impairment = Math.min(1, cur.impairment + (f.hop === 1 ? share : 0));
      cur.valueAtRisk += val;
      cur.daysExposed = Math.max(cur.daysExposed, f.daysAtRisk);
    } else {
      impaired.set(t.node_id, {
        node_id: t.node_id, node_name: t.node_name, node_type: t.node_type,
        plant: t.plant, company_code: t.company_code, country: t.country,
        hop: f.hop, impairment: Math.min(1, f.hop === 1 ? share : f.impactFactor),
        bufferDays: f.lines.length ? Math.min(...f.lines.map((l) => l.bufferDays)) : null,
        daysExposed: f.daysAtRisk, valueAtRisk: val,
        causedBy: f.hop === 1 ? `${f.material_category} from ${f.source_name}` : `payables from ${f.source_name}`,
      });
    }
  }
  if (d.kind === "capture") for (const o of origin.values()) impaired.delete(o.node_id);
  const impairedList = [...impaired.values()]
    .map((n) => ({ ...n, impairment: round(n.impairment, 3), valueAtRisk: round(n.valueAtRisk) }))
    .sort((a, b) => a.hop - b.hop || b.valueAtRisk - a.valueAtRisk);
  const originList = [...origin.values()].map((o) => ({ ...o, valueAtRisk: round(o.valueAtRisk) }))
    .sort((a, b) => b.valueAtRisk - a.valueAtRisk);

  // ---- roll up -------------------------------------------------------------
  const flows = flowsOut.sort((a, b) => a.hop - b.hop || b.valueAtRisk - a.valueAtRisk);
  const hopRows: ScenarioResult["hops"] = [];
  for (let h = 0; h <= 2; h++) {
    const hf = flows.filter((f) => f.hop === h);
    const hn = h === 0 ? originList : impairedList.filter((n) => n.hop === h);
    if (!hf.length && !hn.length) continue;
    hopRows.push({ hop: h, nodes: hn.length, flows: hf.length,
      valueAtRisk: round(h === 0 ? originList.reduce((s, o) => s + o.valueAtRisk, 0) : hf.reduce((s, f) => s + f.valueAtRisk, 0)) });
  }

  const supplyAtRisk = d.kind === "price" || d.kind === "capture" ? 0 : sum(lines, "valueAtRisk");
  const costIncrease = d.kind === "price" ? sum(lines, "costIncrease") : 0;
  const oc = d.kind === "price" ? 0 : sum(lines, "open_commitment_usd");
  const ap = d.kind === "capture" ? invoiceBacklogUsd : sum(lines, "unpaid_usd");
  const disc = d.kind === "capture" ? discountsLost : sum(lines, "discount_at_risk_usd");
  const valueAtRisk = d.kind === "capture" ? discountsLost : supplyAtRisk + costIncrease;
  const ccAffected = new Set([...originList, ...impairedList].filter((n) => n.node_type === "Company Code").map((n) => n.node_id));
  const suppliersAffected = d.kind === "capture" ? suppliersOnHoldRisk : new Set(lines.map((l) => l.supplierId)).size;

  return {
    disruption: d,
    origin: originList,
    impaired: impairedList,
    flows,
    lines: lines.sort((a, b) => b.valueAtRisk - a.valueAtRisk),
    hops: hopRows,
    totals: {
      valueAtRisk: round(valueAtRisk),
      monthlyNetworkValue: round(monthlyNetworkValue),
      pctOfNetwork: round(100 * valueAtRisk / Math.max(monthlyNetworkValue, 1), 1),
      supplyAtRisk: round(supplyAtRisk),
      costIncrease: round(costIncrease),
      openCommitmentAtRisk: round(oc),
      unpaidAtRisk: round(ap),
      discountAtRisk: round(disc),
      financialExposure: round(oc + (d.kind === "capture" ? 0 : ap) + disc),
      invoiceBacklogUsd: round(invoiceBacklogUsd),
      discountsLost: round(discountsLost),
      latePaymentsUsd: round(latePaymentsUsd),
      suppliersOnHoldRisk,
      costOfDisruption: round(valueAtRisk + (d.kind === "capture" ? 0 : disc)),
      suppliersAffected,
      linesAffected: lines.length,
      plantsImpaired: [...originList, ...impairedList].filter((n) => n.node_type === "Plant").length,
      companyCodesAffected: ccAffected.size,
      maxHop: hopRows.length ? Math.max(...hopRows.map((h) => h.hop)) : 0,
    },
    assumptions: assumptionsFor(d),
  };
}

function assumptionsFor(d: Disruption): string[] {
  if (d.kind === "capture") return [
    "Invoices for every supplier billing the affected company codes pile up unprocessed for the event.",
    `AP absorbs the first ${AP_SLACK_DAYS} days of backlog; invoices after that are paid late.`,
    "Discounts lost = discounts already at risk plus the typical discount share of the backlog (from the pulse: captured + lost discounts / spend).",
    "Suppliers paid late past 30 days are counted as at risk of putting Meridian on credit hold.",
  ];
  if (d.kind === "price") return [
    "No supply is lost; impact is the cost increase on monthly spend for the event plus repricing of open commitments.",
    `On-contract lines are protected by contract price; escalation clauses pass through ${CONTRACT_PASS_THROUGH * 100}% of the increase.`,
    "Monthly spend is the trailing-12-month average per supplier, plant and material group.",
  ];
  return [
    "Each Supply flow is split into material-group lines; a disrupted supplier loses the severity share of every line.",
    "Spend-category continuity buffers (stock, service notice periods) defer the hit: days at risk = duration - buffer.",
    "Value at risk prorates monthly spend over the days actually exposed.",
    "Hop 2 shows the financial exposure at company codes: open commitments stuck with the supplier, unpaid invoices and discounts at risk.",
    ...(d.kind === "sanctions" ? ["A sanctions hit stops all buying immediately and requires a payment block on open AP."] : []),
  ];
}

function flowRow(
  f: Flow, hop: number, factor: number, days: number, value: number, reason: string, ls: AffectedLine[],
  fin: { fin: number; oc: number; ap: number; disc: number },
): AffectedFlow {
  const top = [...ls].sort((a, b) => b.monthly_value - a.monthly_value)[0];
  const mgs = new Set(ls.map((l) => l.materialGroupText));
  return {
    flow_id: f.flow_id, flow_type: f.flow_type,
    material_category: top ? top.materialGroupText + (mgs.size > 1 ? ` +${mgs.size - 1}` : "") : f.flow_type,
    source_id: f.source_id, source_name: f.source_name,
    target_id: f.target_id, target_name: f.target_name, target_type: f.target_type,
    monthly_value: round(f.monthly_value),
    impactFactor: round(Math.max(0, Math.min(1, factor)), 3), daysAtRisk: days,
    valueAtRisk: value,
    financialExposure: fin.fin, openCommitmentAtRisk: fin.oc, unpaidAtRisk: fin.ap, discountAtRisk: fin.disc,
    hop, reason, lines: ls,
  };
}

function sum<T>(xs: T[], k: keyof T): number {
  return xs.reduce((s, x) => s + Number(x[k] ?? 0), 0);
}

export function round(v: number, dp = 0): number {
  const f = Math.pow(10, dp);
  return Math.round(v * f) / f;
}
