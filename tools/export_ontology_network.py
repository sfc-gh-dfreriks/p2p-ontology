#!/usr/bin/env python3
"""Build the procure-to-pay scenario network THROUGH Snowflake Business Ontology.

Writes data/p2p_network.json, the input to the scenario engine (Scenario Studio, Ripple Map,
Mitigation & Recovery). Nothing here names a table: every input is found by walking the governed
"Procure to Pay" domain and reading the objects the steward linked to each concept.

  suppliers, plants   the concepts a Purchase Order Line "is placed with" / "is ordered for"
  company codes       the concept Plant "belongs to"
  flows               the Supplier concept's second representation (supplier -> plant per material
                      group: run rate, open commitments, unpaid invoices, discounts at risk)
  alternates          the Contract concept's second representation (who else holds a contract for
                      each material group, and the headroom they have)
  buffers             the concept that CLASSIFIES Material Group (Spend Category): buffer days
  payables            the concept that "is open for" Supplier Invoice (AP Open Item), per company code

A concept's first representation is its class view (VW_ONT_<concept>); a second one carries facts.

Suppliers making up 95% of spend are network nodes in their own right; the long tail is rolled up
into one node per country so the map stays readable. Every dollar is still counted.

Read-only: SYSTEM$GET_ONTOLOGY_* calls and SELECTs on the represented objects.

Run:  python3 tools/export_ontology_network.py [--check]
Out:  data/p2p_network.json   (--check compares with the file instead of writing)
"""
import json
import pathlib
import sys
from collections import defaultdict

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from sf_conn import connect  # noqa: E402

DOMAIN = "Procure to Pay"
OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "p2p_network.json"
HEAD_SHARE = 0.95  # suppliers covering this share of spend are drawn individually


def lit(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def num(v):
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return v
    return int(f) if f.is_integer() else round(f, 4)


class Ontology:
    """The governed domain, read once: concepts, relationships, representations."""

    def __init__(self, cur):
        cur.execute("SELECT SYSTEM$GET_ONTOLOGY_GRAPH(" + lit(json.dumps(
            {"domainName": DOMAIN, "includeAssociations": True, "limit": 1000})) + ")")
        g = json.loads(cur.fetchone()[0])
        terms = [t for t in g["terms"] if t.get("domain") == DOMAIN]
        self.name = {t["termId"]: t["name"] for t in terms}
        self.rels = [(self.name[r["sourceTermId"]], (r.get("label") or r["relationshipType"]).lower(),
                      self.name[r["targetTermId"]]) for r in g["relationships"]
                     if r["sourceTermId"] in self.name and r["targetTermId"] in self.name]
        self.reps = defaultdict(list)
        for a in g["associations"]:
            if a["termId"] in self.name:
                self.reps[self.name[a["termId"]]].append(a["fqn"])
        for k in self.reps:  # class view first, fact objects after
            self.reps[k].sort(key=lambda f: (".VW_ONT_" not in f, f))

    def target(self, source: str, label: str) -> str:
        hits = [t for s, rel, t in self.rels if s == source and rel == label]
        if len(hits) != 1:
            raise SystemExit(f"expected one '{source} {label} …' relationship in {DOMAIN}, found {hits}")
        return hits[0]

    def source(self, label: str, target: str) -> str:
        hits = [s for s, rel, t in self.rels if t == target and rel == label]
        if len(hits) != 1:
            raise SystemExit(f"expected one '… {label} {target}' relationship in {DOMAIN}, found {hits}")
        return hits[0]

    def class_view(self, concept: str) -> str:
        views = [f for f in self.reps[concept] if ".VW_ONT_" in f]
        if not views:
            raise SystemExit(f"{concept} has no class-view representation in {DOMAIN}")
        return views[0]

    def fact_object(self, concept: str) -> str:
        facts = [f for f in self.reps[concept] if ".VW_ONT_" not in f]
        if not facts:
            raise SystemExit(f"{concept} has no fact representation in {DOMAIN}")
        return facts[0]


def rows(cur, sql):
    cur.execute(sql)
    cols = [c[0].lower() for c in cur.description]
    return [{k: num(v) if not isinstance(v, str) else v for k, v in zip(cols, r)} for r in cur.fetchall()]


def build(cur):
    o = Ontology(cur)
    supplier = o.target("Purchase Order Line", "is placed with")
    plant = o.target("Purchase Order Line", "is ordered for")
    company = o.target(plant, "belongs to")
    category = next(s for s, rel, t in o.rels if rel == "classifies" and t == "Material Group")
    ap_item = o.source("is open for", "Supplier Invoice")
    contract_holder = o.target("Contract", "is held by")
    assert contract_holder == supplier, "Contract must be held by the same concept POs are placed with"
    src = {
        "suppliers": o.class_view(supplier), "plants": o.class_view(plant), "company_codes": o.class_view(company),
        "flows": o.fact_object(supplier), "alternates": o.fact_object("Contract"),
        "categories": o.class_view(category), "material_groups": o.class_view("Material Group"),
        "payables": o.class_view(ap_item),
    }

    sup = {r["entity_id"]: r for r in rows(cur, f"""
        SELECT ENTITY_ID, ENTITY_NAME, COUNTRY, COUNTRY_NAME, LATITUDE, LONGITUDE, RISK_LEVEL, SANCTIONS_HIT,
               FAILURE_SCORE, OTIF_RATE, SPEND_USD FROM {src['suppliers']}""")}
    plants = rows(cur, f"SELECT ENTITY_ID, ENTITY_NAME, COMPANY_CODE, CITY, COUNTRY, LATITUDE, LONGITUDE FROM {src['plants']}")
    ccs = {r["entity_id"]: r for r in rows(cur, f"SELECT ENTITY_ID, ENTITY_NAME, COUNTRY, CURRENCY FROM {src['company_codes']}")}
    lines = rows(cur, f"SELECT * FROM {src['flows']} WHERE MONTHLY_SPEND_USD > 0 OR OPEN_COMMITMENT_USD > 0 OR UNPAID_USD > 0")
    cats = {r["entity_id"]: r for r in rows(cur, f"SELECT ENTITY_ID, BUFFER_DAYS, MATERIAL_GROUPS FROM {src['categories']}")}
    mgs = {r["entity_id"]: r for r in rows(cur, f"SELECT ENTITY_ID, ENTITY_NAME, CATEGORY FROM {src['material_groups']}")}
    alts = rows(cur, f"""SELECT MATERIAL_GROUP, COMPANY_CODE, GOLDEN_SUPPLIER_ID, SUPPLIER_NAME, COUNTRY, RISK_LEVEL,
                                SANCTIONS_HIT, OTIF_RATE, CONTRACT_ID, RENEWAL_NEEDED, AVG_CONTRACT_PRICE,
                                HEADROOM_USD_MONTH, RUN_RATE_USD FROM {src['alternates']}""")
    ap = rows(cur, f"""SELECT COMPANY_CODE, COUNT(*) AS OPEN_ITEMS, SUM(AMOUNT_USD) AS OPEN_AP_USD,
                              SUM(IFF(DAYS_PAST_DUE > 0, AMOUNT_USD, 0)) AS OVERDUE_USD,
                              SUM(DISCOUNT_AVAILABLE_USD) AS DISCOUNT_AVAILABLE_USD, COUNT_IF(IS_BLOCKED) AS BLOCKED_ITEMS
                       FROM {src['payables']} GROUP BY 1""")

    # Head suppliers by run-rate spend; the rest roll up to one node per country.
    by_sup = defaultdict(float)
    for ln in lines:
        by_sup[ln["golden_supplier_id"]] += ln["monthly_spend_usd"] or 0
    total = sum(by_sup.values()) or 1
    head, cum = set(), 0.0
    for sid, v in sorted(by_sup.items(), key=lambda kv: -kv[1]):
        if cum / total >= HEAD_SHARE:
            break
        head.add(sid)
        cum += v

    def node_of(sid):
        if sid in head:
            return f"SUP-{sid}"
        return f"TAIL-{(sup.get(sid) or {}).get('country') or 'XX'}"

    nodes = {}
    for sid in head:
        s = sup[sid]
        nodes[f"SUP-{sid}"] = {"node_id": f"SUP-{sid}", "node_name": s["entity_name"], "node_type": "Supplier",
                               "city": None, "country": s["country_name"] or s["country"], "country_code": s["country"],
                               "latitude": s["latitude"], "longitude": s["longitude"], "plant": None,
                               "suppliers": [sid], "risk_level": s["risk_level"], "sanctions_hit": bool(s["sanctions_hit"]),
                               "otif_rate": s["otif_rate"], "company_code": None}
    tail = defaultdict(list)
    for sid in by_sup:
        if sid not in head:
            tail[(sup.get(sid) or {}).get("country") or "XX"].append(sid)
    for cc, members in tail.items():
        ref = [sup[m] for m in members if m in sup]
        lat = sum(r["latitude"] for r in ref) / len(ref)
        lon = sum(r["longitude"] for r in ref) / len(ref)
        name = ref[0]["country_name"] or cc
        nodes[f"TAIL-{cc}"] = {"node_id": f"TAIL-{cc}", "node_name": f"Other suppliers ({name}, {len(members)})",
                               "node_type": "Supplier", "city": None, "country": name, "country_code": cc,
                               "latitude": round(lat, 3), "longitude": round(lon, 3), "plant": None,
                               "suppliers": sorted(members), "risk_level": "MIXED",
                               "sanctions_hit": any(sup[m]["sanctions_hit"] for m in members if m in sup),
                               "otif_rate": None, "company_code": None, "is_tail": True}
    for p in plants:
        nodes[f"PLT-{p['entity_id']}"] = {"node_id": f"PLT-{p['entity_id']}", "node_name": p["entity_name"],
                                          "node_type": "Plant", "city": p["city"], "country": p["country"],
                                          "latitude": p["latitude"], "longitude": p["longitude"],
                                          "plant": p["entity_id"], "company_code": p["company_code"]}
    cc_loc = {p["company_code"]: p for p in plants}
    for cid, c in ccs.items():
        p = cc_loc.get(cid, {})
        nodes[f"CC-{cid}"] = {"node_id": f"CC-{cid}", "node_name": c["entity_name"], "node_type": "Company Code",
                              "city": p.get("city"), "country": c["country"], "plant": None, "company_code": cid,
                              "latitude": round((p.get("latitude") or 0) + 1.2, 3),
                              "longitude": round((p.get("longitude") or 0) + 1.6, 3), "currency": c["currency"]}

    # Supply flows: supplier node -> plant, with the material-group lines underneath.
    flows = {}
    for ln in lines:
        s_id, t_id = node_of(ln["golden_supplier_id"]), f"PLT-{ln['plant']}"
        fid = f"{s_id}>{t_id}"
        f = flows.setdefault(fid, {"flow_id": fid, "flow_type": "Supply", "source_id": s_id, "target_id": t_id,
                                   "monthly_value": 0.0, "open_commitment_usd": 0.0, "open_po_lines": 0,
                                   "unpaid_usd": 0.0, "unpaid_invoices": 0, "unmatched_invoices": 0,
                                   "discount_at_risk_usd": 0.0, "lines": []})
        for k_src, k_dst in (("monthly_spend_usd", "monthly_value"), ("open_commitment_usd", "open_commitment_usd"),
                             ("open_po_lines", "open_po_lines"), ("unpaid_usd", "unpaid_usd"),
                             ("unpaid_invoices", "unpaid_invoices"), ("unmatched_invoices", "unmatched_invoices"),
                             ("discount_at_risk_usd", "discount_at_risk_usd")):
            f[k_dst] += ln[k_src] or 0
        f["lines"].append({"golden_supplier_id": ln["golden_supplier_id"], "supplier_name": ln["supplier_name"],
                           "material_group": ln["material_group"], "material_group_text": ln["material_group_text"],
                           "category": ln["category"], "monthly_value": ln["monthly_spend_usd"],
                           "open_commitment_usd": ln["open_commitment_usd"], "open_po_lines": ln["open_po_lines"],
                           "unpaid_usd": ln["unpaid_usd"], "discount_at_risk_usd": ln["discount_at_risk_usd"],
                           "on_contract": bool(ln["on_contract"]), "otif_rate": ln["otif_rate"]})
    # Payables flows: plant -> company code, carrying the run rate the company code pays out.
    for p in plants:
        pid, cid = f"PLT-{p['entity_id']}", f"CC-{p['company_code']}"
        v = sum(f["monthly_value"] for f in flows.values() if f["target_id"] == pid)
        flows[f"{pid}>{cid}"] = {"flow_id": f"{pid}>{cid}", "flow_type": "Payables", "source_id": pid,
                                 "target_id": cid, "monthly_value": v, "lines": []}
    for f in flows.values():
        s, t = nodes[f["source_id"]], nodes[f["target_id"]]
        f.update({"source_name": s["node_name"], "source_type": s["node_type"], "source_country": s["country"],
                  "source_lat": s["latitude"], "source_lon": s["longitude"],
                  "target_name": t["node_name"], "target_type": t["node_type"], "target_country": t["country"],
                  "target_lat": t["latitude"], "target_lon": t["longitude"]})
        for k in ("monthly_value", "open_commitment_usd", "unpaid_usd", "discount_at_risk_usd"):
            if k in f:
                f[k] = round(f[k], 2)
        f["lines"].sort(key=lambda x: (-(x["monthly_value"] or 0), x["golden_supplier_id"], x["material_group"]))

    groups_alts = defaultdict(set)
    for a in alts:
        groups_alts[a["material_group"]].add(a["golden_supplier_id"])
    flow_list = sorted(flows.values(), key=lambda f: (f["flow_type"] != "Supply", -f["monthly_value"], f["flow_id"]))
    supply = [f for f in flow_list if f["flow_type"] == "Supply"]
    return {
        "nodes": sorted(nodes.values(), key=lambda n: (n["node_type"], n["node_id"])),
        "flows": flow_list,
        "alternates": sorted(alts, key=lambda a: (a["material_group"], -(a["headroom_usd_month"] or 0), a["golden_supplier_id"], a["company_code"])),
        "categories": [{"category": k, "buffer_days": v["buffer_days"], "material_groups": v["material_groups"]}
                       for k, v in sorted(cats.items())],
        "material_groups": [{"material_group": k, "material_group_text": v["entity_name"], "category": v["category"],
                             "contracted_suppliers": len(groups_alts.get(k, ()))} for k, v in sorted(mgs.items())],
        "payables": sorted(ap, key=lambda r: r["company_code"]),
        "totals": {
            "nodes": len(nodes), "flows": len(flow_list),
            "suppliers": len(by_sup), "supplier_nodes": sum(1 for n in nodes.values() if n["node_type"] == "Supplier"),
            "head_suppliers": len(head), "plants": len(plants), "company_codes": len(ccs),
            "monthly_spend": round(sum(f["monthly_value"] for f in supply), 2),
            "open_commitment_usd": round(sum(f["open_commitment_usd"] for f in supply), 2),
            "unpaid_usd": round(sum(f["unpaid_usd"] for f in supply), 2),
            "discount_at_risk_usd": round(sum(f["discount_at_risk_usd"] for f in supply), 2),
            "single_source_groups": sorted(g for g in mgs if len(groups_alts.get(g, ())) <= 1),
        },
        "source": f"Snowflake Business Ontology domain '{DOMAIN}' (MFG_PROCURE_TO_PAY)",
        "lineage": src,
        "notes": {
            "monthly_value": "Trailing-12-month average PO spend per month, USD.",
            "tail": f"Suppliers outside the top {int(HEAD_SHARE * 100)}% of spend are rolled up per country.",
            "buffer_days": "Representative stock / continuity buffers per spend category (UC10 has no stock data).",
            "headroom": "Alternate headroom = 1.3 x the supplier's peak month in 24 months, less its run rate.",
        },
    }


def main():
    cur = connect().cursor()
    net = build(cur)
    text = json.dumps(net, indent=1, default=str) + "\n"
    if "--check" in sys.argv:
        same = OUT.exists() and OUT.read_text() == text
        print("p2p_network.json", "matches" if same else "DIFFERS from", "a fresh walk of the ontology")
        return 0 if same else 1
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(text)
    t = net["totals"]
    print(f"{OUT}: {t['nodes']} nodes ({t['supplier_nodes']} supplier nodes for {t['suppliers']} suppliers), "
          f"{t['flows']} flows, ${t['monthly_spend'] / 1e6:.2f}M/month, open ${t['open_commitment_usd'] / 1e6:.1f}M")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
