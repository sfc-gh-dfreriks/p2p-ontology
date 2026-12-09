# Procure to Pay Ontology

A procure-to-pay risk and recovery app for **Meridian Industrial** (a synthetic
multi-ERP manufacturer on SAP ECC and S/4HANA: 4 company codes, 6 plants, 261 golden
suppliers), built entirely on **Snowflake Business Ontology**. Every page reads its
inputs by walking the governed **Procure to Pay** domain; no page names a table.

The headline demo: **Crescent Pacific Components Inc.**, the highest-spend supplier
rated HIGH risk, fails for 45 days → **$2.78M** of supply at risk (18.1% of monthly
network spend) → the recovery reroutes **6 Electric-motor lines** to Baja Allied
Components under existing contracts and payment-blocks **$4.43M** of open AP → a
change request raised by Elena Ruiz (Category Manager) is approved by a second
person, Marcus Webb (Procurement Director) → it posts to a **simulated S/4HANA**
(6 new POs, 43 old PO items flagged for deletion, 4 payment blocks) → reversible.

**Live demo (static snapshot, no login):** https://sfc-gh-dfreriks.github.io/p2p-ontology/

---

## How it is built on the ontology

The domain (database `MFG_PROCURE_TO_PAY`): **22
concepts** (16 entities, 3 metrics, 3 dimensions), **33 relationships**, **17
representations**, plus **4 Action nodes** with an ACTS_ON edge each — 26 nodes and
37 relationships in all.

| App input | Concept | Found by walking | Read from (representation) |
|---|---|---|---|
| Suppliers and plants | Supplier, Plant | Purchase Order Line *is placed with* Supplier, *is ordered for* Plant | `VW_ONT_SUPPLIER`, `VW_ONT_PLANT` |
| Company codes | Company Code | Plant *belongs to* Company Code | `VW_ONT_COMPANY_CODE` |
| Supply flows (run rate, open commitments, unpaid invoices, discounts at risk) | Supplier | the Supplier concept's second representation | `V_SUPPLY_FLOW` |
| Contracted alternates and headroom | Contract | PO Line *is released against* Contract; Contract's second representation | `V_ALTERNATE_SUPPLIER` |
| Continuity buffers | Spend Category | Spend Category CLASSIFIES Material Group | `VW_ONT_SPEND_CATEGORY` |
| Payables per company code | AP Open Item | AP Open Item *is open for* Supplier Invoice | `VW_ONT_AP_OPEN_ITEM` |
| Thread: requisition, contract, sourcing | Requisition, Contract, Sourcing Event | Requisition *is converted to* PO Line *is released against* Contract ← *awards* Sourcing Event | `VW_ONT_REQUISITION`, `VW_ONT_CONTRACT`, `VW_ONT_SOURCING_EVENT` |
| Thread: receipt, invoice, capture | Goods Receipt, Supplier Invoice, Invoice Capture | Goods Receipt *receives* PO Line ← *bills* Supplier Invoice ← *is posted as* Invoice Capture | `VW_ONT_GOODS_RECEIPT`, `VW_ONT_SUPPLIER_INVOICE`, `VW_ONT_INVOICE_CAPTURE` |
| Thread: AP and payment | AP Open Item, Payment | AP Open Item *is open for* Supplier Invoice ← *settles* Payment | `VW_ONT_AP_OPEN_ITEM`, `VW_ONT_PAYMENT` |
| S/4HANA verbs | 4 Action nodes | ACTS_ON into Purchase Order Line and Supplier | the procedures each Action names |

Exporters: `tools/export_business_ontology.py` → `data/p2p_business_ontology.json`,
`tools/export_ontology_network.py` → `data/p2p_network.json` (74 nodes, 307 flows),
`tools/export_thread.py` → `data/p2p_thread.json`.

## Running it

```bash
npm install
npm run dev     # API http://localhost:3016 · client http://localhost:5191
```

Background: `nohup npm run dev > /tmp/p2p_dev.log 2>&1 &`. Snowflake credentials go
in `server/.env` (key-pair auth); without them the pages render from committed JSON
and AI and writeback are disabled. Set `SNOWSIGHT_URL=https://app.snowflake.com/<org>/<account>`
there too to turn the ontology badges into links to the domain in Snowsight; the
committed export stores only the in-Snowsight paths. Tools that connect to Snowflake
use `SNOWFLAKE_CONNECTION_NAME`, or the `default_connection_name` in
`~/.snowflake/connections.toml`. Full setup: [docs/08-setup.md](docs/08-setup.md).

## Pages

| Page | Route | What it shows |
|---|---|---|
| Ontology | `#model` | The governed Procure to Pay domain: graph, definitions, relationships, representations, history |
| Executive Dashboard | `#overview` | Procure-to-pay pulse, the governed domain and the spend network the scenarios run on |
| Snowflake Ontology Details | `#snowflake` | Where the domain lives in Snowsight: governed node list, domain graph, entity deep-dives, audit trail |
| Cortex Sense | `#sense` | The Cortex Sense context over procure-to-pay: workspace, build state, sources in scope (live only) |
| Sense → Ontology | `#sense-drafts` | What Sense proposed to the domain: new concepts and edits, waiting for a steward (live only) |
| Ask with Sense | `#sense-ask` | The grounding context Sense retrieves for a question: tables, concepts, semantic view (live only) |
| Ask Cortex | `#ask` | Questions across procure-to-pay, answered from the domain, operations, the thread and every scenario |
| Guided Demo | `#demo` | Eight steps through the Crescent Pacific failure to the governed S/4HANA writeback |
| Scenario Studio | `#scenario` | Five event types (supplier failure, sanctions hit, country event, price shock, invoice capture outage), eight presets |
| Ripple Map | `#ripple` | Geography and topology side by side: supplier → plant → company code, one lane at a time |
| Mitigation & Recovery | `#mitigation` | Reroutes to contracted alternates inside real headroom, payment blocks, what cannot be covered |
| Execute in S/4HANA | `#execute` | The plan as S/4HANA purchasing changes, governed by Action nodes and a second-person approval |
| Digital Thread | `#thread` | Requisition to payment for a PO line, and the Supplier 360 watchlist |

## Cortex Sense

The Cortex Sense context `MFG_PROCURE_TO_PAY.PUBLIC.PROCURE_TO_PAY` is bound (permanently) to the Procure to Pay domain. It
reads the 15 `VW_ONT_*` views, `V_SUPPLY_FLOW`, `V_ALTERNATE_SUPPLIER` and the semantic view `SEMANTIC.PROCURE_TO_PAY`
on `COMPUTE_WH`, and its builds draft into the domain; nothing is published until a steward approves it in Snowsight.
The three Sense pages read it through `server/src/services/sense.ts` (`/api/sense/*`), read-only. They are **live only**:
nothing about the context is baked, so the public site and the Native App show a "needs a live connection" note there.
Scope changes, rebuilds and approvals happen in Cortex Code (`$context-builder`) or Snowsight, never from the app.

**Sense visuals.** The Cortex Sense page opens with an animated flow (sources the context reads, its build state, the drafts it
proposed) and a coverage heatmap read back from the context, one full page per view (`/api/sense/coverage`: purpose, grain, keys,
example questions, described columns, synonyms). Sense → Ontology shows the domain before and after the proposals
(`/api/sense/graph`); a proposal is placed next to the concept built on the table its definition names, or the semantic view it
was drafted from. That placement is inferred, never a relationship Sense drafted. Ask with Sense draws the question's path
through concepts, tables and matching columns (`/api/sense/trace`).

## Executing the recovery in S/4HANA

Four Action nodes — Create Purchase Order, Flag PO Item for Deletion, Set Supplier
Payment Block, Approve Procurement Change Request — define the verbs. The app finds
them by walking ACTS_ON, raises a change request with every criterion checked, and
nothing posts until someone other than the requester, holding
`P2P_RECOVERY_APPROVER`, acknowledges that it changes live transactional data and
types `POST TO S4HANA`. S/4HANA is simulated in `MFG_PROCURE_TO_PAY.S4_WRITEBACK`.
Details: [docs/09-s4-writeback.md](docs/09-s4-writeback.md).

## Public static build

The public site is a credential-free snapshot. `VITE_STATIC=1` makes the client read
pre-baked JSON from `client/public/data/` instead of calling `/api`.

```bash
npm run dev            # in one shell: the baker reads from the live API
npm run bake           # one snapshot per concept, scenario preset, thread and Ask Cortex answer
npm run build:static
npm run preview:static # http://localhost:8899
```

The bake removes Snowsight links, user names and the account locator, and stops
with an error if any remain. Commit `client/public/data/*.json`; a push to `main`
deploys the site through `.github/workflows/deploy.yml` (GitHub Pages). Write actions
(Execute in S/4HANA) show a baked example, and Ask Cortex shows the baked answer for
each preset view; follow-up questions and custom sliders need the live app.

## Snowflake Native App

The same static build ships as a Snowflake Native App: the client with the baked snapshot, served by nginx on
Snowpark Container Services (`native_app/`: manifest, setup script, service spec, Dockerfile). It reads no
tables and needs no warehouse; consumers grant a compute pool and an endpoint and call
`CORE.VERSION_INIT()`. It is published as the internal organization listing `P2P_ONTOLOGY_ORG`.

```bash
cp native_app/accounts.example.json native_app/accounts.local.json   # your accounts and image registries
python3 tools/native_app.py all                 # build, push, package, install and list in every account
python3 tools/native_app.py deploy --target <connection>   # one account: new patch, upgrade, start
python3 tools/native_app.py status --target <connection>
```

Re-bake (`npm run bake`) before building so the app and the public site show the same snapshot.

## Usage attribution

Every Snowflake session the app server opens is tagged, so its use can be tracked in the account's own query history.
The server (`server/src/services/snowflake.ts`) runs `ALTER SESSION SET QUERY_TAG` on connect with:

```json
{"wm":"sf_solutions","uc":"p2p_ontology","v":"1.0.0","dep":"internal","cmp":"app_server"}
```

`uc` names the app, `dep` the deployment (`internal` when run in our accounts) and `cmp` the component. The agent `P2P_ONTOLOGY_AGENT` also
carries the object tag `MFG_ADMIN.USAGE.WC_USE_CASE`, which covers work without a session tag (dynamic-table refreshes,
agent calls from Snowflake CoWork). To see usage:

```sql
SELECT DATE_TRUNC(day, START_TIME)::DATE AS day, COUNT(*) AS queries, COUNT(DISTINCT USER_NAME) AS users
FROM SNOWFLAKE.ACCOUNT_USAGE.QUERY_HISTORY
WHERE TRY_PARSE_JSON(QUERY_TAG):uc::STRING = 'p2p_ontology'
  AND START_TIME >= DATEADD(day, -30, CURRENT_TIMESTAMP())
GROUP BY 1 ORDER BY 1;
```

The tag is attribution, not enforcement, and `ACCOUNT_USAGE` lags by up to about 45 minutes.

## Refreshing the data

```bash
python3 tools/refresh_all.py          # export → walk → build → bake → reconcile
python3 tools/refresh_all.py --check  # reconcile only
```

## Documentation

| Doc | Topic |
|---|---|
| [01](docs/01-overview.md) | Overview |
| [02](docs/02-architecture.md) | Architecture |
| [03](docs/03-ontology-layer.md) | The ontology layer |
| [04](docs/04-scenario-engine.md) | The scenario engine |
| [05](docs/05-recovery.md) | Mitigation and recovery |
| [06](docs/06-digital-thread.md) | The digital thread |
| [07](docs/07-agent.md) | Ask Cortex and the ontology agent |
| [08](docs/08-setup.md) | Setup, running, refreshing, deliverables |
| [09](docs/09-s4-writeback.md) | S/4HANA writeback |

## Presales kit

The kit is published in [`presales_kit/`](presales_kit/) (12 files; all data is synthetic). The builders write to
`~/Documents/SAP/Presales_Kits/P2P_Ontology_Presales_Kit/`; copy the result into `presales_kit/` and commit after a rebuild.

| File | What it is |
|---|---|
| [`00_Presales_Overview.pptx`](presales_kit/00_Presales_Overview.pptx) | Overview deck for the customer conversation |
| [`00_START_HERE.docx`](presales_kit/00_START_HERE.docx) | What is in the kit and the order to use it |
| [`01_Management_Summary.docx`](presales_kit/01_Management_Summary.docx) | One-page business summary |
| [`02_Demo_Scripts_by_Persona.docx`](presales_kit/02_Demo_Scripts_by_Persona.docx) | Click-by-click demo scripts for each persona |
| [`03_SE_Quick_Start.docx`](presales_kit/03_SE_Quick_Start.docx) | Get the demo running fast |
| [`04_Walkthrough_Narrated_4min16.mp4`](presales_kit/04_Walkthrough_Narrated_4min16.mp4) | Narrated walkthrough video |
| [`05_Technical_Handbook.docx`](presales_kit/05_Technical_Handbook.docx) | Technical handbook: how the app is built |
| [`06_Setup_and_Access.docx`](presales_kit/06_Setup_and_Access.docx) | Accounts, the Native App listing and access |
| [`P2P_Ontology_Demo.pptx`](presales_kit/P2P_Ontology_Demo.pptx) | Demo deck |
| [`P2P_Ontology_Project_Guide.docx`](presales_kit/P2P_Ontology_Project_Guide.docx) | Project guide: build history and decisions |
| [`P2P_Ontology_Walkthrough.mp4`](presales_kit/P2P_Ontology_Walkthrough.mp4) | Narrated walkthrough video |
| [`P2P_Ontology_Walkthrough.untrimmed.mp4`](presales_kit/P2P_Ontology_Walkthrough.untrimmed.mp4) | Walkthrough video before silence trimming |

`python3 tools/build_presales_kit.py` assembles
`~/Documents/SAP/Presales_Kits/P2P_Ontology_Presales_Kit/`: start-here guide, management summary,
demo scripts for six personas, SE quick start, narrated walkthrough video, technical
handbook, setup and access, the demo deck, the presales overview deck and the
project guide. Every figure comes from `tools/facts.py`.

All company, supplier and transaction data is synthetic.
