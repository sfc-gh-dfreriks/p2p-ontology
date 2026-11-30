# 8. Setup, running and refreshing

---

## Prerequisites

- Node 20+, Python 3.10+ (`snowflake-connector-python`, `python-docx`,
  `python-pptx`, `playwright` for the deliverables).
- Read access to the Business Ontology domain **Procure to Pay** and to the
  `MFG_PROCURE_TO_PAY` objects its representations point at. The writeback needs
  `P2P_RECOVERY_PLANNER` and `P2P_RECOVERY_APPROVER` (see [09](09-s4-writeback.md)).
- `server/.env` with `SNOWFLAKE_ACCOUNT`, `SNOWFLAKE_USER`,
  `SNOWFLAKE_PRIVATE_KEY_PATH` (key-pair auth). Without it, the pages still render
  from committed JSON; AI and writeback are disabled.

## Run

```bash
cd ~/Documents/GitHub/p2p-ontology
npm install
npm run dev            # API http://localhost:3016 · client http://localhost:5191
```

Background, with a log: `nohup npm run dev > /tmp/p2p_dev.log 2>&1 &`.
Health check: `curl localhost:3016/api/health`; counts: `curl localhost:3016/api/meta`.

## Build the Snowflake side (once)

```bash
python3 tools/create_p2p_domain.py          # the governed domain (idempotent, read back)
# sql/ontology/01_p2p_ontology_views.sql      the VW_ONT_* and fact views
python3 tools/deploy_scenario_views.py
python3 tools/deploy_writeback.py           # S4_WRITEBACK schema, roles, procedures, seed
python3 tools/create_recovery_actions.py    # the four Action nodes and ACTS_ON edges
# sql/ontology/11_agent_business_ontology.sql P2P_ONTOLOGY_AGENT
```

## Refresh

```bash
python3 tools/refresh_all.py           # export → walk → build server → bake → reconcile
python3 tools/refresh_all.py --check   # reconcile only
```

## Reset the demo

`POST http://localhost:3016/api/writeback/reset` (or
`CALL MFG_PROCURE_TO_PAY.S4_WRITEBACK.SP_RESET_DEMO()`) returns the simulated
S/4HANA to its seed. Do this after every live posting.

## Rebuild the deliverables

```bash
python3 tools/facts.py                   # every figure the documents quote
python3 tools/build_docs_docx.py         # docs/*.md → handbook
python3 tools/build_demo_scripts.py
python3 tools/build_management_summary.py
python3 tools/build_project_guide.py
python3 tools/build_demo_deck.py
python3 tools/build_presales_deck.py     # live screenshots (app must be running)
python3 tools/build_presales_kit.py      # assembles ~/Documents/SAP/P2P_Ontology_Presales_Kit
python3 tools/video/build.py             # narrate → capture → cards → assemble → trim
```

## Troubleshooting

| Symptom | Check |
|---|---|
| AI buttons say Snowflake is not configured | `server/.env` and `GET /api/scenario/reasoning/status` |
| Execute in S/4HANA buttons disabled | static build, or the user lacks the planner/approver roles |
| Posting seems stuck | posting is one procedure call per item; 52 items take about two minutes |
| Figures differ from the documents | run `tools/refresh_all.py`, then rebuild the deliverables |
