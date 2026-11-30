# 09 — Executing the mitigation in S/4HANA

> The **Execute in S/4HANA** page (`#execute`) takes the mitigation plan (reroutes
> to contracted alternates and supplier payment blocks) through to SAP S/4HANA
> document changes. The S/4HANA system is **simulated** in
> `MFG_PROCURE_TO_PAY.S4_WRITEBACK`; no real S/4HANA connection is made.

The scenario and mitigation pages answer *what should procurement do* when a
supplier fails or is sanctioned. This page answers *do it*, in a way a procurement
director or IT lead would sign off: every change is defined in the governed
ontology, checked against live data, approved by a second person who acknowledges
that it alters the system of record, and recorded as S/4 change documents.

---

## From nouns to verbs: Action nodes

The design follows the Action-node pattern in *Ontology Execution and Writeback*.
A Business Ontology **Entity** says what something is and a **Metric** how it is
measured; an **Action** says what the business can do. The ontology **defines**
the operation but never runs it:

| Layer | Role |
|---|---|
| Business Ontology | holds each Action's contract: parameters, criteria, effects, and the procedure that runs it |
| The app | finds the Actions, raises the change request, collects the approval |
| Snowflake RBAC | decides who may propose (`P2P_RECOVERY_PLANNER`) and who may approve and post (`P2P_RECOVERY_APPROVER`) |
| The named procedure | performs the write, and re-checks its own guards |
| Change documents and query history | record what ran |

Four Actions live in the **Procure to Pay** domain (created by
`tools/create_recovery_actions.py`: draft → approve → `ACTS_ON`, each read back).
They take the domain from 22 to 26 nodes; no existing node or relationship changes.

| Action | Acts on | Kind | S/4HANA change | Runs via |
|---|---|---|---|---|
| Create Purchase Order | Purchase Order Line | CREATE_OBJECT | `POST A_PurchaseOrder` on `API_PURCHASEORDER_PROCESS_SRV` (EKKO/EKPO, type NB, against the contract) | `S4_CREATE_PURCHASE_ORDER` |
| Flag PO Item for Deletion | Purchase Order Line | MODIFY_OBJECT | `PATCH A_PurchaseOrderItem` `PurchasingDocumentDeletionCode = 'L'` (EKPO-LOEKZ) | `S4_FLAG_PO_ITEM_DELETION` |
| Set Supplier Payment Block | Supplier | MODIFY_OBJECT | `PATCH A_SupplierCompany` `PaymentBlockingReason` on `API_BUSINESS_PARTNER` (LFB1-ZAHLS) | `S4_SET_SUPPLIER_PAYMENT_BLOCK` |
| Approve Procurement Change Request | Purchase Order Line | MODIFY_OBJECT | governance gate | `SP_DECIDE_CR` |

The app finds them by walking `ACTS_ON` into Purchase Order Line and Supplier
(`FIND_ACTIONS_FOR_ENTITY`), never by name. A steward who adds an Action and
attaches its procedure changes what the page offers without an app change.

---

## How the plan becomes S/4 changes

The plan follows `docs/build/PLAN_CONTRACT.md`. `SP_PROPOSE_P2P_CR(plan, requested_by, plan_hash)` expands it:

- **Each reroute** (one material-group line at one plant, moved from the failed
  supplier to a contracted alternate) becomes
  1. one **Create Purchase Order** with the alternate, against its contract, for
     the open commitment moved, then
  2. one **Flag PO Item for Deletion** for every open PO item of the failed
     supplier at that plant and material group (open commitment > 0). If a line is
     split across alternates, its items are flagged once.
- **Each payment block** becomes one **Set Supplier Payment Block** per company code
  (block key `A`).

Every item carries its criteria, checked against the mirrors and the ontology
views, with pass or fail recorded:

| Item | Criteria |
|---|---|
| Create Purchase Order | contract belongs to the alternate in that company code; contract active, or renewal flagged in the plan; alternate not sanctioned; alternate exists in the company code and is not payment-blocked; value ≤ the contract's monthly headroom (`V_ALTERNATE_SUPPLIER.HEADROOM_USD_MONTH`) less POs already created against it, cumulative within the request |
| Flag PO Item for Deletion | PO item open; not already flagged |
| Set Supplier Payment Block | supplier exists in the company code; not already blocked; reason is `SUPPLIER_FAILURE`, or `SANCTIONS` with a sanctions hit on the supplier |

Items that fail a criterion stay on the request, shown in red, and are not posted.
Posting runs items in order, so each replacement PO is created before the old
items are flagged.

**Test plan** (`tools/test_s4_writeback.py`): Crescent Pacific Components Inc.
(186893310) fails. Its five open CP-MOTOR lines (plants 1000, 1100, 2000, 2100,
2200) move to Baja Allied Components (229087916) against contracts 4600000013,
4600500014 and 4600500031: **5 purchase orders, 36 PO items flagged**. Falcon
Precision Metals GmbH (419129882, sanctions hit) is **blocked for payment in
company codes 1000 and 1200**. 43 items, all eligible.

---

## The flow and its guards

```
Mitigation plan ──► Find the Actions ──► Raise change request ──► Approve ──► Run the named procedures ──► S/4HANA receives OData ──► Change documents
 (server)            (ACTS_ON)            (criteria checked,        (2nd person)  (re-check, then write)        (POST PO / PATCH item,       (CDHDR/CDPOS, reversible)
                                           nothing written)                                                     PATCH supplier company)
```

| Guard | Where it is enforced |
|---|---|
| The plan is recomputed on the server from the disruption; the browser cannot submit its own | `server/src/services/writeback.ts` |
| The plan is fingerprinted: reroutes (`line_id`, `toSupplierId`, rounded `openCommitmentMoved`) and payment blocks (`supplierId`); approval and posting refuse if it changed | `planHash`, stored on the request |
| Proposer holds `P2P_RECOVERY_PLANNER` | `SP_PROPOSE_P2P_CR` |
| Approver holds `P2P_RECOVERY_APPROVER` and is not the requester | `SP_DECIDE_CR` |
| Three acknowledgements (reviewed every change; changes live transactional data; recorded under my name) and the phrase `POST TO S4HANA` | `SP_DECIDE_CR`, mirrored in the dialog |
| Only `APPROVED` requests post; posting twice is refused | `SP_POST_CR` |
| Each Action procedure refuses a call that does not match an approved, eligible, not-yet-posted item, then re-checks its criteria against the current state (contract validity, sanctions, headroom, item still open and unflagged, payment block unchanged since approval) | `S4_CREATE_PURCHASE_ORDER`, `S4_FLAG_PO_ITEM_DELETION`, `S4_SET_SUPPLIER_PAYMENT_BLOCK` |
| Every change is written as a change document under the approver; reversal restores from them | `SP_REVERSE_CR` |

Personas in the demo: requester **Elena Ruiz (Category Manager)**, approver
**Marcus Webb (Procurement Director)**. Both roles are granted to `ACCOUNTADMIN`
(the app's service role) and to the deploying user; `IS_ROLE_IN_SESSION` sees them
through the role hierarchy.

---

## Objects in `MFG_PROCURE_TO_PAY.S4_WRITEBACK`

| Object | S/4 analogue | Content |
|---|---|---|
| `S4_PO_HEADER`, `S4_PO_ITEM` | EKKO, EKPO | every PO line in `VW_ONT_PO_LINE` (24,703 items, 1,566 open); new POs from `EBELN_SEQ` (4590000001 up; existing POs end at 4500506788) |
| `S4_SUPPLIER_COMPANY` | LFB1 | one row per golden supplier and company code seen on PO lines or AP items (697), `ZAHLS` starts free |
| `S4_CONTRACT` | EKKO/EKPO category K | the 112 contracts in `VW_ONT_CONTRACT` |
| `S4_CHANGE_DOCUMENT` | CDHDR + CDPOS | object class `EINKBELEG` (EKKO/EKPO) and `KRED` (LFB1) |
| `S4_API_OUTBOX` | OData calls | method, resource path, payload, simulated status and response |
| `PROCUREMENT_CHANGE_REQUEST`, `CR_ITEM`, `CR_APPROVAL` | — | the governed request, its items with criteria, and decisions with Snowflake user and role |
| `ALTERNATE_HEADROOM()` | — | contract headroom less POs already created |

---

## What is simulated

| Element | Status |
|---|---|
| Action contracts in Business Ontology | **Real** — governed nodes in the Procure to Pay domain |
| Criteria inputs (open PO items, contracts and validity, alternate headroom, sanctions) | **Real** reads of the ontology views |
| PO, supplier and contract mirrors | **Seeded** from the ontology views by `SP_RESET_DEMO` |
| Supplier payment blocks | **Demo** — start free; the AP data's blocks sit on single invoices (BSEG), not on LFB1 |
| The S/4HANA system, OData calls and responses | **Simulated** — mirror tables, an outbox with the call S/4 would receive, simulated document numbers |

Connecting a real S/4HANA would change only the three write procedures (for
example, an external function or connector calling the same OData services). The
contracts, criteria, approval and audit stay as they are.

---

## Running and testing

```bash
python3 tools/deploy_writeback.py           # schema, roles, procedures, seed (idempotent)
python3 tools/create_recovery_actions.py    # the four Action nodes and ACTS_ON edges (idempotent)
python3 tools/create_recovery_actions.py --show

python3 tools/test_s4_writeback.py          # 27 governance checks against Snowflake (about 3 minutes)
APP=http://localhost:5191 python3 tools/shoot_writeback.py   # UI walk-through, screenshots to docs/writeback/
```

`CALL MFG_PROCURE_TO_PAY.S4_WRITEBACK.SP_RESET_DEMO()` returns the simulated system
to its seed. The public (static) build shows a baked request read-only; its buttons
are disabled.

---

## Findings while building it

- **Action nodes work on this account under the `SYSTEM$*_ONTOLOGY_*` names.**
  `itemKind: ACTION` with an `actionSpec` drafts, approves and round-trips through
  `SYSTEM$GET_ONTOLOGY_TERM`; `ACTS_ON` is created with
  `SYSTEM$CREATE_ONTOLOGY_RELATIONSHIP(source, target, 'ACTS_ON', '', 'MANUAL')`.
  `SYSTEM$GET_ONTOLOGY_GRAPH` returns `terms` and `relationships` (not `nodes`/`edges`).
- **The SQL file cannot be split on `;\n`**: procedure bodies contain statement
  terminators. `tools/deploy_writeback.py` uses the connector's statement splitter,
  which respects `$$ … $$`.
- **Caller's-rights procedures resolve names in the caller's schema**, so every
  reference is fully qualified.
- **SQL UDF parameters that share a column name compare the column to itself**;
  `ALTERNATE_HEADROOM` uses `P_*` parameter names.
- **Posting is one procedure call per item**: a 43-item request posts in about two
  minutes. The server route and UI need a long timeout.
