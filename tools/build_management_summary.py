#!/usr/bin/env python3
"""Generate the management summary for the Procure to Pay Ontology app as a Word document.

Written for a procurement or finance executive: what was built, what question it answers,
the Crescent Pacific worked example, the scenario library, who uses it, what is real and
what is modelled. Every figure comes from tools/facts.py.

Run:  python3 tools/build_management_summary.py
"""
import datetime
import pathlib
import sys

from docx import Document
from docx.shared import Pt

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from docx_kit import (  # noqa: E402
    GREY, SAP_NAVY, SNOW_BLUE,
    body, bullet, callout, h1, h2, setup_page, table,
)
import facts  # noqa: E402
from facts import money, pct  # noqa: E402

OUT = pathlib.Path.home() / "Documents" / "SAP" / "P2P_Ontology_Management_Summary.docx"
REPO = "~/Documents/GitHub/p2p-ontology"


def main():
    X = facts.build()
    W = facts.writeback()
    H = X["head"]
    scen = facts.scenarios()
    MG = facts.material_groups()
    motor = next(g for g in MG if g["group"] == H["material_group_id"])
    top = next(s for s in scen if s["id"] == "supplier-topspend")
    pb = H["payment_block"]

    doc = Document()
    setup_page(doc)

    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(2)
    r = p.add_run("Procure to Pay Ontology")
    r.font.size = Pt(26); r.font.bold = True; r.font.color.rgb = SAP_NAVY
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(2)
    r = p.add_run("Supplier risk, recovery and governed execution on Snowflake Business Ontology")
    r.font.size = Pt(13); r.font.color.rgb = SNOW_BLUE
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(14)
    r = p.add_run(f"Management summary · {datetime.date.today():%d %B %Y}")
    r.font.size = Pt(9.5); r.font.color.rgb = GREY

    # ---- executive summary ----------------------------------------------
    h1(doc, "Executive summary")
    body(doc,
         "We have built a working application that answers a question procurement and finance "
         "cannot answer quickly today: when a supplier fails, is sanctioned or reprices, what is at "
         "risk across plants and company codes, what can we do inside the contracts we already hold, "
         "and how do we carry that plan into SAP S/4HANA safely.", size=10.5)
    body(doc,
         f"It runs on procure-to-pay data in Snowflake for {X['company']}, a synthetic multi-ERP "
         f"manufacturer ({X['suppliers']} golden suppliers, {X['plants']} plants, {X['company_codes']} "
         f"company codes, {money(X['spend'])} of spend over 24 months). Every input is read through "
         f"one governed Business Ontology domain.")
    table(doc, ["Item", "Summary"], [
        ["Business question", "If a supplier is disrupted, what is at risk, what is the recovery, and how do we execute it?"],
        ["Status", "**Built and running.** Ten pages, eight preset scenarios, governed S/4HANA writeback (simulated S/4HANA)."],
        ["Data foundation",
         f"Business Ontology domain {X['domain']}: {X['concepts']} concepts, {X['relationships']} relationships, "
         f"{X['representations']} representations, {X['actions']} Action nodes — network of {X['network_nodes']} "
         f"nodes and {X['flows']} flows, {money(X['monthly_spend'])} a month"],
        ["Time to an answer", "Under a second per scenario; a costed recovery plan with it"],
        ["Control", "Second-person approval, three acknowledgements, change documents, reversible"],
        ["New infrastructure", "None beyond Snowflake: ontology, views, stored procedures, Cortex AI"],
    ], [1.9, 5.0], size=9.5)

    # ---- what was delivered ---------------------------------------------
    h1(doc, "What was delivered")
    table(doc, ["Piece", "What it does", "Pages"], [
        ["1. Governed ontology",
         f"The {X['domain']} domain: suppliers, plants, company codes, contracts, the document chain "
         f"from requisition to payment, and governed metrics. Every page finds its data by walking it.",
         "Ontology, Executive Dashboard, Snowflake Ontology Details"],
        ["2. Scenario and recovery",
         "Five event types (supplier failure, sanctions, country event, price shock, invoice capture outage), "
         "a ripple from supplier to plant to company code, and a recovery that reroutes to contracted "
         "alternates inside real headroom and sets payment blocks.",
         "Scenario Studio, Ripple Map, Mitigation & Recovery"],
        ["3. Governed execution",
         "The recovery as S/4HANA purchasing changes, defined by Action nodes in the ontology, checked, "
         "approved by a second person and recorded as change documents.",
         "Execute in S/4HANA"],
        ["4. Digital thread",
         f"Requisition to payment for any PO line ({X['chains']} indexed) and a Supplier 360 watchlist.",
         "Digital Thread"],
        ["5. AI", "Briefings and questions grounded in the computed figures; a Cortex agent grounded in the ontology.",
         "Ask Cortex, Guided Demo"],
        ["6. Cortex Sense",
         "A Cortex Sense context bound to the domain: it indexes the ontology views and the semantic view so "
         "agents get grounded context, and proposes new concepts back to the domain as drafts for a steward. "
         "Shown live from the local app.",
         "Cortex Sense, Sense → Ontology, Ask with Sense"],
    ], [1.5, 3.9, 1.5], size=9)

    # ---- worked example --------------------------------------------------
    h1(doc, f"Worked example: {H['label']}")
    body(doc, f"{H['spend_blurb']}. The scenario fails it for {H['days']} days.")
    table(doc, ["Measure", "Value"], [
        ["Supply value at risk", f"**{money(H['valueAtRisk'])}** ({H['pctOfNetwork']}% of monthly network spend)"],
        ["Financial exposure", f"{money(H['financialExposure'])} — {money(H['openCommitmentAtRisk'])} open commitments, "
                               f"{money(H['unpaidAtRisk'])} unpaid invoices"],
        ["Reach", f"{H['linesAffected']} {H['material_group']} lines, {H['plantsImpaired']} plants, "
                  f"{H['companyCodes']} company codes, {H['maxHop']} hops"],
        ["Recovery", f"{H['reroutes']} reroutes to {H['alternate']} under {len(H['contracts'])} existing contracts; "
                     f"**{H['protectedPct']}%** protected"],
        ["Payment block", f"{money(pb['openApUsd'])} of open AP held in {len(pb['companyCodes'])} company codes"],
        ["S/4HANA change request", f"{W['purchase_orders']} purchase orders, {W['po_items_flagged']} PO items flagged "
                                   f"for deletion, {W['payment_blocks']} payment blocks; {W['odata_calls']} OData calls, "
                                   f"{W['change_documents']} change documents"],
    ], [1.9, 5.0], size=9.5)
    table(doc, ["Plant", "Value protected", "Contract"],
          [[f"{r['plant_name']} ({r['plant']})", money(r["value"]), r["contract"]] for r in H["reroute_rows"]],
          [2.6, 2.0, 2.3], size=9, zebra=True)
    callout(doc, "What the plan reveals:",
            f"{motor['text']} is the largest material group ({money(motor['monthly'])} a month) and only "
            f"{motor['contracted']} suppliers hold a contract for it. When the other one fails "
            f"({top['label']}), {money(top['valueAtRisk'])} is at risk and the recovery runs straight back. "
            f"A second contracted source is the cheapest risk reduction in the portfolio.",
            fill="EEF4F8", size=10)

    # ---- execution -------------------------------------------------------
    h1(doc, "Acting on the plan in S/4HANA")
    body(doc, f"The plan becomes changes only through governed Action nodes: "
              f"{', '.join(X['action_names'])}.")
    for g in W["guards"]:
        bullet(doc, g, size=9.5)
    body(doc, W["simulated"], size=9.5)

    # ---- library ---------------------------------------------------------
    h1(doc, "Scenario library")
    table(doc, ["Scenario", "Days", "At risk", "% network", "Protected"],
          [[s["label"] + (" (live)" if s["live"] else ""), str(s["days"]), money(s["valueAtRisk"]),
            f"{s['pctOfNetwork']}%", f"{s['protectedPct']}%"] for s in scen],
          [3.3, 0.6, 1.0, 0.9, 1.0], size=9, zebra=True)
    body(doc, "Price shocks are measured as cost increase and protected by moving to contracted prices; "
              "the invoice capture outage is measured as discounts lost and has an operational response only.",
         size=9.5)

    # ---- who -------------------------------------------------------------
    h1(doc, "Who uses this, and for what")
    table(doc, ["Role", "Use"], [
        ["Category Manager", "Cost a supplier failure and raise a contract-backed recovery"],
        ["CPO / Procurement Director", "See concentration risk; approve the change request"],
        ["CFO / Controller", "Financial exposure, payment blocks, price shocks, discounts"],
        ["AP / Shared Services", "Invoice exceptions, duplicates, capture outages, the thread"],
        ["Risk & Compliance", "Sanctions: stop buying, block payment, with an audit trail"],
        ["Data / Enterprise Architect", "One governed ontology reused by app, AI and writeback"],
    ], [2.2, 4.7], size=9.5, zebra=True)

    # ---- pulse -----------------------------------------------------------
    h1(doc, "The procure-to-pay pulse today")
    table(doc, ["KPI", "Value"], [
        ["Spend · on contract · maverick", f"{money(X['spend'])} · {pct(X['on_contract_pct'])} · {money(X['maverick'])}"],
        ["Supplier OTIF", pct(X["otif_pct"])],
        ["Invoices · first-pass · touchless", f"{X['invoices']:,} · {pct(X['first_pass_pct'])} · {pct(X['touchless_pct'])}"],
        ["Discounts captured · lost", f"{money(X['discount_captured'])} · {money(X['discount_lost'])}"],
        ["Open AP · overdue", f"{money(X['open_ap'])} · {money(X['overdue_ap'])}"],
        ["HIGH-risk spend · sanctioned suppliers", f"{money(X['high_risk_spend'])} · {X['sanctioned']}"],
    ], [2.9, 4.0], size=9.5, zebra=True)

    # ---- real vs modelled ----------------------------------------------
    h1(doc, "What is real, and what is modelled")
    table(doc, ["Element", "Status"], [
        ["Business Ontology domain and Action nodes", "Real, governed in Snowflake"],
        ["Procure-to-pay data", f"Synthetic ({X['company']}), in {X['database']}"],
        ["Scenario and recovery figures", "Deterministic engine over that data"],
        ["Contract headroom", "Modelled: 1.3 × peak month in 24 months, less run rate"],
        ["AI narrative", "Live AI_COMPLETE; wording varies, figures do not"],
        ["S/4HANA", "Simulated in Snowflake; no real connection"],
    ], [2.9, 4.0], size=9.5)

    h1(doc, "Options from here")
    bullet(doc, "Point the concepts at a customer's own procure-to-pay objects as representations.", size=9.5)
    bullet(doc, "Connect a real S/4HANA: only the three write procedures change.", size=9.5)
    bullet(doc, "Extend the Action set (e.g. contract renewal, quota arrangement) without app changes.", size=9.5)

    h1(doc, "Access")
    table(doc, ["Item", "Value"], [
        ["Application", f"{X['app']} (API {X['api']})"],
        ["Source", REPO],
        ["Snowflake", f"account {X['account']}, database {X['database']}"],
        ["Agent", X["agent"]],
    ], [1.9, 5.0], size=9.5)

    doc.save(OUT)
    print(f"wrote {OUT}  ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
