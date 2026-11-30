"""Script for the narrated walkthrough video of the Procure to Pay Ontology app.

One entry per beat. Each carries the narration (which sets the segment's length),
the caption card copy, and the actions that put the app in the right state.

Narration is written to be spoken: contractions, short sentences, `[[slnc n]]`
pauses (stripped for the cloned voice, honoured by macOS `say`). Figures come from
tools/facts.py and are phrased for the ear ("2.78 million dollars"). Ask Cortex is
shown but never quoted: its answers vary run to run.

The Execute in S/4HANA beats raise a change request and fill the approval dialog
but never approve or post (posting 52 items takes about two minutes); the simulated
S/4HANA is reset before and after.
"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import facts  # noqa: E402
from facts import money  # noqa: E402

X = facts.build()
W = facts.writeback()
H = X["head"]
S = {s["id"]: s for s in facts.scenarios()}
MG = facts.material_groups()
MOTOR = next(g for g in MG if g["group"] == H["material_group_id"])
PB = H["payment_block"]
LN = H["lanes"]


def say(v):
    """Money for the ear: 2784046 -> '2.78 million dollars', 648090 -> '648 thousand dollars'."""
    v = float(v)
    if v >= 1e6:
        return f"{v / 1e6:.2f} million dollars"
    return f"{round(v / 1e3)} thousand dollars"


def first(name):
    """Spoken short name: drop the role in brackets and legal suffixes ('Inc.', 'Co., Ltd.')."""
    import re
    return re.sub(r",? (Inc\.|Co\., Ltd\.|GmbH|LLC|Corp\.)$", "", name.split(" (")[0])


# Page routes, by sidebar label — navigation happens in-app so scenario state survives.
NAV = {
    "model": "Ontology",
    "overview": "Executive Dashboard",
    "scenario": "Scenario Studio",
    "ripple": "Ripple Map",
    "mitigation": "Mitigation & Recovery",
    "execute": "Execute in S/4HANA",
    "thread": "Digital Thread",
    "ask": "Ask Cortex",
}

SEGMENTS = [
    # ------------------------------------------------------------ the ontology
    dict(
        id="00_ontology", page="model", actions=[("wait", 1500)],
        narration=(
            f"Before we break anything, let's look at what this app runs on. [[slnc 300]] "
            f"This is Snowflake Business Ontology: a governed {X['domain']} domain, with "
            f"{X['concepts']} concepts, {X['relationships']} relationships, and {X['representations']} "
            f"links to the Snowflake views that hold their data. [[slnc 300]] The app keeps no model "
            f"of its own. It reads this one."
        ),
        popup=dict(title="Built on Snowflake Business Ontology",
                   figure=f"{X['concepts']} · {X['relationships']} · {X['representations']}",
                   body="Concepts, relationships and representations, governed in Snowflake. "
                        "The app keeps no model of its own."),
    ),
    dict(
        id="01_poline", page="model", actions=[("tap_node", "Purchase Order Line"), ("wait", 1200)],
        narration=(
            "Take Purchase Order Line. [[slnc 250]] It has an approved definition, and business "
            "verbs: it is placed with a supplier, ordered for a plant, and released against a contract. "
            "[[slnc 300]] And it points at the exact view that holds every P O line."
        ),
        popup=dict(title="One concept, defined once", figure="is placed with · is released against",
                   body="Approved definition, governed relationships and the view that represents it."),
    ),
    dict(
        id="02_lineage", page="model",
        actions=[("scroll_to_text", "What the app reads"), ("wait", 900)],
        narration=(
            "Here's why that matters. [[slnc 250]] No page in this app names a table. Suppliers, plants, "
            "flows, contracted alternates and payables are all found by walking those relationships. "
            f"[[slnc 300]] And {X['actions']} Action nodes define what the business may change in "
            "S 4 HANA. The verbs are governed, like the nouns."
        ),
        popup=dict(title="No hard-coded tables", figure=f"walk → read · {X['actions']} Actions",
                   body="Every input is found by walking the governed domain; every write is a governed Action."),
    ),
    # ------------------------------------------------------------ dashboard
    dict(
        id="05_pulse", page="overview", actions=[("wait", 1500)],
        narration=(
            f"{X['company']} is a synthetic manufacturer on S A P E C C and S 4 HANA: {X['suppliers']} "
            f"suppliers, {X['plants']} plants, {X['company_codes']} company codes. [[slnc 300]] The pulse "
            f"shows {say(X['high_risk_spend'])} of spend with high-risk suppliers, and flags the biggest "
            f"one: {first(H['supplier'])}."
        ),
        popup=dict(title="The procure-to-pay pulse", figure=money(X["high_risk_spend"]) + " HIGH-risk spend",
                   body=f"On contract {facts.pct(X['on_contract_pct'])} · OTIF {facts.pct(X['otif_pct'])} · "
                        f"open AP {money(X['open_ap'])}."),
    ),
    # ------------------------------------------------------------ scenario
    dict(
        id="10_preset", page="scenario",
        actions=[("click_text", H["label"]), ("wait", 3000)],
        narration=(
            f"So let's fail it. [[slnc 250]] {first(H['supplier'])} goes down for {H['days']} days. "
            f"[[slnc 300]] One click, under a second: {say(H['valueAtRisk'])} of supply at risk, "
            f"{H['pctOfNetwork']} percent of the monthly network. [[slnc 250]] And {say(H['financialExposure'])} "
            f"of financial exposure in open orders and unpaid invoices."
        ),
        popup=dict(title=H["label"], figure=money(H["valueAtRisk"]) + " at risk",
                   body=f"{H['days']} days, 100%. {money(H['financialExposure'])} of commitments and AP exposed."),
    ),
    # ------------------------------------------------------------ ripple
    dict(
        id="20_ripple", page="ripple",
        actions=[("set_pace", "3"), ("click_chip", "start"), ("wait", 600),
                 ("click_chip", "1a"), ("wait", 900), ("click_chip", "1b"), ("wait", 900), ("click_chip", "1c")],
        narration=(
            f"The Ripple Map plays it one lane at a time. [[slnc 300]] {first(H['supplier'])} ships "
            f"{H['material_group'].lower()} to every plant we have: {LN[0]['plant']}, {LN[1]['plant']}, "
            f"{LN[2]['plant']}, on both continents. [[slnc 250]] Components carry a "
            f"{X['buffers']['Components']} day buffer, so the hit lands after day {X['buffers']['Components']}."
        ),
        popup=dict(title="Hop 1 — one supplier, every plant",
                   figure=f"{H['plantsImpaired']} plants",
                   body=f"{LN[0]['plant']} {money(LN[0]['value'])}, {LN[1]['plant']} {money(LN[1]['value'])}, "
                        f"{LN[2]['plant']} {money(LN[2]['value'])} and three more."),
    ),
    dict(
        id="21_hop2", page="ripple", actions=[("click_chip", "2a"), ("wait", 900), ("click_chip", "all")],
        narration=(
            f"Hop two is finance. [[slnc 250]] All {H['companyCodes']} company codes carry open orders "
            f"and unpaid invoices with this supplier. [[slnc 300]] Now, what can we actually do about it?"
        ),
        popup=dict(title="Hop 2 — company codes", figure=f"{H['companyCodes']} company codes",
                   body=f"{money(H['openCommitmentAtRisk'])} open commitments and {money(H['unpaidAtRisk'])} "
                        f"unpaid invoices exposed."),
    ),
    # ------------------------------------------------------------ recovery
    dict(
        id="30_before", page="mitigation",
        actions=[("set_pace", "3"), ("click_chip_exact", "before"), ("wait", 600), ("click_chip_exact", "fix 1")],
        narration=(
            "The recovery comes from the ontology too. [[slnc 250]] A lost line can only move to a supplier "
            "that already holds a contract for the same material group, inside that contract's headroom. "
            f"[[slnc 300]] First move: {LN[0]['plant']}'s motors go to {first(H['alternate'])}."
        ),
        popup=dict(title="Reroutes the contracts allow", figure="contract · same material group",
                   body="Red is the lane being replaced, dashed green the new one."),
    ),
    dict(
        id="31_result", page="mitigation", actions=[("click_chip_exact", "result"), ("wait", 1200)],
        narration=(
            f"And the result. [[slnc 250]] {H['reroutes']} reroutes, under {len(H['contracts'])} contracts we "
            f"already hold. {H['protectedPct']} percent protected. [[slnc 300]] And {say(PB['openApUsd'])} of open "
            f"payables is payment-blocked, before anything is re-sourced."
        ),
        popup=dict(title="Covered inside existing contracts",
                   figure=f"{H['protectedPct']}% · {H['reroutes']} reroutes",
                   body=f"Payment block on {money(PB['openApUsd'])} of open AP in {len(PB['companyCodes'])} company codes."),
    ),
    dict(
        id="32_finding", page="mitigation", actions=[("wait", 500)],
        narration=(
            f"But notice where every line went. [[slnc 250]] {MOTOR['text']} is our biggest material group, "
            f"and only {MOTOR['contracted']} suppliers hold a contract for it. [[slnc 300]] If the alternate "
            "fails, the recovery runs straight back. A second contract is the cheapest insurance on this page."
        ),
        popup=dict(title="The concentration it reveals", figure=f"{MOTOR['contracted']} contracted suppliers",
                   body=f"{MOTOR['text']}: {money(MOTOR['monthly'])} a month."),
    ),
    # ------------------------------------------------------------ execute
    dict(
        id="40_execute", page="execute", actions=[("wb_reset",), ("wait", 900)],
        narration=(
            "A plan is only worth something if you can carry it out. [[slnc 250]] This page turns it into "
            "changes in S 4 HANA, and every change is an Action in the same governed ontology, with its "
            "criteria, its effects, and the one procedure allowed to run it."
        ),
        popup=dict(title="From plan to S/4HANA", figure=f"{X['actions']} Action nodes",
                   body="Create Purchase Order, Flag PO Item for Deletion, Set Supplier Payment Block, Approve."),
    ),
    dict(
        id="41_raise", page="execute",
        actions=[("click_role", "Raise change request"), ("wait_text", "SUBMITTED")],
        narration=(
            f"{first(W['requester'])} raises the change request. [[slnc 250]] {W['purchase_orders']} new "
            f"purchase orders with the alternate, {W['po_items_flagged']} old P O items flagged for deletion, "
            f"and {W['payment_blocks']} payment blocks. [[slnc 250]] Every rule is checked against live data, "
            "and nothing has been written yet."
        ),
        popup=dict(title="Checked before anything is written",
                   figure=f"{W['purchase_orders']} POs · {W['po_items_flagged']} flags · {W['payment_blocks']} blocks",
                   body="Contract validity, sanctions, headroom: each criterion shown per item."),
    ),
    dict(
        id="42_approve", page="execute",
        actions=[("click_role_sub", "Review and approve"),
                 ("fill_placeholder", "e.g. Marcus Webb (Procurement Director)", W["approver"]),
                 ("check_all",), ("fill_css", "input.font-mono", W["phrase"])],
        narration=(
            f"Approval takes a second person. [[slnc 250]] {first(W['approver'])} confirms he's reviewed every "
            "change, that it alters live transactional data, and that it's recorded under his name. Then he "
            "types the confirmation. [[slnc 300]] The requester could never approve it: that's enforced in "
            "Snowflake, not just on screen."
        ),
        popup=dict(title="A person in the loop", figure="requester ≠ approver",
                   body=f"Approver role, three acknowledgements and {W['phrase']}."),
    ),
    dict(
        id="43_posted", page="execute", actions=[("click_role", "Cancel"), ("wb_reset",)],
        narration=(
            f"Posted, S 4 HANA receives {W['odata_calls']} OData calls and records {W['change_documents']} "
            "change documents under the approver. [[slnc 250]] Every one can be reversed. "
            "[[slnc 200]] In this demo, S 4 HANA is simulated in Snowflake."
        ),
        popup=dict(title="Recorded in the system of record",
                   figure=f"{W['odata_calls']} OData calls · {W['change_documents']} change docs",
                   body="Change documents under the approver; reversible. S/4HANA simulated."),
    ),
    # ------------------------------------------------------------ thread
    dict(
        id="50_thread", page="thread",
        actions=[("click_text", f"Duplicate invoice · {X['chain_reasons'].get('Duplicate invoice', 0)}"), ("wait", 1500)],
        narration=(
            "The same ontology carries the whole document chain. [[slnc 250]] Pick a P O line with a duplicate "
            "invoice, and the digital thread draws everything around it: requisition, contract, goods receipt, "
            "invoices, payment."
        ),
        popup=dict(title="Requisition to payment", figure=f"{X['thread_relations']} governed relationships",
                   body=f"{X['chains']} PO lines indexed by reason; Supplier 360 watchlist alongside."),
    ),
    # ------------------------------------------------------------ ask
    dict(
        id="60_ask", page="ask", actions=[("wait", 1200)],
        narration=(
            "And Ask Cortex answers questions across all of it. [[slnc 250]] It reads the figures the engine "
            "computed and the governed definitions, and explains them. It never does the arithmetic, so the "
            "numbers stay auditable."
        ),
        popup=dict(title="Ask Cortex", figure="grounded, not invented",
                   body="AI_COMPLETE over the domain, the pulse, the thread and every scenario."),
    ),
    dict(
        id="70_close", page="ask", actions=[],
        narration=(
            f"One supplier, {say(H['valueAtRisk'])} at risk, all of it covered by contracts we hold, "
            "[[slnc 250]] and carried into S 4 HANA with a person in the loop. [[slnc 300]] All of it walked "
            "from one governed ontology in Snowflake."
        ),
        popup=dict(title="One governed model, end to end", figure="ontology → plan → S/4HANA",
                   body="Scenario, ripple, recovery, execution, thread and AI on Snowflake Business Ontology."),
    ),
]
