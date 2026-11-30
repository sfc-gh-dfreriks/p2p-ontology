import type { AffectedFlow, ImpairedNode, ScenarioResult } from "./api";

/**
 * Decompose a scenario into individually narrated beats.
 *
 * A hop reveals every flow at that distance simultaneously, which is faithful to
 * the model but hard to follow: three arcs light up at once and the viewer cannot
 * tell which one causes the next hop. Splitting each hop into lettered sub-steps
 * (1a, 1b, 1c) makes the chain legible, and lets the camera frame one lane at a
 * time.
 *
 * Hop 1 beats are Supply lanes into plants, biggest first (the supply hit). Hop 2
 * beats are Payables lanes into company codes (the financial exposure). Small
 * lanes are folded into one "remaining lanes" beat per hop so a country event
 * with a hundred lines still plays in a minute.
 */

/**
 * One number on a popout card.
 *
 * Either a standalone `value`, or a `before` -> `after` pair when the point of the
 * card is what CHANGED at this beat. Tone drives the colour, so a reader can scan
 * the row without reading the labels.
 */
export interface Kpi {
  label: string;
  value?: string;
  before?: string;
  after?: string;
  delta?: string;
  tone: "neutral" | "bad" | "warn" | "good";
  /** Shown on hover — where the number comes from. */
  hint?: string;
}

export interface SubStep {
  /** "0", "1a", "1b", "2a" … */
  id: string;
  hop: number;
  /** undefined on the origin step. */
  letter?: string;
  kind: "origin" | "plant" | "company" | "summary";
  title: string;
  /** What is happening, in one sentence. */
  what: string;
  /** What this causes, when it causes something. */
  consequence?: string;
  /** One short line, burned across the bottom of the map like a film subtitle. */
  subtitle: string;
  /** The mechanism — why the model produces this number, not just what it is. */
  why?: string;
  /** Popout cards for this beat. */
  kpis: Kpi[];
  /** The arithmetic, line by line, for the "explain this step" popover. */
  detail: string[];
  flowIds: string[];
  /** Node ids the camera should frame for this beat. */
  focusNodes: string[];
  valueAtRisk: number;
  /** Cumulative value revealed up to and including this beat. */
  cumulative: number;
  /** The node this beat impairs, if any. */
  impairs?: ImpairedNode;
}

const money = (n: number) => {
  const v = Math.abs(n);
  if (v >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
  return `$${Math.round(n)}`;
};

const exact = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const pct = (n: number) => `${Math.round(n * 100)}%`;
const BEATS_PER_HOP = 8;

function originText(res: ScenarioResult): { title: string; what: string; subtitle: string; why: string } {
  const d = res.disruption, o = res.origin;
  const names = o.slice(0, 3).map((x) => x.node_name).join(", ") + (o.length > 3 ? ` and ${o.length - 3} more` : "");
  switch (d.kind) {
    case "sanctions": return {
      title: `Sanctions hit — ${names}`,
      what: `Screening flags ${d.suppliers?.length ? `${d.suppliers.length} supplier(s) in ${names}` : names}. Buying stops at once and open invoices must be payment-blocked.`,
      subtitle: `Sanctions hit: buying from ${names} stops today.`,
      why: "A sanctions hit is not a capacity question: every PO line must stop and every open AP item must be blocked, regardless of buffers." };
    case "country": return {
      title: `Country event — ${d.targets.join(", ")}`,
      what: `${o.length} supplier nodes in ${d.targets.join(", ")} deliver at ${pct(1 - d.severity)} for ${d.durationDays} days.`,
      subtitle: `${d.targets.join(", ")} suppliers lose ${pct(d.severity)} of supply for ${d.durationDays} days.`,
      why: "A trade, port or weather event hits every supplier in the country at once — the ripple is wide because spend is spread across many suppliers." };
    case "price": return {
      title: `Price shock — ${d.targets.join(", ")} +${pct(d.severity)}`,
      what: `${d.targets.join(", ")} prices rise ${pct(d.severity)} for ${d.durationDays} days. No supply is lost; ${o.length} suppliers' lines reprice.`,
      subtitle: `${d.targets.join(", ")} reprices +${pct(d.severity)}. Off-contract spend takes the full increase.`,
      why: "On-contract lines are protected by contract price (25% pass-through via escalation clauses); off-contract lines reprice in full, including open commitments." };
    case "capture": return {
      title: `Invoice capture outage — ${names}`,
      what: `AP automation is down for ${d.durationDays} days at ${names}. Invoices pile up unprocessed.`,
      subtitle: `Invoice capture down ${d.durationDays} days: ${money(res.totals.invoiceBacklogUsd)} of invoices back up.`,
      why: "Invoice Capture -is posted as-> Supplier Invoice stops; nothing is posted, so discounts lapse and payments go late after the AP slack is used." };
    default: return {
      title: `${names} fails`,
      what: `${names} loses ${pct(d.severity)} of supply for ${d.durationDays} days.`,
      subtitle: `${names} goes down: ${pct(d.severity)} of supply, ${d.durationDays} days.`,
      why: "Nothing has failed at the plants yet. Each spend category holds a continuity buffer, so only the days beyond the buffer reach production." };
  }
}

export function buildSubSteps(res: ScenarioResult | null): SubStep[] {
  if (!res) return [];
  const impairedById = new Map([...res.origin, ...res.impaired].map((n) => [n.node_id, n]));
  const steps: SubStep[] = [];
  let cumulative = 0;
  const d = res.disruption;

  if (res.origin.length) {
    const t = originText(res);
    const ov = res.origin.reduce((s, o) => s + o.valueAtRisk, 0);
    steps.push({
      id: "0", hop: 0, kind: "origin", ...t,
      kpis: [
        { label: d.kind === "price" ? "Price increase" : "Severity", value: pct(d.severity), tone: "bad",
          hint: "Severity you set on the scenario" },
        { label: "Duration", value: `${d.durationDays} days`, tone: "neutral" },
        { label: d.kind === "capture" ? "Company codes" : "Supplier nodes", value: String(res.origin.length), tone: "warn" },
        { label: d.kind === "capture" ? "Discounts lost" : "Exposure from here", value: money(ov), tone: "bad" },
      ],
      detail: [
        `Disruption kind: ${d.kind}; targets ${d.targets.join(", ")}`,
        `Severity ${pct(d.severity)} for ${d.durationDays} days`,
        ...res.origin.slice(0, 8).map((o) => `${o.node_name}: ${exact(o.valueAtRisk)}`),
        ...res.assumptions,
      ],
      flowIds: [], focusNodes: res.origin.map((o) => o.node_id), valueAtRisk: 0, cumulative: 0,
      impairs: res.origin[0],
    });
  }

  const LETTERS = "abcdefghijklmnopqrstuvwxyz";
  const hops = [...new Set(res.flows.map((f) => f.hop))].filter((h) => h > 0 || d.kind === "capture").sort((a, b) => a - b);
  for (const hop of hops) {
    const inHop = res.flows.filter((f) => f.hop === hop).sort((a, b) => b.valueAtRisk - a.valueAtRisk);
    const head = inHop.slice(0, BEATS_PER_HOP);
    const rest = inHop.slice(BEATS_PER_HOP);
    head.forEach((f, i) => {
      const toCompany = f.target_type === "Company Code";
      cumulative += toCompany ? 0 : f.valueAtRisk;
      const target = impairedById.get(f.target_id);
      const lineTxt = f.lines.slice(0, 4).map((l) =>
        `${l.materialGroupText}: ${exact(l.monthly_value)}/mo × ${pct(l.impactFactor)} × ${l.daysAtRisk}/30 days ` +
        `(buffer ${l.bufferDays}d) = ${exact(l.valueAtRisk)}`);
      steps.push({
        id: `${hop}${LETTERS[i]}`, hop, letter: LETTERS[i], kind: toCompany ? "company" : "plant",
        title: `${f.source_name} → ${f.target_name}`,
        what: toCompany
          ? `${f.target_name} carries the financial exposure from ${f.source_name}: ${money(f.openCommitmentAtRisk)} open commitments, ` +
            `${money(f.unpaidAtRisk)} unpaid invoices, ${money(f.discountAtRisk)} discounts.`
          : d.kind === "price"
            ? `${f.material_category} into ${f.target_name} reprices: ${money(f.valueAtRisk)} cost increase.`
            : `${f.target_name} loses ${pct(f.impactFactor)} of ${f.material_category} from ${f.source_name} — ${money(f.valueAtRisk)} at risk.`,
        consequence: target && !toCompany && target.bufferDays != null && d.kind !== "price" && d.kind !== "capture"
          ? `The ${target.bufferDays}-day category buffer covers the start; the plant is exposed for ${f.daysAtRisk} days.`
          : undefined,
        subtitle: toCompany
          ? `${f.target_name}: ${money(f.financialExposure)} of commitments and AP exposed.`
          : `${f.source_name} → ${f.target_name}: ${money(f.valueAtRisk)} ${d.kind === "price" ? "cost increase" : "at risk"}.`,
        why: toCompany
          ? "Plant -belongs to-> Company Code: what the plant ordered from the disrupted supplier sits in that company code's commitments and AP."
          : `Purchase Order Line -is placed with-> Supplier and -is ordered for-> Plant: this lane carries ${exact(f.monthly_value)} a month.`,
        kpis: toCompany ? [
          { label: "Open commitments", value: money(f.openCommitmentAtRisk), tone: "warn" },
          { label: "Unpaid AP", value: money(f.unpaidAtRisk), tone: "warn" },
          { label: "Discounts at risk", value: money(f.discountAtRisk), tone: "bad" },
        ] : [
          { label: "Lane spend", value: `${money(f.monthly_value)}/mo`, tone: "neutral" },
          { label: "Share lost", value: pct(f.impactFactor), tone: "bad" },
          { label: d.kind === "price" ? "Cost increase" : "At risk here", value: money(f.valueAtRisk), tone: "bad" },
          { label: "Running total", before: money(cumulative - f.valueAtRisk), after: money(cumulative),
            delta: `+${money(f.valueAtRisk)}`, tone: "warn" },
        ],
        detail: [`Lane: ${f.source_name} → ${f.target_name} (${f.flow_type})`, `Monthly spend: ${exact(f.monthly_value)}`,
                 ...lineTxt, `Cumulative supply value at risk: ${exact(cumulative)}`],
        flowIds: [f.flow_id], focusNodes: [f.source_id, f.target_id],
        valueAtRisk: toCompany ? 0 : f.valueAtRisk, cumulative, impairs: target,
      });
    });
    if (rest.length) {
      const toCompany = rest[0].target_type === "Company Code";
      const v = rest.reduce((s, f) => s + (toCompany ? f.financialExposure : f.valueAtRisk), 0);
      if (!toCompany) cumulative += v;
      steps.push({
        id: `${hop}${LETTERS[head.length]}`, hop, letter: LETTERS[head.length], kind: toCompany ? "company" : "plant",
        title: `${rest.length} smaller lanes`,
        what: `${rest.length} further lanes add ${money(v)}.`,
        subtitle: `${rest.length} smaller lanes add ${money(v)}.`,
        kpis: [{ label: "Lanes", value: String(rest.length), tone: "neutral" }, { label: "Value", value: money(v), tone: "warn" }],
        detail: rest.slice(0, 20).map((f) => `${f.source_name} → ${f.target_name}: ${exact(toCompany ? f.financialExposure : f.valueAtRisk)}`),
        flowIds: rest.map((f) => f.flow_id), focusNodes: [], valueAtRisk: toCompany ? 0 : v, cumulative,
      });
    }
  }

  if (steps.length > 1) {
    const t = res.totals;
    steps.push({
      id: "sum", hop: t.maxHop, kind: "summary",
      title: "The full picture",
      what: `${money(t.valueAtRisk)} ${d.kind === "price" ? "cost increase" : d.kind === "capture" ? "of discounts lost" : "of supply at risk"} — ` +
            `${t.pctOfNetwork}% of monthly spend; ${t.plantsImpaired} plants and ${t.companyCodesAffected} company codes affected.`,
      consequence: d.kind === "capture"
        ? `${money(t.invoiceBacklogUsd)} invoice backlog, ${money(t.latePaymentsUsd)} paid late.`
        : `${money(t.openCommitmentAtRisk)} open commitments and ${money(t.unpaidAtRisk)} unpaid AP sit with affected suppliers.`,
      subtitle: `${money(t.valueAtRisk)} at risk across ${t.plantsImpaired} plants and ${t.companyCodesAffected} company codes.`,
      why: "Every link here was found by walking governed relationships in the Procure to Pay domain; the numbers are the network's own spend.",
      kpis: [
        { label: "Total at risk", value: money(t.valueAtRisk), tone: "bad", hint: exact(t.valueAtRisk) },
        { label: "Share of spend", value: `${t.pctOfNetwork}%`, tone: "bad", hint: `of ${exact(t.monthlyNetworkValue)} monthly spend` },
        { label: "Suppliers", value: String(t.suppliersAffected), tone: "warn" },
        { label: "Plants", value: String(t.plantsImpaired), tone: "warn" },
        { label: "Company codes", value: String(t.companyCodesAffected), tone: "neutral" },
      ],
      detail: [
        `Lines affected: ${t.linesAffected}`, `Value at risk: ${exact(t.valueAtRisk)}`,
        `Open commitments at risk: ${exact(t.openCommitmentAtRisk)}`, `Unpaid AP at risk: ${exact(t.unpaidAtRisk)}`,
        `Discounts at risk: ${exact(t.discountAtRisk)}`,
        "Next: Mitigation & Recovery moves the lost lines to contracted alternates and blocks payments where required.",
      ],
      flowIds: res.flows.map((f) => f.flow_id), focusNodes: [], valueAtRisk: 0, cumulative,
    });
  }
  return steps;
}

/** Group beats by hop, for the stepper rail. */
export function groupByHop(steps: SubStep[]): { hop: number; steps: SubStep[] }[] {
  const m = new Map<number, SubStep[]>();
  for (const s of steps) {
    if (s.kind === "summary") continue;
    (m.get(s.hop) ?? m.set(s.hop, []).get(s.hop)!).push(s);
  }
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([hop, ss]) => ({ hop, steps: ss }));
}

/** Every flow revealed up to and including a beat index — what the map should show. */
export function revealedFlows(steps: SubStep[], upto: number): Set<string> {
  const s = new Set<string>();
  for (let i = 0; i <= Math.min(upto, steps.length - 1); i++) {
    for (const f of steps[i].flowIds) s.add(f);
  }
  return s;
}

/** Highest hop revealed so far, so nodes appear in step with their flows. */
export function revealedHop(steps: SubStep[], upto: number): number {
  let h = 0;
  for (let i = 0; i <= Math.min(upto, steps.length - 1); i++) {
    h = Math.max(h, steps[i].hop);
  }
  return h;
}

export type { AffectedFlow };
