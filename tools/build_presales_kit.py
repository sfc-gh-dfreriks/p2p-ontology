#!/usr/bin/env python3
"""Build the presales kit for the Procure to Pay Ontology app.

Three documents, written for the Snowflake presales team rather than for a customer:

    00_START_HERE.docx        what is in the kit and which file to open when
    03_SE_Quick_Start.docx    positioning, a ten-minute path, discovery, objections
    06_Setup_and_Access.docx  local run, Snowflake objects, reset, rebuild

plus copies of the generated management summary, demo scripts, handbook, demo deck,
project guide and narrated walkthrough. Figures come from tools/facts.py.

    python3 tools/build_presales_kit.py
"""

import shutil
import subprocess
import sys
from pathlib import Path

from docx import Document
from docx.shared import Pt

sys.path.insert(0, str(Path(__file__).resolve().parent))
import facts  # noqa: E402
from facts import money, pct  # noqa: E402
from docx_kit import (  # noqa: E402
    GREY, SAP_NAVY, SNOW_BLUE, body, bullet, callout, h1, h2, setup_page, table,
)

REPO = Path(__file__).resolve().parent.parent
SAP = Path.home() / "Documents" / "SAP"
KIT = SAP / "Presales_Kits" / "P2P_Ontology_Presales_Kit"
VIDEO_SRC = KIT / "P2P_Ontology_Walkthrough.mp4"
DATE = __import__("datetime").date.today().strftime("%d %B %Y")

# kit file  <-  generated original
COPIES = {
    "01_Management_Summary.docx": SAP / "P2P_Ontology_Management_Summary.docx",
    "02_Demo_Scripts_by_Persona.docx": SAP / "P2P_Ontology_Demo_Scripts.docx",
    "05_Technical_Handbook.docx": SAP / "P2P_Ontology_Docs" / "P2P_Ontology_Documentation_Handbook.docx",
    "P2P_Ontology_Demo.pptx": SAP / "P2P_Ontology_Demo.pptx",
    "P2P_Ontology_Project_Guide.docx": SAP / "P2P_Ontology_Project_Guide.docx",
}


def video_name():
    """The walkthrough's kit name carries its real length; None until it is built."""
    if not VIDEO_SRC.exists():
        return None
    secs = float(subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(VIDEO_SRC)],
        check=True, capture_output=True, text=True).stdout)
    name = f"04_Walkthrough_Narrated_{int(secs // 60)}min{int(secs % 60):02d}.mp4"
    for old in KIT.glob("04_Walkthrough_Narrated_*.mp4"):
        if old.name != name:
            old.unlink()
    if not (KIT / name).exists() or (KIT / name).stat().st_mtime < VIDEO_SRC.stat().st_mtime:
        shutil.copy2(VIDEO_SRC, KIT / name)
    return name


def title_block(doc, title, subtitle, strap):
    for text_, size, bold, color, after in ((title, 22, True, SAP_NAVY, 2), (subtitle, 13, False, SNOW_BLUE, 2),
                                            (strap, 9, False, GREY, 14)):
        p = doc.add_paragraph()
        r = p.add_run(text_)
        r.font.size = Pt(size); r.font.bold = bold; r.font.color.rgb = color
        p.paragraph_format.space_after = Pt(after)


def build_start_here(X, W, sc, vname):
    H = X["head"]
    doc = Document()
    setup_page(doc)
    title_block(doc, "Procure to Pay Ontology", "Presales kit — start here",
                f"{DATE}  ·  Owner: Dave Freriks")
    body(doc, "This kit lets a Snowflake SE demonstrate supplier-risk scenarios, contract-backed recovery and a "
              "governed S/4HANA writeback on procure-to-pay data — all built on Snowflake Business Ontology. "
              "Everything in this folder exists to tell you what to show and what to say over it.")
    callout(doc, "Where the demo runs",
            f"Public, no login: {facts.PUBLIC_SITE} (static snapshot; send it to anyone). "
            f"Inside Snowflake: the internal listing {facts.NATIVE_APP['listing']} (Native App, {facts.NATIVE_APP['regions']}). "
            f"Live, with Ask Cortex and the S/4HANA writeback: {X['app']} (API {X['api']}), npm run dev in "
            "~/Documents/GitHub/p2p-ontology with the Snowflake connection in server/.env; see 06_Setup_and_Access.")

    h1(doc, "What this demonstrates")
    body(doc, f"When a supplier fails, is sanctioned or reprices, what is at risk across plants and company codes, "
              f"what can be covered by suppliers who already hold a contract, and how do we put that into S/4HANA "
              f"under control? Every input is found by walking the governed {X['domain']} domain; no table is "
              f"named in code.")
    table(doc, ["The demo in six numbers", "Value"], [
        ["Company (synthetic)", f"{X['company']}: {X['suppliers']} suppliers, {X['plants']} plants, {X['company_codes']} company codes"],
        ["Spend network", f"{money(X['monthly_spend'])} a month across {X['flows']} flows"],
        ["Flagship scenario", f"{H['label']}, {H['days']} days"],
        ["Exposure it finds", f"{money(H['valueAtRisk'])} supply ({H['pctOfNetwork']}%), {money(H['financialExposure'])} financial"],
        ["Recovery", f"{H['reroutes']} reroutes under existing contracts, {H['protectedPct']}% protected, "
                     f"{money(H['payment_block']['openApUsd'])} payment-blocked"],
        ["Governed execution", f"{W['items']} S/4HANA changes, second-person approval, {W['change_documents']} change documents"],
    ], [2.3, 4.4])

    h1(doc, "Which file to open")
    rows = [
        ["03_SE_Quick_Start.docx", "You are demoing this week. Positioning, a ten-minute path, discovery, objections. Start here.", "10 min"],
        ["02_Demo_Scripts_by_Persona.docx", "You know who is in the room: Category Manager, CPO, CFO, AP Manager, Risk & Compliance, Architect.", "per script"],
        ["01_Management_Summary.docx", "Leaving something with an executive. States real versus modelled plainly.", "15 min"],
        ["00_Presales_Overview.pptx", "Twelve slides with live screenshots to drop into your own deck.", "—"],
        ["P2P_Ontology_Demo.pptx", "The full sixteen-slide demo deck.", "—"],
        [vname or "04_Walkthrough_Narrated (video)", "Watch before your first demo, or send as a follow-up.", "video"],
        ["05_Technical_Handbook.docx", "Architects: every doc in one volume.", "reference"],
        ["P2P_Ontology_Project_Guide.docx", "Technical companion: data model, stack, install, verification.", "reference"],
        ["06_Setup_and_Access.docx", "Running it, resetting it, rebuilding the kit.", "5 min"],
    ]
    table(doc, ["File", "Use it when", "Read time"], rows, [2.2, 3.7, 0.8], size=9)

    h1(doc, "Three rules")
    bullet(doc, "Quote figures from the pages, never from an Ask Cortex answer — those vary run to run.")
    bullet(doc, "Say the data is synthetic and S/4HANA is simulated before anyone asks.")
    bullet(doc, "After any live posting, reset: POST /api/writeback/reset.")
    out = KIT / "00_START_HERE.docx"
    doc.save(out)
    return out


def build_quick_start(X, W, sc, mg):
    H = X["head"]
    S = {s["id"]: s for s in sc}
    motor = next(g for g in mg if g["group"] == H["material_group_id"])
    doc = Document()
    setup_page(doc)
    title_block(doc, "Procure to Pay Ontology", "SE quick start", f"{DATE}  ·  For Snowflake presales")

    h1(doc, "Positioning in one paragraph")
    body(doc, "Procurement risk tools rate suppliers. They do not say which plants and company codes a failure "
              "reaches, who else already holds a contract, or how to put the answer into SAP safely. This app does "
              "all three on one governed Business Ontology domain in Snowflake — the same definitions that ground "
              "Cortex agents — and it executes only through governed Action nodes with a second person in the loop.")

    h1(doc, "The ten-minute path")
    table(doc, ["#", "Page", "Show", "Land"], [
        ["1", "Ontology", "the graph; click Purchase Order Line",
         f"{X['concepts']} concepts, {X['relationships']} relationships, {X['actions']} Actions; no table named in code"],
        ["2", "Executive Dashboard", "the pulse", f"{money(X['high_risk_spend'])} with HIGH-risk suppliers"],
        ["3", "Scenario Studio", f"preset {H['label']}", f"{money(H['valueAtRisk'])} at risk, {money(H['financialExposure'])} exposure"],
        ["4", "Ripple Map", "Play from the start", f"{H['plantsImpaired']} plants, {H['companyCodes']} company codes"],
        ["5", "Mitigation & Recovery", "Play the recovery → RESULT",
         f"{H['reroutes']} reroutes, {H['protectedPct']}% covered, payment block"],
        ["6", "Execute in S/4HANA", "Raise change request → approval dialog",
         f"{W['purchase_orders']} POs, {W['po_items_flagged']} deletion flags, {W['payment_blocks']} blocks; requester ≠ approver"],
        ["7", "Digital Thread", "a Duplicate invoice PO line", "requisition to payment on the same ontology"],
    ], [0.3, 1.4, 2.1, 3.1], size=9)
    callout(doc, "The finding to leave behind:",
            f"{motor['text']} is {money(motor['monthly'])} a month with only {motor['contracted']} contracted suppliers. "
            f"If the alternate fails ({S['supplier-topspend']['label']}), {money(S['supplier-topspend']['valueAtRisk'])} "
            f"is at risk and the recovery runs straight back.", fill="EEF4F8", size=10)

    h1(doc, "Cortex Sense, when the room asks about agents")
    body(doc, "Three pages show the context layer under the agents. Run them from the local app: they read the "
              "live Cortex Sense context and are not in the public site or the Native App.")
    bullet(doc, "Cortex Sense (#sense): what the context reads, its build state and a coverage heatmap. The line: "
                "the ontology says what things mean, Sense indexes where the data is so agents get it right first time.")
    bullet(doc, "Sense → Ontology (#sense-drafts): what Sense proposed back to the Procure to Pay domain. Nothing is "
                "published until a steward approves it in Snowsight.")
    bullet(doc, "Ask with Sense (#sense-ask): ask How do I find a contracted alternate supplier with headroom? and show the grounding an agent "
                "receives before it writes SQL. It is retrieved context, not an answer.")

    h1(doc, "Discovery questions")
    for q in ["How many ERP vendor records does one real supplier have in your estate?",
              "When a supplier is flagged, who decides what to re-source, and in which system?",
              "Which material groups have a single contracted supplier today?",
              "How do you stop paying a sanctioned or failed supplier across company codes?",
              "Where do your procurement definitions live, and does your AI use them?"]:
        bullet(doc, q, size=9.5)

    h1(doc, "Objections")
    table(doc, ["They say", "You say"], [
        ["“It's synthetic data.”", "Yes, and labelled so. The ontology, the governance and the writeback pattern are real "
                                   "Snowflake features; point the concepts at your objects and the pages follow."],
        ["“We have a risk-scoring vendor.”", "Keep it: Supplier Risk Level is a dimension here. The score tells you who; "
                                             "this tells you what it reaches and what to do."],
        ["“Writing to S/4 from Snowflake is risky.”", "That is why it is governed: Action contracts, role checks, "
                                                      "second-person approval, re-checked criteria, change documents, reversal."],
        ["“The AI will make numbers up.”", "It never calculates. The engine computes; AI_COMPLETE explains the figures it is given."],
        ["“Is S/4HANA connected?”", "No — simulated in Snowflake. Only three procedures change for a real connection."],
    ], [2.1, 4.8], size=9)

    h2(doc, "Other presets worth knowing")
    table(doc, ["Preset", "At risk", "Protected", "Why show it"], [
        [S["sanctions-hit"]["label"], money(S["sanctions-hit"]["valueAtRisk"]), f"{S['sanctions-hit']['protectedPct']}%", "stop buying + SANCTIONS payment block"],
        [S["port-strike-de"]["label"], money(S["port-strike-de"]["valueAtRisk"]), f"{S['port-strike-de']['protectedPct']}%", f"{S['port-strike-de']['uncovered']} lines with no alternate"],
        [S["price-copper"]["label"], money(S["price-copper"]["valueAtRisk"]), f"{S['price-copper']['protectedPct']}%", "contracted prices avoid most of it"],
        [S["capture-outage"]["label"], money(S["capture-outage"]["valueAtRisk"]), "0%", f"{money(S['capture-outage']['invoiceBacklog'])} backlog; operational fix"],
    ], [2.6, 1.0, 0.9, 2.4], size=9, zebra=True)
    out = KIT / "03_SE_Quick_Start.docx"
    doc.save(out)
    return out


def build_setup(X, W):
    doc = Document()
    setup_page(doc)
    title_block(doc, "Procure to Pay Ontology", "Setup and access", f"{DATE}")
    h1(doc, "Three ways to show it")
    table(doc, ["Where", "What", "Use it for"], [
        ["Public site", facts.PUBLIC_SITE, "Pre-reads and follow-ups; every page, baked Ask Cortex answers and a worked S/4HANA example"],
        ["Native App", f"Internal listing {facts.NATIVE_APP['listing']} in {facts.NATIVE_APP['regions']}",
         "Showing it inside Snowflake; install from the internal marketplace, then run the SQL below"],
        ["Local app", X["app"], "Live demos: custom scenarios, follow-up questions to Ask Cortex, the live writeback"],
        ["Source", facts.SOURCE_REPO, "Documentation, setup and the deployment scripts"],
    ], [1.2, 2.6, 3.1], size=9)
    h2(doc, "Install the Native App")
    table(doc, ["Step", "SQL"], [
        ["Get it", f"Data Products > Internal Marketplace > Procure to Pay Ontology ({facts.NATIVE_APP['listing']})"],
        ["Grant", "GRANT CREATE COMPUTE POOL, BIND SERVICE ENDPOINT ON ACCOUNT TO APPLICATION <app>;"],
        ["Start", "CALL <app>.CORE.VERSION_INIT();   -- about 2 minutes"],
        ["Open", "CALL <app>.CORE.APP_URL();"],
        ["Stop billing", "CALL <app>.CORE.SUSPEND_SERVICE();"],
    ], [1.2, 5.7], size=9)

    h1(doc, "Run it locally")
    table(doc, ["Step", "Command"], [
        ["Source", "~/Documents/GitHub/p2p-ontology"],
        ["Install", "npm install"],
        ["Run", "npm run dev        # API :3016, client :5191"],
        ["Background", "nohup npm run dev > /tmp/p2p_dev.log 2>&1 &"],
        ["Open", X["app"]],
        ["Health", "curl localhost:3016/api/health"],
    ], [1.4, 5.5], size=9)
    body(doc, "Snowflake credentials go in server/.env (SNOWFLAKE_ACCOUNT, SNOWFLAKE_USER, SNOWFLAKE_PRIVATE_KEY_PATH). "
              "Without them the pages render from committed JSON; AI and writeback are disabled.", size=9.5)

    h1(doc, "Snowflake objects")
    table(doc, ["Object", "Value"], [
        ["Account", X["account"]],
        ["Business Ontology domain", f"{X['domain']} — {X['nodes_total']} nodes, {X['relationships_total']} relationships, {X['representations']} representations"],
        ["Database", X["database"]],
        ["Ontology views", f"{X['database']}.ONTOLOGY.VW_ONT_*, V_SUPPLY_FLOW, V_ALTERNATE_SUPPLIER"],
        ["Writeback schema", facts.WRITEBACK_SCHEMA],
        ["Roles", "P2P_RECOVERY_PLANNER (propose), P2P_RECOVERY_APPROVER (approve and post)"],
        ["Cortex agent", X["agent"]],
    ], [2.0, 4.9], size=9)
    h2(doc, "Action nodes")
    table(doc, ["Action", "Acts on", "Runs via"],
          [[a["name"], a["acts_on"], a["target"]] for a in W["actions"]], [2.6, 2.0, 2.3], size=9)

    h1(doc, "Reset between demos")
    bullet(doc, "POST http://localhost:3016/api/writeback/reset — returns the simulated S/4HANA to its seed.", size=9.5)
    bullet(doc, f"Posting is one procedure call per item: {W['eligible']} items take about two minutes.", size=9.5)
    bullet(doc, "If writeback calls fail with a terminated connection, restart npm run dev.", size=9.5)

    h1(doc, "Cortex Sense (live only)")
    body(doc, "The context MFG_PROCURE_TO_PAY.PUBLIC.PROCURE_TO_PAY is bound to the Procure to Pay domain and builds on COMPUTE_WH. "
              "The Cortex Sense, Sense → Ontology and Ask with Sense pages read it live and read-only; "
              "the public site and the Native App show a needs-a-live-connection note there.")
    bullet(doc, "Change scope or rebuild in Cortex Code with $context-builder, never from the app.")
    bullet(doc, "Approve or reject what it proposed in Snowsight, under Business Ontology, Procure to Pay domain, drafts.")
    bullet(doc, "Before the first build finishes the pages show the scope and 'not started'; that is expected.")

    h1(doc, "Refresh and rebuild")
    table(doc, ["What", "Command"], [
        ["Data from the ontology", "python3 tools/refresh_all.py   (--check to reconcile only)"],
        ["All figures", "python3 tools/facts.py"],
        ["Documents", "build_docs_docx.py, build_demo_scripts.py, build_management_summary.py, build_project_guide.py"],
        ["Decks", "build_demo_deck.py, build_presales_deck.py (app must be running)"],
        ["Video", "tools/video/build.py (Qwen3 cloned voice; run alone)"],
        ["This kit", "python3 tools/build_presales_kit.py"],
    ], [2.0, 4.9], size=9)
    out = KIT / "06_Setup_and_Access.docx"
    doc.save(out)
    return out


def main():
    KIT.mkdir(parents=True, exist_ok=True)
    X, W, sc, mg = facts.build(), facts.writeback(), facts.scenarios(), facts.material_groups()
    vname = video_name()
    for path in (build_start_here(X, W, sc, vname), build_quick_start(X, W, sc, mg), build_setup(X, W)):
        print(f"wrote {path}")
    for name, src in COPIES.items():
        if src.exists():
            shutil.copy2(src, KIT / name)
            print(f"copied {name}")
        else:
            print(f"MISSING original for {name}: {src}")
    print(f"video: {vname or 'not built yet'}")


if __name__ == "__main__":
    main()
