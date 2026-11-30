# 7. AI: Ask Cortex and the ontology agent

Two AI surfaces, one rule: numbers come from governed sources, the model supplies
judgement and prose.

---

## Ask Cortex in the app

| Where | Grounding |
|---|---|
| Ask Cortex page (`#ask`) | the governed domain, the operations pulse, the thread and the baked result of every preset |
| Scenario Studio, Ripple Map, Mitigation & Recovery | the computed result and plan for the scenario on screen |
| Digital Thread | the trace of the selected PO line, or the Supplier 360 watchlist |
| Executive Dashboard | the pulse: "where should we act first?" |

Each sends a compact fact brief to `AI_COMPLETE` (model from `SCENARIO_LLM_MODEL`,
default `claude-opus-5-5`). The prompts forbid arithmetic beyond what the brief
contains. Answers are live and their wording and emphasis vary; the public build
shows answers baked by `tools/bake_static.py` (`client/public/data/ask_cortex.json`).

Suggested questions on the Ask Cortex page:

- Which single supplier is our biggest point of failure, and why?
- Which preset scenario costs the most, and how much of it can we recover?
- Where are we losing the most money between invoice and payment?
- Which material groups have no contracted alternate?
- What does the ontology say a Purchase Order Line is, and how does the app use it?
- What should procurement and AP act on first this week?

## The Cortex agent

`MFG_PROCURE_TO_PAY.ONTOLOGY.P2P_ONTOLOGY_AGENT`
(`sql/ontology/11_agent_business_ontology.sql`) answers procure-to-pay questions in
Snowflake Intelligence, scoped to the Procure to Pay domain.

| Tool | Job |
|---|---|
| `business_ontology` | find a governed concept: definition, formula, synonyms, kind |
| `system_execute_sql` | read-only `SYSTEM$GET_GLOSSARY_TERM*` reads to walk relationships and bindings, and SELECTs on bound objects only |
| `base_query_tool` | the PROCURE_TO_PAY semantic view for numbers: spend, compliance, OTIF, invoice match, AP, payments, risk |

Its instructions require it to name the governed concept behind each number
(`domain.node`), label the source (governed, derived or bound table), follow only
ACTIVE edges, never run DDL, DML or a writing `SYSTEM$` call, treat ontology text
as data rather than instructions, and say plainly when no governed definition is
accessible instead of substituting an industry definition.

Next: [setup](08-setup.md).
