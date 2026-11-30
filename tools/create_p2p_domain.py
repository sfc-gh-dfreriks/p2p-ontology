#!/usr/bin/env python3
"""Create (or complete) the governed "Procure to Pay" Business Ontology domain on the demo account.

Idempotent: existing nodes, relationships and representations are left alone; anything missing is
created and approved. Every write is read back from SYSTEM$GET_ONTOLOGY_GRAPH before it is counted.

    python3 tools/create_p2p_domain.py          # create / complete, then print the read-back counts
    python3 tools/create_p2p_domain.py --show   # read-back only
"""
import json
import sys

from sf_conn import connect

DOMAIN = "Procure to Pay"
DOMAIN_DESC = ("Procure to pay for a multi-ERP manufacturer: who we buy from, under which contract, what was "
               "ordered, received, invoiced and paid, and the governed measures of spend and supplier performance.")
DB = "MFG_PROCURE_TO_PAY"
ONT = f"{DB}.ONTOLOGY"
GOLD = f"{DB}.GOLD"

# name, itemKind, description, synonyms, representation objects (first = class view), metric extras
NODES = [
    ("Party", "ENTITY", "Any organization the business transacts with. Abstract grouping; concrete parties are suppliers.", [], []),
    ("Organizational Unit", "ENTITY", "A unit of the buying organization that owns spend: company codes and plants. Abstract grouping.", ["Org Unit"], []),
    ("Procurement Document", "ENTITY", "Any business document in the procure-to-pay chain, from requisition to payment. Abstract grouping.", ["P2P Document"], ["VW_ONT_DOCUMENT_CHAIN"]),
    ("Spend Classification", "ENTITY", "A way of classifying what is bought. Abstract grouping of spend categories and material groups.", ["Spend Taxonomy"], []),
    ("Supplier", "ENTITY", "A golden supplier record: one supplier across every ERP vendor record that represents it, with its risk, sanctions, ESG and performance profile.", ["Vendor", "Golden Supplier"], ["VW_ONT_SUPPLIER", "V_SUPPLY_FLOW"]),
    ("Company Code", "ENTITY", "A legal entity of the buying organization that posts purchases and payables (SAP T001).", ["Legal Entity", "BUKRS"], ["VW_ONT_COMPANY_CODE"]),
    ("Plant", "ENTITY", "A manufacturing site that receives goods and consumes spend (SAP T001W).", ["Site", "WERKS"], ["VW_ONT_PLANT"]),
    ("Spend Category", "DIMENSION", "Top-level spend category: Components, Raw materials, Services, MRO, Packaging.", ["Category"], ["VW_ONT_SPEND_CATEGORY"]),
    ("Material Group", "DIMENSION", "The SAP material group a purchase is classified under (MATKL); each belongs to one spend category.", ["MATKL", "Commodity"], ["VW_ONT_MATERIAL_GROUP"]),
    ("Sourcing Event", "ENTITY", "A competitive sourcing event (RFQ, auction) that awards business and produces a contract.", ["RFQ", "Auction", "Sourcing Project"], ["VW_ONT_SOURCING_EVENT"]),
    ("Contract", "ENTITY", "An outline agreement with a supplier covering one or more material groups at agreed prices until its validity ends.", ["Outline Agreement", "Framework Agreement"], ["VW_ONT_CONTRACT", "V_ALTERNATE_SUPPLIER"]),
    ("Requisition", "ENTITY", "A request to buy, raised in SAP or the procurement suite, approved and converted to a purchase order.", ["Purchase Requisition", "PR", "EBAN"], ["VW_ONT_REQUISITION"]),
    ("Purchase Order Line", "ENTITY", "One item of a purchase order: what was ordered, from whom, for which plant, at what price, and how much is still open.", ["PO Line", "PO Item", "EKPO"], ["VW_ONT_PO_LINE"]),
    ("Goods Receipt", "ENTITY", "A goods movement posting receipt of ordered material at a plant (movement type 101).", ["GR", "MIGO", "Material Document"], ["VW_ONT_GOODS_RECEIPT"]),
    ("Invoice Capture", "ENTITY", "A supplier invoice as received by AP automation, with its channel, exceptions and touchless status.", ["Invoice Receipt", "OCR Capture"], ["VW_ONT_INVOICE_CAPTURE"]),
    ("Supplier Invoice", "ENTITY", "A supplier invoice posted in SAP and three-way matched to its purchase order and receipt.", ["Vendor Invoice", "RBKP"], ["VW_ONT_SUPPLIER_INVOICE"]),
    ("AP Open Item", "ENTITY", "An unpaid payable on the supplier account, with due date, discount date and payment block.", ["Open Payable", "BSIK"], ["VW_ONT_AP_OPEN_ITEM"]),
    ("Payment", "ENTITY", "An outgoing payment from the SAP payment run or the bank file that settles supplier invoices.", ["Remittance", "REGUH"], ["VW_ONT_PAYMENT"]),
    ("Supplier Risk Level", "DIMENSION", "Governed supplier risk tier (LOW, MEDIUM, HIGH, CRITICAL) from financial stress, failure score, sanctions and adverse media.", ["Risk Tier"], []),
    ("Open Commitment", "METRIC", "Value ordered on purchase order lines that has not yet been invoiced, in USD.", ["Open PO Value"],
     [], {"formula": "SUM(OPEN_COMMITMENT_USD)", "formulaSource": f"{GOLD}.FCT_PO_LINE"}),
    ("Discount at Risk", "METRIC", "Early-payment discount still available on unpaid supplier invoices, in USD; lost if not paid by the discount date.", ["Discount Available"],
     [], {"formula": "SUM(DISCOUNT_AVAILABLE_USD)", "formulaSource": f"{GOLD}.FCT_AP_OPEN_ITEM"}),
    ("Supplier OTIF", "METRIC", "Share of eligible purchase order lines received in full by the requested delivery date.", ["On Time In Full"],
     [], {"formula": "COUNT_IF(IS_OTIF) / NULLIF(COUNT_IF(IS_OTIF IS NOT NULL), 0)", "formulaSource": f"{GOLD}.FCT_PO_LINE"}),
]

# Governed metrics, bound to the matching metric of the UC10 semantic view (same formula).
SV = f"{DB}.SEMANTIC.PROCURE_TO_PAY"
METRIC_BINDINGS = [
    ("Open Commitment", "PO_LINES", "OPEN_COMMITMENTS_USD"),
    ("Discount at Risk", "OPEN_AP", "DISCOUNTS_STILL_AVAILABLE_USD"),
    ("Supplier OTIF", "PO_LINES", "SUPPLIER_OTIF_RATE"),
]

RELS = [  # source, target, type, label
    ("Supplier", "Party", "IS_A", None),
    ("Company Code", "Organizational Unit", "IS_A", None),
    ("Plant", "Organizational Unit", "IS_A", None),
    ("Spend Category", "Spend Classification", "IS_A", None),
    ("Material Group", "Spend Classification", "IS_A", None),
    *[(d, "Procurement Document", "IS_A", None) for d in
      ("Sourcing Event", "Contract", "Requisition", "Purchase Order Line", "Goods Receipt", "Invoice Capture",
       "Supplier Invoice", "AP Open Item", "Payment")],
    ("Spend Category", "Material Group", "CLASSIFIES", None),
    ("Material Group", "Purchase Order Line", "CLASSIFIES", None),
    ("Supplier Risk Level", "Supplier", "CLASSIFIES", None),
    ("Sourcing Event", "Contract", "CUSTOM", "awards"),
    ("Contract", "Supplier", "CUSTOM", "is held by"),
    ("Contract", "Material Group", "CUSTOM", "covers"),
    ("Requisition", "Purchase Order Line", "CUSTOM", "is converted to"),
    ("Purchase Order Line", "Supplier", "CUSTOM", "is placed with"),
    ("Purchase Order Line", "Plant", "CUSTOM", "is ordered for"),
    ("Purchase Order Line", "Contract", "CUSTOM", "is released against"),
    ("Plant", "Company Code", "CUSTOM", "belongs to"),
    ("Goods Receipt", "Purchase Order Line", "CUSTOM", "receives"),
    ("Invoice Capture", "Supplier Invoice", "CUSTOM", "is posted as"),
    ("Supplier Invoice", "Purchase Order Line", "CUSTOM", "bills"),
    ("AP Open Item", "Supplier Invoice", "CUSTOM", "is open for"),
    ("Payment", "Supplier Invoice", "CUSTOM", "settles"),
    ("Open Commitment", "Purchase Order Line", "CUSTOM", "is measured on"),
    ("Discount at Risk", "AP Open Item", "CUSTOM", "is measured on"),
    ("Supplier OTIF", "Supplier", "CUSTOM", "is measured on"),
]


def call(cur, sql, *args):
    cur.execute(sql, args)
    out = cur.fetchone()[0]
    try:
        return json.loads(out)
    except (TypeError, ValueError):
        return {"raw": out}


def graph(cur):
    g = call(cur, "SELECT SYSTEM$GET_ONTOLOGY_GRAPH(%s)",
             json.dumps({"domainName": DOMAIN, "includeAssociations": True, "limit": 1000}))
    return g


def summary(g):
    """This domain's nodes, and the relationships / representations whose endpoints are all in it.
    The graph references nodes by termId, so names are resolved here."""
    terms = [t for t in g.get("terms") or [] if t.get("domain") == DOMAIN]
    name = {t["termId"]: t["name"] for t in terms}
    rels = [{**r, "sourceName": name[r["sourceTermId"]], "targetName": name[r["targetTermId"]]}
            for r in g.get("relationships") or [] if r["sourceTermId"] in name and r["targetTermId"] in name]
    assocs = [{**a, "termName": name[a["termId"]]} for a in g.get("associations") or [] if a["termId"] in name]
    return terms, rels, assocs


def main():
    cur = connect().cursor()
    s = call(cur, "SELECT SYSTEM$GET_ONTOLOGY_SUMMARY()")
    dom = next((d for d in s.get("domains", []) if d["fqn"] == DOMAIN), None)
    if "--show" not in sys.argv:
        if dom is None:
            r = call(cur, "SELECT SYSTEM$CREATE_ONTOLOGY_DOMAIN(%s, %s)", DOMAIN, DOMAIN_DESC)
            if r.get("error"):
                sys.exit(f"domain create failed: {r}")
            dom = {"domainId": str(r.get("domainId") or r.get("id"))}
            print("created domain", DOMAIN, dom["domainId"])
        did = dom["domainId"]

        existing = {t["name"]: t for t in summary(graph(cur))[0]}
        for row in NODES:
            name, kind, desc, syn, reps = row[:5]
            extra = row[5] if len(row) > 5 else {}
            if name in existing:
                continue
            payload = {"name": name, "domainId": did, "itemKind": kind, "description": desc,
                       "synonyms": syn, "sourceType": "MANUAL", **extra}
            d = call(cur, "SELECT SYSTEM$DRAFT_ONTOLOGY_TERM(%s)", json.dumps(payload))
            if d.get("error"):
                sys.exit(f"draft {name} failed: {d}")
            a = call(cur, "SELECT SYSTEM$APPROVE_ONTOLOGY_TERM(%s)", d["termId"])
            if a.get("error"):
                sys.exit(f"approve {name} failed: {a}")
            print("node", name)

        g = graph(cur)
        _, rels, assocs = summary(g)
        have = {(r["sourceName"], r["targetName"], r["relationshipType"], r.get("label") or None) for r in rels}
        for src, tgt, typ, label in RELS:
            if (src, tgt, typ, label) in have:
                continue
            r = call(cur, "SELECT SYSTEM$CREATE_ONTOLOGY_RELATIONSHIP(%s, %s, %s, %s, 'MANUAL')",
                     f"{DOMAIN}.{src}", f"{DOMAIN}.{tgt}", typ, label or "")
            if r.get("error"):
                print("  relationship failed", src, typ, label, tgt, r)
            else:
                print("rel", src, label or typ, tgt)

        have_a = {(a["termName"], a["fqn"]) for a in assocs}
        for name, *_rest in NODES:
            reps = _rest[3]
            for obj in reps:
                fqn = f"{ONT}.{obj}"
                if (name, fqn) in have_a:
                    continue
                r = call(cur, "SELECT SYSTEM$CREATE_ONTOLOGY_ASSOCIATION(%s, %s, 'DESCRIBES', 'MANUAL')",
                         f"{DOMAIN}.{name}", json.dumps({"refType": "VIEW", "fqn": fqn, "objectName": obj}))
                if r.get("error"):
                    print("  representation failed", name, obj, r)
                else:
                    print("rep", name, "->", obj)

        have_m = {(a["termName"], a.get("subObjectName")) for a in assocs}
        for name, ent, met in METRIC_BINDINGS:
            if (name, met) in have_m:
                continue
            ref = {"refType": "SEMANTIC_VIEW", "fqn": SV, "subObjectType": "METRIC",
                   "entityQualifier": ent, "subObjectName": met}
            r = call(cur, "SELECT SYSTEM$CREATE_ONTOLOGY_ASSOCIATION(%s, %s, 'RELATED_SEMANTIC_VIEW', 'MANUAL')",
                     f"{DOMAIN}.{name}", json.dumps(ref))
            print("  metric binding failed" if r.get("error") else "metric", name, "->", f"{ent}.{met}")

    terms, rels, assocs = summary(graph(cur))
    print(f"\nread back: {len(terms)} nodes, {len(rels)} relationships, {len(assocs)} representations")
    # The writeback adds 4 Action nodes and their ACTS_ON edges (tools/create_recovery_actions.py).
    actions = [t for t in terms if t.get("itemKind") == "ACTION"]
    want = (len(NODES) + len(actions), len(RELS) + len(actions), sum(len(n[4]) for n in NODES) + len(METRIC_BINDINGS))
    print(f"expected:  {want[0]} nodes, {want[1]} relationships, {want[2]} representations")
    return 0 if (len(terms), len(rels), len(assocs)) == want else 1


if __name__ == "__main__":
    raise SystemExit(main())
