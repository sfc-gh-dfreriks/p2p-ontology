#!/usr/bin/env python3
"""Capture Snowsight screenshots of the governed Procure to Pay domain for the Snowflake Ontology Details page.

Uses the Snowsight session saved by the video tooling's one-time SSO sign-in:
    python3 "~/Documents/SAP/SAP Skills/sap-bdc-finance-360/tools/video/snowsight_login.py"
(the session file lives in ~/.snowflake/video/, owner-only, never committed).

Writes client/public/snowsight/1x_*.png and shots.json (the page reads the manifest; with no manifest it
shows its placeholder). Read-only: it only opens Business Ontology pages.

    python3 tools/shoot_snowsight.py [--headed]
"""
import os
import datetime as dt
import json
import pathlib
import sys
import urllib.parse

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "client" / "public" / "snowsight"
STATE = pathlib.Path.home() / ".snowflake" / "video" / "snowsight_state.json"
def _snowsight_url():
    """SNOWSIGHT_URL from the environment, else from server/.env (gitignored)."""
    v = os.environ.get("SNOWSIGHT_URL", "")
    env = pathlib.Path(__file__).resolve().parents[1] / "server" / ".env"
    if not v and env.exists():
        for line in env.read_text().splitlines():
            if line.startswith("SNOWSIGHT_URL="):
                v = line.split("=", 1)[1].strip()
    if not v:
        raise SystemExit("set SNOWSIGHT_URL=https://app.snowflake.com/<org>/<account> (environment or server/.env)")
    return v.rstrip("/") + "/"


ACCOUNT_URL = _snowsight_url()  # e.g. https://app.snowflake.com/<org>/<account>/
DOMAIN = "Procure to Pay"


def entity(name: str) -> str:
    q = urllib.parse.quote
    return f"{ACCOUNT_URL}#/data/business-ontology/domain/{q(DOMAIN)}/entity/{q(name)}"


SHOTS = [
    {"file": "10_bo_list.png", "url": f"{ACCOUNT_URL}#/data/business-ontology/domain/{urllib.parse.quote(DOMAIN)}",
     "tab": None, "title": "Every concept, in one governed list", "where": "Business Ontology → Procure to Pay",
     "points": ["Each concept with its approved definition, kind and state",
                "The four Action nodes the S/4HANA writeback is governed by"],
     "why": "One approved vocabulary for procure to pay, owned in Snowflake rather than in each app."},
    {"file": "11_bo_graph.png", "url": f"{ACCOUNT_URL}#/data/business-ontology/domain/{urllib.parse.quote(DOMAIN)}",
     "tab": "Graph", "title": "The Procure to Pay domain graph", "where": "Business Ontology → Graph",
     "points": ["Requisition -is converted to-> Purchase Order Line -is placed with-> Supplier",
                "Supplier Invoice -bills-> Purchase Order Line; Payment -settles-> Supplier Invoice"],
     "why": "The app finds every input by walking these governed relationships, not by naming tables."},
    {"file": "12_bo_supplier.png", "url": entity("Supplier"), "tab": None,
     "title": "Supplier: where a scenario starts", "where": "Supplier node",
     "points": ["Definition and synonyms (Vendor, Golden Supplier)",
                "Representations: VW_ONT_SUPPLIER (class view) and V_SUPPLY_FLOW (supply flows)"],
     "why": "Scenario Studio reads suppliers and their flows from the objects a steward linked here."},
    {"file": "13_bo_po_line.png", "url": entity("Purchase Order Line"), "tab": None,
     "title": "Purchase Order Line: the spine of the thread", "where": "Purchase Order Line node",
     "points": ["Placed with Supplier, ordered for Plant, released against Contract",
                "Billed by Supplier Invoice; received by Goods Receipt; acted on by the writeback Actions"],
     "why": "The digital thread and the recovery writeback both hang off this one governed concept."},
    {"file": "14_bo_history.png", "url": entity("Purchase Order Line"), "tab": "History",
     "title": "The audit trail", "where": "Purchase Order Line → History",
     "points": ["Who created the node, approved it, and added each relationship and representation, and when"],
     "why": "Every change to a definition is attributable, which an app-owned model never was."},
]


def main():
    if not STATE.exists():
        sys.exit(f"No Snowsight session at {STATE}. Sign in once with the video tooling's snowsight_login.py.")
    from playwright.sync_api import sync_playwright
    OUT.mkdir(parents=True, exist_ok=True)
    done = []
    with sync_playwright() as p:
        b = p.chromium.launch(headless="--headed" not in sys.argv)
        ctx = b.new_context(storage_state=str(STATE), viewport={"width": 1600, "height": 1000}, device_scale_factor=2)
        pg = ctx.new_page()
        for s in SHOTS:
            pg.goto(s["url"])
            pg.wait_for_timeout(9000)
            if "oauth/authorize" in pg.url or "/console/login" in pg.url:
                sys.exit("The saved Snowsight session has expired. Run snowsight_login.py again, then re-run this.")
            if s["tab"]:
                tab = pg.get_by_role("tab", name=s["tab"])
                if tab.count() == 0:
                    tab = pg.get_by_text(s["tab"], exact=True)
                if tab.count():
                    tab.first.click()
                    pg.wait_for_timeout(5000)
                else:
                    print(f"  tab '{s['tab']}' not found for {s['file']}; captured the page as is")
            pg.screenshot(path=str(OUT / s["file"]))
            done.append({k: s[k] for k in ("file", "title", "where", "points", "why")})
            print("captured", s["file"])
        b.close()
    (OUT / "shots.json").write_text(json.dumps(
        {"captured": dt.date.today().strftime("%d %b %Y"), "shots": done}, indent=1) + "\n")
    print(f"wrote {OUT / 'shots.json'} ({len(done)} screenshots)")


if __name__ == "__main__":
    main()
