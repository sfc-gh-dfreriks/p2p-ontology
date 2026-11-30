#!/usr/bin/env python3
"""Export the procure-to-pay document thread THROUGH Snowflake Business Ontology.

Every query starts from a governed concept in the "Procure to Pay" domain and reads the objects
the steward linked to it as representations; nothing here names a table. The thread walks the
governed relationships end to end:

    Requisition -is converted to-> Purchase Order Line -is released against-> Contract <-awards- Sourcing Event
    Goods Receipt -receives-> Purchase Order Line <-bills- Supplier Invoice <-is posted as- Invoice Capture
    AP Open Item -is open for-> Supplier Invoice <-settles- Payment
    Purchase Order Line -is placed with-> Supplier,  -is ordered for-> Plant -belongs to-> Company Code

    data/p2p_thread.json
      classes      the domain's concepts: parent (IS_A), kind and instance counts
      relations    the governed relationships the thread walks, with row counts
      chains       an index of PO lines worth tracing (open, exceptions, duplicates, risky suppliers)
      trace        per indexed PO line: every document before and after it
      suppliers    supplier 360 for the watchlist (risk, spend, open exposure, invoice quality)
      operations   the dashboard pulse: KPIs, by company code, exception causes, live scenario presets

Run:  python3 tools/export_thread.py [--check]
"""
import json
import pathlib
import sys
from decimal import Decimal

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from sf_conn import connect  # noqa: E402
from export_ontology_network import Ontology, DOMAIN  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "p2p_thread.json"
CHAIN_LIMIT = 400

# The thread, as governed relationships: (source concept, label, target concept).
THREAD = [
    ("Requisition", "is converted to", "Purchase Order Line"),
    ("Purchase Order Line", "is released against", "Contract"),
    ("Sourcing Event", "awards", "Contract"),
    ("Purchase Order Line", "is placed with", "Supplier"),
    ("Purchase Order Line", "is ordered for", "Plant"),
    ("Plant", "belongs to", "Company Code"),
    ("Goods Receipt", "receives", "Purchase Order Line"),
    ("Supplier Invoice", "bills", "Purchase Order Line"),
    ("Invoice Capture", "is posted as", "Supplier Invoice"),
    ("AP Open Item", "is open for", "Supplier Invoice"),
    ("Payment", "settles", "Supplier Invoice"),
]


def clean(v):
    if isinstance(v, Decimal):
        f = float(v)
        return int(f) if f.is_integer() else round(f, 4)
    if hasattr(v, "isoformat"):
        return v.isoformat()
    if isinstance(v, str) and v[:1] in "{[":
        try:
            return json.loads(v)
        except ValueError:
            return v
    return v


def rows(cur, sql, binds=None):
    cur.execute(sql, binds or ())
    cols = [c[0].lower() for c in cur.description]
    return [{k: clean(v) for k, v in zip(cols, r)} for r in cur.fetchall()]


def main():
    cur = connect().cursor()
    o = Ontology(cur)
    for s, label, t in THREAD:  # the thread must be governed, edge by edge
        if (s, label, t) not in o.rels:
            raise SystemExit(f"governed relationship missing: {s} -{label}-> {t}")
    v = {c: o.class_view(c) for c in
         ("Requisition", "Purchase Order Line", "Contract", "Sourcing Event", "Supplier", "Plant", "Company Code",
          "Goods Receipt", "Supplier Invoice", "Invoice Capture", "AP Open Item", "Payment",
          "Material Group", "Spend Category")}
    chain = o.class_view("Procurement Document")

    # ---- classes and relations, with instance / edge counts
    parent = {s: t for s, rel, t in o.rels if rel == "is_a"}
    counts = {c: rows(cur, f"SELECT COUNT(*) AS n FROM {fqn}")[0]["n"] for c, fqn in v.items()}
    classes = [{"class_name": c, "parent_class_name": parent.get(c), "instances": counts.get(c)}
               for c in sorted(o.name.values()) if c in counts or c in parent.values()]
    rel_counts = {
        ("Requisition", "is converted to"): f"SELECT COUNT_IF(PO_LINE_ID IS NOT NULL) n FROM {v['Requisition']}",
        ("Purchase Order Line", "is released against"): f"SELECT COUNT_IF(CONTRACT_ID IS NOT NULL) n FROM {v['Purchase Order Line']}",
        ("Sourcing Event", "awards"): f"SELECT COUNT_IF(CONTRACT_ID IS NOT NULL) n FROM {v['Sourcing Event']}",
        ("Purchase Order Line", "is placed with"): f"SELECT COUNT_IF(GOLDEN_SUPPLIER_ID IS NOT NULL) n FROM {v['Purchase Order Line']}",
        ("Purchase Order Line", "is ordered for"): f"SELECT COUNT_IF(PLANT IS NOT NULL) n FROM {v['Purchase Order Line']}",
        ("Plant", "belongs to"): f"SELECT COUNT(*) n FROM {v['Plant']}",
        ("Goods Receipt", "receives"): f"SELECT COUNT_IF(PO_LINE_ID IS NOT NULL) n FROM {v['Goods Receipt']}",
        ("Supplier Invoice", "bills"): f"SELECT COUNT_IF(PO_LINE_ID IS NOT NULL) n FROM {v['Supplier Invoice']}",
        ("Invoice Capture", "is posted as"): f"SELECT COUNT_IF(ERP_INVOICE_ID IS NOT NULL) n FROM {v['Invoice Capture']}",
        ("AP Open Item", "is open for"): f"SELECT COUNT_IF(INVOICE_ID IS NOT NULL) n FROM {v['AP Open Item']}",
        ("Payment", "settles"): f"SELECT SUM(ITEM_COUNT) n FROM {v['Payment']}",
    }
    relations = [{"rel_name": label, "domain_class": s, "range_class": t,
                  "edges": rows(cur, rel_counts[(s, label)])[0]["n"]} for s, label, t in THREAD]

    # ---- chain index: the PO lines worth tracing
    idx = rows(cur, f"""
        WITH c AS (
          SELECT ch.*, s.RISK_LEVEL, s.SANCTIONS_HIT,
                 (SELECT COUNT(*) FROM {v['Supplier Invoice']} i WHERE i.PO_LINE_ID = ch.PO_LINE_ID AND i.IS_DUPLICATE) AS DUPLICATES,
                 (SELECT COUNT(*) FROM {v['Supplier Invoice']} i WHERE i.PO_LINE_ID = ch.PO_LINE_ID AND i.MATCH_STATUS <> 'MATCHED') AS EXCEPTIONS
          FROM {chain} ch JOIN {v['Supplier']} s ON s.ENTITY_ID = ch.GOLDEN_SUPPLIER_ID
        )
        SELECT PO_LINE_ID, REQUISITION_ID, CONTRACT_ID, GOLDEN_SUPPLIER_ID, SUPPLIER_NAME, PLANT, COMPANY_CODE,
               MATERIAL_GROUP, PO_DATE, NET_VALUE_USD, OPEN_COMMITMENT_USD, CHAIN_STAGE, RISK_LEVEL, SANCTIONS_HIT,
               DUPLICATES, EXCEPTIONS,
               CASE WHEN SANCTIONS_HIT THEN 'Sanctioned supplier' WHEN DUPLICATES > 0 THEN 'Duplicate invoice'
                    WHEN EXCEPTIONS > 0 THEN 'Invoice exception' WHEN RISK_LEVEL IN ('HIGH','CRITICAL') THEN 'High-risk supplier'
                    WHEN OPEN_COMMITMENT_USD > 0 THEN 'Open commitment' ELSE 'Completed' END AS WHY
        FROM c
        QUALIFY ROW_NUMBER() OVER (PARTITION BY WHY ORDER BY NET_VALUE_USD DESC) <= {CHAIN_LIMIT // 5}
        ORDER BY NET_VALUE_USD DESC""")
    ids = [r["po_line_id"] for r in idx]
    ph = ",".join(["%s"] * len(ids))

    def by_po(concept, cols, key="PO_LINE_ID"):
        out = {}
        for r in rows(cur, f"SELECT {key} AS PO_LINE_ID, {cols} FROM {v[concept]} WHERE {key} IN ({ph})", ids):
            out.setdefault(r.pop("po_line_id"), []).append(r)
        return out

    po = {r["entity_id"]: r for r in rows(cur, f"""
        SELECT ENTITY_ID, PO_ID, PO_ITEM, SOURCE_SYSTEM, DESCRIPTION, MATERIAL, QUANTITY, UOM, NET_PRICE, NET_VALUE_USD,
               PO_DATE, DELIVERY_DATE, CONFIRMED_DELIVERY_DATE, ON_CONTRACT, IS_MAVERICK, IS_OTIF, DAYS_LATE_DELIVERY,
               OPEN_COMMITMENT_USD, CONTRACT_ID, REQUISITION_ID, GOLDEN_SUPPLIER_ID, SUPPLIER_NAME, PLANT, COMPANY_CODE,
               MATERIAL_GROUP, CATEGORY FROM {v['Purchase Order Line']} WHERE ENTITY_ID IN ({ph})""", ids)}
    req = {r["entity_id"]: r for r in rows(cur, f"""
        SELECT ENTITY_ID, REQUESTER, STATUS, CHANNEL, CREATED_DATE, APPROVED_DATE, APPROVAL_DAYS, REQ_TO_PO_DAYS,
               SOURCING_EVENT_ID FROM {v['Requisition']} WHERE PO_LINE_ID IN ({ph})""", ids)}
    ctr_ids = sorted({p["contract_id"] for p in po.values() if p.get("contract_id")})
    ctr = {r["entity_id"]: r for r in rows(cur, f"""
        SELECT ENTITY_ID, SUPPLIER_NAME, VALID_FROM, VALID_TO, IS_ACTIVE, TARGET_VALUE, RELEASED_USD
        FROM {v['Contract']} WHERE ENTITY_ID IN ({','.join(['%s'] * len(ctr_ids)) or "''"})""", ctr_ids)} if ctr_ids else {}
    events = {r["contract_id"]: r for r in rows(cur, f"""
        SELECT CONTRACT_ID, ENTITY_ID, EVENT_TYPE, AWARDED_DATE, BIDDERS, SAVINGS_USD, SAVINGS_PCT
        FROM {v['Sourcing Event']} WHERE CONTRACT_ID IS NOT NULL""")}
    grs = by_po("Goods Receipt", "ENTITY_ID, POSTING_DATE, QUANTITY, MOVEMENT_TYPE")
    invs = by_po("Supplier Invoice", """ENTITY_ID, SUPPLIER_INVOICE_REF, INVOICE_DATE, POSTING_DATE, AMOUNT_USD,
                 MATCH_STATUS, FIRST_PASS_MATCH, CAPTURE_ID, CHANNEL, PAYMENT_BLOCK, DUE_DATE, IS_PAID, CLEARING_DOC,
                 PAID_ON_TIME, DISCOUNT_CAPTURED_USD, DISCOUNT_LOST_USD, IS_DUPLICATE""")
    inv_ids = [i["entity_id"] for lst in invs.values() for i in lst]
    cap_ids = [i["capture_id"] for lst in invs.values() for i in lst if i.get("capture_id")]
    caps = {r["entity_id"]: r for r in rows(cur, f"""
        SELECT ENTITY_ID, RECEIVED_DATE, CHANNEL, STATUS, TOUCHLESS, PRIMARY_EXCEPTION, EXCEPTION_DAYS, DUPLICATE_PREVENTED
        FROM {v['Invoice Capture']} WHERE ENTITY_ID IN ({','.join(['%s'] * len(cap_ids)) or "''"})""", cap_ids)} if cap_ids else {}
    aps = {}
    if inv_ids:
        for r in rows(cur, f"""SELECT INVOICE_ID, ENTITY_ID, DUE_DATE, AMOUNT_USD, PAYMENT_BLOCK, IS_BLOCKED, DAYS_PAST_DUE,
                                      AGING_BUCKET, DISCOUNT_AVAILABLE_USD
                               FROM {v['AP Open Item']} WHERE INVOICE_ID IN ({','.join(['%s'] * len(inv_ids))})""", inv_ids):
            aps.setdefault(r.pop("invoice_id"), []).append(r)
    # A payment lists the invoices it settles in INVOICE_REFS (the governed "settles" relationship).
    clearing = sorted(set(inv_ids))
    pays = {}
    if clearing:
        for r in rows(cur, f"""SELECT ENTITY_ID, RUN_DATE, VALUE_DATE, AMOUNT_USD, METHOD, BANK_REFERENCE, IN_SAP, IN_BANK_FEED,
                                      SEEN_IN, f.VALUE::STRING AS REF
                               FROM {v['Payment']}, LATERAL FLATTEN(INPUT => SPLIT(INVOICE_REFS, ',')) f
                               WHERE TRIM(f.VALUE::STRING) IN ({','.join(['%s'] * len(clearing))})""", clearing):
            pays.setdefault(r.pop("ref").strip(), []).append(r)

    trace = {}
    for pid in ids:
        p = po.get(pid)
        if not p:
            continue
        r = req.get(p.get("requisition_id"))
        c = ctr.get(p.get("contract_id"))
        il = []
        for i in invs.get(pid, []):
            il.append({**i, "capture": caps.get(i.get("capture_id")), "ap_items": aps.get(i["entity_id"], []),
                       "payments": pays.get(str(i["entity_id"]), [])})
        trace[pid] = {"po_line": p, "requisition": r, "contract": c,
                      "sourcing_event": events.get(p.get("contract_id")) if c else None,
                      "goods_receipts": grs.get(pid, []), "invoices": il}

    # ---- supplier 360 watchlist
    suppliers = rows(cur, f"""
        SELECT s.ENTITY_ID, s.ENTITY_NAME, s.COUNTRY, s.RISK_LEVEL, s.RISK_CLASS, s.FAILURE_SCORE, s.FINANCIAL_STRESS_SCORE,
               s.SANCTIONS_HIT, s.ADVERSE_MEDIA, s.ESG_SCORE, s.SPEND_USD, s.ON_CONTRACT_USD, s.OTIF_RATE, s.AVG_DAYS_LATE,
               s.FIRST_PASS_RATE, s.PAID_ON_TIME_RATE, s.ERP_VENDOR_RECORDS,
               COALESCE(po.OPEN_USD, 0) AS OPEN_COMMITMENT_USD, COALESCE(ap.OPEN_AP_USD, 0) AS OPEN_AP_USD,
               COALESCE(ap.BLOCKED, 0) AS BLOCKED_ITEMS, COALESCE(ct.CONTRACTS, 0) AS ACTIVE_CONTRACTS
        FROM {v['Supplier']} s
        LEFT JOIN (SELECT GOLDEN_SUPPLIER_ID, SUM(OPEN_COMMITMENT_USD) OPEN_USD FROM {v['Purchase Order Line']} GROUP BY 1) po
               ON po.GOLDEN_SUPPLIER_ID = s.ENTITY_ID
        LEFT JOIN (SELECT GOLDEN_SUPPLIER_ID, SUM(AMOUNT_USD) OPEN_AP_USD, COUNT_IF(IS_BLOCKED) BLOCKED FROM {v['AP Open Item']} GROUP BY 1) ap
               ON ap.GOLDEN_SUPPLIER_ID = s.ENTITY_ID
        LEFT JOIN (SELECT GOLDEN_SUPPLIER_ID, COUNT_IF(IS_ACTIVE) CONTRACTS FROM {v['Contract']} GROUP BY 1) ct
               ON ct.GOLDEN_SUPPLIER_ID = s.ENTITY_ID
        WHERE s.SPEND_USD > 0
        ORDER BY (s.SANCTIONS_HIT::INT * 1e12) + IFF(s.RISK_LEVEL IN ('HIGH','CRITICAL'), 1e11, 0) + s.SPEND_USD DESC
        LIMIT 60""")

    # ---- operations pulse
    k = rows(cur, f"""
        SELECT SUM(NET_VALUE_USD) SPEND_USD, SUM(IFF(ON_CONTRACT, NET_VALUE_USD, 0)) / NULLIF(SUM(NET_VALUE_USD), 0) ON_CONTRACT_PCT,
               SUM(IFF(IS_MAVERICK, NET_VALUE_USD, 0)) MAVERICK_USD,
               COUNT_IF(IS_OTIF) / NULLIF(COUNT_IF(IS_OTIF IS NOT NULL), 0) OTIF_PCT, SUM(OPEN_COMMITMENT_USD) OPEN_COMMITMENT_USD,
               COUNT_IF(IS_PAST_DUE_OPEN) PAST_DUE_LINES
        FROM {v['Purchase Order Line']}""")[0]
    k.update(rows(cur, f"""
        SELECT COUNT(*) INVOICES, COUNT_IF(FIRST_PASS_MATCH) / NULLIF(COUNT(*), 0) FIRST_PASS_PCT,
               COUNT_IF(PAID_ON_TIME) / NULLIF(COUNT_IF(IS_PAID), 0) ON_TIME_PAY_PCT,
               SUM(DISCOUNT_CAPTURED_USD) DISCOUNT_CAPTURED_USD, SUM(DISCOUNT_LOST_USD) DISCOUNT_LOST_USD,
               COUNT_IF(IS_DUPLICATE) DUPLICATE_INVOICES, SUM(IFF(IS_DUPLICATE, AMOUNT_USD, 0)) DUPLICATE_USD
        FROM {v['Supplier Invoice']}""")[0])
    k.update(rows(cur, f"SELECT COUNT_IF(TOUCHLESS) / NULLIF(COUNT(*), 0) TOUCHLESS_PCT, COUNT_IF(EXCEPTION_OPEN) OPEN_EXCEPTIONS FROM {v['Invoice Capture']}")[0])
    k.update(rows(cur, f"""SELECT SUM(AMOUNT_USD) OPEN_AP_USD, SUM(IFF(DAYS_PAST_DUE > 0, AMOUNT_USD, 0)) OVERDUE_AP_USD,
                                  COUNT_IF(IS_BLOCKED) BLOCKED_ITEMS, SUM(DISCOUNT_AVAILABLE_USD) DISCOUNT_AVAILABLE_USD
                           FROM {v['AP Open Item']}""")[0])
    k.update(rows(cur, f"""SELECT COUNT(*) SUPPLIERS, COUNT_IF(SANCTIONS_HIT) SANCTIONED,
                                  SUM(IFF(RISK_LEVEL IN ('HIGH','CRITICAL'), SPEND_USD, 0)) HIGH_RISK_SPEND_USD
                           FROM {v['Supplier']} WHERE SPEND_USD > 0""")[0])
    by_company = rows(cur, f"""
        SELECT p.COMPANY_CODE, c.ENTITY_NAME AS COMPANY_NAME, SUM(p.NET_VALUE_USD) SPEND_USD,
               SUM(p.OPEN_COMMITMENT_USD) OPEN_COMMITMENT_USD,
               COUNT_IF(p.IS_OTIF) / NULLIF(COUNT_IF(p.IS_OTIF IS NOT NULL), 0) OTIF_PCT,
               SUM(IFF(p.ON_CONTRACT, p.NET_VALUE_USD, 0)) / NULLIF(SUM(p.NET_VALUE_USD), 0) ON_CONTRACT_PCT
        FROM {v['Purchase Order Line']} p JOIN {v['Company Code']} c ON c.ENTITY_ID = p.COMPANY_CODE
        GROUP BY 1, 2 ORDER BY 1""")
    ap_by_company = {r["company_code"]: r for r in rows(cur, f"""
        SELECT COMPANY_CODE, SUM(AMOUNT_USD) OPEN_AP_USD, SUM(IFF(DAYS_PAST_DUE > 0, AMOUNT_USD, 0)) OVERDUE_AP_USD,
               COUNT_IF(IS_BLOCKED) BLOCKED_ITEMS FROM {v['AP Open Item']} GROUP BY 1""")}
    for r in by_company:
        r.update({kk: vv for kk, vv in ap_by_company.get(r["company_code"], {}).items() if kk != "company_code"})
    by_exception = rows(cur, f"""
        SELECT PRIMARY_EXCEPTION AS EXCEPTION, COUNT(*) INVOICES, SUM(GROSS_AMOUNT_USD) AMOUNT_USD,
               AVG(EXCEPTION_DAYS) AVG_DAYS FROM {v['Invoice Capture']}
        WHERE PRIMARY_EXCEPTION IS NOT NULL GROUP BY 1 ORDER BY 2 DESC""")

    # Live presets: the riskiest real suppliers, a sanctions hit, the biggest country concentration.
    top_risk = rows(cur, f"""SELECT ENTITY_ID, ENTITY_NAME, RISK_LEVEL, SPEND_USD FROM {v['Supplier']}
                            WHERE RISK_LEVEL IN ('HIGH','CRITICAL') ORDER BY SPEND_USD DESC LIMIT 1""")
    sanctioned = rows(cur, f"""SELECT ENTITY_ID, ENTITY_NAME, COUNTRY, SPEND_USD FROM {v['Supplier']}
                              WHERE SANCTIONS_HIT ORDER BY SPEND_USD DESC LIMIT 1""")
    # Scenario targets are network nodes: a head supplier is its own node, a tail supplier its country's roll-up.
    net = json.loads((ROOT / "data" / "p2p_network.json").read_text())
    node_of = {sid: n["node_id"] for n in net["nodes"] if n["node_type"] == "Supplier" for sid in n.get("suppliers", [])}
    presets = []
    if top_risk:
        s = top_risk[0]
        presets.append({"id": "supplier-highrisk", "label": f"{s['entity_name']} fails",
                        "why": f"Highest-spend {s['risk_level']} risk supplier (${s['spend_usd'] / 1e6:.1f}M spend)",
                        "disruption": {"kind": "supplier", "targets": [node_of[s['entity_id']]], "severity": 1.0,
                                       "durationDays": 45}})
    if sanctioned:
        s = sanctioned[0]
        presets.append({"id": "sanctions-hit", "label": f"Sanctions: {s['entity_name']}",
                        "why": f"Sanctions screening hit on a ${s['spend_usd'] / 1e6:.1f}M supplier ({s['country']}): stop buying and block payment",
                        "disruption": {"kind": "sanctions", "targets": [node_of[s['entity_id']]],
                                       "suppliers": [s["entity_id"]], "severity": 1.0, "durationDays": 90}})

    operations = {"totals": k, "by_company": by_company, "by_exception": by_exception, "presets": presets}
    payload = {"source": f"Snowflake Business Ontology · {DOMAIN}", "operations": operations, "classes": classes,
               "relations": relations, "chains": idx, "trace": trace, "suppliers": suppliers,
               "lineage": {c: f for c, f in v.items()} | {"Procurement Document": chain},
               "note": "Every list here was read through the governed Procure to Pay domain: concepts found by "
                       "walking relationships, data read from each concept's representation."}
    text = json.dumps(payload, indent=1, default=str) + "\n"
    if "--check" in sys.argv:
        same = OUT.exists() and OUT.read_text() == text
        print("p2p_thread.json", "matches" if same else "DIFFERS from", "a fresh walk")
        return 0 if same else 1
    OUT.write_text(text)
    print(f"{OUT}: {len(classes)} classes, {len(relations)} relations, {len(idx)} chains, "
          f"{len(trace)} traces, {len(suppliers)} suppliers, {len(presets)} live presets")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
