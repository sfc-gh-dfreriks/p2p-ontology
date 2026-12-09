import { Router } from "express";
import { loadBusinessOntology, boSummary, boNodeFor, buildBoGraph }
  from "../services/businessOntology.js";
import { loadNetwork, simulate, KINDS, type Disruption, type DisruptionKind }
  from "../services/scenario.js";
import { mitigate } from "../services/mitigate.js";
import { explain, interrogate, reasoningConfigured } from "../services/reason.js";
import { threadSummary, poTrace, suppliers, askCortex, operations, allPresets } from "../services/thread.js";
import * as writeback from "../services/writeback.js";
import * as sense from "../services/sense.js";

// Every route serves data that was exported through Snowflake Business Ontology:
// the governed "Procure to Pay" domain itself (/api/bo/*), the scenario network built
// by walking its relationships (/api/scenario/*), and the digital thread read from
// its concepts' representations (/api/thread, /api/operations).

export const apiRouter = Router();

// the sync `wrap` below cannot catch a rejected promise, so async handlers need
// their own wrapper or a Cortex failure surfaces as an unhandled rejection and
// the request hangs instead of returning an error
function wrapAsync(handler: (req: any, res: any) => Promise<void>) {
  return (req: any, res: any) => {
    handler(req, res).catch((e: any) =>
      res.status(500).json({
        error: String(e?.message || e),
      })
    );
  };
}

function wrap(handler: (req: any, res: any) => void) {
  return (req: any, res: any) => {
    try {
      handler(req, res);
    } catch (e: any) {
      res.status(500).json({ error: String(e?.message || e) });
    }
  };
}

apiRouter.get("/api/health", (_req, res) => res.json({ ok: true }));

/** What the sidebar and dashboard need to say what the app is built on. */
apiRouter.get("/api/meta", wrap((_req, res) => {
  const bo = boSummary(loadBusinessOntology());
  const net = loadNetwork();
  res.json({ ontology: bo, network: net.totals, networkSource: net.source, lineage: (net as any).lineage ?? null });
}));

// ---- Snowflake Business Ontology: the governed domain -----------------------

apiRouter.get("/api/bo/summary", wrap((_req, res) => {
  res.json(boSummary(loadBusinessOntology()));
}));

apiRouter.get("/api/bo/graph", wrap((_req, res) => {
  const bo = loadBusinessOntology();
  if (!bo) { res.status(404).json({ error: "Business Ontology export not found. Run: python3 tools/export_business_ontology.py" }); return; }
  res.json({ elements: buildBoGraph(bo), counts: bo.counts, exportedAt: bo.exportedAt });
}));

apiRouter.get("/api/bo/node/:name", wrap((req, res) => {
  const n = boNodeFor(loadBusinessOntology(), String(req.params.name));
  if (!n) { res.status(404).json({ error: `No such concept: ${req.params.name}` }); return; }
  res.json(n);
}));

// ---- scenario modelling ----------------------------------------------------


/** The network plus everything the Studio needs to build a valid disruption. */
apiRouter.get("/api/scenario/network", wrap((_req, res) => {
  const net = loadNetwork();
  res.json({
    nodes: net.nodes, flows: net.flows, alternates: net.alternates,
    categories: net.categories, material_groups: net.material_groups, payables: net.payables,
    totals: net.totals, notes: net.notes, source: net.source, lineage: net.lineage,
    kinds: KINDS,
  });
}));

/**
 * Validate a disruption from the client. Returning a clear reason beats letting
 * the engine silently produce an empty ripple, which reads as "no impact" and is
 * indistinguishable from a working simulation of a harmless event.
 */
function parseDisruption(body: any): { d?: Disruption; error?: string } {
  const kind = String(body?.kind ?? "");
  if (!KINDS.includes(kind as DisruptionKind)) {
    return { error: `kind must be one of ${KINDS.join(", ")}` };
  }
  const targets: string[] = Array.isArray(body?.targets)
    ? body.targets.map(String).filter(Boolean) : [];
  if (!targets.length) return { error: "at least one target is required" };

  const net = loadNetwork();
  const known = new Set<string>(
    kind === "country" ? net.nodes.filter((n) => n.node_type === "Supplier").map((n) => n.country_code ?? "")
    : kind === "price" ? [...net.material_groups.map((m) => m.material_group), ...net.categories.map((c) => c.category)]
    : kind === "capture" ? ["ALL", ...net.nodes.filter((n) => n.node_type === "Company Code").map((n) => n.company_code ?? "")]
    : net.nodes.filter((n) => n.node_type === "Supplier").map((n) => n.node_id));
  const unknown = targets.filter((t) => !known.has(t));
  if (unknown.length) return { error: `unknown ${kind} target: ${unknown.join(", ")}` };
  const suppliers: string[] | undefined = Array.isArray(body?.suppliers) && body.suppliers.length
    ? body.suppliers.map(String) : undefined;

  const severity = Number(body?.severity);
  const durationDays = Number(body?.durationDays);
  if (!Number.isFinite(severity) || severity <= 0) {
    return { error: "severity must be greater than 0" };
  }
  if (!Number.isFinite(durationDays) || durationDays <= 0) {
    return { error: "durationDays must be greater than 0" };
  }

  return {
    d: {
      kind: kind as DisruptionKind,
      targets,
      ...(kind === "sanctions" && suppliers ? { suppliers } : {}),
      severity: kind === "sanctions" ? 1 : Math.min(kind === "price" ? 3 : 1, severity),
      durationDays: Math.min(365, durationDays),
      label: body?.label ? String(body.label).slice(0, 120) : undefined,
    },
  };
}

/** Simulate and mitigate in one call — the UI always needs both together. */
apiRouter.post("/api/scenario/simulate", wrap((req, res) => {
  const { d, error } = parseDisruption(req.body);
  if (!d) return res.status(400).json({ error });
  const result = simulate(d);
  res.json({ result, plan: mitigate(result) });
}));

apiRouter.get("/api/scenario/reasoning/status", wrap((_req, res) => {
  res.json(reasoningConfigured());
}));

/** AI briefing over an already-computed scenario. */
apiRouter.post("/api/scenario/explain", wrapAsync(async (req, res) => {
  const { d, error } = parseDisruption(req.body);
  if (!d) { res.status(400).json({ error }); return; }
  const result = simulate(d);
  const plan = mitigate(result);
  res.json({ text: await explain(result, plan) });
}));

/** Follow-up what-if against the same scenario. */
apiRouter.post("/api/scenario/ask", wrapAsync(async (req, res) => {
  const question = String(req.body?.question ?? "").trim();
  if (!question) { res.status(400).json({ error: "question is required" }); return; }
  const { d, error } = parseDisruption(req.body);
  if (!d) { res.status(400).json({ error }); return; }
  const result = simulate(d);
  const plan = mitigate(result);
  const history = Array.isArray(req.body?.history) ? req.body.history : [];
  res.json({ text: await interrogate(result, plan, question, history) });
}));

/** Preset scenarios, so the page opens on something meaningful. */
apiRouter.get("/api/scenario/presets", wrap((_req, res) => {
  // Live presets first: the highest-spend high-risk supplier and the sanctions
  // screening hit, derived by tools/export_thread.py from the governed domain.
  res.json(allPresets());
}));

// ---------------------------------------------------------------- S/4HANA writeback
// Governed execution of the recovery plan. The plan is always recomputed from the
// disruption on the server; the browser only names the scenario and the people.
function wrapWriteback(handler: (req: any, res: any) => Promise<void>) {
  return (req: any, res: any) => {
    handler(req, res).catch((e: any) =>
      res.status(e?.status ?? 500).json({ error: String(e?.message || e) }));
  };
}

function planFor(body: any) {
  const { d, error } = parseDisruption(body?.disruption ?? {});
  if (!d) throw Object.assign(new Error(error), { status: 400 });
  return { d, plan: mitigate(simulate(d)) };
}

const person = (v: unknown) => String(v ?? "").trim().slice(0, 120);

apiRouter.get("/api/writeback/actions", wrapWriteback(async (_req, res) => {
  res.json(await writeback.actions());
}));

apiRouter.post("/api/writeback/propose", wrapWriteback(async (req, res) => {
  const { d, plan } = planFor(req.body);
  const requestedBy = person(req.body?.requestedBy);
  if (!requestedBy) { res.status(400).json({ error: "requestedBy is required" }); return; }
  res.json(await writeback.propose(plan, d.label ?? `${d.kind}: ${d.targets.join(", ")}`, requestedBy));
}));

apiRouter.get("/api/writeback/cr/:id", wrapWriteback(async (req, res) => {
  res.json(await writeback.changeRequest(String(req.params.id)));
}));

apiRouter.post("/api/writeback/cr/:id/decide", wrapWriteback(async (req, res) => {
  const { plan } = planFor(req.body);
  const decision = req.body?.decision === "REJECT" ? "REJECT" : "APPROVE";
  res.json(await writeback.decide(String(req.params.id), plan, {
    decision, approver: person(req.body?.approver),
    acknowledgements: Array.isArray(req.body?.acknowledgements) ? req.body.acknowledgements.map(String) : [],
    confirmation: String(req.body?.confirmation ?? ""), comment: String(req.body?.comment ?? "").slice(0, 1000),
  }));
}));

apiRouter.post("/api/writeback/cr/:id/post", wrapWriteback(async (req, res) => {
  const { plan } = planFor(req.body);
  res.json(await writeback.post(String(req.params.id), plan));
}));

apiRouter.post("/api/writeback/cr/:id/reverse", wrapWriteback(async (req, res) => {
  res.json(await writeback.reverse(String(req.params.id), person(req.body?.by) || "demo reset"));
}));

apiRouter.post("/api/writeback/reset", wrapWriteback(async (_req, res) => {
  res.json(await writeback.resetDemo());
}));

// ---------------------------------------------------------------- digital thread
apiRouter.get("/api/thread", wrap((_req, res) => res.json(threadSummary())));
apiRouter.get("/api/operations", wrap((_req, res) => res.json(operations())));

apiRouter.get("/api/suppliers", wrap((_req, res) => res.json(suppliers())));

/** PO line ids contain "/" (4500504193/20), so the id travels as a query parameter. */
apiRouter.get("/api/thread/po", wrap((req, res) => {
  const t = poTrace(String(req.query.id ?? ""));
  if (!t) return res.status(404).json({ error: "PO line not found" });
  res.json(t);
}));

/** Ask Cortex: grounded analysis of the view on screen, or of the whole domain (topic "domain"). */
apiRouter.post("/api/ask-cortex", wrapAsync(async (req, res) => {
  const topic = String(req.body?.topic ?? "");
  const args = (req.body?.args && typeof req.body.args === "object") ? req.body.args : {};
  if (["scenario", "ripple", "mitigation"].includes(topic)) {
    const { d, error } = parseDisruption(args.disruption ?? {});
    if (!d) { res.status(400).json({ error }); return; }
    args.disruption = d;
  }
  res.json({ text: await askCortex(topic, args, String(req.body?.question ?? "").slice(0, 1000)) });
}));

// ---- Cortex Sense (live only, read-only) -------------------------------------
// The context that indexes the procure-to-pay views and drafts into the domain. Not baked for the public build.

apiRouter.get("/api/sense/status", wrapAsync(async (req, res) => {
  res.json(await sense.senseStatus(req.query.fresh === "1"));
}));

apiRouter.get("/api/sense/drafts", wrapAsync(async (_req, res) => {
  const bo = loadBusinessOntology();
  res.json(await sense.senseDrafts(bo?.counts ?? { nodes: 0, relationships: 0, representations: 0 }));
}));

apiRouter.get("/api/sense/coverage", wrapAsync(async (_req, res) => {
  res.json(await sense.senseCoverage());
}));

apiRouter.get("/api/sense/graph", wrapAsync(async (_req, res) => {
  const bo = loadBusinessOntology();
  if (!bo) { res.status(404).json({ error: "Business Ontology export not found" }); return; }
  res.json(await sense.senseGraph(bo as any));
}));

apiRouter.post("/api/sense/trace", wrapAsync(async (req, res) => {
  const query = String(req.body?.query ?? "").trim();
  if (!query) { res.status(400).json({ error: "Ask a question" }); return; }
  res.json(await sense.senseTrace(query));
}));

apiRouter.post("/api/sense/lookup", wrapAsync(async (req, res) => {
  const query = String(req.body?.query ?? "").trim();
  if (!query) { res.status(400).json({ error: "Ask a question" }); return; }
  res.json(await sense.senseLookup(query));
}));
