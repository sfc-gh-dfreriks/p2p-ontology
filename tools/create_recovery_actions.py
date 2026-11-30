"""Create the writeback Action nodes in the Procure to Pay Business Ontology domain.

Follows the Action-node pattern (Ontology Execution and Writeback): each Action
holds the contract for one S/4HANA operation - parameters, checkable criteria,
effects and the procedure that performs it. The ontology defines the operation;
the change request checks the criteria, RBAC authorizes, and the procedure writes.

    python3 tools/create_recovery_actions.py           # create or verify
    python3 tools/create_recovery_actions.py --show    # print stored contracts

Idempotent: an Action that already exists is left alone, and a missing ACTS_ON
edge is added. Every write is read back before it is reported. Adds four nodes
(the domain goes from 22 to 26) and four ACTS_ON edges; touches nothing else.
"""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from sf_conn import connect  # noqa: E402

DOMAIN = "Procure to Pay"
WB = "MFG_PROCURE_TO_PAY.S4_WRITEBACK"
APPROVED_CR = "Procurement change request is APPROVED by someone other than the requester"

ACTIONS = [
    {
        "name": "Create Purchase Order",
        "target": "Purchase Order Line",
        "description": ("Create a purchase order in S/4HANA with a contracted alternate supplier, referencing its outline "
                        "agreement, so open demand on a failed or sanctioned supplier is re-placed. Posts A_PurchaseOrder "
                        "(EKKO/EKPO) through API_PURCHASEORDER_PROCESS_SRV. The recognized operation for executing a "
                        "mitigation reroute; acts on Purchase Order Line."),
        "synonyms": ["Re-place purchase order", "Create replacement PO", "Release order against contract", "Create ME21N PO"],
        "actionKind": "CREATE_OBJECT",
        "parameters": [
            {"name": "cr_id", "dataType": "STRING", "required": True, "description": "Approved procurement change request"},
            {"name": "cr_item", "dataType": "NUMBER", "required": True, "description": "Item of the change request"},
            {"name": "supplier", "dataType": "STRING", "required": True, "description": "Golden supplier id of the alternate"},
            {"name": "contract", "dataType": "STRING", "required": True, "description": "Outline agreement (EKPO-KONNR)"},
            {"name": "plant", "dataType": "STRING", "required": True, "description": "Receiving plant (EKPO-WERKS)"},
            {"name": "company_code", "dataType": "STRING", "required": True, "description": "Company code (EKKO-BUKRS)"},
            {"name": "material_group", "dataType": "STRING", "required": True, "description": "Material group (EKPO-MATKL)"},
            {"name": "value", "dataType": "NUMBER", "required": True, "description": "Net order value in USD (open commitment moved)"},
        ],
        "criteria": [
            APPROVED_CR,
            "Contract belongs to the alternate supplier in the company code",
            "Contract is active, or flagged for renewal in the plan",
            "Alternate supplier has no sanctions hit",
            "Alternate supplier exists in the company code and is not payment-blocked",
            "Order value fits the contract's monthly headroom, less POs already created against it",
        ],
        "effects": [
            "Creates an S/4HANA purchase order (EKKO/EKPO, type NB) against the contract",
            "Writes change documents (EINKBELEG insert) under the approver's name",
            "Sends POST A_PurchaseOrder to API_PURCHASEORDER_PROCESS_SRV",
        ],
        "procedure": f"{WB}.S4_CREATE_PURCHASE_ORDER",
    },
    {
        "name": "Flag PO Item for Deletion",
        "target": "Purchase Order Line",
        "description": ("Set the deletion indicator on an open purchase order item of a failed or sanctioned supplier in "
                        "S/4HANA, once the demand has been re-placed with an alternate. Sets EKPO-LOEKZ = L through "
                        "PATCH A_PurchaseOrderItem on API_PURCHASEORDER_PROCESS_SRV. Acts on Purchase Order Line."),
        "synonyms": ["Cancel PO item", "Delete PO line", "Set deletion indicator", "Withdraw open order"],
        "actionKind": "MODIFY_OBJECT",
        "parameters": [
            {"name": "cr_id", "dataType": "STRING", "required": True, "description": "Approved procurement change request"},
            {"name": "cr_item", "dataType": "NUMBER", "required": True, "description": "Item of the change request"},
            {"name": "purchase_order", "dataType": "STRING", "required": True, "description": "Purchase order number (EBELN)"},
            {"name": "item", "dataType": "NUMBER", "required": True, "description": "Purchase order item (EBELP)"},
        ],
        "criteria": [
            APPROVED_CR,
            "Purchase order item is open (open commitment greater than zero)",
            "Purchase order item is not already flagged for deletion",
        ],
        "effects": [
            "Sets S/4HANA purchase order item deletion indicator (EKPO-LOEKZ) to L",
            "Writes a change document (EINKBELEG / EKPO-LOEKZ) under the approver's name",
            "Sends PATCH A_PurchaseOrderItem to API_PURCHASEORDER_PROCESS_SRV",
        ],
        "procedure": f"{WB}.S4_FLAG_PO_ITEM_DELETION",
    },
    {
        "name": "Set Supplier Payment Block",
        "target": "Supplier",
        "description": ("Block a supplier for payment in a company code in S/4HANA, so no open item is paid to a sanctioned "
                        "or failed supplier. Sets LFB1-ZAHLS through PATCH A_SupplierCompany.PaymentBlockingReason on "
                        "API_BUSINESS_PARTNER. Acts on Supplier."),
        "synonyms": ["Block supplier payments", "Payment block", "Stop payments to vendor", "Set ZAHLS"],
        "actionKind": "MODIFY_OBJECT",
        "parameters": [
            {"name": "cr_id", "dataType": "STRING", "required": True, "description": "Approved procurement change request"},
            {"name": "cr_item", "dataType": "NUMBER", "required": True, "description": "Item of the change request"},
            {"name": "supplier", "dataType": "STRING", "required": True, "description": "Golden supplier id"},
            {"name": "company_code", "dataType": "STRING", "required": True, "description": "Company code (LFB1-BUKRS)"},
            {"name": "block", "dataType": "STRING", "required": True, "description": "Payment block key (A = blocked for payment)"},
        ],
        "criteria": [
            APPROVED_CR,
            "Supplier exists in the company code",
            "Supplier is not already payment-blocked, and the block is unchanged since approval",
            "Reason is SANCTIONS (supplier has a sanctions hit) or SUPPLIER_FAILURE",
        ],
        "effects": [
            "Sets the S/4HANA supplier company code payment block (LFB1-ZAHLS)",
            "Writes a change document (KRED / LFB1-ZAHLS) under the approver's name",
            "Sends PATCH A_SupplierCompany to API_BUSINESS_PARTNER",
        ],
        "procedure": f"{WB}.S4_SET_SUPPLIER_PAYMENT_BLOCK",
    },
    {
        "name": "Approve Procurement Change Request",
        "target": "Purchase Order Line",
        "description": ("Record a governed decision to apply a procurement change request to the S/4HANA transactional "
                        "system. The approver confirms they have reviewed every change and understand it creates and "
                        "deletes live purchase orders and blocks supplier payments. Required before any writeback "
                        "Action can post."),
        "synonyms": ["Approve mitigation plan", "Release procurement changes", "Approve S/4 changes"],
        "actionKind": "MODIFY_OBJECT",
        "parameters": [
            {"name": "cr_id", "dataType": "STRING", "required": True, "description": "Change request to decide"},
            {"name": "decision", "dataType": "STRING", "required": True, "description": "APPROVE or REJECT"},
            {"name": "approver", "dataType": "STRING", "required": True, "description": "Named approver, not the requester"},
            {"name": "acknowledgements", "dataType": "ARRAY", "required": True, "description": "reviewed, transactional, recorded"},
            {"name": "confirmation", "dataType": "STRING", "required": True, "description": "The phrase POST TO S4HANA"},
        ],
        "criteria": [
            "Change request status is SUBMITTED",
            "Caller holds role P2P_RECOVERY_APPROVER",
            "Approver is not the requester (segregation of duties)",
            "All three acknowledgements are given and the confirmation phrase is POST TO S4HANA",
        ],
        "effects": [
            "Sets the change request to APPROVED or REJECTED",
            "Records the approver, acknowledgements, confirmation, comment, Snowflake user and role",
        ],
        "procedure": f"{WB}.SP_DECIDE_CR",
    },
]


def main():
    c = connect().cursor()

    def sys_call(fn, *args):
        # The ontology functions need constant arguments, so payloads are inlined as escaped literals.
        lits = ", ".join("'" + str(a).replace("\\", "\\\\").replace("'", "\\'") + "'" for a in args)
        c.execute(f"SELECT {fn}({lits})")
        v = c.fetchone()[0]
        try:
            return json.loads(v)
        except (TypeError, ValueError):
            return v

    def get(fqn):
        t = sys_call("SYSTEM$GET_ONTOLOGY_TERM", fqn)
        return t if isinstance(t, dict) and not t.get("error") and t.get("name") else None

    def acts_on(term, target_fqn):
        rel = term.get("relationships") or {}
        ids = {n["termId"]: n["fqn"] for n in rel.get("nodes", [])}
        return any(e.get("relationshipType") == "ACTS_ON" and e.get("status") == "ACTIVE"
                   and e.get("sourceTermId") == term["termId"] and ids.get(e.get("targetTermId")) == target_fqn
                   for e in rel.get("edges", []))

    summary = sys_call("SYSTEM$GET_ONTOLOGY_SUMMARY")
    dom = next(d for d in summary["domains"] if d["name"] == DOMAIN and not d.get("parentDomainId"))

    if "--show" in sys.argv:
        for a in ACTIONS:
            t = get(f"{DOMAIN}.{a['name']}")
            if not t:
                print(f"missing  {DOMAIN}.{a['name']}")
                continue
            print(json.dumps({"fqn": t["fqn"], "itemKind": t["itemKind"], "status": t["status"],
                              "actsOn": acts_on(t, f"{DOMAIN}.{a['target']}") and a["target"],
                              "actionSpec": json.loads(t["actionSpec"]) if t.get("actionSpec") else None}, indent=1))
        return

    for a in ACTIONS:
        fqn, target = f"{DOMAIN}.{a['name']}", f"{DOMAIN}.{a['target']}"
        t = get(fqn)
        if t:
            print(f"exists   {fqn} ({t.get('itemKind')}, {t.get('status')})")
        else:
            body = {"name": a["name"], "itemKind": "ACTION", "domainId": dom["domainId"], "sourceType": "MANUAL",
                    "description": a["description"], "synonyms": a["synonyms"],
                    "actionSpec": {"actionKind": a["actionKind"], "targetEntity": a["target"], "parameters": a["parameters"],
                                   "criteria": a["criteria"], "effects": a["effects"],
                                   "execution": {"kind": "PROCEDURE", "target": a["procedure"]}}}
            r = sys_call("SYSTEM$DRAFT_ONTOLOGY_TERM", json.dumps(body))
            if not isinstance(r, dict) or r.get("error"):
                sys.exit(f"REJECTED {fqn}: {r}")
            term_id = r.get("termId") or r.get("id") or fqn
            ap = sys_call("SYSTEM$APPROVE_ONTOLOGY_TERM", str(term_id))
            t = get(fqn)
            if not t or t.get("status") != "ACTIVE" or t.get("itemKind") != "ACTION" or not t.get("actionSpec"):
                sys.exit(f"NOT PERSISTED {fqn}: draft={str(r)[:200]} approve={str(ap)[:200]} readback={str(t)[:200]}")
            print(f"created  {fqn} (ACTION, ACTIVE, actionSpec {len(t['actionSpec'])} chars)")
        if acts_on(t, target):
            print(f"         ACTS_ON {target} present")
            continue
        rel = sys_call("SYSTEM$CREATE_ONTOLOGY_RELATIONSHIP", fqn, target, "ACTS_ON", "", "MANUAL")
        if not acts_on(get(fqn), target):
            sys.exit(f"EDGE NOT PERSISTED {fqn} ACTS_ON {target}: {str(rel)[:300]}")
        print(f"         ACTS_ON {target} created and read back")

    g = sys_call("SYSTEM$GET_ONTOLOGY_GRAPH", json.dumps({"domainName": DOMAIN, "limit": 1000}))
    terms, rels = g.get("terms", []), g.get("relationships", [])
    print(f"graph read-back: {len(terms)} nodes, {sum(t.get('itemKind') == 'ACTION' for t in terms)} ACTION, "
          f"{sum(r.get('relationshipType') == 'ACTS_ON' for r in rels)} ACTS_ON edges, {len(rels)} relationships")


if __name__ == "__main__":
    main()
