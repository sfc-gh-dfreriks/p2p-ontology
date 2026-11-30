/**
 * Snowflake Business Ontology — the GOVERNED layer of the same model.
 *
 * The app shows two ontologies and keeps them visibly apart:
 *
 * The app is built on this domain: the scenario network and the digital thread
 * are exported by walking its relationships and reading each concept's
 * representations (tools/export_ontology_network.py, tools/export_thread.py),
 * and the Ontology page shows it as governed: definitions, synonyms, typed
 * relationships, representations and change history.
 *
 * Source: the "Procure to Pay" domain, exported read-only by
 * tools/export_business_ontology.py. Read from JSON, like the schema, so the
 * static site needs no credentials.
 */

import fs from "fs";
import path from "path";

export interface BoEdge { type: string; label: string | null; direction: "out" | "in"; node: string | null }
export interface BoRepresentation { object: string; fqn: string; objectType: string; role: string; validity: string | null }
export interface BoNode {
  termId: string; name: string; fqn: string; kind: string; status: string | null;
  description: string | null; synonyms: string[]; appClass: string;
  edges: BoEdge[]; representations: BoRepresentation[];
  history: { events: number; truncated: boolean; last: number | null; changedBy: string[] };
  createdOn: number | null; lastModifiedOn: number | null; snowsightUrl: string;
}
export interface BusinessOntology {
  domain: string; account: string; exportedAt: string; snowsightUrl: string;
  counts: { nodes: number; relationships: number; representations: number };
  nodes: BoNode[];
  relationships: { source: string | null; target: string | null; type: string; label: string | null }[];
}

const DATA_FILE = path.resolve(import.meta.dirname, "../../../data/p2p_business_ontology.json");

let _cache: BusinessOntology | null | undefined;

/** The export stores Snowsight links as in-app paths (it is published). SNOWSIGHT_URL in server/.env
 *  (https://app.snowflake.com/<org>/<account>) turns them into links; without it there are none. */
function withSnowsight(bo: BusinessOntology): BusinessOntology {
  const base = (process.env.SNOWSIGHT_URL ?? "").replace(/\/+$/, "");
  const link = (p: string) => (base && p?.startsWith("#") ? `${base}/${p}` : "");
  return { ...bo, snowsightUrl: link(bo.snowsightUrl), nodes: bo.nodes.map((n) => ({ ...n, snowsightUrl: link(n.snowsightUrl) })) };
}

/** null when the export is missing: the app still runs on its own model. */
export function loadBusinessOntology(): BusinessOntology | null {
  if (_cache !== undefined) return _cache;
  _cache = fs.existsSync(DATA_FILE)
    ? withSnowsight(JSON.parse(fs.readFileSync(DATA_FILE, "utf-8")) as BusinessOntology)
    : null;
  return _cache;
}

export function boSummary(bo: BusinessOntology | null) {
  if (!bo) return { available: false as const };
  const kinds: Record<string, number> = {};
  for (const n of bo.nodes) kinds[n.kind] = (kinds[n.kind] ?? 0) + 1;
  const types: Record<string, number> = {};
  for (const r of bo.relationships) types[r.type] = (types[r.type] ?? 0) + 1;
  return {
    available: true as const,
    domain: bo.domain, account: bo.account, exportedAt: bo.exportedAt,
    snowsightUrl: bo.snowsightUrl, counts: bo.counts, kinds, relationshipTypes: types,
  };
}

/** The native node for an app class, by mapped class name or node name. */
export function boNodeFor(bo: BusinessOntology | null, name: string): BoNode | null {
  if (!bo) return null;
  const k = name.toLowerCase();
  return bo.nodes.find((n) => n.appClass.toLowerCase() === k || n.name.toLowerCase() === k) ?? null;
}

function boxFor(name: string, sub: string) {
  const w = Math.round(Math.min(215, Math.max(150, Math.max(name.length * 7.4, sub.length * 5.3) + 30)));
  return { w, h: 54, tw: w - 20 };
}

// Grid slots (column, row) for the native graph. The procure-to-pay chain runs
// down the middle (Requisition -> PO Line -> Goods Receipt / Supplier Invoice ->
// Invoice Capture, AP Open Item, Payment); parties and org units sit to the left,
// classifications and contracts to the right, metrics and abstract parents outside.
// Every concept in the domain has a slot; a new one lands at the origin until added.
const SLOT: Record<string, [number, number]> = {
  Party: [-1, 0], Supplier: [0, 1], SupplierRiskLevel: [-1, 1.2], SupplierOTIF: [-1, 2.2],
  OrganizationalUnit: [-2, 3], Plant: [-1, 3.6], CompanyCode: [-2, 4.6],
  Requisition: [1, 2], SourcingEvent: [3, 0.8], Contract: [2, 1.6],
  PurchaseOrderLine: [1, 3.6], OpenCommitment: [0, 3],
  GoodsReceipt: [0, 5], SupplierInvoice: [2, 5], InvoiceCapture: [3, 4.2],
  APOpenItem: [2, 6.4], DiscountatRisk: [1, 7.2], Payment: [3, 6.4],
  SpendClassification: [4, 2], SpendCategory: [4, 3.2], MaterialGroup: [3, 3.2],
  ProcurementDocument: [4.4, 5.4],
};

/**
 * The native graph. IS_A edges get the subClassOf style; every other native
 * type is a labelled relationship.
 */
// Colour by branch: the concept's topmost IS_A ancestor.
const BRANCH: Record<string, string> = {
  Party: "#0369a1", "Organizational Unit": "#1B3A57", "Procurement Document": "#0e7490",
  "Spend Classification": "#0f766e",
};

function branchOf(bo: BusinessOntology, name: string): string {
  const parent = new Map(bo.relationships.filter((r) => r.type === "IS_A").map((r) => [r.source, r.target]));
  let n = name;
  for (let i = 0; i < 10 && parent.has(n); i++) n = parent.get(n)!;
  return BRANCH[n] ?? "#334155";
}

export function buildBoGraph(bo: BusinessOntology): any[] {
  const byName = new Map(bo.nodes.map((n) => [n.name, n]));
  const pos = new Map<string, { x: number; y: number }>();
  for (const n of bo.nodes) {
    const s = SLOT[n.appClass] ?? [0, 0];
    pos.set(n.appClass, { x: s[0] * 250, y: s[1] * 95 });
  }
  const nodes = bo.nodes.map((n) => ({
    data: {
      id: `bo::${n.name}`,
      label: `${n.name}\n${n.kind.toLowerCase()} · ${n.status?.toLowerCase() ?? ""}`,
      name: n.appClass, boName: n.name, kind: "class", native: true,
      processColor: branchOf(bo, n.name),
      // same box rule as the app graph: 12px semibold ~7.4px/char, 9.5px ~5.3px/char
      ...boxFor(n.name, `${n.kind.toLowerCase()} · ${n.status?.toLowerCase() ?? ""}`), abstract: false,
      sub: [n.description ?? "", `${n.representations.length} representation(s)`].filter(Boolean).join("<br>"),
    },
    position: pos.get(n.appClass) ?? { x: 0, y: 0 },
  }));
  const edges = bo.relationships
    .filter((r) => r.source && r.target && byName.has(r.source) && byName.has(r.target))
    .map((r, i) => ({
      data: {
        id: `bo-rel::${i}`, source: `bo::${r.source}`, target: `bo::${r.target}`, native: true,
        kind: r.type === "IS_A" ? "subClassOf" : "relation",
        label: r.type === "IS_A" ? undefined : (r.label ?? r.type.toLowerCase().replace("_", " ")),
        weight: r.type === "IS_A" ? 2 : 1,
      },
    }));
  return [...nodes, ...edges];
}
