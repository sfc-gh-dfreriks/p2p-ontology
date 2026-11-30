# 3. The ontology layer

The **Procure to Pay** domain in Snowflake Business Ontology, and how the app reads
through it.

---

## The domain

Created by `tools/create_p2p_domain.py` (idempotent: draft → approve → read back).

| Kind | Count | Concepts |
|---|---|---|
| ENTITY | 16 | AP Open Item, Company Code, Contract, Goods Receipt, Invoice Capture, Organizational Unit, Party, Payment, Plant, Procurement Document, Purchase Order Line, Requisition, Sourcing Event, Spend Classification, Supplier, Supplier Invoice |
| METRIC | 3 | Discount at Risk, Open Commitment, Supplier OTIF |
| DIMENSION | 3 | Material Group, Spend Category, Supplier Risk Level |
| ACTION | 4 | Create Purchase Order, Flag PO Item for Deletion, Set Supplier Payment Block, Approve Procurement Change Request |

Four concepts are abstract groupings: **Party** (Supplier IS_A Party),
**Organizational Unit** (Plant and Company Code), **Procurement Document** (every
document in the chain) and **Spend Classification** (Spend Category, Material Group).

## Relationships (33, plus 4 ACTS_ON)

| Type | Count | Examples |
|---|---|---|
| CUSTOM | 16 | Purchase Order Line *is placed with* Supplier; *is ordered for* Plant; *is released against* Contract; Plant *belongs to* Company Code; Requisition *is converted to* PO Line; Sourcing Event *awards* Contract; Contract *is held by* Supplier; Contract *covers* Material Group; Goods Receipt *receives* PO Line; Supplier Invoice *bills* PO Line; Invoice Capture *is posted as* Supplier Invoice; AP Open Item *is open for* Supplier Invoice; Payment *settles* Supplier Invoice; Open Commitment / Discount at Risk / Supplier OTIF *is measured on* … |
| IS_A | 14 | eight document kinds IS_A Procurement Document; Plant, Company Code IS_A Organizational Unit; Supplier IS_A Party; Spend Category, Material Group IS_A Spend Classification |
| CLASSIFIES | 3 | Spend Category classifies Material Group; Material Group classifies PO Line; Supplier Risk Level classifies Supplier |
| ACTS_ON | 4 | three Actions act on Purchase Order Line; Set Supplier Payment Block acts on Supplier |

## Representations (17)

A concept's first representation is its class view (`VW_ONT_<concept>` in
`MFG_PROCURE_TO_PAY.ONTOLOGY`); a second one carries facts. Supplier is also
represented by `V_SUPPLY_FLOW` (supplier → plant per material group: run rate,
open commitments, unpaid invoices, discounts at risk). Contract is also represented
by `V_ALTERNATE_SUPPLIER` (who else holds a contract for each material group, and
the headroom left). The views are created by `sql/ontology/01_p2p_ontology_views.sql`.

## What the app reads through the ontology

| Input | Concept | Found by | Read from |
|---|---|---|---|
| Suppliers, plants | Supplier, Plant | PO Line *is placed with* / *is ordered for* | `VW_ONT_SUPPLIER`, `VW_ONT_PLANT` |
| Company codes | Company Code | Plant *belongs to* | `VW_ONT_COMPANY_CODE` |
| Supply flows | Supplier | second representation | `V_SUPPLY_FLOW` |
| Alternates and headroom | Contract | PO Line *is released against*; second representation | `V_ALTERNATE_SUPPLIER` |
| Continuity buffers | Spend Category | CLASSIFIES Material Group | `VW_ONT_SPEND_CATEGORY` |
| Payables | AP Open Item | *is open for* Supplier Invoice | `VW_ONT_AP_OPEN_ITEM` |
| Thread documents | Requisition … Payment | the eleven thread relationships | `VW_ONT_*` |
| S/4HANA verbs | Action nodes | ACTS_ON into PO Line and Supplier | named procedures |

## What Business Ontology does not model

Business Ontology governs meaning, not mechanics. These live in the engine's code,
and the Ontology page says so:

- cardinality (a PO line is placed with exactly one supplier);
- the substitution rule (a contract for the same material group, with headroom);
- buffer timing (the spend category's days of cover decide when a ripple lands);
- price pass-through on contracted lines during a price shock.

## Refreshing

`python3 tools/refresh_all.py` re-exports the domain, re-walks it for the network
and the thread, re-bakes the static build, then walks the domain again and fails if
the served files no longer match. `--check` reconciles without changing anything.

Next: [the scenario engine](04-scenario-engine.md).
