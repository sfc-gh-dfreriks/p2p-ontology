#!/usr/bin/env python3
"""Generate per-persona demo scripts for the Procure to Pay Ontology app as a Word document.

Six self-contained scripts, one per persona, each a page or two so a single script can
be handed to whoever presents to that audience. They are deliberately NOT one template
with the role name swapped: each persona opens on a different page, drives different
figures and closes on a different point.

Figures come from tools/facts.py (the exported ontology, network, thread and baked
scenarios). Live Ask Cortex answers are never quoted: their wording varies run to run.

Run:  python3 tools/build_demo_scripts.py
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

OUT = pathlib.Path.home() / "Documents" / "SAP" / "P2P_Ontology_Demo_Scripts.docx"


def persona_header(doc, n, role, minutes, audience, question):
    h1(doc, f"Script {n} · {role}", size=17, before=0, after=2)
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(8)
    r = p.add_run(f"{minutes} minutes   ·   Audience: {audience}")
    r.font.size = Pt(9.5)
    r.font.color.rgb = GREY
    callout(doc, "The question they walk in with:", question, fill="EEF4F8", size=10)


def beats(doc, rows):
    """ACTION / SAY table — the presenter reads down the right-hand column."""
    table(doc, ["#", "Page", "Do this", "Say this"], rows,
          [0.3, 1.05, 1.95, 3.6], size=8.5, zebra=True)


def qa(doc, pairs):
    h2(doc, "Questions to expect")
    for q, a in pairs:
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(1)
        r = p.add_run(f"“{q}”")
        r.font.size = Pt(9.5)
        r.font.bold = True
        r.font.color.rgb = SAP_NAVY
        body(doc, a, size=9.5, after=6)


def main():
    X = facts.build()
    W = facts.writeback()
    H = X["head"]
    S = {s["id"]: s for s in facts.scenarios()}
    MG = facts.material_groups()
    APP = X["app"]
    pb = H["payment_block"]
    motor = next(g for g in MG if g["group"] == H["material_group_id"])
    top = S["supplier-topspend"]
    san = S["sanctions-hit"]
    cap = S["capture-outage"]
    cn, de = S["country-cn"], S["port-strike-de"]
    cu, st = S["price-copper"], S["price-steel"]
    thin = [g for g in MG if g["contracted"] <= 1]
    exc0 = X["top_exception"]
    lanes = H["lanes"]

    doc = Document()
    setup_page(doc)

    # ---- cover ------------------------------------------------------------
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(2)
    r = p.add_run("Procure to Pay Ontology")
    r.font.size = Pt(26); r.font.bold = True; r.font.color.rgb = SAP_NAVY
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(2)
    r = p.add_run("Demo scripts by persona")
    r.font.size = Pt(14); r.font.color.rgb = SNOW_BLUE
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(14)
    r = p.add_run(f"{datetime.date.today():%d %B %Y}   ·   Application: {APP}")
    r.font.size = Pt(9.5); r.font.color.rgb = GREY

    body(doc,
         f"Six scripts, each written for one audience, all on the same synthetic company: "
         f"{X['company']}, {X['suppliers']} golden suppliers, {X['plants']} plants and "
         f"{X['company_codes']} company codes on SAP ECC and S/4HANA. Every script opens on a "
         f"different page, drives different numbers and closes on a different point.",
         size=10.5)
    body(doc, "Pick the one script that matches the room. Scripts 1 and 2 are designed to pair.")

    table(doc, ["#", "Persona", "Opens on", "Lands the point that…", "Mins"], [
        ["1", "**Category Manager** (Elena Ruiz)", "Scenario Studio",
         "a supplier failure becomes a costed, contract-backed plan executed in S/4HANA", "9"],
        ["2", "CPO / Procurement Director (Marcus Webb)", "Executive Dashboard",
         f"{motor['text']} is {money(motor['monthly'])} a month with only {motor['contracted']} contracted suppliers", "6"],
        ["3", "CFO / Controller", "Mitigation & Recovery",
         f"a supplier failure is {money(H['financialExposure'])} of financial exposure, not just {money(H['valueAtRisk'])} of supply", "5"],
        ["4", "AP / Shared Services Manager", "Digital Thread",
         "invoice exceptions and outages have a cost the thread can explain", "5"],
        ["5", "Supplier Risk & Compliance", "Scenario Studio",
         "a sanctions hit stops buying and blocks payment, with an audit trail", "5"],
        ["6", "Enterprise / Data Architect", "Ontology",
         "every input is read through the governed ontology, and every write is a governed Action", "7"],
    ], [0.3, 1.9, 1.35, 2.75, 0.55], size=9)

    h2(doc, "Before any demo")
    bullet(doc, f"Application running at **{APP}** (API {X['api']}). The app opens on the Ontology page.", size=9.5)
    bullet(doc, "Run the **Crescent Pacific Components Inc. fails** preset once to warm it.", size=9.5)
    bullet(doc, "Reset the simulated S/4HANA: `POST /api/writeback/reset`. Do it again after any live posting.", size=9.5)
    bullet(doc, "AI briefings and Ask Cortex need the live Snowflake connection. Their wording changes "
                "run to run: never promise a specific sentence, and quote figures from the pages, not from the AI.",
           size=9.5)
    bullet(doc, "Posting a change request is one procedure call per item: "
                f"{W['eligible']} items take about two minutes. Rehearse it, or stop at the approval dialog.",
           size=9.5)

    # =======================================================================
    # 1 — CATEGORY MANAGER
    # =======================================================================
    doc.add_page_break()
    persona_header(
        doc, 1, "Category Manager", 9, "Category, sourcing and supplier-management leads",
        f"{H['supplier']} is our biggest HIGH-risk supplier. If it fails, what do we lose and what do we do?")
    body(doc, "The flagship script. It uses all three scenario pages and ends with a governed change "
              "in S/4HANA. If you only ever learn one script, learn this one.")

    beats(doc, [
        ["1", "Scenario Studio", "Point at the network banner before running anything.",
         f"“This is our spend network — {X['network_suppliers']} suppliers with spend, {X['plants']} plants, "
         f"{X['company_codes']} company codes, {money(X['monthly_spend'])} a month. It was found by walking "
         f"the governed Procure to Pay ontology over SAP data in Snowflake, not drawn by hand.”"],
        ["2", "Scenario Studio", f"Click **{H['label']}** (LIVE · PULSE).",
         f"“{H['spend_blurb']}. It fails for {H['days']} days. {money(H['valueAtRisk'])} of supply at risk — "
         f"{H['pctOfNetwork']}% of the monthly network — in under a second.”"],
        ["3", "Scenario Studio", "Point at the financial exposure.",
         f"“And {money(H['financialExposure'])} of financial exposure: {money(H['openCommitmentAtRisk'])} of open "
         f"POs and {money(H['unpaidAtRisk'])} of unpaid invoices sitting with that supplier.”"],
        ["4", "Ripple Map", "Press **Play from the start**; let 1a to 1f run.",
         f"“One supplier, every plant. Monterrey {money(lanes[0]['value'])}, Leipzig {money(lanes[1]['value'])}, "
         f"Detroit {money(lanes[2]['value'])} — it reaches both continents. Hop 2 is the "
         f"{H['companyCodes']} company codes whose AP sits with it.”"],
        ["5", "Ripple Map", "Click **Explain this step** on any 1x lane.",
         f"“Components carry a {X['buffers']['Components']}-day buffer, so plants are exposed for "
         f"{H['days'] - X['buffers']['Components']} of the {H['days']} days. Duration moves this number most.”"],
        ["6", "Mitigation & Recovery", "Press **Play the recovery**; pause on FIX 1.",
         f"“Each lost {H['material_group']} line moves to a supplier that already holds a contract for it — "
         f"{H['alternate']} — inside that contract's headroom. Red is the lane replaced, green the new one.”"],
        ["7", "Mitigation & Recovery", "Let it run to **RESULT**.",
         f"“{H['reroutes']} reroutes under {len(H['contracts'])} existing contracts, {H['protectedPct']}% of "
         f"{money(H['valueAtRisk'])} protected, and {money(pb['openApUsd'])} of open AP payment-blocked in "
         f"{len(pb['companyCodes'])} company codes.”"],
        ["8", "Mitigation & Recovery", "Click **Brief me** (live AI).",
         "“The AI reads the numbers the engine produced — it does not compute them. Ask it what "
         "happens if the event runs twice as long.”"],
        ["9", "Execute in S/4HANA", "**Execute in S/4HANA →**, then **Raise change request**.",
         f"“Now we act. The plan becomes {W['items']} S/4HANA changes: {W['purchase_orders']} new purchase "
         f"orders with the alternate, {W['po_items_flagged']} old PO items flagged for deletion and "
         f"{W['payment_blocks']} payment blocks. Every contract rule is checked here, before anything is written.”"],
        ["10", "Execute in S/4HANA", f"Open the approval, type **{W['requester']}** as approver.",
         "**Pause here.** “I raised it, so I can't approve it. The button stays locked — and that is "
         "enforced in Snowflake, not just on screen.”"],
        ["11", "Execute in S/4HANA", f"Type **{W['approver']}**, tick the three boxes, type **{W['phrase']}**.",
         f"“A second person confirms it changes live transactional data. Posted, S/4 receives "
         f"{W['odata_calls']} OData calls and records {W['change_documents']} change documents under the "
         f"approver — and every one can be reversed.” (S/4HANA is simulated.)"],
    ])
    callout(doc, "Close on:",
            f"“A HIGH-risk supplier failing is {money(H['valueAtRisk'])} of supply and "
            f"{money(H['financialExposure'])} of exposure. We covered all of it inside contracts we already "
            f"hold, and put it into S/4HANA with a second person in the loop.”", fill="EEF4F8", size=10)
    qa(doc, [
        ("Is this real data?",
         f"No — {X['company']} is synthetic, but shaped like a real multi-ERP estate: golden suppliers "
         "across several ERP vendor records, contracts, receipts, invoices and payments. The ontology "
         "and the governance are real Snowflake features."),
        ("Why is every line going to one supplier?",
         f"Because {H['material_group']} has only {motor['contracted']} contracted suppliers. That is "
         "the plan's honest weakness, and script 2 makes it the headline."),
        ("What does the alternate's headroom mean?",
         "1.3 × its peak month in 24 months, less its current run rate — a proxy for capacity "
         "the contract can absorb. Qualification and lead time are not modelled, and the page says so."),
    ])

    # =======================================================================
    # 2 — CPO
    # =======================================================================
    doc.add_page_break()
    persona_header(
        doc, 2, "CPO / Procurement Director", 6, "Procurement leadership and their staff",
        "Where is our spend structurally fragile, and is our risk scoring telling us the truth?")
    body(doc, "This persona wants the portfolio view. Run two scenarios back to back and spend the "
              "time on the pattern, not the playback.")
    beats(doc, [
        ["1", "Executive Dashboard", "Read the pulse row.",
         f"“{money(X['spend'])} of spend, {pct(X['on_contract_pct'])} on contract, "
         f"{money(X['maverick'])} maverick. Supplier OTIF {pct(X['otif_pct'])}. "
         f"{money(X['high_risk_spend'])} sits with HIGH-risk suppliers.”"],
        ["2", "Scenario Studio", f"Run **{H['label']}**.",
         f"“Our biggest HIGH-risk supplier: {money(H['valueAtRisk'])} at risk, fully recoverable.”"],
        ["3", "Scenario Studio", f"Now run **{top['label']}**.",
         f"“Now the largest LOW-risk supplier. {money(top['valueAtRisk'])} at risk — and the recovery "
         f"sends its motor lines straight back to {H['supplier']}. {top['blurb']}”"],
        ["4", "—", "Present the concentration table below.",
         f"“{motor['text']} is our biggest material group, {money(motor['monthly'])} a month, and only "
         f"{motor['contracted']} suppliers hold a contract for it. Each one's recovery is the other.”"],
        ["5", "Scenario Studio", f"Run **{cn['label']}**, then **{de['label']}**.",
         f"“China: {money(cn['valueAtRisk'])} at risk, {cn['protectedPct']}% recoverable. Germany: "
         f"{money(de['valueAtRisk'])}, only {de['protectedPct']}% — {de['uncovered']} lines have no "
         f"contracted alternate with headroom. Same tool, different structure.”"],
    ])
    h2(doc, "The table to present — largest material groups")
    table(doc, ["Material group", "Category", "Monthly spend", "Contracted suppliers", "Largest supplier share"],
          [[g["text"], g["category"], money(g["monthly"]), str(g["contracted"]), pct(g["top_share"], 0)]
           for g in MG[:8]], [1.9, 1.2, 1.2, 1.3, 1.3], size=9, zebra=True)
    body(doc, f"Single-source material groups (one contracted supplier): "
              f"{', '.join(g['text'] for g in thin)}.", size=9.5)
    callout(doc, "Close on:",
            "“Risk scores rate suppliers. They do not rate concentration. The second contract for motors is "
            "the cheapest insurance on this page.”", fill="EEF4F8", size=10)
    qa(doc, [
        ("Can we see this for our own categories?",
         "Yes. The engine reads a network contract, not this dataset: link your objects as representations "
         "of the same concepts and the pages follow."),
        ("Why not just rank suppliers by spend?",
         "Spend tells you size. The ripple tells you which plants and company codes it reaches and the "
         "recovery tells you whether a contract exists to absorb it."),
    ])

    # =======================================================================
    # 3 — CFO
    # =======================================================================
    doc.add_page_break()
    persona_header(
        doc, 3, "CFO / Controller", 5, "Finance, treasury and controlling",
        "What does a supplier event do to working capital and the P&L, and what can finance control?")
    beats(doc, [
        ["1", "Mitigation & Recovery", f"Open the **{H['label']}** plan; point at the KPI strip.",
         f"“Supply at risk is {money(H['valueAtRisk'])}. Finance's exposure is bigger: "
         f"{money(H['financialExposure'])} — open commitments plus unpaid invoices with that supplier.”"],
        ["2", "Mitigation & Recovery", "Point at **Payment blocks — set before anything is re-sourced**.",
         f"“First action: {money(pb['openApUsd'])} of open AP is held in company codes "
         f"{', '.join(pb['companyCodes'])}. We do not pay a failed supplier while we re-source.”"],
        ["3", "Scenario Studio", f"Run **{cu['label']}**.",
         f"“No supply lost, {money(cu['costIncrease'])} of cost increase over {cu['days']} days. Moving "
         f"off-contract copper onto contracted prices avoids {money(cu['savings'])} — {cu['protectedPct']}%.”"],
        ["4", "Scenario Studio", f"Run **{cap['label']}**.",
         f"“Ten days without AP automation: {money(cap['invoiceBacklog'])} of invoices back up, "
         f"{money(cap['latePayments'])} paid late and {money(cap['discountsLost'])} of discounts lapse. "
         f"Nothing to reroute — the response is operational.”"],
        ["5", "Execute in S/4HANA", "Show the change set; do not post.",
         "“Every change is checked, approved by a second person and written as change documents. "
         "That is an audit trail your auditors already understand.”"],
    ])
    table(doc, ["Pulse figure", "Value"], [
        ["Open AP · overdue", f"{money(X['open_ap'])} · {money(X['overdue_ap'])}"],
        ["Discounts captured · lost (24 months)", f"{money(X['discount_captured'])} · {money(X['discount_lost'])}"],
        ["Duplicate invoices", f"{X['duplicate_invoices']} ({money(X['duplicate_usd'])})"],
        ["Paid on time", pct(X["on_time_pay_pct"])],
    ], [3.4, 3.5], size=9, zebra=True)
    callout(doc, "Close on:",
            "“Every dollar here is computed by a deterministic engine from governed data. The AI explains it; "
            "it does not invent it.”", fill="EEF4F8", size=10)

    # =======================================================================
    # 4 — AP MANAGER
    # =======================================================================
    doc.add_page_break()
    persona_header(
        doc, 4, "AP / Shared Services Manager", 5, "Accounts payable, P2P operations, shared services",
        "Why are invoices stuck, which ones cost us money, and what happens if capture goes down?")
    beats(doc, [
        ["1", "Executive Dashboard", "Point at invoice KPIs and exception causes.",
         f"“{X['invoices']:,} invoices, {pct(X['first_pass_pct'])} first-pass match, {pct(X['touchless_pct'])} "
         f"touchless. The biggest cause: {exc0['exception']} — {exc0['invoices']:,} invoices, "
         f"{money(exc0['amount_usd'])}.”"],
        ["2", "Digital Thread", f"Click **Duplicate invoice · {X['chain_reasons'].get('Duplicate invoice', 0)}**, pick a PO line.",
         "“Requisition, PO line, contract, goods receipt, invoices, capture, AP item, payment — every "
         "document for this line, joined by governed relationships, not by a report's join logic.”"],
        ["3", "Digital Thread", "Click **Analyse this PO line** (live AI).",
         "“The AI reads this trace and says what looks wrong. It is reading the documents, not guessing.”"],
        ["4", "Digital Thread", "Open **Supplier 360 watchlist**.",
         f"“{X['watchlist']} suppliers ranked by risk with spend, open AP and invoice quality side by side.”"],
        ["5", "Scenario Studio", f"Run **{cap['label']}**.",
         f"“If capture is down for {cap['days']} days, {money(cap['invoiceBacklog'])} backs up across "
         f"{cap['companyCodes']} company codes. The plan is advice: route to the manual queue and prioritise "
         f"discount-bearing invoices.”"],
    ])
    callout(doc, "Close on:",
            "“The thread is the same ontology the risk scenarios use. AP and procurement finally look at one model.”",
            fill="EEF4F8", size=10)

    # =======================================================================
    # 5 — RISK & COMPLIANCE
    # =======================================================================
    doc.add_page_break()
    persona_header(
        doc, 5, "Supplier Risk & Compliance", 5, "Third-party risk, compliance, internal audit",
        "When screening flags a supplier, can we stop buying and stop paying — provably?")
    beats(doc, [
        ["1", "Executive Dashboard", "Point at the sanctioned-supplier count.",
         f"“{X['sanctioned']} suppliers carry a sanctions hit today. The pulse turns the first into a live scenario.”"],
        ["2", "Scenario Studio", f"Run **{san['label']}** (LIVE · PULSE).",
         f"“{san['blurb']}. Buying stops for {san['days']} days on {san['linesAffected']} line.”"],
        ["3", "Mitigation & Recovery", "Show the reroute and the payment block.",
         f"“The line moves to a contracted alternate, flagged for contract renewal. The supplier is "
         f"payment-blocked with reason SANCTIONS — and the procedure refuses SANCTIONS unless the "
         f"supplier really has a hit.”"],
        ["4", "Execute in S/4HANA", "Open an Action contract (**Set Supplier Payment Block**).",
         "“The criteria are in the ontology: supplier exists in the company code, not already blocked, "
         "reason justified. The page shows each check as pass or fail.”"],
        ["5", "Execute in S/4HANA", "Raise the change request; show the approval dialog.",
         f"“Approver must hold P2P_RECOVERY_APPROVER, must not be the requester, must acknowledge three "
         f"statements and type {W['phrase']}. Every change becomes a change document under their name.”"],
    ])
    h2(doc, "The guards, in one table")
    table(doc, ["Guard"], [[g] for g in W["guards"]], [6.9], size=9, zebra=True)

    # =======================================================================
    # 6 — ARCHITECT
    # =======================================================================
    doc.add_page_break()
    persona_header(
        doc, 6, "Enterprise / Data Architect", 7, "Data architects, platform owners, SAP CoE",
        "Is this another hand-built model, or does it really run on governed metadata?")
    beats(doc, [
        ["1", "Ontology", "Show the graph.",
         f"“Snowflake Business Ontology, domain {X['domain']}: {X['concepts']} concepts, "
         f"{X['relationships']} relationships, {X['representations']} representations, plus "
         f"{X['actions']} Action nodes — {X['nodes_total']} nodes, {X['relationships_total']} relationships.”"],
        ["2", "Ontology", "Click **Purchase Order Line**.",
         "“Approved definition, synonyms, relationships such as is placed with Supplier and is "
         "released against Contract, and the view that represents it.”"],
        ["3", "Ontology", "Scroll to **What the app reads through the ontology**.",
         "“No page names a table. The exporters walk relationships and read whatever the steward linked. "
         "Repoint a representation and the next refresh follows.”"],
        ["4", "Ontology", "Point at **Not modelled in Business Ontology**.",
         "“And we are honest about the boundary: cardinality, the substitution rule, buffer timing and "
         "price pass-through live in engine code.”"],
        ["5", "Execute in S/4HANA", "Open the four Action contracts.",
         "“Verbs as well as nouns. The app finds them by walking ACTS_ON, never by name, and only the "
         "procedure each contract names may write.”"],
        ["6", "Ask Cortex", "Ask: “What does the ontology say a Purchase Order Line is?”",
         f"“Same definitions ground the Cortex agent, {X['agent']}: it searches the ontology first and "
         "labels every number governed, derived or bound.”"],
    ])
    table(doc, ["Layer", "Implementation", "Data"], [
        ["Meaning", f"Business Ontology domain {X['domain']}", "Governed nodes and edges"],
        ["Inputs", "export_ontology_network.py, export_thread.py", "SYSTEM$GET_ONTOLOGY_* + SELECT on representations"],
        ["Engine", "Node (scenario.ts, mitigate.ts)", f"{X['network_nodes']} nodes, {X['flows']} flows, in memory"],
        ["AI", "AI_COMPLETE (claude-opus-5-5)", "Computed figures as facts"],
        ["Writeback", "Stored procedures in S4_WRITEBACK", "Simulated S/4HANA, change documents"],
    ], [1.2, 3.0, 2.7], size=9, zebra=True)
    callout(doc, "Close on:",
            "“The relationships live in one governed place, and every page — and every write — goes through it.”",
            fill="EEF4F8", size=10)
    qa(doc, [
        ("Why keep the simulation out of Snowflake?",
         f"Interactivity. At {X['network_nodes']} nodes a run is microseconds, so sliders re-run live. "
         "A much larger network would move it to the warehouse."),
        ("What happens when the ontology changes?",
         "python3 tools/refresh_all.py re-walks the domain, re-exports, re-bakes and then reconciles: "
         "it fails if the served files no longer match."),
        ("Is S/4HANA connected?",
         "No. It is simulated in Snowflake; only the three write procedures would change for a real "
         "connection. Contracts, criteria, approval and audit stay."),
    ])

    doc.save(OUT)
    print(f"wrote {OUT}  ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
