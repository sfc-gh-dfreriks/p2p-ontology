# 2. Architecture

How the pieces fit, and which decisions carry the design.

---

## Data flow

```
Snowflake Business Ontology — domain "Procure to Pay"
        │  22 concepts · 33 relationships · 17 representations  (+4 Actions, +4 ACTS_ON)
        ▼
tools/export_business_ontology.py ──▶ data/p2p_business_ontology.json   the domain
tools/export_ontology_network.py  ──▶ data/p2p_network.json   walk → 74 nodes · 307 flows
tools/export_thread.py            ──▶ data/p2p_thread.json    walk → thread + pulse + Supplier 360
        │
        ▼
server/ (Express, port 3016)
  services/scenario.ts   propagation over the network (in-process, microseconds)
  services/mitigate.ts   recovery plan: contracted alternates, headroom, payment blocks
  services/reason.ts     AI_COMPLETE over the computed figures (briefings, Ask)
  services/thread.ts     digital thread and Supplier 360
  services/writeback.ts  governed S/4HANA change requests (Action nodes → procedures)
        │
        ▼
client/ (React + Vite, port 5191)  ten pages, hash routes
        │
        ▼
tools/bake_static.py ──▶ client/public/data/*.json   read-only public build
```

## Where things run

| Layer | Runs in | Why |
|---|---|---|
| Ontology walk and reads | Snowflake (`SYSTEM$GET_ONTOLOGY_*`, SELECT on represented views) | Governance stays where the data is |
| Scenario and recovery | Node, in memory | 74 nodes and 307 flows: a run is microseconds, so sliders re-run live |
| AI | Snowflake `AI_COMPLETE` | The model interprets figures the engine computed; it never calculates them |
| Writeback | Snowflake stored procedures in `S4_WRITEBACK` | The only code allowed to write; each re-checks its guards |

## Load-bearing decisions

- **No table names in app code.** The exporters find suppliers, plants, flows,
  alternates, buffers and payables by walking relationships and reading the
  concept's representations. Point a concept at a new view and the next refresh
  reads it.
- **Deterministic numbers, AI prose.** Every dollar on screen comes from the
  engine. `reason.ts` passes those figures to `AI_COMPLETE` as facts. If the model
  did arithmetic, the figures would stop being auditable.
- **The plan is recomputed on the server** before a change request is raised,
  approved or posted, and fingerprinted. The browser cannot submit a plan.
- **Static build parity.** `bake_static.py` writes every API response the pages
  need, so the public build behaves like the live one, read-only.

## API surface

| Route | Purpose |
|---|---|
| `GET /api/meta`, `/api/bo/summary`, `/api/bo/graph`, `/api/bo/node/:name` | Domain counts, graph and node detail |
| `GET /api/scenario/network`, `/api/scenario/presets` | Network and presets |
| `POST /api/scenario/simulate` | Result and plan for a disruption |
| `POST /api/scenario/explain`, `/api/scenario/ask` | AI briefing and follow-ups |
| `GET /api/thread`, `/api/thread/po`, `/api/suppliers`, `/api/operations` | Thread, PO trace, Supplier 360, pulse |
| `POST /api/ask-cortex` | Domain-wide Ask Cortex |
| `GET /api/writeback/actions`; `POST /api/writeback/propose`, `/cr/:id/decide`, `/cr/:id/post`, `/cr/:id/reverse`, `/reset` | Governed S/4HANA writeback |

Next: [the ontology layer](03-ontology-layer.md).
