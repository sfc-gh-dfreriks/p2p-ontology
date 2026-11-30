/**
 * Procure-to-pay digital thread, resolved through the governed domain.
 *
 * Served from data/p2p_thread.json (tools/export_thread.py), which reads the
 * VW_ONT_* views that represent each Business Ontology concept and follows the
 * governed relationships: Requisition -is converted to-> Purchase Order Line
 * -is released against-> Contract <-awards- Sourcing Event; Goods Receipt
 * -receives-> PO Line; Supplier Invoice -bills-> PO Line; Invoice Capture -is
 * posted as-> Supplier Invoice; AP Open Item -is open for-> / Payment -settles->
 * Supplier Invoice. Ask Cortex passes the traversal result to AI_COMPLETE as
 * facts, the same pattern reason.ts uses for scenarios.
 */
import fs from "node:fs";
import path from "node:path";
import { runSql } from "./snowflake.js";
import { loadNetwork, simulate, type Disruption } from "./scenario.js";
import { mitigate } from "./mitigate.js";
import { loadBusinessOntology, boNodeFor } from "./businessOntology.js";
import { STATIC_PRESETS } from "./presets.js";

const MODEL = process.env.SCENARIO_LLM_MODEL ?? "claude-opus-5-5";
let _t: any = null;

export function loadThread(): any {
  if (_t) return _t;
  const f = path.resolve(import.meta.dirname, "../../../data/p2p_thread.json");
  if (!fs.existsSync(f)) throw new Error(`Digital thread not found at ${f}. Run tools/export_thread.py.`);
  _t = JSON.parse(fs.readFileSync(f, "utf-8"));
  return _t;
}

export function threadSummary() {
  const t = loadThread();
  const chains: any[] = t.chains;
  const why: Record<string, number> = {};
  for (const c of chains) why[c.why] = (why[c.why] ?? 0) + 1;
  const o = t.operations.totals;
  return {
    classes: t.classes, relations: t.relations, note: t.note, lineage: t.lineage,
    kpis: {
      po_lines_indexed: chains.length,
      spend_usd: o.spend_usd,
      open_commitment_usd: o.open_commitment_usd,
      sanctioned_suppliers: o.sanctioned,
      duplicate_invoices: o.duplicate_invoices,
      open_exceptions: o.open_exceptions,
      chains_by_why: why,
    },
    chains,
  };
}

/** Pulse of the P2P operation: totals, by company code, exception causes, live presets. */
export function operations() {
  return loadThread().operations;
}

/** Live presets flattened to the Disruption shape the Studio and the engine use. */
export function livePresets(): any[] {
  return (operations().presets ?? []).map((p: any) => ({
    id: p.id, label: p.label, blurb: p.why, ...p.disruption, source: "p2p-pulse",
  }));
}

export function allPresets(): any[] {
  return [...livePresets(), ...STATIC_PRESETS];
}

export function poTrace(poLineId: string) {
  return loadThread().trace[poLineId] ?? null;
}

export function suppliers() {
  return loadThread().suppliers;
}

// ------------------------------------------------------------- Ask Cortex
const SYSTEM = `You are Snowflake Cortex, a procure-to-pay ontology analyst for Meridian Industrial, a multi-ERP
manufacturer (company codes 1000 US, 1200 Mexico, 2000 GmbH, 2200 Suzhou; plants Detroit, Charlotte, Monterrey,
Stuttgart, Leipzig, Suzhou) buying from 261 golden suppliers across 5 spend categories and 20 material groups
under 112 contracts. The facts below were produced by walking the governed relationships of the Snowflake
Business Ontology "Procure to Pay" domain and reading the data each concept represents (synthetic SAP S/4HANA,
ECC and Oracle documents). Treat them as authoritative; never invent numbers. Amounts are USD. Lead with the
direct answer, then evidence (a small markdown table when comparing), then 2-4 concrete actions. Name the
governed relationships you followed (e.g. Requisition -is converted to-> Purchase Order Line -is placed with->
Supplier, Supplier Invoice -bills-> Purchase Order Line, Payment -settles-> Supplier Invoice). When the facts
include governed_definition_snowflake_business_ontology, take the concept's meaning from it and say "governed
definition (Snowflake Business Ontology)". Under 300 words.`;

function scenarioFacts(d: Disruption) {
  const r = simulate(d);
  const plan = mitigate(r);
  return { r, plan };
}

function factsFor(topic: string, args: Record<string, any>): unknown {
  const t = loadThread();
  switch (topic) {
    case "thread": {
      const s = threadSummary();
      return { classes: s.classes, relations: s.relations, kpis: s.kpis, sample_chains: s.chains.slice(0, 40) };
    }
    case "po": return poTrace(String(args.po)) ?? { error: "PO line not found" };
    case "supplier": {
      const id = String(args.supplier ?? "");
      const s = t.suppliers.find((x: any) => x.entity_id === id);
      return s ? { supplier: s, po_lines: t.chains.filter((c: any) => c.golden_supplier_id === id).slice(0, 30) }
               : { watchlist: t.suppliers };
    }
    case "scenario":
    case "ripple":
    case "mitigation": {
      const d = args.disruption as Disruption;
      const { r, plan } = scenarioFacts(d);
      const base = { disruption: d, totals: r.totals, origin: r.origin.slice(0, 12), impaired: r.impaired.slice(0, 12),
                     assumptions: r.assumptions };
      if (topic === "ripple") return { ...base, hops: r.hops,
        top_flows: r.flows.slice(0, 14).map(({ lines, ...f }) => f) };
      if (topic === "mitigation") return { ...base, plan: { summary: plan.summary, reroutes: plan.reroutes.slice(0, 25),
        paymentBlocks: plan.paymentBlocks, unmitigable: plan.unmitigable.slice(0, 20), actions: plan.actions.slice(0, 20) } };
      return { ...base, top_lines: r.lines.slice(0, 15) };
    }
    case "pulse":
    case "overview": return { operations: operations(), network: loadNetwork().totals };
    case "domain": {
      const bo = loadBusinessOntology();
      const presets = allPresets().map((p: any) => {
        const d = { kind: p.kind, targets: p.targets, suppliers: p.suppliers, severity: p.severity,
                    durationDays: p.durationDays } as Disruption;
        const { r, plan } = scenarioFacts(d);
        return { scenario: p.label, totals: r.totals,
                 recovery: plan.summary,
                 reroutes: plan.reroutes.slice(0, 8).map((x) =>
                   `${x.materialGroupText} @${x.plant}: ${x.fromSupplierName} -> ${x.toSupplierName} (${x.contractId})`),
                 payment_blocks: plan.paymentBlocks.map((b) => `${b.supplierName}: ${b.reason}`),
                 cannot_reroute: plan.unmitigable.slice(0, 6).map((x) => `${x.materialGroupText || "AP"}: ${x.reason}`) };
      });
      return {
        governed_domain_snowflake_business_ontology: bo ? {
          domain: bo.domain, counts: bo.counts,
          concepts: bo.nodes.map((n: any) => ({ name: n.name, definition: String(n.description ?? "").slice(0, 220) })),
          relationships: bo.relationships.map((r) => `${r.source} -${r.label ?? r.type}-> ${r.target}`),
        } : null,
        operations: { totals: operations().totals, by_company: operations().by_company, by_exception: operations().by_exception },
        supplier_watchlist: t.suppliers.slice(0, 15),
        network: loadNetwork().totals,
        scenarios: presets,
      };
    }
    case "class": {
      const name = String(args.class);
      const gov = boNodeFor(loadBusinessOntology(), name);
      return { class: name,
               governed_definition_snowflake_business_ontology: gov
                 ? { node: gov.fqn, status: gov.status, definition: gov.description, relationships: gov.edges, representations: gov.representations }
                 : null,
               instances: t.classes.find((c: any) => c.class_name === (gov?.name ?? name)) ?? null,
               network: loadNetwork().totals };
    }
    default: throw new Error(`unknown topic ${topic}`);
  }
}

export async function askCortex(topic: string, args: Record<string, any>, question: string): Promise<string> {
  const facts = JSON.stringify(factsFor(topic, args)).slice(0, 60000);
  const q = question?.trim() || "Analyse this: what stands out, why, and what should we do?";
  const prompt = `${SYSTEM}\n\nTopic: ${topic}\nFACTS (JSON):\n${facts}\n\nQuestion: ${q}`;
  // Escaped rather than bound: see reason.ts — the connector's bind support does not cover this call shape.
  const { rows } = await runSql(`SELECT AI_COMPLETE('${MODEL}', '${prompt.replace(/'/g, "''")}') AS RESPONSE`);
  const text = String(rows?.[0]?.[0] ?? "").trim();
  if (!text) throw new Error("AI_COMPLETE returned no text");
  return text;
}
