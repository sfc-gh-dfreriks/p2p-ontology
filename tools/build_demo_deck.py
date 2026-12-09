#!/usr/bin/env python3
"""Build P2P_Ontology_Demo.pptx — the customer-facing demo deck for the Procure to Pay Ontology app.

Follows the shape of SAP_Finance_360_Demo.pptx so the two read as a set:
title, overview, challenge, solution, by-the-numbers, demo flow, a walkthrough
section with one slide per act, a technical architecture section, deployment
options, and a close. Sixteen slides on the shared Snowflake template, checked
by the shared deck verifier.

Figures come from tools/facts.py (exported ontology, network, thread, baked
scenarios and the baked S/4HANA change request), so the deck cannot drift from what the app reports.

    python3 tools/build_demo_deck.py
"""
from __future__ import annotations

import json
import pathlib
import sys

from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_AUTO_SIZE, PP_ALIGN
from pptx.util import Inches, Pt

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from pptx_kit import (  # noqa: E402
    BODY_GREY, DK1, DK2, LIGHT_BG, SF_BLUE, TEAL, VIOLET, WHITE,
    add_shape_text, new_presentation, set_ph, verify_deck, verify_slide,
)
from pptx.dml.color import RGBColor  # noqa: E402
import facts  # noqa: E402
from facts import money  # noqa: E402

RED = RGBColor(0xA2, 0x00, 0x00)

REPO = pathlib.Path(__file__).resolve().parent.parent
OUT = pathlib.Path.home() / "Documents" / "SAP" / "P2P_Ontology_Demo.pptx"

TOP, BOTTOM, LEFT, RIGHT = 1.32, 5.08, 0.40, 9.50
FULLW = RIGHT - LEFT

CONTACT = "dave.freriks@snowflake.com"


def load():
    """facts, the writeback example, scenarios and material-group concentration."""
    X = facts.build()
    return X, facts.writeback(), {x["id"]: x for x in facts.scenarios()}, facts.material_groups()


# ----------------------------------------------------------------- helpers


def content(prs, title, subtitle):
    s = prs.slides.add_slide(prs.slide_layouts[0])
    set_ph(s, 0, title)
    set_ph(s, 1, subtitle)
    return s


def section(prs, kicker, title, lines):
    """Divider slide, mirroring the Finance deck's section breaks."""
    s = prs.slides.add_slide(prs.slide_layouts[0])
    set_ph(s, 0, title)
    set_ph(s, 1, kicker)
    y = TOP + 0.15
    for ln in lines:
        add_shape_text(s, MSO_SHAPE.RECTANGLE, LEFT, y, 0.055, 0.30, "", SF_BLUE, DK1)
        stack(s, LEFT + 0.26, y + 0.02, FULLW - 0.4, 0.28, [(ln, 13, False, DK1, 0)])
        y += 0.46
    return s


def box(slide, x, y, w, h, fill=LIGHT_BG, accent=None):
    add_shape_text(slide, MSO_SHAPE.RECTANGLE, x, y, w, h, "", fill, DK1)
    if accent is not None:
        add_shape_text(slide, MSO_SHAPE.RECTANGLE, x, y, 0.05, h, "", accent, DK1)


def stack(slide, x, y, w, h, runs, align=PP_ALIGN.LEFT, spacing=1.06):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.auto_size = MSO_AUTO_SIZE.TEXT_TO_FIT_SHAPE
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    for i, item in enumerate(runs):
        body, size, bold, colour = item[:4]
        after = item[4] if len(item) > 4 else 5
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        p.line_spacing = spacing
        p.space_after = Pt(after)
        r = p.add_run()
        r.text = body
        r.font.size = Pt(size)
        r.font.bold = bold
        r.font.color.rgb = colour
        r.font.name = "Arial"
    return tb


def card(slide, x, y, w, h, kicker, runs, accent=DK2, fill=LIGHT_BG):
    box(slide, x, y, w, h, fill, accent)
    head = [(kicker.upper(), 8.5, True, DK2, 7)] if kicker else []
    stack(slide, x + 0.24, y + 0.16, w - 0.42, h - 0.30, head + list(runs))


def banner(slide, y, runs, fill=DK2, h=0.62, x=LEFT, w=FULLW):
    add_shape_text(slide, MSO_SHAPE.RECTANGLE, x, y, w, h, "", fill, WHITE)
    stack(slide, x + 0.30, y + 0.11, w - 0.60, h - 0.22, runs)


def stat(slide, x, y, w, h, value, label, detail=None, accent=DK2):
    box(slide, x, y, w, h, LIGHT_BG, accent)
    runs = [(value, 26, True, DK2, 3), (label.upper(), 8.5, True, BODY_GREY, 4)]
    if detail:
        runs.append((detail, 9.5, False, DK1, 0))
    stack(slide, x + 0.24, y + 0.15, w - 0.44, h - 0.28, runs)


def note(slide, text, y=4.88):
    stack(slide, LEFT, y, FULLW, 0.19, [(text, 8, False, BODY_GREY, 0)])


def grid(slide, rows, y0=TOP, rh=0.50, widths=(4.55, 4.15), size=10.5):
    """Two-column label/value rows."""
    y = y0
    for i, (a, b) in enumerate(rows):
        box(slide, LEFT, y, FULLW, rh, LIGHT_BG if i % 2 == 0 else WHITE, None)
        stack(slide, LEFT + 0.24, y + 0.13, widths[0], rh - 0.26, [(a, size, True, DK1, 0)])
        stack(slide, LEFT + 0.30 + widths[0], y + 0.13, widths[1], rh - 0.26,
              [(b, size, False, BODY_GREY, 0)])
        y += rh + 0.06
    return y


# ------------------------------------------------------------------ slides


def s01_title(prs):
    s = prs.slides.add_slide(prs.slide_layouts[13])
    set_ph(s, 3, "PROCURE TO PAY ONTOLOGY")
    set_ph(s, 0, "When a supplier fails, what do we lose, and what do we do?")
    set_ph(s, 2, f"Demo deck · {CONTACT}")
    return s


def s02_overview(prs, X):
    s = content(prs, X["company"], "A synthetic multi-ERP manufacturer on SAP ECC and S/4HANA")
    w = (FULLW - 0.3) / 4
    for i, (v, lab, det) in enumerate([
        (f"{X['suppliers']}", "golden suppliers", f"{X['sanctioned']} with a sanctions hit"),
        (f"{X['plants']}", "plants", "US · MX · DE · CN"),
        (f"{X['company_codes']}", "company codes", "1000 · 1200 · 2000 · 2200"),
        (money(X["spend"]), "spend", "24 months of POs"),
    ]):
        stat(s, LEFT + i * (w + 0.10), TOP, w, 1.05, v, lab, det,
             accent=[SF_BLUE, TEAL, VIOLET, DK2][i])
    card(s, LEFT, TOP + 1.25, FULLW, 1.25, "the spend network in one sentence", [
        (f"{X['network_nodes']} nodes joined by {X['flows']} flows carry {money(X['monthly_spend'])} of spend a "
         f"month, with {money(X['open_commitment'])} of open commitments and {money(X['unpaid'])} of unpaid "
         f"invoices attached — so a supplier event has a supply cost and a financial one.",
         12, False, DK1, 0)], accent=SF_BLUE)
    banner(s, TOP + 2.70, [
        (f"{money(X['high_risk_spend'])} of spend sits with HIGH-risk suppliers. The question is which of it "
         f"we could replace inside the contracts we already hold.", 12, True, WHITE, 0)], h=0.56)
    return s


def s03_challenge(prs):
    s = content(prs, "The challenge: risk lives across systems", "Every supplier-risk review breaks in the same place")
    card(s, LEFT, TOP, 4.4, 1.55, "what a risk score can do", [
        ("Rate a supplier HIGH or LOW. One lookup, refreshed by a data provider, "
         "and the same for every buyer.", 12, False, DK1, 0)], accent=TEAL)
    card(s, LEFT + 4.7, TOP, 4.4, 1.55, "what it cannot", [
        ("Say which plants and company codes it reaches, who else holds a contract for "
         "the same material group, and what is stuck in POs and AP.", 12, False, DK1, 0)], accent=RED)
    grid(s, [
        ("Then redo it for every event", "failure, sanctions, country, price shock, AP outage"),
        ("And every duration", "a 12-day buffer covers a short event, not a long one"),
        ("And then act on it", "new POs, deletion flags, payment blocks — in S/4HANA"),
    ], y0=TOP + 1.75, rh=0.46)
    banner(s, 4.28, [
        ("So the exercise takes days across ERP, contracts and AP, and is stale when it is done.",
         12, True, WHITE, 0)], h=0.52)
    return s


def s04_solution(prs, X):
    s = content(prs, "Govern relationships once, read them everywhere",
                "The app is built on Snowflake Business Ontology")
    card(s, LEFT, TOP, 4.4, 1.85, "hard-coded joins", [
        ("Every report rediscovers how a PO line reaches a supplier, a contract and an invoice "
         "from column names, in each ERP separately.", 12, False, DK1, 0)], accent=BODY_GREY)
    card(s, LEFT + 4.7, TOP, 4.4, 1.85, "a governed ontology", [
        (f"A steward declares that a Purchase Order Line is placed with a Supplier and is released "
         f"against a Contract, and links each concept to its Snowflake view. The app walks those "
         f"{X['relationships']} relationships and names no table.", 12, False, DK1, 0)], accent=SF_BLUE)
    banner(s, TOP + 2.05, [
        (f"And {X['actions']} Action nodes define what the business may change in S/4HANA — the verbs, "
         f"governed like the nouns.", 12, True, WHITE, 0)], h=0.56)
    note(s, "Walk the relationship, read the representation, execute only governed Actions.")
    return s


def s05_numbers(prs, X, H):
    rt = X["rel_types"]
    s = content(prs, "Procure to Pay Ontology by the numbers", "Read from the platform, not from a previous deck")
    w = (FULLW - 0.3) / 4
    row1 = [
        (f"{X['concepts']}", "governed concepts", f"{X['entities']} entities, {X['metrics'] + X['dimensions']} measures", SF_BLUE),
        (f"{X['relationships']}", "relationships", f"{rt.get('CUSTOM', 0)} custom · {rt.get('IS_A', 0)} IS_A", TEAL),
        (f"{X['representations']}", "representations", "concept → Snowflake view", VIOLET),
        (f"{X['actions']}", "action nodes", "S/4HANA verbs, ACTS_ON", DK2),
    ]
    for i, (v, lab, det, ac) in enumerate(row1):
        stat(s, LEFT + i * (w + 0.10), TOP, w, 1.02, v, lab, det, accent=ac)
    row2 = [
        (money(X["monthly_spend"]), "monthly spend", f"across {X['flows']} flows", SF_BLUE),
        (money(H["valueAtRisk"]), "at risk, one supplier", f"{H['pctOfNetwork']}% of the network", RED),
        (f"{H['protectedPct']}%", "covered by contracts", f"{H['reroutes']} reroutes", TEAL),
        (f"{len(X['single_source'])}", "single-source groups", ", ".join(X["single_source"]), RED),
    ]
    for i, (v, lab, det, ac) in enumerate(row2):
        stat(s, LEFT + i * (w + 0.10), TOP + 1.20, w, 1.02, v, lab, det, accent=ac)
    banner(s, TOP + 2.42, [
        (f"One governed domain, {len(X['pages'])} pages, three exporters that walk it, and a reconcile "
         f"step that fails the refresh if the app drifts from the ontology.", 11.5, True, WHITE, 0)], h=0.54)
    return s


def s06_flow(prs, H):
    s = content(prs, "Demo flow", "About ten minutes, ending in a governed S/4HANA change")
    grid(s, [
        ("1 · Ontology", "the governed Procure to Pay domain every page reads"),
        ("2 · Executive Dashboard", f"the pulse flags {H['supplier']}"),
        ("3 · Scenario Studio", f"it fails for {H['days']} days: {money(H['valueAtRisk'])} at risk"),
        ("4 · Ripple Map", "supplier → six plants → four company codes"),
        ("5 · Mitigation & Recovery", "reroutes inside existing contracts, payment block"),
        ("6 · Execute in S/4HANA", "change request, second-person approval, change documents"),
    ], y0=TOP, rh=0.52)
    note(s, "Then the Digital Thread and Ask Cortex, if time allows.")
    return s


def s07_walkthrough_section(prs):
    return section(
        prs, "LIVE DEMO WALKTHROUGH", "Six acts, one supplier",
        ["Scenario Studio — build the disruption",
         "Ripple Map — supplier to plants to company codes",
         "Mitigation & Recovery — contracted alternates, inside headroom",
         "Execute in S/4HANA — governed by Action nodes",
         "Digital Thread — requisition to payment",
         "Ask Cortex — an AI reading grounded in the computed figures"],
    )


def s08_scenario(prs, S, H):
    s = content(prs, "Scenario Studio", "Five event types over the governed spend network")
    grid(s, [
        ("Supplier failure", "a supplier loses its supply for a period"),
        ("Sanctions hit", "buying stops and payments must be blocked"),
        ("Country event", "every supplier in a country degrades"),
        ("Price shock", "spend reprices; contracts pass through 25%"),
        ("Invoice capture outage", "AP intake stops: backlog, lost discounts, late pay"),
    ], y0=TOP, rh=0.48)
    card(s, LEFT, TOP + 2.75, FULLW, 0.95, "the run we will use", [
        (f"{H['label']} for {H['days']} days. Components hold a 12-day buffer, so plants are exposed "
         f"for {H['days'] - 12} days — timing is modelled, not assumed away.", 12, False, DK1, 0)], accent=SF_BLUE)
    note(s, f"{len(S)} presets ship; two come live from the procure-to-pay pulse.")
    return s


def s09_ripple(prs, H):
    s = content(prs, "Ripple Map — one supplier, every plant", "Geography and topology, one lane at a time")
    w = (FULLW - 0.2) / 3
    for i, (v, lab, det, ac) in enumerate([
        (money(H["valueAtRisk"]), "hop 1 — supply at risk", f"{H['linesAffected']} lines into {H['plantsImpaired']} plants", RED),
        (money(H["financialExposure"]), "hop 2 — financial", f"{H['companyCodes']} company codes", RED),
        (f"{H['pctOfNetwork']}%", "of the network", "from a single supplier", DK2),
    ]):
        stat(s, LEFT + i * (w + 0.10), TOP, w, 1.05, v, lab, det, accent=ac)
    ln = H["lanes"]
    card(s, LEFT, TOP + 1.25, FULLW, 1.30, "why the reach is the argument", [
        (f"{H['supplier']} ships {H['material_group'].lower()} to every plant: {ln[0]['plant']} "
         f"{money(ln[0]['value'])}, {ln[1]['plant']} {money(ln[1]['value'])}, {ln[2]['plant']} "
         f"{money(ln[2]['value'])} and three more, on both continents. Hop 2 lands "
         f"{money(H['openCommitmentAtRisk'])} of open POs and {money(H['unpaidAtRisk'])} of unpaid invoices "
         f"in AP.", 12, False, DK1, 0)], accent=RED)
    banner(s, TOP + 2.75, [("Each beat carries its arithmetic on demand: Explain this step.",
                            11.5, True, WHITE, 0)], h=0.52)
    return s


def s10_mitigation(prs, H, MG):
    s = content(prs, "Mitigation & Recovery — inside real contracts", "Only suppliers already contracted for the material group")
    rr = H["reroute_rows"]
    grid(s, [
        (f"{H['reroutes']} reroutes to {H['alternate']}",
         f"{money(H['monthly_moved'])}/month under {len(H['contracts'])} contracts"),
        ("Largest: " + f"{rr[0]['plant_name']} {rr[0]['group'].lower()}",
         f"{money(rr[0]['value'])} protected · contract {rr[0]['contract']}"),
        ("Payment block · SUPPLIER_FAILURE",
         f"{money(H['payment_block']['openApUsd'])} open AP held in {len(H['payment_block']['companyCodes'])} company codes"),
    ], y0=TOP, rh=0.54)
    motor = next(g for g in MG if g["group"] == H["material_group_id"])
    card(s, LEFT, TOP + 1.85, FULLW, 1.15, "the finding worth taking to a sourcing conversation", [
        (f"{motor['text']} is {money(motor['monthly'])} a month with only {motor['contracted']} contracted "
         f"suppliers. Every line went to one alternate, and if that alternate fails the recovery runs "
         f"straight back. A second contract is the cheapest insurance on the page.", 12, False, DK1, 0)], accent=RED)
    banner(s, 4.30, [(f"{H['protectedPct']}% of {money(H['valueAtRisk'])} covered. The AI interprets the "
                      f"computed plan; it does not produce it.", 12, True, WHITE, 0)], h=0.52)
    return s


def s11_execute(prs, W):
    s = content(prs, "Execute in S/4HANA — a person in the loop", "Business Ontology Actions define every change")
    w = (FULLW - 0.3) / 4
    for i, (v, lab, det, ac) in enumerate([
        (str(W["purchase_orders"]), "purchase orders", "with the alternate", TEAL),
        (str(W["po_items_flagged"]), "PO items flagged", "for deletion", RED),
        (str(W["payment_blocks"]), "payment blocks", "one per company code", VIOLET),
        (str(W["change_documents"]), "change documents", f"{W['odata_calls']} OData calls", DK2),
    ]):
        stat(s, LEFT + i * (w + 0.10), TOP, w, 1.02, v, lab, det, accent=ac)
    grid(s, [
        ("Requester ≠ approver", f"{W['requester'].split(' (')[0]} raises, {W['approver'].split(' (')[0]} approves"),
        ("Deliberate act", f"three acknowledgements and the phrase {W['phrase']}"),
        ("Recorded and reversible", "CDHDR/CDPOS-style change documents under the approver"),
    ], y0=TOP + 1.22, rh=0.46)
    note(s, W["simulated"], y=4.75)
    return s


def s12_thread(prs, X):
    s = content(prs, "Digital Thread and Ask Cortex", "Requisition to payment, by walking the same relationships")
    grid(s, [
        ("Requisition → PO line → contract ← sourcing event", f"{X['po_lines']:,} PO lines · {X['contracts']} contracts"),
        ("Goods receipt, invoice, capture", f"{X['goods_receipts']:,} receipts · {X['supplier_invoices']:,} invoices"),
        ("AP open item, payment", f"{X['ap_open_items']:,} open items · {X['payments']:,} payments"),
    ], y0=TOP, rh=0.52)
    card(s, LEFT, TOP + 1.80, FULLW, 1.20, "the question to ask live", [
        (f"\"Why is this invoice stuck?\" — {X['chains']} PO lines are indexed by reason, "
         f"{X['chain_reasons'].get('Duplicate invoice', 0)} of them with a duplicate invoice. Pick one and the thread "
         "draws every document; Ask Cortex reads the trace with AI_COMPLETE.", 12, False, DK1, 0)], accent=SF_BLUE)
    banner(s, 4.30, [("The AI interprets what the app computed; it never calculates the figures.",
                      11.5, True, WHITE, 0)], h=0.52)
    return s


def s13_arch_section(prs):
    return section(
        prs, "TECHNICAL ARCHITECTURE", "Ontology → walk → export → app → Actions",
        ["Procure-to-pay data in Snowflake, nothing copied",
         "One governed Business Ontology domain",
         "Three exporters that find every input by walking it",
         "Writeback only through procedures the Action nodes name"],
    )


def s14_dataflow(prs, X):
    s = content(prs, "Technical data flow", "Every input found by walking the domain")
    rows = [(str(i + 1), a, c, f"read from the {b} representation") for i, (a, b, c, d) in enumerate(X["inputs"][:6])]
    y = TOP
    for n, name, how, rep_ in rows:
        add_shape_text(s, MSO_SHAPE.RECTANGLE, LEFT, y, 0.62, 0.50, n, SF_BLUE, WHITE, 11, True)
        box(s, LEFT + 0.68, y, FULLW - 0.68, 0.50, LIGHT_BG, None)
        stack(s, LEFT + 0.88, y + 0.06, FULLW - 1.1, 0.40, [
            (f"{name.split(' (')[0]} — {how}", 10, True, DK1, 1),
            (rep_, 9, False, BODY_GREY, 0)])
        y += 0.58
    note(s, "python3 tools/refresh_all.py: export, bake, then re-walk and fail on any mismatch.")
    return s


def s16_deployment(prs, X):
    s = content(prs, "Deployment options", "Three routes, depending on who is in the room")
    grid(s, [
        ("Static build", "credential-free; every preset baked, AI and writeback read-only"),
        ("Local application", "all thirteen pages, any disruption, AI, Cortex Sense and the governed writeback"),
        ("Snowsight", "the governed domain itself, under Business Ontology"),
    ], y0=TOP, rh=0.54)
    card(s, LEFT, TOP + 1.85, FULLW, 1.15, "what is real, and what is modelled", [
        ("The ontology and its Actions are real and governed. The procure-to-pay data is synthetic. "
         "Contract headroom is modelled (1.3 × peak month less run rate); part qualification and lead "
         "time are not. S/4HANA is simulated in Snowflake.", 11.5, False, DK1, 0)], accent=RED)
    note(s, f"Local: application {X['app'].rstrip('/').rsplit(':', 1)[-1]}, API {X['api'].rsplit(':', 1)[-1]}")
    return s


def s17_close(prs, H):
    s = prs.slides.add_slide(prs.slide_layouts[13])
    set_ph(s, 3, "THANK YOU")
    set_ph(s, 0, f"{money(H['valueAtRisk'])} at risk, {H['protectedPct']}% covered by contract")
    set_ph(s, 2, f"Questions — {CONTACT}")
    return s


def main():
    X, W, S, MG = load()
    H = X["head"]
    prs = new_presentation()

    slides = [
        s01_title(prs),
        s02_overview(prs, X),
        s03_challenge(prs),
        s04_solution(prs, X),
        s05_numbers(prs, X, H),
        s06_flow(prs, H),
        s07_walkthrough_section(prs),
        s08_scenario(prs, S, H),
        s09_ripple(prs, H),
        s10_mitigation(prs, H, MG),
        s11_execute(prs, W),
        s12_thread(prs, X),
        s13_arch_section(prs),
        s14_dataflow(prs, X),
        s16_deployment(prs, X),
        s17_close(prs, H),
    ]

    issues = 0
    for n, s in enumerate(slides, 1):
        found = verify_slide(s, prs, n)
        for msg in found:
            print(f"  slide {n}: {msg}")
        issues += len(found)
    issues += len(verify_deck(prs))

    OUT.parent.mkdir(parents=True, exist_ok=True)
    prs.save(OUT)
    print(f"\nwrote {OUT}  ({len(prs.slides)} slides, {issues} verifier issue(s))")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
