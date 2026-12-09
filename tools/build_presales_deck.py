#!/usr/bin/env python3
"""Build the presales overview deck for the Procure to Pay Ontology app.

Twelve slides for a Snowflake SE to drop into their own deck: the problem, what the
app does, the Crescent Pacific cascade and recovery, the governed S/4HANA execution,
the scenario library, how it is built on the ontology, what is real, and the ask.

Screenshots are captured from the running app with Playwright (http://localhost:5191,
dev server up, 1600x1000) so the slides show the current product; they are cached in
tools/.presales_shots and reused when the app is not running. The Execute in S/4HANA
shot raises a change request and opens the approval dialog but never approves or posts;
the simulated S/4HANA is reset afterwards (POST /api/writeback/reset).

Figures come from tools/facts.py.

    python3 tools/build_presales_deck.py
"""

import json
import re
import urllib.request
from pathlib import Path

from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt

import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
import facts  # noqa: E402
from facts import money, pct  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
KIT = Path.home() / "Documents" / "SAP" / "Presales_Kits" / "P2P_Ontology_Presales_Kit"
SHOTS = REPO / "tools" / ".presales_shots"   # cache, deliberately outside the kit

NAVY = RGBColor(0x1B, 0x3A, 0x57)
BLUE = RGBColor(0x29, 0xB5, 0xE8)
GREY = RGBColor(0x5A, 0x6A, 0x7A)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
RED = RGBColor(0xC0, 0x28, 0x28)
GREEN = RGBColor(0x1B, 0x7F, 0x4B)
AMBER = RGBColor(0xB4, 0x6A, 0x00)
LIGHT = RGBColor(0xEE, 0xF4, 0xF8)

W, H = Inches(13.333), Inches(7.5)

APP = facts.APP
API = facts.API
PRESET = facts.HEADLINE
SHOT_NAMES = ["overview", "scenario", "ripple", "mitigation", "plan", "execute", "approve",
              "thread", "ontology", "sense"]


def _reset_writeback():
    req = urllib.request.Request(API + "/api/writeback/reset", data=b"{}", method="POST",
                                 headers={"content-type": "application/json"})
    try:
        urllib.request.urlopen(req, timeout=120).read()
    except Exception as e:  # the deck still builds; say so
        print(f"  warning: writeback reset failed: {e}")


def capture_shots(force_cache=False):
    """Fresh screenshots from the running app, falling back to the cache."""
    SHOTS.mkdir(parents=True, exist_ok=True)
    out = {n: SHOTS / f"{n}.png" for n in SHOT_NAMES}
    if force_cache:
        missing = [n for n, pth in out.items() if not pth.exists()]
        if missing:
            raise SystemExit(f"--use-cache set but no cached shots for {missing}")
        print(f"  --use-cache: using cached shots in {SHOTS}")
        return out
    try:
        urllib.request.urlopen(APP, timeout=3)
    except Exception:
        missing = [n for n, pth in out.items() if not pth.exists()]
        if missing:
            raise SystemExit(f"app not running at {APP} and no cached shots for {missing}")
        print(f"  app not running; using cached shots in {SHOTS}")
        return out
    from playwright.sync_api import sync_playwright
    W_ = facts.writeback()
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        pg = b.new_page(viewport={"width": 1600, "height": 1000})

        def go(route, wait=5000):
            pg.goto(APP + route)
            pg.wait_for_timeout(wait)

        go("#overview")
        pg.screenshot(path=str(out["overview"]))
        pg.evaluate(f"sessionStorage.setItem('sc.preset', '{PRESET}')")
        go("#scenario", 6000)
        pg.screenshot(path=str(out["scenario"]))
        go("#ripple")
        pg.get_by_role("button", name="all", exact=True).first.click()
        pg.wait_for_timeout(4000)
        pg.screenshot(path=str(out["ripple"]))
        go("#mitigation")
        pg.get_by_role("button", name=re.compile(r"^result$", re.I)).first.click()
        pg.wait_for_timeout(5000)
        pg.screenshot(path=str(out["mitigation"]))
        pg.get_by_text("REROUTES (", exact=False).first.evaluate("e => e.scrollIntoView({block: 'start'})")
        pg.wait_for_timeout(1500)
        pg.screenshot(path=str(out["plan"]))
        go("#model", 6000)
        pg.screenshot(path=str(out["ontology"]))
        go("#thread", 6000)
        pg.screenshot(path=str(out["thread"]))
        go("#sense", 12000)
        pg.screenshot(path=str(out["sense"]))

        # Execute in S/4HANA: raise, open the approval, fill it — never approve or post.
        _reset_writeback()
        go("#overview", 1500)
        pg.evaluate(f"sessionStorage.setItem('sc.preset', '{PRESET}')")
        go("#scenario")        # the plan lives in the tab; Execute needs a fresh one
        go("#execute")
        pg.get_by_role("button", name="Raise change request", exact=True).click()
        pg.get_by_text("SUBMITTED", exact=True).first.wait_for(timeout=180000)
        pg.wait_for_timeout(1500)
        pg.screenshot(path=str(out["execute"]))
        pg.get_by_role("button", name="Review and approve").first.click()
        pg.wait_for_timeout(800)
        pg.get_by_placeholder("e.g. Marcus Webb (Procurement Director)").fill(W_["approver"])
        for box in pg.get_by_role("dialog").get_by_role("checkbox").all():
            box.check()
        pg.locator("input.font-mono").first.fill(W_["phrase"])
        pg.wait_for_timeout(800)
        pg.screenshot(path=str(out["approve"]))
        pg.get_by_role("button", name="Cancel", exact=True).click()
        b.close()
    _reset_writeback()
    for n, pth in out.items():
        im = Image.open(pth).convert("L")
        lo, hi = im.getextrema()
        if hi - lo < 40:
            raise SystemExit(f"screenshot {n} looks blank ({lo}-{hi})")
    return out


# ------------------------------------------------------------------ primitives


def blank(prs):
    return prs.slides.add_slide(prs.slide_layouts[6])


def rect(slide, x, y, w, h, fill):
    from pptx.enum.shapes import MSO_SHAPE

    s = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, x, y, w, h)
    s.fill.solid()
    s.fill.fore_color.rgb = fill
    s.line.fill.background()
    s.shadow.inherit = False
    return s


def text(slide, x, y, w, h, runs, align=PP_ALIGN.LEFT, spacing=1.0):
    """runs: list of (text, size, bold, color) or (text, size, bold, color, space_after)"""
    tb = slide.shapes.add_textbox(x, y, w, h)
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    for i, item in enumerate(runs):
        body, size, bold, color = item[:4]
        after = item[4] if len(item) > 4 else 6
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        p.line_spacing = spacing
        p.space_after = Pt(after)
        r = p.add_run()
        r.text = body
        r.font.size = Pt(size)
        r.font.bold = bold
        r.font.color.rgb = color
        r.font.name = "Arial"
    return tb


def slide_header(slide, kicker, title):
    rect(slide, 0, 0, W, Inches(0.09), BLUE)
    text(
        slide,
        Inches(0.6),
        Inches(0.42),
        Inches(12.1),
        Inches(1.1),
        [
            (kicker.upper(), 10, True, BLUE, 3),
            (title, 27, True, NAVY, 0),
        ],
    )


def footer(slide, note):
    text(
        slide,
        Inches(0.6),
        Inches(7.03),
        Inches(12.1),
        Inches(0.3),
        [(note, 8, False, GREY, 0)],
    )


def kpi_row(slide, items, y=Inches(5.75), h=Inches(1.1)):
    n = len(items)
    gap = Inches(0.2)
    total = W - Inches(1.2)
    cw = int((total - gap * (n - 1)) / n)
    for i, (label, value, color) in enumerate(items):
        x = Inches(0.6) + i * (cw + gap)
        rect(slide, x, y, cw, h, LIGHT)
        text(
            slide,
            x + Inches(0.18),
            y + Inches(0.15),
            cw - Inches(0.36),
            h - Inches(0.3),
            [
                (label.upper(), 8, True, GREY, 3),
                (value, 19, True, color, 0),
            ],
        )


def kpi_column(slide, items, x=Inches(8.55), y=Inches(1.8), w=Inches(4.18), h=Inches(1.15)):
    """Stacked KPI cards down the right-hand side, beside a screenshot."""
    gap = Inches(0.17)
    for i, (label, value, color) in enumerate(items):
        cy = y + i * (h + gap)
        rect(slide, x, cy, w, h, LIGHT)
        rect(slide, x, cy, Inches(0.05), h, color)
        text(
            slide,
            x + Inches(0.24),
            cy + Inches(0.2),
            w - Inches(0.44),
            h - Inches(0.4),
            [
                (label.upper(), 8.5, True, GREY, 4),
                (value, 20, True, color, 0),
            ],
        )


def picture_fit(slide, path, x, y, w, h):
    """Insert the picture scaled to fit the box, centred."""
    im = Image.open(path)
    ar = im.width / im.height
    box_ar = w / h
    if ar > box_ar:
        pw, ph = w, int(w / ar)
    else:
        ph, pw = h, int(h * ar)
    slide.shapes.add_picture(
        str(path), int(x + (w - pw) / 2), int(y + (h - ph) / 2), pw, ph
    )


def bullets(slide, x, y, w, items, size=13, gap=11):
    runs = []
    for b in items:
        runs.append(("—  " + b, size, False, NAVY, gap))
    text(slide, x, y, w, Inches(3.5), runs, spacing=1.12)


# ---------------------------------------------------------------------- slides


def screen_slide(prs, kicker, title, shot, kpis, note):
    s = blank(prs)
    slide_header(s, kicker, title)
    picture_fit(s, shot, Inches(0.6), Inches(1.72), Inches(7.6), Inches(5.2))
    kpi_column(s, kpis)
    footer(s, note)
    return s


def s01_title(prs, X):
    s = blank(prs)
    rect(s, 0, 0, W, H, NAVY)
    rect(s, Inches(0.6), Inches(2.5), Inches(0.06), Inches(1.9), BLUE)
    text(s, Inches(0.95), Inches(2.45), Inches(11), Inches(2.2), [
        ("SAP + SNOWFLAKE  ·  PRESALES KIT", 11, True, BLUE, 12),
        ("Procure to Pay Ontology", 44, True, WHITE, 8),
        ("Supplier risk, recovery and governed S/4HANA execution on Snowflake Business Ontology",
         17, False, LIGHT, 0),
    ])
    text(s, Inches(0.95), Inches(5.5), Inches(11.5), Inches(1.2), [
        (f"{X['company']} · {X['suppliers']} golden suppliers · {X['plants']} plants · "
         f"{X['company_codes']} company codes · {money(X['monthly_spend'])} monthly spend", 12, True, BLUE, 6),
        (f"Runs locally: {X['app']} · all data synthetic", 11, False, LIGHT, 0),
    ])


def s02_problem(prs, X, Hd):
    s = blank(prs)
    slide_header(s, "The problem", "A risk score rates a supplier. It does not tell you what to do.")
    bullets(s, Inches(0.6), Inches(1.95), Inches(6.0), [
        "Supplier risk, contracts, purchase orders, invoices and payments live in different systems — "
        "here, SAP ECC and S/4HANA across four company codes.",
        "When a supplier fails, the questions cross all of them: which plants, which company codes, "
        "what is stuck in POs and AP, and who else already holds a contract.",
        "Then the answer has to become new POs, deletion flags and payment blocks in S/4HANA — "
        "under control, with an audit trail.",
        "The data is already there. What is missing is the relationships, governed in one place.",
    ])
    rect(s, Inches(7.0), Inches(1.95), Inches(5.73), Inches(3.9), LIGHT)
    text(s, Inches(7.35), Inches(2.25), Inches(5.03), Inches(3.4), [
        ("WHAT THE RISK SCORE MISSES", 9, True, BLUE, 14),
        (f"{Hd['supplier']} fails for {Hd['days']} days.", 15, True, NAVY, 10),
        (f"Supply at risk across all {Hd['plantsImpaired']} plants", 13, False, NAVY, 6),
        (money(Hd["valueAtRisk"]), 22, True, RED, 14),
        ("Financial exposure in all four company codes", 13, False, NAVY, 6),
        (money(Hd["financialExposure"]), 22, True, RED, 12),
        ("Both answers come from walking the ontology, in under a second.", 11, True, GREY, 0),
    ])
    footer(s, f"{Hd['spend_blurb']}. Figures from the baked scenario.")


def s03_answer(prs, shots, X, Hd):
    s = blank(prs)
    slide_header(s, "What it does", "Costs any supplier event in seconds, and shows its work")
    picture_fit(s, shots["scenario"], Inches(0.6), Inches(1.72), Inches(7.6), Inches(5.2))
    text(s, Inches(8.55), Inches(1.85), Inches(4.18), Inches(5.0), [
        ("FIVE EVENT TYPES", 9, True, BLUE, 10),
        ("Supplier failure, sanctions hit, country event, price shock, invoice capture outage.", 12, False, NAVY, 16),
        ("BUFFERS DEFER IMPACT", 9, True, BLUE, 10),
        (f"Components hold {X['buffers']['Components']} days of cover, so a {Hd['days']}-day failure "
         f"bites for {Hd['days'] - X['buffers']['Components']} days. Timing is modelled.", 12, False, NAVY, 16),
        ("SUPPLY AND FINANCE TOGETHER", 9, True, BLUE, 10),
        ("Value at risk, open commitments, unpaid invoices and discounts at risk in one result.", 12, False, NAVY, 0),
    ])
    footer(s, "Scenario Studio with the Crescent Pacific preset. Screenshot from the running app.")


def s04_ripple(prs, shots, Hd):
    ln = Hd["lanes"]
    screen_slide(prs, "The cascade", "One supplier, six plants, four company codes", shots["ripple"], [
        (f"Largest lane — {ln[0]['plant']}", money(ln[0]["value"]), RED),
        ("Supply value at risk", money(Hd["valueAtRisk"]), RED),
        ("Financial exposure (hop 2)", money(Hd["financialExposure"]), RED),
        ("Of monthly network spend", f"{Hd['pctOfNetwork']}%", NAVY),
    ], "Ripple Map: geography and topology side by side; the camera follows each beat.")


def s05_mitigation(prs, shots, Hd):
    screen_slide(prs, "The response", "Reroutes inside contracts we already hold", shots["mitigation"], [
        ("Reroutes to contracted alternate", f"{Hd['reroutes']} · {len(Hd['contracts'])} contracts", GREEN),
        ("Protected", f"{money(Hd['protected'])} · {Hd['protectedPct']}%", GREEN),
        ("Payment block (open AP held)", money(Hd["payment_block"]["openApUsd"]), NAVY),
        ("Monthly spend moved", money(Hd["monthly_moved"]), NAVY),
    ], "Mitigation & Recovery at RESULT: red = old lane replaced, dashed green = new lane.")


def s06_plan(prs, shots, Hd, MG):
    motor = next(g for g in MG if g["group"] == Hd["material_group_id"])
    s = blank(prs)
    slide_header(s, "The finding", "Covered in full — and the concentration it reveals")
    picture_fit(s, shots["plan"], Inches(0.6), Inches(1.72), Inches(7.6), Inches(5.2))
    text(s, Inches(8.55), Inches(1.85), Inches(4.18), Inches(5.0), [
        ("EVERY LINE, ONE ALTERNATE", 9, True, BLUE, 10),
        (f"All {Hd['reroutes']} {Hd['material_group'].lower()} lines go to {Hd['alternate']}, inside "
         f"its contract headroom.", 12, False, NAVY, 16),
        ("ONLY TWO CONTRACTED SUPPLIERS", 9, True, BLUE, 10),
        (f"{motor['text']} is the largest material group at {money(motor['monthly'])} a month, and "
         f"only {motor['contracted']} suppliers hold a contract for it.", 12, False, NAVY, 16),
        ("THE ASK FOR SOURCING", 9, True, BLUE, 10),
        ("If the alternate fails, the recovery runs straight back. A second contract is the "
         "cheapest risk reduction on the page.", 12, False, NAVY, 0),
    ])
    footer(s, "Caveats shown on the page: greedy allocation; headroom = 1.3 × peak month less run rate; "
              "qualification and lead time not modelled.")


def s07_execute(prs, shots, W_):
    s = blank(prs)
    slide_header(s, "Execute", "From recovery plan to S/4HANA, with a person in the loop")
    picture_fit(s, shots["approve"], Inches(0.6), Inches(1.72), Inches(7.2), Inches(5.2))
    text(s, Inches(7.95), Inches(1.85), Inches(4.78), Inches(4.9), [
        ("BUSINESS ONTOLOGY ACTIONS", 9, True, BLUE, 10),
        ("Each change is a governed Action — " + ", ".join(a["name"] for a in W_["actions"]) +
         " — with its criteria, effects and the one procedure that may run it.", 11.5, False, NAVY, 12),
        ("THE CRESCENT PACIFIC CHANGE REQUEST", 9, True, BLUE, 10),
        (f"{W_['purchase_orders']} purchase orders, {W_['po_items_flagged']} PO items flagged for deletion, "
         f"{W_['payment_blocks']} payment blocks; posted as {W_['odata_calls']} OData calls and "
         f"{W_['change_documents']} change documents.", 11.5, False, NAVY, 12),
        ("GOVERNANCE", 9, True, BLUE, 10),
        (f"Raised by {W_['requester']}, approved by {W_['approver']}: approver role, three "
         f"acknowledgements, {W_['phrase']}; reversible.", 11.5, False, NAVY, 12),
        ("SIMULATED S/4HANA", 9, True, BLUE, 10),
        ("Modelled in Snowflake; the OData calls are real-shaped, not sent.", 11.5, False, NAVY, 0),
    ])
    footer(s, f"Execute in S/4HANA approval dialog (#execute). SQL: {W_['sql']}; checks: {W_['test']}.")


def s08_library(prs, sc):
    s = blank(prs)
    slide_header(s, "The library", f"{len(sc)} scenarios, deliberately different answers")
    rows = [("Scenario", "Days", "At risk", "Of network", "Hops", "Protected")] + [
        (x["label"].replace(" — ", ": ") + ("  · live" if x["live"] else ""), f"{x['days']}d",
         money(x["valueAtRisk"]), f"{x['pctOfNetwork']}%", str(x["maxHop"]), f"{x['protectedPct']}%")
        for x in sc]
    widths = [Inches(5.2), Inches(0.9), Inches(1.5), Inches(1.6), Inches(0.9), Inches(2.03)]
    y, rh = Inches(1.85), Inches(0.42)
    for ri, row in enumerate(rows):
        x = Inches(0.6)
        head = ri == 0
        for ci, cell in enumerate(row):
            rect(s, x, y, widths[ci], rh, NAVY if head else (LIGHT if ri % 2 else WHITE))
            color = WHITE if head else NAVY
            if not head and ci == 5:
                color = RED if float(cell[:-1]) < 50 else GREEN
            text(s, x + Inches(0.14), y + Inches(0.10), widths[ci] - Inches(0.28), Inches(0.28),
                 [(cell, 11, head or ci == 5, color, 0)])
            x += widths[ci]
        y += rh
    de = next(x for x in sc if x["id"] == "port-strike-de")
    cap = next(x for x in sc if x["id"] == "capture-outage")
    text(s, Inches(0.6), Inches(5.85), Inches(12.13), Inches(1.1), [
        (f"Germany is only {de['protectedPct']}% recoverable: {de['uncovered']} lines have no contracted "
         f"alternate with headroom. The invoice capture outage has nothing to reroute — "
         f"{money(cap['invoiceBacklog'])} of invoices back up and the response is operational.", 12, False, NAVY, 6),
        ("Price shocks are measured as cost increase and protected by moving onto contracted prices.", 12, True, NAVY, 0),
    ], spacing=1.1)


def s09_architecture(prs, X, shots):
    s = blank(prs)
    slide_header(s, "How it works", "Built on Snowflake Business Ontology")
    picture_fit(s, shots["ontology"], Inches(0.6), Inches(1.72), Inches(7.0), Inches(4.0))
    y = Inches(5.85)
    for name, concept, walk, _ in X["inputs"][:4]:
        text(s, Inches(0.6), y, Inches(7.0), Inches(0.26),
             [(f"{name.split(' (')[0]}: {walk}", 10, False, NAVY, 0)])
        y += Inches(0.28)
    rt = X["rel_types"]
    text(s, Inches(7.95), Inches(1.85), Inches(4.78), Inches(4.9), [
        ("ONE GOVERNED DOMAIN", 9, True, BLUE, 10),
        (f"{X['concepts']} concepts, {X['relationships']} relationships ({rt.get('CUSTOM', 0)} custom, "
         f"{rt.get('IS_A', 0)} IS_A, {rt.get('CLASSIFIES', 0)} classifies), {X['representations']} "
         f"representations and {X['actions']} Action nodes.", 12, False, NAVY, 14),
        ("THE APP NAMES NO TABLE", 9, True, BLUE, 10),
        ("Every input is found by walking the domain and read from the representation linked to "
         "the concept it reached. Repoint a representation and the next refresh follows.", 12, False, NAVY, 14),
        ("VERIFIED", 9, True, BLUE, 10),
        ("tools/refresh_all.py re-walks the ontology after exporting and fails on any mismatch.",
         12, False, NAVY, 0),
    ])
    footer(s, "Ontology page, screenshot from the running app. Full inventory in 06_Setup_and_Access.")


def s10_thread(prs, X, shots):
    s = blank(prs)
    slide_header(s, "Digital Thread and AI", "Requisition to payment, and an agent grounded in the ontology")
    picture_fit(s, shots["thread"], Inches(0.6), Inches(1.72), Inches(7.2), Inches(5.2))
    text(s, Inches(7.95), Inches(1.85), Inches(4.78), Inches(4.9), [
        ("THE THREAD", 9, True, BLUE, 10),
        (f"{X['thread_relations']} governed relationships from requisition to payment; {X['chains']} PO "
         f"lines indexed by reason, {X['watchlist']} suppliers on the Supplier 360 watchlist.", 12, False, NAVY, 14),
        ("ASK CORTEX", 9, True, BLUE, 10),
        ("AI_COMPLETE reads the figures on screen — scenario, plan or trace — and explains them. "
         "It does not calculate them.", 12, False, NAVY, 14),
        ("THE AGENT", 9, True, BLUE, 10),
        (f"{X['agent'].split('.')[-1]} searches Business Ontology first, then labels each number "
         "governed, derived or bound.", 12, False, NAVY, 0),
    ])
    footer(s, "Digital Thread page (#thread). Agent SQL: sql/ontology/11_agent_business_ontology.sql.")


def s10b_sense(prs, shots):
    s = blank(prs)
    slide_header(s, "Cortex Sense", "The context layer under the agents, bound to the Procure to Pay domain")
    picture_fit(s, shots["sense"], Inches(0.6), Inches(1.72), Inches(7.2), Inches(5.2))
    text(s, Inches(7.95), Inches(1.85), Inches(4.78), Inches(4.9), [
        ("WHAT IT READS", 9, True, BLUE, 10),
        ("The procure-to-pay ontology views and the PROCURE_TO_PAY semantic view, on a weekly build.", 12, False, NAVY, 14),
        ("WHAT IT GIVES AGENTS", 9, True, BLUE, 10),
        ("Grounded context before they write SQL: what each table means, how it joins, example questions. "
         "Ask with Sense draws that path for a question such as “how do I find a contracted alternate supplier with headroom?”", 12, False, NAVY, 14),
        ("WHAT IT PROPOSES", 9, True, BLUE, 10),
        ("New concepts and edits, as drafts in the domain. Nothing is published until a steward approves it.",
         12, False, NAVY, 0),
    ])
    footer(s, "Cortex Sense pages (#sense, #sense-drafts, #sense-ask): live only, from the local app.")


def s11_real(prs):
    s = blank(prs)
    slide_header(s, "Credibility", "What is real, and what is modelled")
    text(s, Inches(0.6), Inches(1.75), Inches(12.13), Inches(0.4),
         [("Say this before you are asked. It is what makes the numbers survive challenge.", 13, True, GREY, 0)])
    rows = [
        ("Business Ontology domain and Action nodes", "Real — governed in Snowflake", GREEN),
        ("Procure-to-pay data (Meridian Industrial)", "Synthetic, shaped like a multi-ERP estate", AMBER),
        ("Scenario and recovery figures", "Deterministic engine over that data", GREEN),
        ("Continuity buffers per spend category", "Representative values", AMBER),
        ("Contract headroom", "Modelled: 1.3 × peak month, less run rate", AMBER),
        ("AI narrative", "Live AI_COMPLETE — wording varies, figures do not", AMBER),
        ("S/4HANA posting", "Simulated in Snowflake — real-shaped OData, not sent", AMBER),
        ("Part qualification and lead time", "Not modelled", RED),
    ]
    y = Inches(2.35)
    pitch = min(0.6, 4.55 / len(rows))
    for i, (element, status, color) in enumerate(rows):
        rect(s, Inches(0.6), y, Inches(12.13), Inches(pitch - 0.04), LIGHT if i % 2 == 0 else WHITE)
        rect(s, Inches(0.6), y, Inches(0.05), Inches(pitch - 0.04), color)
        text(s, Inches(0.85), y + Inches(pitch / 2 - 0.15), Inches(5.2), Inches(0.3), [(element, 12, True, NAVY, 0)])
        text(s, Inches(6.2), y + Inches(pitch / 2 - 0.15), Inches(6.4), Inches(0.3), [(status, 12, False, color, 0)])
        y += Inches(pitch)
    footer(s, "The management summary carries the same table.")


def s12_ask(prs, X):
    s = blank(prs)
    rect(s, 0, 0, W, H, NAVY)
    rect(s, Inches(0.6), Inches(0.8), Inches(0.06), Inches(1.0), BLUE)
    text(s, Inches(0.95), Inches(0.75), Inches(11.5), Inches(1.2), [
        ("WHERE TO TAKE IT", 11, True, BLUE, 10),
        ("Four options, in order of effort", 32, True, WHITE, 0),
    ])
    opts = [
        ("Demonstrate", "Use it as-is in procurement and finance conversations: eight presets, governed writeback."),
        ("Point it at a customer's data", "Link their procure-to-pay objects as representations of the same concepts."),
        ("Connect a real S/4HANA", "Only the three write procedures change; contracts, criteria, approval and audit stay."),
        ("Turn findings into a sourcing case", "Single-source and two-supplier material groups are the shortlist for a second contract."),
    ]
    y = Inches(2.3)
    for i, (head, detail) in enumerate(opts):
        rect(s, Inches(0.95), y, Inches(11.4), Inches(0.92), RGBColor(0x24, 0x4A, 0x6B))
        text(s, Inches(1.25), y + Inches(0.14), Inches(10.8), Inches(0.7), [
            (f"{i + 1}.  {head}", 14, True, BLUE, 3), (detail, 11.5, False, LIGHT, 0)])
        y += Inches(1.02)
    text(s, Inches(0.95), Inches(6.55), Inches(11.4), Inches(0.7), [
        (f"Local app: {X['app']} · API {X['api']}", 12, True, WHITE, 4),
        ("Full kit: P2P_Ontology_Presales_Kit · start with 03_SE_Quick_Start.docx · contact Dave Freriks",
         10.5, False, LIGHT, 0),
    ])


def main():
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--use-cache", action="store_true",
                    help="skip live Playwright capture and use cached shots")
    args = ap.parse_args()

    X = facts.build()
    Hd = X["head"]
    sc = facts.scenarios()
    MG = facts.material_groups()
    W_ = facts.writeback()
    shots = capture_shots(force_cache=args.use_cache)

    prs = Presentation()
    prs.slide_width, prs.slide_height = W, H
    s01_title(prs, X)
    s02_problem(prs, X, Hd)
    s03_answer(prs, shots, X, Hd)
    s04_ripple(prs, shots, Hd)
    s05_mitigation(prs, shots, Hd)
    s06_plan(prs, shots, Hd, MG)
    s07_execute(prs, shots, W_)
    s08_library(prs, sc)
    s09_architecture(prs, X, shots)
    s10_thread(prs, X, shots)
    s10b_sense(prs, shots)
    s11_real(prs)
    s12_ask(prs, X)

    KIT.mkdir(parents=True, exist_ok=True)
    out = KIT / "00_Presales_Overview.pptx"
    prs.save(out)
    print(f"wrote {out}  ({len(prs.slides)} slides)")


if __name__ == "__main__":
    main()
