// Typed API client for the Procure to Pay Ontology server.
//
// Two modes:
//   - live (default): call the Express API on /api
//   - static (VITE_STATIC=1): read pre-baked JSON written by tools/bake_static.py,
//     for the public GitHub Pages build where there is no server and no Snowflake
//     credentials. Query strings are folded into the filename by the baker, so
//     the same call signatures work in both modes.
export const STATIC = import.meta.env.VITE_STATIC === "1";
const BASE = "/api";
const SNAP = `${import.meta.env.BASE_URL}data`;

/**
 * Mirror of the baker's filename rule: /products?a=1 -> products__a=1.json
 *
 * Percent-escapes are folded to "-": a literal "%3A" in a filename is decoded
 * back to ":" by the web server on the way in, so the request would never match
 * the file on disk. tools/bake_static.py applies the identical substitution.
 */
function snapshotName(pathname: string): string {
  const [p, q] = pathname.split("?");
  // a percent-escape in the path (a concept name with a space) is folded too: the web
  // server decodes "%20" in the request, so a filename keeping it would never match
  const stem = p.replace(/^\//, "").replace(/\//g, "_").replace(/%[0-9A-Fa-f]{2}/g, "-");
  if (!q) return `${stem}.json`;
  return `${stem}__${q.replace(/[^A-Za-z0-9=&._-]/g, "-")}.json`;
}

async function get<T>(pathname: string): Promise<T> {
  if (STATIC) {
    const res = await fetch(`${SNAP}/${snapshotName(pathname)}`);
    if (!res.ok) {
      throw new Error(
        "not in this snapshot — the public build ships a fixed set of views");
    }
    return res.json() as Promise<T>;
  }
  const res = await fetch(`${BASE}${pathname}`);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

/**
 * Filename for a baked simulate result. Must stay identical to sim_name() in
 * tools/bake_static.py — built from the disruption's fields rather than a hash so
 * a mismatch can be diagnosed by reading the filename.
 */
function simName(d: Disruption): string {
  const t = [...d.targets].sort().join("-");
  const key = `scenario_sim__${d.kind}__${t}__` +
              `${Math.round(d.severity * 100)}__${Math.round(d.durationDays)}`;
  return key.replace(/[^A-Za-z0-9=&._-]/g, "-");
}

/** Read a baked simulate result in static mode. */
async function staticSim<T>(d: Disruption): Promise<T> {
  const res = await fetch(`${SNAP}/${simName(d)}.json`);
  if (!res.ok) {
    throw new Error(
      "This public build ships results for the preset scenarios only. " +
      "Pick a preset, or run the app locally to build your own.");
  }
  return res.json() as Promise<T>;
}

async function post<T>(pathname: string, body: unknown): Promise<T> {
  if (STATIC) {
    throw new Error(
      "This needs a live Snowflake connection and is disabled in the public build");
  }
  const res = await fetch(`${BASE}${pathname}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export type DisruptionKind = "supplier" | "sanctions" | "country" | "price" | "capture";

export interface ScNode {
  node_id: string; node_name: string; node_type: "Supplier" | "Plant" | "Company Code";
  city: string | null; country: string; country_code?: string; latitude: number; longitude: number;
  plant: string | null; company_code: string | null;
  suppliers?: string[]; risk_level?: string; sanctions_hit?: boolean; otif_rate?: number | null; is_tail?: boolean;
}
export interface ScLine {
  golden_supplier_id: string; supplier_name: string; material_group: string; material_group_text: string;
  category: string; monthly_value: number; open_commitment_usd: number; open_po_lines: number;
  unpaid_usd: number; discount_at_risk_usd: number; on_contract: boolean; otif_rate: number | null;
}
export interface ScFlow {
  flow_id: string; flow_type: "Supply" | "Payables";
  monthly_value: number; open_commitment_usd?: number; unpaid_usd?: number; discount_at_risk_usd?: number;
  source_id: string; source_name: string; source_type: string; source_country: string;
  source_lat: number; source_lon: number;
  target_id: string; target_name: string; target_type: string; target_country: string;
  target_lat: number; target_lon: number;
  lines?: ScLine[];
  /** display label: main material group on the flow (filled by the client) */
  material_category?: string;
}
export interface ScAlternate {
  material_group: string; company_code: string; golden_supplier_id: string; supplier_name: string;
  country: string; risk_level: string; sanctions_hit: number | boolean; otif_rate: number;
  contract_id: string; renewal_needed: number | boolean; avg_contract_price: number;
  headroom_usd_month: number; run_rate_usd: number;
}
export interface ScNetwork {
  nodes: ScNode[]; flows: ScFlow[]; alternates: ScAlternate[];
  categories: { category: string; buffer_days: number; material_groups: number }[];
  material_groups: { material_group: string; material_group_text: string; category: string; contracted_suppliers: number }[];
  payables: { company_code: string; open_items: number; open_ap_usd: number; overdue_usd: number;
              discount_available_usd: number; blocked_items: number }[];
  totals: {
    nodes: number; flows: number; suppliers: number; supplier_nodes: number; head_suppliers: number;
    plants: number; company_codes: number; monthly_spend: number; open_commitment_usd: number;
    unpaid_usd: number; discount_at_risk_usd: number; single_source_groups: string[];
  };
  notes: Record<string, string>; source: string; lineage?: Record<string, string>; kinds: DisruptionKind[];
}

export interface Disruption {
  kind: DisruptionKind; targets: string[]; suppliers?: string[];
  severity: number; durationDays: number; label?: string;
}
export interface AffectedLine {
  line_id: string; flow_id: string; supplierId: string; supplierName: string;
  plant: string; companyCode: string; materialGroup: string; materialGroupText: string; category: string;
  onContract: boolean; monthly_value: number; impactFactor: number; bufferDays: number; daysAtRisk: number;
  valueAtRisk: number; open_commitment_usd: number; unpaid_usd: number; discount_at_risk_usd: number;
  costIncrease: number;
}
export interface AffectedFlow {
  flow_id: string; flow_type: string; material_category: string;
  source_id: string; source_name: string;
  target_id: string; target_name: string; target_type: string;
  monthly_value: number; impactFactor: number; daysAtRisk: number; valueAtRisk: number;
  financialExposure: number; openCommitmentAtRisk: number; unpaidAtRisk: number; discountAtRisk: number;
  hop: number; reason: string; lines: AffectedLine[];
}
export interface ImpairedNode {
  node_id: string; node_name: string; node_type: string; plant: string | null; company_code: string | null;
  country?: string; hop: number; impairment: number;
  bufferDays: number | null; daysExposed: number; valueAtRisk: number; causedBy?: string;
}
export interface ScenarioResult {
  disruption: Disruption;
  origin: ImpairedNode[]; impaired: ImpairedNode[]; flows: AffectedFlow[]; lines: AffectedLine[];
  hops: { hop: number; nodes: number; flows: number; valueAtRisk: number }[];
  totals: {
    valueAtRisk: number; monthlyNetworkValue: number; pctOfNetwork: number;
    supplyAtRisk: number; costIncrease: number; openCommitmentAtRisk: number; unpaidAtRisk: number;
    discountAtRisk: number; financialExposure: number; invoiceBacklogUsd: number; discountsLost: number;
    latePaymentsUsd: number; suppliersOnHoldRisk: number; costOfDisruption: number;
    suppliersAffected: number; linesAffected: number; plantsImpaired: number; companyCodesAffected: number;
    maxHop: number;
  };
  assumptions: string[];
}
export interface Reroute {
  line_id: string; flow_id: string;
  fromSupplierId: string; fromSupplierName: string; toSupplierId: string; toSupplierName: string;
  plant: string; companyCode: string; materialGroup: string; materialGroupText: string; category: string;
  contractId: string; renewalNeeded: boolean;
  monthlyValueMoved: number; openCommitmentMoved: number; share: number;
  toCountry: string; toRiskLevel: string; toOtif: number; sameCompanyCode: boolean;
  headroomBefore: number; headroomAfter: number; valueProtected: number; savings?: number; note?: string;
}
export interface PaymentBlock {
  supplierId: string; supplierName: string; reason: "SANCTIONS" | "SUPPLIER_FAILURE";
  openApUsd: number; companyCodes: string[];
}
export interface Unmitigable {
  line_id: string; supplierId: string; supplierName: string; plant: string; companyCode: string;
  materialGroup: string; materialGroupText: string; valueAtRisk: number; monthlyValueUncovered: number;
  reason: "NO CONTRACTED ALTERNATE" | "NO HEADROOM" | "ADVICE"; detail: string;
  candidatesTried?: { supplier: string; headroomLeft: number }[];
}
export interface MitigationPlan {
  reroutes: Reroute[]; paymentBlocks: PaymentBlock[]; unmitigable: Unmitigable[];
  summary: {
    kind: string; valueAtRisk: number; valueProtected: number; valueUnprotected: number; protectedPct: number;
    monthlyValueMoved: number; openCommitmentMoved: number; alternatesUsed: number; renewalsNeeded: number;
    paymentBlocks: number; apBlockedUsd: number; savings: number;
  };
  headroomAfter: { supplierId: string; supplierName: string; materialGroup: string; companyCode: string;
                   contractId: string; headroomBefore: number; moved: number; headroomLeft: number }[];
  actions: string[]; caveats: string[];
}
export interface SimulateResponse { result: ScenarioResult; plan: MitigationPlan; }
export interface Preset extends Disruption { id: string; blurb: string; source?: string; }

// ---- Snowflake Business Ontology: the GOVERNED layer ----------------------
// Mirrors server/src/services/businessOntology.ts. Kept as its own types so a
// component always knows whether a field is native or from the app model.
export interface BoEdge { type: string; label: string | null; direction: "out" | "in"; node: string | null }
export interface BoRepresentation { object: string; fqn: string; objectType: string; role: string; validity: string | null }
export interface BoNode {
  termId: string; name: string; fqn: string; kind: string; status: string | null;
  description: string | null; synonyms: string[]; appClass: string;
  edges: BoEdge[]; representations: BoRepresentation[];
  history: { events: number; truncated: boolean; last: number | null; changedBy: string[] };
  createdOn: number | null; lastModifiedOn: number | null; snowsightUrl: string;
}
export type BoSummary =
  | { available: false }
  | { available: true; domain: string; account: string; exportedAt: string; snowsightUrl: string;
      counts: { nodes: number; relationships: number; representations: number };
      kinds: Record<string, number>; relationshipTypes: Record<string, number> };

export interface Meta {
  ontology: BoSummary;
  network: ScNetwork["totals"];
  networkSource: string;
  /** which governed concept, and which of its representations, each input came from */
  lineage: Record<string, string> | null;
}

export const api = {
  meta: () => get<Meta>("/meta"),
  boSummary: () => get<BoSummary>("/bo/summary"),
  boGraph: () => get<{ elements: any[]; counts: Record<string, number>; exportedAt: string }>("/bo/graph"),
  boNode: (name: string) => get<BoNode>(`/bo/node/${encodeURIComponent(name)}`),

  scNetwork: () => get<ScNetwork>("/scenario/network"),
  scPresets: () => get<Preset[]>("/scenario/presets"),
  scSimulate: (d: Disruption) =>
    STATIC ? staticSim<SimulateResponse>(d) : post<SimulateResponse>("/scenario/simulate", d),
  scReasoningStatus: () => get<{ ok: boolean; missing: string[] }>("/scenario/reasoning/status"),
  scExplain: (d: Disruption) => post<{ text: string }>("/scenario/explain", d),
  scAsk: (d: Disruption, question: string, history: { role: string; text: string }[]) =>
    post<{ text: string }>("/scenario/ask", { ...d, question, history }),
};

// ---------------------------------------------------------------- S/4HANA writeback
// Governed execution of the recovery plan: Business Ontology Action contracts,
// a change request, a second-person approval, then posting to the (simulated)
// S/4HANA system. Mirrors server/src/services/writeback.ts. The public build has
// no server, so it reads a baked example (tools/bake_static.py) and cannot post.
export interface ActionContract {
  name: string; fqn: string; status: string; description: string; synonyms: string[]; actsOn: string;
  actionSpec: {
    actionKind: string; targetEntity: string; criteria: string[]; effects: string[];
    parameters: { name: string; dataType: string; required: boolean; description: string }[];
    execution: { kind: string; target: string };
  };
}
export interface S4System { id: string; client: string; label: string }
export interface CrItem {
  cr_item: number; action_name: string; flow_id?: string; line_id?: string;
  operation?: "CREATE_PO" | "FLAG_PO_ITEM_DELETION" | "SET_PAYMENT_BLOCK"; object_type: string; object_key: string;
  field: string; value_before: string | null; value_after: string; params: Record<string, unknown>;
  criteria: { criterion: string; pass: boolean }[]; eligible: boolean; result: string | null; s4_document: string | null;
}
export interface ChangeRequest {
  cr_id: string; scenario: string; plan_hash: string; status: string;
  requested_by: string; requested_at: string; approved_by: string | null; approved_at: string | null;
  posted_at: string | null; reversed_at: string | null; note: string | null;
  system: S4System; confirmationPhrase: string; acknowledgements: { id: string; text: string }[];
  items: CrItem[];
  counts?: { purchaseOrders: number; poItemsFlagged: number; paymentBlocks: number; eligible: number; total: number };
  approvals: { decision: string; approver: string; acknowledgements: string[]; confirmation: string; comment: string;
               snowflake_user: string; snowflake_role: string; decided_at: string }[];
  changeDocuments: { changenr: number; objectclas: string; objectid: string; tabname: string; fname: string; chngind: string;
                     value_old: string | null; value_new: string | null; username: string; udate: string; tcode: string }[];
  outbox: { call_id: number; cr_item: number; service: string; method: string; resource_path: string;
            payload: Record<string, unknown>; http_status: number; response: Record<string, unknown>; sent_at: string }[];
}

export const writeback = {
  actions: () => get<{ system: S4System; actions: ActionContract[] }>("/writeback/actions"),
  /** Static build only: a change request baked at each stage, for the read-only walkthrough. */
  example: () => get<{ proposed: ChangeRequest; posted: ChangeRequest }>("/writeback/example"),
  propose: (disruption: Disruption, requestedBy: string) =>
    post<ChangeRequest>("/writeback/propose", { disruption, requestedBy }),
  get: (id: string) => get<ChangeRequest>(`/writeback/cr/${encodeURIComponent(id)}`),
  decide: (id: string, disruption: Disruption, body: {
    decision: "APPROVE" | "REJECT"; approver: string; acknowledgements: string[]; confirmation: string; comment: string;
  }) => post<ChangeRequest>(`/writeback/cr/${encodeURIComponent(id)}/decide`, { disruption, ...body }),
  post: (id: string, disruption: Disruption) =>
    post<ChangeRequest>(`/writeback/cr/${encodeURIComponent(id)}/post`, { disruption }),
  reverse: (id: string, by: string) => post<ChangeRequest>(`/writeback/cr/${encodeURIComponent(id)}/reverse`, { by }),
  reset: () => post<{ message: string }>("/writeback/reset", {}),
};

// ---------------------------------------------------------------- digital thread + Ask Cortex
export const thread = {
  summary: () => get<any>("/thread"),
  /** PO line ids contain "/", so the id is a query parameter (baked as thread_po__id=<id>.json). */
  po: (id: string) => get<any>(`/thread/po?id=${encodeURIComponent(id)}`),
  suppliers: () => get<any[]>("/suppliers"),
};

/**
 * Stable key for a baked Ask Cortex answer: topic plus sorted args. A disruption
 * is keyed by its simulate signature (simName) rather than JSON, so field order
 * or a label edit cannot break the lookup. Must match ask_key() in
 * tools/bake_static.py.
 */
export function askKey(topic: string, args: Record<string, unknown> = {}): string {
  const val = (k: string) => k === "disruption" && args[k] ? simName(args[k] as Disruption)
    : typeof args[k] === "object" ? JSON.stringify(args[k]) : args[k];
  const a = Object.keys(args).sort().map((k) => `${k}=${val(k)}`).join("&");
  return a ? `${topic}?${a}` : topic;
}

/**
 * Grounded analysis of the view on screen. Live: the server traverses the graph
 * (or runs the scenario) and passes the result to AI_COMPLETE. Static: answers
 * for each view's default question are baked by tools/bake_static.py.
 */
export async function askCortex(topic: string, args: Record<string, unknown> = {}, question = ""): Promise<string> {
  if (STATIC) {
    const res = await fetch(`${SNAP}/ask_cortex.json`);
    const baked: Record<string, string> = res.ok ? await res.json() : {};
    return baked[askKey(topic, args)] ??
      "_Live Cortex analysis needs a Snowflake connection. In this public build only the default analysis for preset views is available._";
  }
  return (await post<{ text: string }>("/ask-cortex", { topic, args, question })).text;
}

export const ops = { pulse: () => get<any>("/operations") };

// ---- Cortex Sense (live only) ----
// Account-specific and never baked: in the public build and the Native App these throw, and the pages say so.
export interface SenseStatus {
  fqn: string; domain: string; contextId: string | null; lastProcessedAt: string | null; description: string | null;
  scope: { managingDomainId: string; warehouse: string; versionId: string; updatedAt: string; sources: { source: string; pattern: string }[] } | null;
  state: string; verdict: string; startedBeforeSave: boolean; message: string | null; statusUpdatedAt: string | null;
  progress: { done: number; total: number };
  sources: { name: string; status: string; message: string | null }[];
  inProgress: string[]; draftLink: string | null;
  bakedAt?: string;
}
export interface SenseDraft { id: string; name: string; kind: string; description: string; edit: boolean; by: string }
export interface SenseDrafts {
  domain: string;
  published: { nodes: number; relationships: number; representations: number };
  terms: SenseDraft[];
  relationships: { id: string; type: string; label: string | null; source: string; target: string; edit: boolean; by: string }[];
  associations: { id: string; term: string; fqn: string; edit: boolean; by: string }[];
  counts: { terms: number; relationships: number; associations: number; fromSense: number };
}
export interface SenseDoc { type: string; key: string; fqn: string | null; markdown: string; outside: boolean }
export interface SenseLookup { query: string; scoped: boolean; documents: SenseDoc[]; corrections: string[]; error: string | null }

const LIVE_ONLY = "Cortex Sense needs a live Snowflake connection; run the app locally to see it.";
// The public build and the Native App read a snapshot baked by tools/bake_static.py --only-sense (status,
// drafts, coverage, graph). Free-text lookups and traces stay live only.
async function liveGet<T>(path: string): Promise<T> {
  if (STATIC) {
    const res = await fetch(`${SNAP}/${snapshotName(path.split("?")[0])}`);
    if (!res.ok) throw new Error(LIVE_ONLY);
    return res.json() as Promise<T>;
  }
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
  return res.json() as Promise<T>;
}
export const sense = {
  status: (fresh = false) => liveGet<SenseStatus>(`/sense/status${fresh ? "?fresh=1" : ""}`),
  drafts: () => liveGet<SenseDrafts>("/sense/drafts"),
  lookup: (query: string) => (STATIC ? Promise.reject(new Error(LIVE_ONLY)) : post<SenseLookup>("/sense/lookup", { query })),
};

export interface SenseCoverage {
  objects: { fqn: string; object: string; indexed: boolean; score: number;
    signals: { purpose: boolean; grain: boolean; keys: boolean; questions: number; columns: number; described: number; aliases: number } | null }[];
  indexed: number; total: number; semanticViews: string[];
}
export interface SenseGraph {
  nodes: { id: string; name: string; kind: string; description: string; draft: boolean; edited?: boolean; anchor?: string | null }[];
  edges: { source: string; target: string; label: string; inferred: boolean }[];
  counts: { published: number; proposals: number; placed: number; fromSemanticView: number; edits: number };
}
export interface SenseTrace extends SenseLookup {
  trace: { nodes: { id: string; label: string; type: string; layer: number; doc?: number }[];
           edges: { source: string; target: string; bound?: boolean }[]; words: string[] };
}
export const senseViz = {
  coverage: () => liveGet<SenseCoverage>("/sense/coverage"),
  graph: () => liveGet<SenseGraph>("/sense/graph"),
  trace: (query: string) => (STATIC ? Promise.reject(new Error(LIVE_ONLY)) : post<SenseTrace>("/sense/trace", { query })),
};
