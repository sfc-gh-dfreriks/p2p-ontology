# 10. Cortex Sense: the context layer

Business Ontology owns meaning; Cortex Sense owns sources and retrieval. The two work together: the
Procure to Pay domain says what a concept is and where its data lives, and the Sense context indexes that data
so agents (Cortex Code, Cortex Agents, CoWork) get grounded context before they write SQL.

---

## The context

| | |
|---|---|
| Context | `MFG_PROCURE_TO_PAY.PUBLIC.PROCURE_TO_PAY` |
| Managing domain | Procure to Pay (`122841924037`), bound permanently |
| Reads | the 15 `VW_ONT_*` class views, `V_SUPPLY_FLOW`, `V_ALTERNATE_SUPPLIER` and the semantic view `SEMANTIC.PROCURE_TO_PAY` |
| Build | runs on `COMPUTE_WH` as the owning role; weekly target lag |
| Drafts | new concepts and edits go to the domain as drafts; nothing is published until a steward approves it in Snowsight |

Scope changes, rebuilds and approvals happen in Cortex Code (`$context-builder`) or Snowsight, never from the app.

## The three pages

| Page | What it shows | API |
|---|---|---|
| Cortex Sense (`#sense`) | an animated flow (sources, build state, drafts proposed), the workspace, build progress and a coverage heatmap: one page per object read back from the context (purpose, grain, keys, example questions, described columns, synonyms) | `/api/sense/status`, `/api/sense/coverage` |
| Sense → Ontology (`#sense-drafts`) | the domain before and after the proposals; each proposal is placed next to the concept built on the object it names, or the semantic view it was drafted from. That placement is inferred, never a relationship Sense drafted | `/api/sense/drafts`, `/api/sense/graph` |
| Ask with Sense (`#sense-ask`) | the grounding context an agent receives for a question, drawn as its path through concepts, tables and matching columns; try “How do I find a contracted alternate supplier with headroom?” | `/api/sense/lookup`, `/api/sense/trace` |

All three are read-only and call `SYSTEM$CORTEX_AGENT_CORTEX_CONTEXT_BUILDER` and
`SYSTEM$CORTEX_AGENT_CORTEX_CONTEXT` through `server/src/services/sense.ts`. Placement on Sense → Ontology
matches draft text against the `GOLD` and `SILVER` tables the ontology views read.

## Live only

Nothing about the context is baked: its id, scope and draft link are account-specific. The public site and the
Native App show a "needs a live Snowflake connection" note on these pages; run the app locally to demo them.
Before the first build finishes the pages show the scope and "not started", and coverage shows every object as
not yet indexed.
