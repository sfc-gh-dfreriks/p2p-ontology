#!/usr/bin/env python3
"""Before/after runs for the Snowflake Ontology Details page.

Asks the same seven questions of two agents and saves one JSON per question:
  before  MFG_PROCURE_TO_PAY.AGENTS.PROCURE_TO_PAY_ANALYST   (UC10 agent: semantic view only)
  after   MFG_PROCURE_TO_PAY.ONTOLOGY.P2P_ONTOLOGY_AGENT     (same semantic view + Business Ontology search)

Writes data/agent_search/{before,after}/<check>.json; then run tools/export_agent_search.py.

    python3 tools/run_agent_search.py [before|after]   # default: both
"""
import concurrent.futures as cf
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from sf_conn import connect  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]
SNAP = ROOT / "data" / "agent_search"
AGENTS = {"before": "MFG_PROCURE_TO_PAY.AGENTS.PROCURE_TO_PAY_ANALYST",
          "after": "MFG_PROCURE_TO_PAY.ONTOLOGY.P2P_ONTOLOGY_AGENT"}
QUESTIONS = [
    ("definition", "What is Open Commitment and how is it calculated?"),
    ("number", "What is our open commitment today by company code?"),
    ("relations", "What does a Supplier Invoice bill, and what settles it?"),
    ("hierarchy", "What kinds of procurement document are there?"),
    ("synonym", "What is a BSIK?"),
    ("multi_hop", "Which high-risk suppliers do we still have open commitments with?"),
    ("unknown", "What is Supplier Velocity Quotient?"),
]


def ask(agent, question):
    cur = connect().cursor()
    body = {"messages": [{"role": "user", "content": [{"type": "text", "text": question}]}]}
    cur.execute("SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN(%s, %s)", (agent, json.dumps(body)))
    r = json.loads(cur.fetchone()[0])
    content = r.get("content", [])
    tools = [(c.get("tool_use") or {}).get("name") or c.get("name") for c in content if c.get("type") == "tool_use"]
    text = "".join(c.get("text", "") for c in content if c.get("type") == "text")
    return tools, text


def run(tag, key, question):
    try:
        tools, text = ask(AGENTS[tag], question)
    except Exception as e:  # keep going; the export shows the failure rather than hiding it
        tools, text = [], f"ERROR: {e}"
    out = SNAP / tag
    out.mkdir(parents=True, exist_ok=True)
    (out / f"{key}.json").write_text(json.dumps({"check": key, "question": question, "agent": AGENTS[tag],
                                                 "tools": tools, "answer": text}, indent=1))
    return tag, key, tools


def main():
    tags = [a for a in sys.argv[1:] if a in AGENTS] or list(AGENTS)
    jobs = [(t, k, q) for t in tags for k, q in QUESTIONS]
    with cf.ThreadPoolExecutor(4) as ex:
        for tag, key, tools in ex.map(lambda j: run(*j), jobs):
            print(f"{tag:6} {key:10} {tools}", flush=True)


if __name__ == "__main__":
    main()
