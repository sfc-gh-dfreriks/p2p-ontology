"""Before/after comparison of the Cortex agent once it was given Business Ontology search.

Reads the saved agent runs (one JSON per question, from ask.py in the retrofit folder) and
writes client/src/data/agent_search.json for the Snowflake Ontology Details page and the docs.
"""
import json, pathlib, re, shutil, sys
AGENT = "MFG_PROCURE_TO_PAY.ONTOLOGY.P2P_ONTOLOGY_AGENT"
DOMAINS = "Procure to Pay (primary)"
RUN_DATE = "2026-11-25"
NOTE = ("Before: PROCURE_TO_PAY_ANALYST, the UC10 agent with the PROCURE_TO_PAY semantic view only. After: "
        "P2P_ONTOLOGY_AGENT, the same semantic view plus Business Ontology search and read-only ontology reads. "
        "Both agents get the numbers right; only the after agent grounds definitions and relationships in the governed domain.")
VERDICTS = [
 ("definition", "Cites the governed Procure to Pay.Open Commitment metric and its formula instead of describing the column."),
 ("number", "Same figures ($19.8M; 1000 US largest), now read through the semantic-view metric bound to the governed concept."),
 ("relations", "Answers from the governed edges: Supplier Invoice bills Purchase Order Line, Payment settles Supplier Invoice. Before: general P2P knowledge."),
 ("hierarchy", "Lists the nine governed IS_A subtypes of Procurement Document. Before: six document types inferred from the data."),
 ("synonym", "Resolves BSIK through a governed synonym to Procure to Pay.AP Open Item. Before: a general SAP table description."),
 ("multi_hop", "Same answer (16 high-risk suppliers, about $2.0M, Crescent Pacific 87%), with each figure labelled by concept."),
 ("unknown", "Searches the ontology and declines rather than inventing a definition. Before: answered from general knowledge."),
 ("decision", "Decides from the governed Set Supplier Payment Block action: no approved change request and no sanctions or supplier-failure reason, so No. Before: also said No, but only because it can't write to SAP, and told the user to block the supplier in SAP without checking whether a block is allowed."),
]
ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "client/src/data/agent_search.json"
SNAP = ROOT / "data/agent_search"

def first(text, n=2):
    text = text.split("\n|")[0]  # stop at a markdown table
    text = re.sub(r"\*\*|`|#+ ", "", text).replace("\n", " ")
    # the agent sometimes emits its planning note glued to the answer ("...synonym.A Legal Entity ...")
    glued = [m.end() for m in re.finditer(r"[a-z\"]\.(?<!Enterprise\.)(?<!Chain\.)(?<!Pay\.)(?<!Capital\.)(?=[A-Z])", text[:200])]
    if glued:
        text = text[glued[-1]:]
    text = re.sub(r"(?<=[:.])\s*\d+\.\s+", " ", text)  # inline numbered lists
    parts = re.split(r"(?<=[.!?])\s+", text.strip())
    out = " ".join(parts[:n])[:360].rstrip()
    return out[:-1] + "." if out.endswith(":") else out

def main():
    if len(sys.argv) > 1:  # refresh the snapshot from a retrofit folder: <before dir> <after dir>
        for tag, src in (("before", sys.argv[1]), ("after", sys.argv[2])):
            (SNAP / tag).mkdir(parents=True, exist_ok=True)
            for f in pathlib.Path(src).glob("*.json"):
                shutil.copy(f, SNAP / tag / f.name)
    rows = []
    for key, verdict in VERDICTS:
        b = json.loads((SNAP / "before" / f"{key}.json").read_text())
        a = json.loads((SNAP / "after" / f"{key}.json").read_text())
        rows.append({"check": key, "question": a["question"],
                     "before_tools": list(dict.fromkeys(b["tools"])), "after_tools": list(dict.fromkeys(a["tools"])),
                     "before": first(b["answer"]), "after": first(a["answer"]), "verdict": verdict})
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"agent": AGENT, "domains": DOMAINS, "run_date": RUN_DATE, "note": NOTE, "rows": rows}, indent=1))
    print(f"wrote {OUT} ({len(rows)} checks)")

if __name__ == "__main__":
    main()
