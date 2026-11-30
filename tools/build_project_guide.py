#!/usr/bin/env python3
"""Generate the Project Guide for the Procure to Pay Ontology app.

A technical companion to the management summary: what the solution is, how it is built
on the governed "Procure to Pay" Business Ontology domain, the data model (read from
data/p2p_business_ontology.json, so the concepts section describes the domain as it is),
the application stack, installation, verification and what is real versus modelled.

Figures come from tools/facts.py.

Run:  python3 tools/build_project_guide.py
"""

from __future__ import annotations

import json
import pathlib
import sys
from datetime import date

from docx import Document
from docx.shared import Pt

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from docx_kit import (  # noqa: E402
    GREY, SAP_NAVY, SNOW_BLUE, body, bullet, h1, h2, setup_page, table,
)
import facts  # noqa: E402
from facts import money, pct  # noqa: E402

REPO = pathlib.Path(__file__).resolve().parent.parent
OUT = pathlib.Path.home() / "Documents" / "SAP" / "P2P_Ontology_Project_Guide.docx"
DATE = date.today().strftime("%d %B %Y")
CONTACT = "dave.freriks@snowflake.com"


def title_block(doc, title, subtitle, strap):
    for text_, size, bold, color, after in (
        (title, 20, True, SAP_NAVY, 2),
        (subtitle, 11.5, False, SNOW_BLUE, 2),
        (strap, 9, False, GREY, 14),
    ):
        p = doc.add_paragraph()
        r = p.add_run(text_)
        r.font.size = Pt(size)
        r.font.bold = bold
        r.font.color.rgb = color
        p.paragraph_format.space_after = Pt(after)


def mono(doc, lines):
    for line in lines:
        p = doc.add_paragraph()
        r = p.add_run("    " + line)
        r.font.name = "Menlo"
        r.font.size = Pt(8.5)
        p.paragraph_format.space_after = Pt(0)
    doc.add_paragraph()


def main() -> int:
    X = facts.build()
    W = facts.writeback()
    H = X["head"]
    bo = json.loads((REPO / "data" / "p2p_business_ontology.json").read_text())
    scen = facts.scenarios()
    rt = X["rel_types"]

    doc = Document()
    setup_page(doc)
    title_block(doc, "Procure to Pay Ontology — Project Guide",
                "Supplier risk, recovery and governed S/4HANA execution on Snowflake Business Ontology",
                f"{DATE}  ·  Owner: Dave Freriks  ·  {CONTACT}")

    h1(doc, "Executive Summary")
    body(doc,
         "Procure to Pay Ontology answers a question conventional procurement analytics cannot: when a "
         "supplier fails, is sanctioned or reprices, what is at risk across plants and company codes, how "
         "much of it can be covered by suppliers who already hold a contract, and how to carry that plan "
         "into S/4HANA under control. It also traces any PO line from requisition to payment.")
    body(doc,
         f"The app names no table. Every input is found by walking the governed {X['domain']} domain — "
         f"{X['concepts']} concepts, {X['relationships']} relationships, {X['representations']} "
         f"representations, and {X['actions']} Action nodes that define the S/4HANA changes — and read from "
         f"the representation a steward linked to each concept.")
    h2(doc, "Key Outcomes")
    bullet(doc, f"A {X['network_nodes']}-node spend network ({money(X['monthly_spend'])} a month) found by walking the ontology.")
    bullet(doc, f"Headline: {H['label']} → {money(H['valueAtRisk'])} at risk, {H['protectedPct']}% covered by "
                f"{H['reroutes']} contract-backed reroutes and a {money(H['payment_block']['openApUsd'])} payment block.")
    bullet(doc, f"Governed execution: {W['items']} S/4HANA changes in one change request, second-person approval, "
                f"{W['change_documents']} change documents, reversible.")
    bullet(doc, f"A digital thread across {X['thread_classes']} concepts and {X['thread_relations']} governed relationships; "
                f"{X['chains']} PO lines indexed for tracing.")
    bullet(doc, f"Single-source material groups surfaced: {', '.join(X['single_source'])}.")
    bullet(doc, "Ask Cortex on most pages: AI_COMPLETE reads the figures on screen; it does not compute them.")

    h2(doc, "Target Audiences")
    table(doc, ["Audience", "What they get from it"], [
        ["Category management", "A costed, contract-backed recovery per supplier event"],
        ["Procurement leadership", "Concentration risk and an approval workflow they control"],
        ["Finance and AP", "Financial exposure, payment blocks, discounts, exceptions"],
        ["Risk and compliance", "Sanctions handling with an audit trail"],
        ["Enterprise architecture", "An application, an agent and a writeback on one governed ontology"],
    ], [1.9, 4.8])

    h1(doc, "Project Overview")
    h2(doc, "Customer Profile")
    body(doc,
         f"{X['company']} (synthetic): SAP ECC and S/4HANA, company codes "
         f"{', '.join(X['company_code_names'])}; plants {', '.join(X['plant_names'])}; "
         f"{X['suppliers']} golden suppliers; {money(X['spend'])} of spend over 24 months.")
    h2(doc, "Solution Components")
    table(doc, ["Component", "What it is", "Scale"], [
        ["Business Ontology domain", "Governed concepts, relationships, representations, Actions",
         f"{X['nodes_total']} nodes · {X['relationships_total']} relationships · {X['representations']} representations"],
        ["Exporters", "Walk the domain and export what the app reads", "3 exporters · tools/refresh_all.py"],
        ["Scenario engine", "Five event types, ripple and recovery",
         f"{X['network_nodes']} nodes · {X['flows']} flows · {len(scen)} presets"],
        ["Writeback", "Action-governed S/4HANA change requests (simulated S/4HANA)",
         f"{X['actions']} Actions · {W['items']}-item example"],
        ["Digital thread", "Requisition to payment, Supplier 360",
         f"{X['po_lines']:,} PO lines · {X['supplier_invoices']:,} invoices · {X['payments']:,} payments"],
        ["Application", "React client and Express API", f"{len(X['pages'])} pages"],
    ], [1.5, 3.2, 2.0])

    h1(doc, "Architecture")
    h2(doc, "Data Flow")
    mono(doc, [
        f"Business Ontology  '{X['domain']}'  ({X['account']})",
        "  tools/export_business_ontology.py  -> data/p2p_business_ontology.json",
        "  tools/export_ontology_network.py   -> data/p2p_network.json",
        "  tools/export_thread.py             -> data/p2p_thread.json",
        "  tools/refresh_all.py               all three, bake, reconcile",
        "Express API :3016  ->  React client :5191",
        f"Writeback: {facts.WRITEBACK_SCHEMA} (procedures named by the Action nodes)",
    ])
    h2(doc, "How each input is found")
    table(doc, ["Input", "Concept", "Walk", "Representation"],
          [list(r) for r in X["inputs"]], [1.7, 1.3, 2.2, 1.5], size=8.5, zebra=True)

    h1(doc, "Data Model")
    h2(doc, "Concepts")
    table(doc, ["Concept", "Kind", "Definition"],
          [[n["name"], n["kind"], n["description"]] for n in sorted(bo["nodes"], key=lambda n: (n["kind"], n["name"]))],
          [1.6, 0.9, 4.2], size=8, zebra=True)
    h2(doc, "Relationships")
    body(doc, f"{X['relationships']} relationships: " + ", ".join(f"{v} {k}" for k, v in rt.items())
         + f", plus {X['actions']} ACTS_ON edges from the Action nodes.")
    table(doc, ["Source", "Relationship", "Target"],
          [[r["source"], r.get("label") or r["type"], r["target"]] for r in bo["relationships"] if r["type"] == "CUSTOM"],
          [2.2, 2.0, 2.5], size=8.5, zebra=True)
    h2(doc, "Action nodes")
    table(doc, ["Action", "Acts on", "Kind", "Runs via"],
          [[a["name"], a["acts_on"], a["kind"], a["target"]] for a in W["actions"]],
          [2.2, 1.6, 1.3, 1.6], size=8.5, zebra=True)

    h1(doc, "Application Stack")
    h2(doc, "Pages")
    table(doc, ["Page", "Route", "Purpose"], [list(p) for p in X["pages"]], [1.6, 0.9, 4.2], size=8.5, zebra=True)
    h2(doc, "Scenario Library")
    table(doc, ["Scenario", "Kind", "Days", "At risk", "Protected"],
          [[s["label"], s["kind"], str(s["days"]), money(s["valueAtRisk"]), f"{s['protectedPct']}%"] for s in scen],
          [2.9, 0.9, 0.6, 1.1, 1.0], size=8.5, zebra=True)
    h2(doc, "Environment Variables")
    table(doc, ["Variable", "Purpose"], [
        ["SNOWFLAKE_ACCOUNT, SNOWFLAKE_USER", "Snowflake connection for AI and writeback"],
        ["SNOWFLAKE_PRIVATE_KEY_PATH", "Key-pair authentication"],
        ["SCENARIO_LLM_MODEL", "Model for AI_COMPLETE (default claude-opus-5-5)"],
    ], [2.6, 4.1], size=9)

    h1(doc, "Installation Procedures")
    h2(doc, "A. Running the application")
    table(doc, ["#", "Command", "Result"], [
        ["1", "npm install", "Dependencies for server and client"],
        ["2", "npm run dev", "Server on 3016, client on 5191"],
        ["3", "open http://localhost:5191", f"All {len(X['pages'])} pages"],
    ], [0.4, 2.8, 3.5], size=9)
    h2(doc, "B. Refreshing from the ontology")
    mono(doc, ["python3 tools/refresh_all.py", "python3 tools/refresh_all.py --check   # reconcile only"])
    h2(doc, "C. Snowflake objects (once)")
    mono(doc, ["python3 tools/create_p2p_domain.py",
               "python3 tools/deploy_scenario_views.py",
               "python3 tools/deploy_writeback.py",
               "python3 tools/create_recovery_actions.py",
               "sql/ontology/11_agent_business_ontology.sql   # the Cortex agent"])

    h1(doc, "Verification")
    table(doc, ["Check", "Command"], [
        ["Domain counts", "python3 tools/create_p2p_domain.py --show"],
        ["Served files match the ontology", "python3 tools/refresh_all.py --check"],
        ["Writeback governance (27 checks)", "python3 tools/test_s4_writeback.py"],
        ["Live API", "curl localhost:3016/api/meta"],
        ["Every figure in the documents", "python3 tools/facts.py"],
    ], [2.6, 4.1], size=9)

    h1(doc, "What is Real, and What is Modelled")
    table(doc, ["Element", "Status"], [
        ["Ontology domain, relationships, representations, Actions", "Real, governed"],
        ["Procure-to-pay data", "Synthetic, in MFG_PROCURE_TO_PAY"],
        ["Continuity buffers per spend category", "Representative values (Components "
         f"{X['buffers']['Components']} days, Services {X['buffers']['Services']} days)"],
        ["Contract headroom", "1.3 × peak month in 24 months, less run rate"],
        ["AI narrative", "Live; varies by run"],
        ["S/4HANA", W["simulated"]],
    ], [2.6, 4.1], size=9)

    h1(doc, "Support & Contact")
    table(doc, ["Item", "Value"], [
        ["Owner", f"Dave Freriks · {CONTACT}"],
        ["Source", "~/Documents/GitHub/p2p-ontology"],
        ["Runs locally on", "Application port 5191, API port 3016"],
        ["Agent", X["agent"]],
    ], [1.9, 4.8], size=9)
    h2(doc, "Related deliverables")
    for d in ("P2P_Ontology_Management_Summary.docx", "P2P_Ontology_Demo_Scripts.docx",
              "P2P_Ontology_Demo.pptx", "P2P_Ontology_Docs/P2P_Ontology_Documentation_Handbook.docx",
              "P2P_Ontology_Presales_Kit/"):
        bullet(doc, d, size=9.5)

    doc.save(OUT)
    print(f"wrote {OUT}  ({OUT.stat().st_size // 1024} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
