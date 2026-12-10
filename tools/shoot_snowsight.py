#!/usr/bin/env python3
"""Capture Snowsight screenshots of the governed Procure to Pay domain for the Snowflake Ontology Details page.

Playwright only: each shot is the browser page itself, so no other window, notification or desktop can appear in
it, and the address bar (which carries the account URL) is never captured. Uses the Snowsight session saved by
tools/snowsight_login.py (~/.snowflake/video/snowsight_state.json, owner-only, never committed). Read-only: it only
opens Business Ontology pages.

    python3 tools/snowsight_login.py          # once, when the saved session has expired
    python3 tools/shoot_snowsight.py [--headed] [--only 11_bo_graph.png]

The List and Graph views are filtered to the Procure to Pay domain; the graph waits until its node labels render.
Floating assistant buttons and toasts are hidden. Writes client/public/snowsight/1x_*.png and shots.json.
"""
import datetime as dt
import json
import os
import pathlib
import sys
import urllib.parse

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "client" / "public" / "snowsight"
STATE = pathlib.Path.home() / ".snowflake" / "video" / "snowsight_state.json"
DOMAIN = "Procure to Pay"
WRITE_MANIFEST = True


def _snowsight_url():
    """SNOWSIGHT_URL from the environment, else from server/.env (gitignored)."""
    v = os.environ.get("SNOWSIGHT_URL", "")
    env = ROOT / "server" / ".env"
    if not v and env.exists():
        for line in env.read_text().splitlines():
            if line.startswith("SNOWSIGHT_URL="):
                v = line.split("=", 1)[1].strip()
    if not v:
        raise SystemExit("set SNOWSIGHT_URL=https://app.snowflake.com/<org>/<account> (environment or server/.env)")
    return v.rstrip("/") + "/"


ACCOUNT_URL = _snowsight_url()
q = urllib.parse.quote
HOME = f"{ACCOUNT_URL}#/data/business-ontology"
DOMAIN_URL = f"{HOME}/domain/{q(DOMAIN)}"


def entity(name: str) -> str:
    return f"{DOMAIN_URL}/entity/{q(name)}"


SHOTS = [
    {"file": "10_bo_list.png", "url": HOME, "filter": True, "tab": "List",
     "title": "Every concept, in one governed list", "where": "Business Ontology → Procure to Pay",
     "points": ["Each concept with its approved definition, kind and state",
                "The four Action nodes the S/4HANA writeback is governed by"],
     "why": "One approved vocabulary for procure to pay, owned in Snowflake rather than in each app."},
    {"file": "11_bo_graph.png", "url": HOME, "filter": True, "tab": "Graph",
     "title": "The Procure to Pay domain graph", "where": "Business Ontology → Graph",
     "points": ["Requisition -is converted to-> Purchase Order Line -is placed with-> Supplier",
                "Supplier Invoice -bills-> Purchase Order Line; Payment -settles-> Supplier Invoice"],
     "why": "The app finds every input by walking these governed relationships, not by naming tables."},
    {"file": "12_bo_supplier.png", "url": entity("Supplier"),
     "title": "Supplier: where a scenario starts", "where": "Supplier node",
     "points": ["Definition and synonyms (Vendor, Golden Supplier)",
                "Representations: VW_ONT_SUPPLIER (class view) and V_SUPPLY_FLOW (supply flows)"],
     "why": "Scenario Studio reads suppliers and their flows from the objects a steward linked here."},
    {"file": "13_bo_po_line.png", "url": entity("Purchase Order Line"),
     "title": "Purchase Order Line: the spine of the thread", "where": "Purchase Order Line node",
     "points": ["Placed with Supplier, ordered for Plant, released against Contract",
                "Billed by Supplier Invoice; received by Goods Receipt; acted on by the writeback Actions"],
     "why": "The digital thread and the recovery writeback both hang off this one governed concept."},
    {"file": "14_bo_history.png", "url": entity("Purchase Order Line"), "tab": "History",
     "title": "The audit trail", "where": "Purchase Order Line → History",
     "points": ["Who created the node, approved it, and added each relationship and representation, and when"],
     "why": "Every change to a definition is attributable, which an app-owned model never was."},
]

# Snowsight overlays that are not part of the page being shown
HIDE_CSS = """
[class*="copilot" i], [class*="assistant" i][class*="fab" i], [data-testid*="copilot" i],
[aria-label*="Snowflake Copilot" i], [aria-label*="Cortex Code" i][role="button"],
[class*="toast" i], [role="status"][class*="notification" i] { display: none !important; }
"""


def hide_overlays(pg):
    pg.add_style_tag(content=HIDE_CSS)
    # any fixed, round button pinned to the bottom-right corner is an assistant launcher, not page content
    pg.evaluate("""() => {
      for (const el of document.querySelectorAll('button, [role="button"], div')) {
        const s = getComputedStyle(el), r = el.getBoundingClientRect();
        if (s.position === 'fixed' && r.width > 20 && r.width < 90 && r.height < 90 &&
            r.right > innerWidth - 140 && r.bottom > innerHeight - 140) el.style.display = 'none';
      }
    }""")


def filter_domain(pg):
    """Set the Domain filter to DOMAIN on the List and Graph views (the route alone leaves it on All)."""
    btn = pg.locator("button", has_text="Domain").first
    if not btn.count():
        print("  domain filter not found; leaving it as is")
        return
    btn.click()
    pg.wait_for_timeout(800)
    opt = pg.get_by_role("option", name=DOMAIN, exact=True)
    if not opt.count():
        opt = pg.get_by_role("menuitemcheckbox", name=DOMAIN, exact=True)
    if not opt.count():
        opt = pg.get_by_text(DOMAIN, exact=True).last
    if opt.count():
        opt.first.click()
        pg.wait_for_timeout(1500)
    pg.keyboard.press("Escape")
    pg.wait_for_timeout(800)


def wait_for_graph_labels(pg, timeout_ms=30000):
    """The graph draws empty node boxes first and their labels a moment later; a shot before that is blank."""
    try:
        pg.wait_for_function("""() => {
          const t = [...document.querySelectorAll('svg text, canvas + div span, [class*="node" i] span')]
            .map(e => (e.textContent || '').trim()).filter(Boolean);
          return t.length >= 8;
        }""", timeout=timeout_ms)
    except Exception:
        print("  graph labels did not appear in time; check this shot")
    pg.wait_for_timeout(2500)


def click_tab(pg, name):
    tab = pg.get_by_role("tab", name=name)
    if not tab.count():
        tab = pg.get_by_role("button", name=name, exact=True)
    if not tab.count():
        tab = pg.get_by_text(name, exact=True)
    if not tab.count():
        print(f"  tab '{name}' not found")
        return
    tab.first.click()
    pg.wait_for_timeout(5000)


def main():
    if not STATE.exists():
        sys.exit(f"No Snowsight session at {STATE}. Run tools/snowsight_login.py first.")
    only = sys.argv[sys.argv.index("--only") + 1] if "--only" in sys.argv else None
    from playwright.sync_api import sync_playwright
    OUT.mkdir(parents=True, exist_ok=True)
    done = []
    with sync_playwright() as p:
        b = p.chromium.launch(headless="--headed" not in sys.argv)
        ctx = b.new_context(storage_state=str(STATE), viewport={"width": 1600, "height": 1000}, device_scale_factor=2)
        pg = ctx.new_page()
        for s in SHOTS:
            if only and s["file"] != only:
                done.append({k: s[k] for k in ("file", "title", "where", "points", "why")})
                continue
            pg.goto(s["url"])
            pg.wait_for_timeout(9000)
            if "oauth/authorize" in pg.url or "/console/login" in pg.url or "login" in pg.url.split("#")[0]:
                sys.exit("The saved Snowsight session has expired. Run tools/snowsight_login.py, then re-run this.")
            if s.get("filter"):
                filter_domain(pg)
            if s.get("tab"):
                click_tab(pg, s["tab"])
            if s.get("tab") == "Graph":
                wait_for_graph_labels(pg)
            hide_overlays(pg)
            pg.wait_for_timeout(1000)
            pg.screenshot(path=str(OUT / s["file"]))
            done.append({k: s[k] for k in ("file", "title", "where", "points", "why")})
            print("captured", s["file"])
        b.close()
    if WRITE_MANIFEST:
        (OUT / "shots.json").write_text(json.dumps(
            {"captured": dt.date.today().isoformat(), "shots": done}, indent=2) + "\n")
        print(f"wrote {OUT / 'shots.json'} ({len(done)} screenshots)")


if __name__ == "__main__":
    main()
