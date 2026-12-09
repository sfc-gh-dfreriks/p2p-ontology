// Cortex Sense for the Procure to Pay domain: the context MFG_PROCURE_TO_PAY.PUBLIC.PROCURE_TO_PAY reads the
// ontology views and the semantic view and drafts into the governed domain. Every function here only reads:
// scope changes, builds and approvals happen in Cortex Code or Snowsight, never from the app.
//
// Live only. The public static build and the Native App have no Snowflake connection, and nothing here is baked
// (the context id, scope and draft link are account-specific).
import { runSql } from "./snowflake.js";

const SENSE = { name: "PROCURE_TO_PAY", database_name: "MFG_PROCURE_TO_PAY", schema_name: "PUBLIC" };
const SENSE_FQN = `${SENSE.database_name}.${SENSE.schema_name}.${SENSE.name}`;
const DOMAIN = "Procure to Pay";
const DB = SENSE.database_name;

/** Escaped string literal: the SYSTEM$ functions below accept only constant arguments. */
const lit = (s: string) => `'${String(s).replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;
const parse = (v: unknown) => { if (typeof v !== "string") return v; try { return JSON.parse(v); } catch { return v; } };

async function scalar(sql: string): Promise<any> {
  const { rows } = await runSql(sql);
  return parse(rows[0]?.[0]);
}

async function builder(action: string, parameters: Record<string, unknown> = SENSE): Promise<any> {
  const r = await scalar(`SELECT SYSTEM$CORTEX_AGENT_CORTEX_CONTEXT_BUILDER(${lit(JSON.stringify({ action, parameters }))})`);
  const s = r?.response_structured ?? r;
  return s?.cortex_context ?? s;
}

/** One file from the context's stage; null when it does not exist yet. Legacy files are base64. */
async function stageFile(path: string): Promise<string | null> {
  try {
    const c = (await builder("get-stage-file", { ...SENSE, path }))?.content;
    if (typeof c !== "string" || !c) return null;
    return /^[A-Za-z0-9+/\n]+=*$/.test(c) ? Buffer.from(c, "base64").toString("utf8") : c;
  } catch { return null; }
}

/** The few scope.yaml fields the page shows; the file is flat enough that a YAML parser is not needed. */
function parseScope(yaml: string) {
  const field = (k: string) => (yaml.match(new RegExp(`^${k}:\\s*['"]?([^'"\\n]*)`, "m"))?.[1] ?? "").trim();
  const sources: { source: string; pattern: string }[] = [];
  let source = "";
  for (const line of yaml.split("\n")) {
    const s = line.match(/^\s*-\s*name:\s*(\S+)/);
    if (s) source = s[1];
    const p = line.match(/^\s*pattern:\s*['"]?([^'"\s]+)/);
    if (p) sources.push({ source, pattern: p[1] });
  }
  return { managingDomainId: field("managing_domain_id"), warehouse: field("warehouse"), versionId: field("version_id"),
           updatedAt: field("updated_at"), sources };
}

let statusCache: { at: number; data: any } | null = null;

export async function senseStatus(fresh = false) {
  if (!fresh && statusCache && Date.now() - statusCache.at < 60_000) return statusCache.data;
  const [ctx, scopeYaml, statusJson] = await Promise.all([builder("get-context").catch(() => null), stageFile("scope.yaml"), stageFile("status.json")]);
  const scope = scopeYaml ? parseScope(scopeYaml) : null;
  const st: any = statusJson ? parse(statusJson) : null;
  const done = st?.sources?.length ?? 0;
  const total = done + (st?.in_progress?.length ?? 0);
  const startedBeforeSave = !!(st?.updated_at && scope?.updatedAt && st.updated_at < scope.updatedAt);
  // verdict lines follow the context-builder build-status contract; timestamps alone never mean "built"
  const verdict = !ctx ? "This domain hasn't been set up yet — run setup to create it."
    : st?.state === "queued" ? "Your build is queued and hasn't started yet."
    : st?.state === "building" ? `Your build is running — ${done} of ${total} sources are done.`
    : st?.state === "finalizing" ? `All ${done} sources are done and the build is finishing up.`
    : st?.state === "failed" && !startedBeforeSave ? "The latest build did not complete successfully."
    : st?.state === "ready" ? "The latest build finished."
    : "No build status has been written yet.";
  const base = (process.env.SNOWSIGHT_URL ?? "").replace(/\/+$/, "");
  const data = {
    fqn: SENSE_FQN, domain: DOMAIN, contextId: ctx?.id != null ? String(Math.round(Number(ctx.id))) : null,
    lastProcessedAt: ctx?.last_processed_at ?? null, description: ctx?.description ?? null,
    scope, state: st?.state ?? (ctx ? "not_started" : "missing"), verdict, startedBeforeSave,
    message: st?.message ?? null, statusUpdatedAt: st?.updated_at ?? null, progress: { done, total },
    sources: (st?.sources ?? []).map((s: any) => ({ name: s.name, status: s.status, message: s.message ?? null })),
    inProgress: (st?.in_progress ?? []).map((s: any) => (typeof s === "string" ? s : s.name)),
    draftLink: base ? `${base}/#/data/business-ontology?domain=${encodeURIComponent(DOMAIN)}&status=DRAFT` : null,
  };
  statusCache = { at: Date.now(), data };
  return data;
}

/** Pending drafts in the domain (CREATE drafts and edit cards), split by who proposed them. */
export async function senseDrafts(published: { nodes: number; relationships: number; representations: number }) {
  const read = async (fn: string) => {
    const r: any = await scalar(`SELECT SYSTEM$${fn}(${lit(DOMAIN)})`);
    const xs = (r?.drafts ?? r?.terms ?? r?.relationshipDrafts ?? r?.associationDrafts ?? r?.relationships ?? r?.associations ?? r?.items ?? (Array.isArray(r) ? r : [])) as any[];
    // only pending items, never the published rows the call can also return
    return xs.filter((d) => d.draftKind === "EDIT" || (d.status ?? "DRAFT") !== "ACTIVE");
  };
  const [terms, rels, assocs] = await Promise.all([
    read("GET_ONTOLOGY_TERM_DRAFTS").catch(() => []), read("GET_ONTOLOGY_RELATIONSHIP_DRAFTS").catch(() => []),
    read("GET_ONTOLOGY_ASSOCIATION_DRAFTS").catch(() => [])]);
  const by = (d: any) => (d.editSourceType && d.editSourceType !== "UNKNOWN" ? d.editSourceType : (d.sourceType ?? "UNKNOWN"));
  const names = new Map<string, string>(terms.map((t: any) => [String(t.termId), t.name]));
  const nameOf = (id: any, fallback: any) => names.get(String(id)) ?? fallback ?? String(id ?? "");
  const shape = {
    terms: terms.map((d: any) => ({ id: String(d.termId ?? d.draftId ?? d.id), name: d.name, kind: d.itemKind, description: d.description ?? "",
      formulaSource: d.formulaSource ?? null, edit: d.draftKind === "EDIT", by: by(d) })),
    relationships: rels.map((d: any) => ({ id: String(d.relationshipId ?? d.draftId ?? d.id), type: d.relationshipType, label: d.label ?? null,
      source: nameOf(d.sourceTermId, d.sourceTermName), target: nameOf(d.targetTermId, d.targetTermName), edit: d.draftKind === "EDIT", by: by(d) })),
    associations: assocs.map((d: any) => ({ id: String(d.associationId ?? d.draftId ?? d.id), term: nameOf(d.termId, d.termName),
      fqn: d.fqn ?? d.objectName ?? "", edit: d.draftKind === "EDIT", by: by(d) })),
  };
  const sense = (xs: any[]) => xs.filter((x) => x.by === "CORTEX_SENSE").length;
  return { domain: DOMAIN, published, ...shape,
    counts: { terms: shape.terms.length, relationships: shape.relationships.length, associations: shape.associations.length,
              fromSense: sense(shape.terms) + sense(shape.relationships) + sense(shape.associations) } };
}

/** What the context retrieves for a question: grounding documents for an agent, not live numbers. */
export async function senseLookup(question: string) {
  const query = question.trim().slice(0, 500);
  const ctx = await builder("get-context");
  const id = ctx?.id != null ? Math.round(Number(ctx.id)) : null;
  const request = { request_structured: { query, max_results: 8, ...(id ? { cortex_context_ids: [id] } : {}) } };
  const r: any = await scalar(`SELECT SYSTEM$CORTEX_AGENT_CORTEX_CONTEXT(${lit(JSON.stringify(request))})`);
  const body = r?.response_structured ?? r ?? {};
  const documents = (body.documents ?? []).map((d: any) => {
    const key = String(d.entity_key ?? "");
    const fqn = [d.database, d.schema, d.table].filter(Boolean).join(".") || (/^[A-Z0-9_$]+\.[A-Z0-9_$]+\.[A-Z0-9_$ ]+$/i.test(key) ? key : null);
    return { type: d.doc_type ?? "context", key, fqn, markdown: String(d.markdown || d.cam_content || "").slice(0, 4000),
             outside: !!(fqn && !fqn.toUpperCase().startsWith(`${DB}.`) && !fqn.toUpperCase().startsWith("BUSINESS_ONTOLOGY.")) };
  });
  return { query, scoped: !!id, documents,
    corrections: (body.corrections ?? []).map((c: any) => String(c.markdown ?? c.text ?? c.rule ?? JSON.stringify(c)).slice(0, 1000)),
    error: body.error ? String(body.error.message ?? body.error) : null };
}

// ---- visuals: coverage, proposal graph, question trace ------------------------------------------------------

/** Signals read from one table_entity page: how much grounding Sense holds for the object, not a quality grade. */
function signals(md: string) {
  const section = (h: string) => md.split(new RegExp(`^##\\s+${h}\\s*$`, "mi"))[1]?.split(/^##\s+/m)[0] ?? "";
  const cols = section("Columns").split("\n").filter((l) => /^\s*-\s+\*\*/.test(l));
  const described = cols.filter((l) => /\):\s*\S/.test(l)).length;
  return {
    purpose: /^##\s+Purpose/mi.test(md), grain: /\*\*Grain:\*\*/.test(md), keys: /\*\*Primary keys:\*\*/.test(md),
    questions: section("Example questions").split("\n").filter((l) => /^\s*-\s/.test(l)).length,
    columns: cols.length, described, aliases: (md.match(/aliases:/gi) ?? []).length,
  };
}

async function lookupFqns(fqns: string[], id: number | null) {
  const out = new Map<string, string>();
  for (let i = 0; i < fqns.length; i += 6) {
    const request = { request_structured: { fully_qualified_names: fqns.slice(i, i + 6), max_results: 12, ...(id ? { cortex_context_ids: [id] } : {}) } };
    const r: any = await scalar(`SELECT SYSTEM$CORTEX_AGENT_CORTEX_CONTEXT(${lit(JSON.stringify(request))})`).catch(() => null);
    for (const d of r?.response_structured?.documents ?? r?.documents ?? []) {
      if (d.doc_type === "table_entity") out.set(String(d.entity_key).toUpperCase(), String(d.cam_content || d.markdown || ""));
    }
  }
  return out;
}

let coverageCache: { at: number; data: any } | null = null;
export async function senseCoverage() {
  if (coverageCache && Date.now() - coverageCache.at < 10 * 60_000) return coverageCache.data;
  const status = await senseStatus();
  const objects = (status.scope?.sources ?? []).filter((s: any) => s.source === "catalog_objects").map((s: any) => s.pattern.toUpperCase());
  const pages = await lookupFqns(objects, status.contextId ? Number(status.contextId) : null);
  const rows = objects.map((fqn: string) => {
    const md = pages.get(fqn);
    if (!md) return { fqn, object: fqn.split(".").pop(), indexed: false, score: 0, signals: null };
    const s = signals(md);
    const parts = [s.purpose, s.grain, s.keys, s.questions >= 3, s.columns > 0 && s.described / s.columns >= 0.5, s.aliases > 0];
    return { fqn, object: fqn.split(".").pop(), indexed: true, score: parts.filter(Boolean).length / parts.length, signals: s };
  });
  const data = { objects: rows, indexed: rows.filter((r: any) => r.indexed).length, total: rows.length,
                 semanticViews: (status.scope?.sources ?? []).filter((s: any) => s.source === "semantic_views").map((s: any) => s.pattern) };
  coverageCache = { at: Date.now(), data };
  return data;
}

const SV_NODE = "source::semantic-view";

/** Base tables each ontology view reads, so a draft that names a GOLD table can sit next to the concept built on it. */
let viewBaseCache: Map<string, string[]> | null = null;
async function viewBases(): Promise<Map<string, string[]>> {
  if (viewBaseCache) return viewBaseCache;
  const { rows } = await runSql(`SELECT TABLE_NAME, VIEW_DEFINITION FROM ${DB}.INFORMATION_SCHEMA.VIEWS WHERE TABLE_SCHEMA = 'ONTOLOGY'`);
  const m = new Map<string, string[]>();
  for (const [name, def] of rows as [string, string][]) {
    const t = Array.from(String(def ?? "").matchAll(/MFG_PROCURE_TO_PAY\.(GOLD|SILVER)\.([A-Z0-9_]+)/gi)).map((x) => `${x[1]}.${x[2]}`.toUpperCase());
    m.set(String(name).toUpperCase(), Array.from(new Set(t)));
  }
  viewBaseCache = m;
  return m;
}

/** Published concepts and their relationships, plus each Sense draft placed beside the concept built on the same table. */
export async function senseGraph(bo: { nodes: any[]; relationships: any[] }) {
  const drafts = await senseDrafts({ nodes: bo.nodes.length, relationships: bo.relationships.length, representations: 0 });
  const bases = await viewBases();
  // table -> published concept, through the concept's representation views
  const tableToConcept = new Map<string, string>();
  for (const n of bo.nodes) for (const r of n.representations ?? []) {
    const view = String(r.object ?? r.fqn ?? "").split(".").pop()!.toUpperCase();
    tableToConcept.set(view, n.name);
    for (const t of bases.get(view) ?? []) if (!tableToConcept.has(t)) tableToConcept.set(t, n.name);
  }
  const anchorOf = (text: string) => {
    for (const m of text.toUpperCase().matchAll(/(?:MFG_PROCURE_TO_PAY\.)?(GOLD|SILVER|ONTOLOGY)\.([A-Z0-9_]+)/g)) {
      const hit = tableToConcept.get(`${m[1]}.${m[2]}`) ?? tableToConcept.get(m[2]);
      if (hit) return hit;
    }
    return null;
  };
  const published = bo.nodes.map((n) => ({ id: n.name, name: n.name, kind: n.kind, description: n.description ?? "", draft: false }));
  const svNode = { id: SV_NODE, name: "Semantic view PROCURE_TO_PAY", kind: "SOURCE", description: "Governed metrics and dimensions Sense read", draft: false };
  const proposals = drafts.terms.filter((t: any) => !t.edit).map((t: any) => ({
    id: `draft::${t.id}`, name: t.name, kind: t.kind, description: t.description, draft: true,
    anchor: anchorOf(`${t.description} ${t.formulaSource ?? ""}`) ?? (t.formulaSource ? SV_NODE : null),
  }));
  const edits = new Set(drafts.terms.filter((t: any) => t.edit).map((t: any) => t.name));
  const edges = [
    ...bo.relationships.filter((r) => r.source && r.target).map((r) => ({ source: r.source, target: r.target, label: r.label ?? r.type, inferred: false })),
    // inferred placement only: "drafted from the same table", never claimed as a Sense relationship
    ...proposals.filter((p: any) => p.anchor).map((p: any) => ({ source: p.anchor, target: p.id,
      label: p.anchor === SV_NODE ? "drafted from" : "same table", inferred: true })),
  ];
  const usesSv = proposals.some((p: any) => p.anchor === SV_NODE);
  return { nodes: [...published.map((p) => ({ ...p, edited: edits.has(p.name) })), ...(usesSv ? [{ ...svNode, edited: false }] : []), ...proposals], edges,
           counts: { published: published.length, proposals: proposals.length, placed: proposals.filter((p: any) => p.anchor && p.anchor !== SV_NODE).length,
                     fromSemanticView: proposals.filter((p: any) => p.anchor === SV_NODE).length, edits: edits.size } };
}

/** The path a question takes through the context: question -> concepts -> tables -> matching columns, and the semantic view. */
export async function senseTrace(question: string) {
  const res = await senseLookup(question);
  const words = Array.from(new Set(question.toLowerCase().match(/[a-z]{4,}/g) ?? []))
    .filter((w) => !["which", "what", "where", "with", "have", "does", "from", "that", "this", "between", "much", "many"].includes(w));
  const nodes: any[] = [{ id: "q", label: question, type: "question", layer: 0 }];
  const edges: any[] = [];
  res.documents.forEach((d: any, i: number) => {
    const id = `d${i}`;
    const title = d.type === "ontology_node"
      ? (d.markdown.split("\n")[0].replace(/\s*\(.*\)\s*$/, "").trim() || d.key)
      : (d.markdown.match(/^#\s+(.+)$/m)?.[1]?.trim() || d.key);
    const layer = d.type === "ontology_node" ? 1 : d.type === "datamart" ? 2 : 2;
    nodes.push({ id, label: title.replace(/^MFG_PROCURE_TO_PAY\./, ""), type: d.type, layer, doc: i });
    edges.push({ source: "q", target: id });
    if (d.type !== "table_entity") return;
    const cols = d.markdown.split("\n").filter((l: string) => /^\s*-\s+\*\*/.test(l))
      .map((l: string) => ({ name: l.match(/\*\*([^*]+)\*\*/)?.[1] ?? "", text: l.toLowerCase() }))
      .filter((c: any) => c.name && words.some((w) => c.text.includes(w) || c.name.toLowerCase().includes(w.slice(0, 5))))
      .slice(0, 5);
    cols.forEach((c: any, j: number) => {
      const cid = `${id}c${j}`;
      nodes.push({ id: cid, label: c.name, type: "column", layer: 3, doc: i });
      edges.push({ source: id, target: cid });
    });
  });
  // a concept that binds to a returned table points at it, so the path reads question -> concept -> table -> column
  res.documents.forEach((d: any, i: number) => {
    if (d.type !== "ontology_node") return;
    const bound = Array.from(d.markdown.matchAll(/"path":"([^"]+)"/g)).map((m: any) => String(m[1]).toUpperCase());
    res.documents.forEach((t2: any, j: number) => {
      if (t2.type === "table_entity" && (bound.includes(String(t2.key).toUpperCase()) ||
          d.markdown.toUpperCase().includes(String(t2.key).split(".").pop()!.toUpperCase())))
        edges.push({ source: `d${i}`, target: `d${j}`, bound: true });
    });
  });
  return { ...res, trace: { nodes, edges, words } };
}
