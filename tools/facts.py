"""Single source for every figure the documentation generators quote.

Reads the exported ontology, network and thread JSON plus the baked scenarios and
the baked S/4HANA change request, so a refresh (``python3 tools/refresh_all.py``)
flows into every deliverable. No generator hard-codes a number.

Run:  python3 tools/facts.py          # print everything
"""
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
BAKED = ROOT / "client" / "public" / "data"
HEADLINE = "supplier-highrisk"          # Crescent Pacific Components fails

APP = "http://localhost:5191/"
PUBLIC_SITE = "https://sfc-gh-dfreriks.github.io/p2p-ontology/"
SOURCE_REPO = "https://github.com/sfc-gh-dfreriks/p2p-ontology"
NATIVE_APP = {"package": "P2P_ONTOLOGY_PKG", "application": "P2P_ONTOLOGY_APP", "listing": "P2P_ONTOLOGY_ORG",
              "regions": "US (AWS US West 2), EU (AWS EU Central 1), APAC (AWS AP Southeast 2)"}


def _local_account():
    """The demo account for internal documents, from server/.env (never committed); blank if unset."""
    env = ROOT / "server" / ".env"
    for line in env.read_text().splitlines() if env.exists() else []:
        if line.startswith("SNOWFLAKE_ACCOUNT="):
            return line.split("=", 1)[1].strip()
    return ""
API = "http://localhost:3016"
COMPANY = "Meridian Industrial"
AGENT = "MFG_PROCURE_TO_PAY.ONTOLOGY.P2P_ONTOLOGY_AGENT"
DATABASE = "MFG_PROCURE_TO_PAY"
WRITEBACK_SCHEMA = "MFG_PROCURE_TO_PAY.S4_WRITEBACK"
# The demo personas on the Execute in S/4HANA page (client/src/components/ExecuteInS4.tsx).
REQUESTER = "Elena Ruiz (Category Manager)"
APPROVER = "Marcus Webb (Procurement Director)"

# Sidebar order (client/src/components/Sidebar.tsx). The app opens on Ontology.
PAGES = [
    ("Ontology", "#model",
     "The governed Procure to Pay domain: graph, definitions, relationships, representations, history"),
    ("Executive Dashboard", "#overview",
     "Procure-to-pay pulse for Meridian Industrial, the governed domain and the spend network the scenarios run on"),
    ("Snowflake Ontology Details", "#snowflake",
     "Where the domain lives in Snowsight: the governed node list, domain graph, two entity deep-dives, and the audit trail"),
    ("Ask Cortex", "#ask",
     "Questions across procure-to-pay, answered from the governed domain, operations, the thread and every scenario"),
    ("Guided Demo", "#demo",
     "Eight-step walkthrough of the Crescent Pacific failure, ending in the governed S/4HANA writeback"),
    ("Scenario Studio", "#scenario",
     "Build a disruption from five event types: supplier failure, sanctions hit, country event, price shock, invoice capture outage"),
    ("Ripple Map", "#ripple",
     "Geography and topology side by side: supplier to plant to company code, one lane at a time"),
    ("Mitigation & Recovery", "#mitigation",
     "Reroutes to contracted alternates inside real headroom, payment blocks, and what cannot be covered"),
    ("Execute in S/4HANA", "#execute",
     "The plan as S/4HANA purchasing changes, governed by Business Ontology Actions and a second-person approval"),
    ("Digital Thread", "#thread",
     "Requisition to payment for any PO line, and the Supplier 360 watchlist"),
]

# Where each app input comes from in the governed domain
# (tools/export_ontology_network.py and tools/export_thread.py docstrings).
INPUTS = [
    ("Suppliers and plants", "Supplier, Plant",
     "Purchase Order Line -is placed with-> Supplier, -is ordered for-> Plant", "VW_ONT_SUPPLIER, VW_ONT_PLANT"),
    ("Company codes", "Company Code", "Plant -belongs to-> Company Code", "VW_ONT_COMPANY_CODE"),
    ("Supply flows (run rate, open commitments, unpaid invoices, discounts at risk)", "Supplier",
     "Supplier's second representation", "V_SUPPLY_FLOW"),
    ("Contracted alternates and headroom", "Contract",
     "Purchase Order Line -is released against-> Contract; Contract's second representation", "V_ALTERNATE_SUPPLIER"),
    ("Continuity buffers", "Spend Category", "Spend Category CLASSIFIES Material Group", "VW_ONT_SPEND_CATEGORY"),
    ("Payables per company code", "AP Open Item", "AP Open Item -is open for-> Supplier Invoice", "VW_ONT_AP_OPEN_ITEM"),
    ("Thread: requisition, contract, sourcing", "Requisition, Contract, Sourcing Event",
     "Requisition -is converted to-> PO Line -is released against-> Contract <-awards- Sourcing Event",
     "VW_ONT_REQUISITION, VW_ONT_CONTRACT, VW_ONT_SOURCING_EVENT"),
    ("Thread: receipt, invoice, capture", "Goods Receipt, Supplier Invoice, Invoice Capture",
     "Goods Receipt -receives-> PO Line <-bills- Supplier Invoice <-is posted as- Invoice Capture",
     "VW_ONT_GOODS_RECEIPT, VW_ONT_SUPPLIER_INVOICE, VW_ONT_INVOICE_CAPTURE"),
    ("Thread: AP and payment", "AP Open Item, Payment",
     "AP Open Item -is open for-> Supplier Invoice <-settles- Payment", "VW_ONT_AP_OPEN_ITEM, VW_ONT_PAYMENT"),
    ("S/4HANA writeback verbs", "4 Action nodes",
     "Action -ACTS_ON-> Purchase Order Line / Supplier", "S4_* procedures in S4_WRITEBACK"),
]


def _load(p):
    return json.loads(Path(p).read_text())


def money(v, digits=2):
    """$2.78M / $648K style."""
    v = float(v)
    if abs(v) >= 1e6:
        return f"${v / 1e6:.{digits}f}M"
    if abs(v) >= 1e3:
        return f"${v / 1e3:.0f}K"
    return f"${v:.0f}"


def pct(x, digits=1):
    """0.766 -> '76.6%'."""
    return f"{100 * float(x):.{digits}f}%"


def _sim_file(preset):
    # same rule as sim_name() in tools/bake_static.py
    t = "-".join(sorted(preset["targets"]))
    return BAKED / (f"scenario_sim__{preset['kind']}__{t}__"
                    f"{round(preset['severity'] * 100)}__{preset['durationDays']}.json")


def scenarios():
    """Every preset with its baked result and plan totals, in preset order."""
    out = []
    for pr in _load(BAKED / "scenario_presets.json"):
        sim = _load(_sim_file(pr))
        r, p = sim["result"]["totals"], sim["plan"]["summary"]
        out.append({
            "id": pr["id"], "label": pr["label"], "kind": pr["kind"], "blurb": pr.get("blurb", ""),
            "days": pr["durationDays"], "severity": pr["severity"], "live": pr.get("source") == "p2p-pulse",
            "valueAtRisk": r["valueAtRisk"], "pctOfNetwork": r["pctOfNetwork"],
            "costIncrease": r["costIncrease"], "financialExposure": r["financialExposure"],
            "openCommitmentAtRisk": r["openCommitmentAtRisk"], "unpaidAtRisk": r["unpaidAtRisk"],
            "invoiceBacklog": r["invoiceBacklogUsd"], "discountsLost": r["discountsLost"],
            "latePayments": r["latePaymentsUsd"], "suppliersAffected": r["suppliersAffected"],
            "linesAffected": r["linesAffected"], "plantsImpaired": r["plantsImpaired"],
            "companyCodes": r["companyCodesAffected"], "maxHop": r["maxHop"],
            "protected": p["valueProtected"], "unprotected": p["valueUnprotected"],
            "protectedPct": p["protectedPct"], "reroutes": len(sim["plan"]["reroutes"]),
            "alternatesUsed": p["alternatesUsed"], "paymentBlocks": p["paymentBlocks"],
            "apBlocked": p["apBlockedUsd"], "savings": p["savings"], "renewals": p["renewalsNeeded"],
            "uncovered": len(sim["plan"]["unmitigable"]),
            "_sim": sim,
        })
    return out


def headline():
    """The Crescent Pacific failure: the scenario every script and the video lead with."""
    x = next(s for s in scenarios() if s["id"] == HEADLINE)
    sim = x.pop("_sim")
    net = _load(DATA / "p2p_network.json")
    plant = {n["node_id"]: n["node_name"] for n in net["nodes"]}
    rr = sim["plan"]["reroutes"]
    pb = sim["plan"]["paymentBlocks"]
    flows = sorted((f for f in sim["result"]["flows"] if f.get("target_type") == "Plant"),
                   key=lambda f: -f["valueAtRisk"])
    x.update({
        "supplier": sim["plan"]["reroutes"][0]["fromSupplierName"] if rr else x["label"],
        "supplier_id": rr[0]["fromSupplierId"] if rr else "",
        "spend_blurb": x["blurb"],
        "alternate": rr[0]["toSupplierName"] if rr else "",
        "alternate_country": rr[0]["toCountry"] if rr else "",
        "material_group": rr[0]["materialGroupText"] if rr else "",
        "material_group_id": rr[0]["materialGroup"] if rr else "",
        "contracts": sorted({r["contractId"] for r in rr}),
        "monthly_moved": sim["plan"]["summary"]["monthlyValueMoved"],
        "commitment_moved": sim["plan"]["summary"]["openCommitmentMoved"],
        "reroute_rows": [{"plant": r["plant"], "plant_name": plant.get("PLT-" + r["plant"], r["plant"]),
                          "group": r["materialGroupText"], "value": r["valueProtected"],
                          "contract": r["contractId"], "monthly": r["monthlyValueMoved"],
                          "headroom_after": r["headroomAfter"]} for r in rr],
        "payment_block": pb[0] if pb else None,
        "lanes": [{"plant": f["target_name"], "value": f["valueAtRisk"]} for f in flows],
        "caveats": sim["plan"]["caveats"],
    })
    return x


def material_groups():
    """Per material group: monthly spend, contracted suppliers, and the share of its
    spend with the single largest supplier (concentration), largest spend first."""
    net = _load(DATA / "p2p_network.json")
    by = {m["material_group"]: {"group": m["material_group"], "text": m["material_group_text"],
                                "category": m["category"], "contracted": m["contracted_suppliers"],
                                "monthly": 0.0, "_sup": Counter()}
          for m in net["material_groups"]}
    for f in net["flows"]:
        for ln in f.get("lines") or []:
            g = by.get(ln["material_group"])
            if g:
                g["monthly"] += ln["monthly_value"]
                g["_sup"][ln["supplier_name"]] += ln["monthly_value"]
    out = []
    for g in by.values():
        top, v = (g["_sup"].most_common(1) or [("", 0)])[0]
        g.update(top_supplier=top, top_share=(v / g["monthly"]) if g["monthly"] else 0)
        g.pop("_sup")
        out.append(g)
    return sorted(out, key=lambda g: -g["monthly"])


def build():
    bo = _load(DATA / "p2p_business_ontology.json")
    net = _load(DATA / "p2p_network.json")
    th = _load(DATA / "p2p_thread.json")
    acts = _load(BAKED / "writeback_actions.json")["actions"]
    kinds = Counter(n["kind"] for n in bo["nodes"])
    rel_types = Counter(r["type"] for r in bo["relationships"])
    t = net["totals"]
    o = th["operations"]["totals"]
    cls = {c["class_name"]: c.get("instances") for c in th["classes"]}
    plants = [n for n in net["nodes"] if n["node_type"] == "Plant"]
    ccs = [n for n in net["nodes"] if n["node_type"] == "Company Code"]
    exc = th["operations"]["by_exception"]
    return {
        "company": COMPANY, "app": APP, "api": API, "agent": AGENT, "database": DATABASE,
        "domain": bo["domain"], "account": bo["account"] or _local_account(), "exported_at": bo["exportedAt"],
        "snowsight_url": bo["snowsightUrl"],
        "concepts": bo["counts"]["nodes"],
        "actions": len(acts),
        "nodes_total": bo["counts"]["nodes"] + len(acts),
        "entities": kinds.get("ENTITY", 0), "metrics": kinds.get("METRIC", 0),
        "dimensions": kinds.get("DIMENSION", 0),
        "relationships": bo["counts"]["relationships"],
        "relationships_total": bo["counts"]["relationships"] + len(acts),   # + one ACTS_ON per Action
        "rel_types": dict(rel_types.most_common()),
        "representations": bo["counts"]["representations"],
        "concept_names": sorted(n["name"] for n in bo["nodes"]),
        "action_names": [a["name"] for a in acts],
        "pages": PAGES, "page_names": [p_[0] for p_ in PAGES], "inputs": INPUTS,
        # network (scenario engine input)
        "plants": t["plants"], "plant_names": [p_["node_name"] for p_ in plants],
        "company_codes": t["company_codes"],
        "company_code_names": [f"{c['company_code']} {c['node_name']}" for c in ccs],
        "network_suppliers": t["suppliers"], "supplier_nodes": t["supplier_nodes"],
        "network_nodes": t["nodes"], "flows": t["flows"],
        "monthly_spend": t["monthly_spend"], "open_commitment": t["open_commitment_usd"],
        "unpaid": t["unpaid_usd"], "discount_at_risk": t["discount_at_risk_usd"],
        "single_source": list(t["single_source_groups"]),
        "material_groups": len(net["material_groups"]), "spend_categories": len(net["categories"]),
        "alternates": len(net["alternates"]),
        "buffers": {c["category"]: c["buffer_days"] for c in net["categories"]},
        # operations pulse (Executive Dashboard)
        "suppliers": o["suppliers"], "sanctioned": o["sanctioned"],
        "spend": o["spend_usd"], "on_contract_pct": o["on_contract_pct"], "maverick": o["maverick_usd"],
        "otif_pct": o["otif_pct"], "past_due_lines": o["past_due_lines"], "invoices": o["invoices"],
        "first_pass_pct": o["first_pass_pct"], "on_time_pay_pct": o["on_time_pay_pct"],
        "discount_captured": o["discount_captured_usd"], "discount_lost": o["discount_lost_usd"],
        "duplicate_invoices": o["duplicate_invoices"], "duplicate_usd": o["duplicate_usd"],
        "touchless_pct": o["touchless_pct"], "open_ap": o["open_ap_usd"], "overdue_ap": o["overdue_ap_usd"],
        "blocked_items": o["blocked_items"], "high_risk_spend": o["high_risk_spend_usd"],
        "top_exception": exc[0], "exceptions": exc,
        # thread
        "thread_classes": len(th["classes"]), "thread_relations": len(th["relations"]),
        "chains": len(th["chains"]), "chain_reasons": dict(Counter(c["why"] for c in th["chains"])),
        "watchlist": len(th["suppliers"]),
        "po_lines": cls.get("Purchase Order Line"), "requisitions": cls.get("Requisition"),
        "goods_receipts": cls.get("Goods Receipt"), "supplier_invoices": cls.get("Supplier Invoice"),
        "payments": cls.get("Payment"), "contracts": cls.get("Contract"),
        "sourcing_events": cls.get("Sourcing Event"), "golden_suppliers": cls.get("Supplier"),
        "ap_open_items": cls.get("AP Open Item"),
        "presets": len(_load(BAKED / "scenario_presets.json")),
        "head": headline(),
    }


def writeback():
    """The Execute in S/4HANA page: Action contracts and the baked Crescent Pacific change
    request (client/public/data/writeback_*.json, written by tools/bake_static.py)."""
    a = _load(BAKED / "writeback_actions.json")
    ex = _load(BAKED / "writeback_example.json")
    posted = ex["posted"]
    c = posted["counts"]
    return {
        "system": a["system"]["label"],
        "actions": [{"name": x["name"], "acts_on": x["actsOn"].replace("Procure to Pay.", ""),
                     "kind": x["actionSpec"]["actionKind"], "criteria": x["actionSpec"]["criteria"],
                     "effects": x["actionSpec"]["effects"], "target": x["actionSpec"]["execution"]["target"]}
                    for x in a["actions"]],
        "scenario": posted["scenario"], "cr_id": posted["cr_id"],
        "items": c["total"], "eligible": c["eligible"], "ineligible": c["total"] - c["eligible"],
        "purchase_orders": c["purchaseOrders"], "po_items_flagged": c["poItemsFlagged"],
        "payment_blocks": c["paymentBlocks"],
        "odata_calls": len(posted["outbox"]), "change_documents": len(posted["changeDocuments"]),
        "requester": REQUESTER, "approver": APPROVER,
        "phrase": ex["proposed"]["confirmationPhrase"],
        "acknowledgements": [x["text"] for x in ex["proposed"]["acknowledgements"]],
        "guards": [
            "Approver holds P2P_RECOVERY_APPROVER and is not the requester",
            "Three acknowledgements, including that this changes live transactional data, and the phrase POST TO S4HANA",
            "The server recomputes the plan and refuses if its fingerprint no longer matches the request",
            "Each Action procedure re-checks its criteria and refuses anything not approved, so a direct call does nothing",
            "Every change is written to CDHDR/CDPOS-style change documents under the approver and can be reversed",
        ],
        "sql": "sql/ontology/10_s4_writeback.sql", "test": "tools/test_s4_writeback.py",
        "simulated": f"The S/4HANA system (S4H, client 100) is simulated in {WRITEBACK_SCHEMA}; "
                     "no real S/4HANA connection is made.",
    }


if __name__ == "__main__":
    import pprint
    X = build()
    pprint.pprint(X, width=120)
    pprint.pprint(writeback(), width=120)
    for s in scenarios():
        s.pop("_sim")
        print(s)
