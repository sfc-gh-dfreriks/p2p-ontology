#!/usr/bin/env python3
"""Snapshot the live API into client/public/data for the public static build.

The GitHub Pages build has no server and no Snowflake credentials, so every view
it can show has to be baked ahead of time. This walks the endpoints the client
calls and writes one JSON file per call, using the same filename rule the client
applies in static mode:

    /bo/summary              -> bo_summary.json
    /bo/node/Plant           -> bo_node_Plant.json

Anything not baked here will surface in the UI as "not in this snapshot" rather
than a blank page, so the set below is the contract for what the public build
can do.

Run the app first (npm run dev), then:  python3 tools/bake_static.py
(--only-writeback re-bakes just the S/4HANA writeback example, leaving the rest.)
"""
import json
import pathlib
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

# Overridable so the baker can point at a dev server on another port without
# editing this file: BAKE_HOST=http://localhost:3017 python3 tools/bake_static.py
HOST = os.environ.get("BAKE_HOST", "http://localhost:3016")
OUT = pathlib.Path(__file__).resolve().parent.parent / "client" / "public" / "data"

# Traversal is baked per seed, so the public build offers expansion from the
# most-connected entities only. Shortest path is not baked: it is O(n^2) pairs
# and the client disables the control in static mode.


def fetch(path: str):
    with urllib.request.urlopen(HOST + "/api" + path, timeout=60) as r:
        return json.load(r)


def sim_name(d: dict) -> str:
    """Filename for a baked simulate result.

    Must stay identical to simName() in client/src/lib/api.ts. Built from the
    disruption's own fields rather than a hash so a mismatch is debuggable by
    reading the filename.
    """
    t = "-".join(sorted(d["targets"]))
    key = (f"scenario_sim__{d['kind']}__{t}__"
           f"{int(round(float(d['severity']) * 100))}__{int(d['durationDays'])}")
    return re.sub(r"[^A-Za-z0-9=&._-]", "-", key)


DOMAIN_SUGGESTIONS = [
    "Which single supplier is our biggest point of failure, and why?",
    "Which preset scenario costs the most, and how much of it can we recover?",
    "Where are we losing the most money between invoice and payment?",
    "Which material groups have no contracted alternate?",
    "What does the ontology say a Purchase Order Line is, and how does the app use it?",
    "What should procurement and AP act on first this week?",
]


def ask_key(topic: str, args: dict) -> str:
    """Key for a baked Ask Cortex answer. Must stay identical to askKey() in
    client/src/lib/api.ts: sorted args, a disruption keyed by sim_name()."""
    def val(k):
        v = args[k]
        if k == "disruption" and v:
            return sim_name(v)
        return json.dumps(v, separators=(",", ":")) if isinstance(v, (dict, list)) else str(v)
    a = "&".join(f"{k}={val(k)}" for k in sorted(args))
    return f"{topic}?{a}" if a else topic


def name(path: str) -> str:
    """Filename for a snapshot. Must stay identical to snapshotName() in
    client/src/lib/api.ts.

    Percent-escapes are folded to "-" because a literal "%3A" in a filename is
    decoded back to ":" by the web server serving the build, so the browser's
    request would never match the file written here."""
    p, _, q = path.partition("?")
    stem = re.sub(r"%[0-9A-Fa-f]{2}", "-", p.lstrip("/").replace("/", "_"))
    if not q:
        return f"{stem}.json"
    safe = re.sub(r"[^A-Za-z0-9=&._-]", "-", q)
    return f"{stem}__{safe}.json"


# The snapshot is published. No Snowsight links into the demo account, no user names, no account locator.
# Account-specific names (org, user, locator) are listed in tools/leak_patterns.local.txt (gitignored), one
# regex per line, so they are not published either.
_LOCAL = pathlib.Path(__file__).with_name("leak_patterns.local.txt")
_EXTRA = [l.strip() for l in _LOCAL.read_text().splitlines() if l.strip() and not l.startswith("#")] if _LOCAL.exists() else []
LEAKS = re.compile("|".join([r"app\.snowflake\.com/[\w-]+/[\w-]+", r"[\w-]+\.registry\.snowflakecomputing\.com"] + _EXTRA), re.I)


def public(v):
    if isinstance(v, dict):
        out = {}
        for k, x in v.items():
            if k == "snowsightUrl":
                out[k] = ""
            elif k == "changedBy":
                out[k] = []
            elif k == "account" and isinstance(x, str) and LEAKS.search(x):
                out[k] = ""
            else:
                out[k] = public(x)
        return out
    if isinstance(v, list):
        return [public(x) for x in v]
    return v


def leak_check() -> None:
    hits = [f"{f.name}: {m.group(0)}" for f in sorted(OUT.glob("*.json")) for m in LEAKS.finditer(f.read_text())]
    if hits:
        sys.exit("leak check failed, not publishable:\n  " + "\n  ".join(hits[:20]))
    print("  leak check: clean")


def bake(path: str, data=None) -> int:
    if data is None:
        data = fetch(path)
    f = OUT / name(path)
    f.write_text(json.dumps(public(data)))
    return f.stat().st_size


def bake_writeback() -> int:
    """S/4HANA writeback for the public build: the Action contracts plus one change
    request captured at two stages (raised, then approved and posted), run for the
    high-risk supplier failure preset and reversed afterwards so the simulated
    S/4HANA is left as seeded. The public page shows them read-only; posting needs
    the live app. Returns 0 (and bakes nothing) if any writeback endpoint errors."""
    def call(path, body):
        req = urllib.request.Request(HOST + "/api" + path, data=json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=300) as r:
            return json.load(r)

    try:
        return _bake_writeback(call)
    except Exception as e:  # the writeback is optional for the public build
        print(f"  SKIP  writeback -> {e}")
        return 0


def _bake_writeback(call) -> int:
    total = bake("/writeback/actions")
    d = {"kind": "supplier", "targets": ["SUP-186893310"], "severity": 1, "durationDays": 45,
         "label": "Crescent Pacific Components Inc. fails"}
    call("/writeback/reset", {})
    proposed = call("/writeback/propose", {"disruption": d, "requestedBy": "Elena Ruiz (Category Manager)"})
    cr = proposed["cr_id"]
    call(f"/writeback/cr/{cr}/decide", {
        "disruption": d, "decision": "APPROVE", "approver": "Marcus Webb (Procurement Director)",
        "acknowledgements": [a["id"] for a in proposed["acknowledgements"]],
        "confirmation": proposed["confirmationPhrase"],
        "comment": "Approved: re-source to contracted alternates and hold payment."})
    posted = call(f"/writeback/cr/{cr}/post", {"disruption": d})
    call(f"/writeback/cr/{cr}/reverse", {"by": "Marcus Webb (Procurement Director)"})
    call("/writeback/reset", {})
    # the public site must not carry the account's login or admin role: keep the shape, replace the values
    def scrub(cr):
        for k in ("snowflake_user",):
            if k in cr:
                cr[k] = "APP_SERVICE_USER"
        for a in cr.get("approvals", []):
            a["snowflake_user"], a["snowflake_role"] = "APP_SERVICE_USER", "P2P_RECOVERY_APPROVER"
        return cr
    total += bake("/writeback/example", {"proposed": scrub(proposed), "posted": scrub(posted)})
    print(f"  baked writeback actions and example {cr} ({posted['status']}, {len(posted['outbox'])} OData calls)")
    return total


# ---- Cortex Sense preview (python3 tools/bake_static.py --only-sense) --------------------------------------
# The Sense pages are live by design; the public build shows a dated snapshot of what the context held instead
# of an empty page. Ask with Sense stays live only. Account-specific values (the Snowsight draft link, account
# URLs) are removed and the files are checked before they are written.
SENSE_PATHS = ["/sense/status", "/sense/drafts", "/sense/coverage", "/sense/graph"]
SENSE_LEAKS = re.compile(r"app\.snowflake\.com/[\w-]+/[\w-]+|[\w-]+\.snowflakecomputing\.(com|app)|/Users/", re.I)


def _sense_public(v):
    if isinstance(v, dict):
        return {k: (None if k == "draftLink" else _sense_public(x)) for k, x in v.items() if k != "snowsightUrl"}
    if isinstance(v, list):
        return [_sense_public(x) for x in v]
    return v


def bake_sense() -> int:
    import datetime
    total = 0
    for path in SENSE_PATHS:
        data = _sense_public(fetch(path))
        if path == "/sense/status":
            if data.get("state") != "ready":
                sys.exit(f"Cortex Sense is '{data.get('state')}', not ready: bake the preview after a finished build")
            data["bakedAt"] = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
        text = json.dumps(data)
        hits = [m.group(0) for m in SENSE_LEAKS.finditer(text)]
        if hits:
            sys.exit(f"leak check failed for {path}: {hits[:5]}")
        f = OUT / name(path)
        f.write_text(text)
        total += f.stat().st_size
        print(f"  baked {f.name} ({f.stat().st_size // 1024} KB)")
    return total


def main() -> None:
    try:
        fetch("/health")
    except Exception as e:
        sys.exit(f"server not reachable at {HOST} — start it with `npm run dev`\n  {e}")

    OUT.mkdir(parents=True, exist_ok=True)
    if "--only-sense" in sys.argv:
        bake_sense()
        return
    if "--only-writeback" in sys.argv:
        bake_writeback()
        return
    for old in OUT.glob("*.json"):
        old.unlink()

    total = 0
    paths = ["/meta",
             # the scenario pages need the network and the preset list
             "/scenario/network", "/scenario/presets", "/scenario/reasoning/status",
             # the governed Procure to Pay domain in Snowflake Business Ontology
             "/bo/summary", "/bo/graph"]

    # one snapshot per governed concept, for the Ontology page's detail panel.
    # Driven off the domain rather than a hardcoded list, so a concept a steward
    # adds is picked up on the next bake.
    graph = fetch("/bo/graph")
    concepts = [e["data"]["boName"] for e in graph["elements"] if e["data"].get("kind") == "class"]
    classes = [e["data"]["name"] for e in graph["elements"] if e["data"].get("kind") == "class"]  # appClass keys
    paths += [f"/bo/node/{urllib.parse.quote(n)}" for n in concepts]

    for p in paths:
        try:
            total += bake(p)
            print(f"  baked {name(p)}")
        except urllib.error.HTTPError as e:
            print(f"  SKIP  {name(p)} -> HTTP {e.code}")

    # Scenario results come from POST /scenario/simulate, which a static site cannot
    # call. Bake one result per preset instead, keyed by a signature of the
    # disruption so the client can look the same key up. Custom slider combinations
    # are therefore unavailable in the public build, and the UI says so rather than
    # failing with a confusing error.
    presets = fetch("/scenario/presets")
    n_sim = 0
    for pr in presets:
        body = {k: pr[k] for k in ("kind", "targets", "severity", "durationDays")}
        if pr.get("suppliers"):
            body["suppliers"] = pr["suppliers"]
        body["label"] = pr.get("label", pr["id"])
        req = urllib.request.Request(
            HOST + "/api/scenario/simulate",
            data=json.dumps(body).encode(),
            headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                data = json.load(r)
        except urllib.error.HTTPError as e:
            print(f"  SKIP  simulate {pr['id']} -> HTTP {e.code}")
            continue
        f = OUT / f"{sim_name(body)}.json"
        f.write_text(json.dumps(public(data)))
        total += f.stat().st_size
        n_sim += 1
    print(f"  baked {n_sim} scenario result(s) for {len(presets)} preset(s)")

    # Digital thread and operations pulse: the summary, the pulse, the Supplier 360
    # watchlist, and one trace per indexed PO line so every row in the picker resolves.
    summary = fetch("/thread")
    total += bake("/thread", summary) + bake("/operations") + bake("/suppliers")
    pos = [c["po_line_id"] for c in summary["chains"]]
    for po in pos:
        total += bake(f"/thread/po?id={urllib.parse.quote(po, safe='')}")
    print(f"  baked thread, operations, suppliers and {len(pos)} PO line traces")
    total += bake_writeback()

    # Ask Cortex answers come from POST /ask-cortex (AI_COMPLETE). Bake the
    # default (no question) answer for each view a reader lands on; follow-up
    # questions need the live app.
    asks = [("pulse", {}), ("thread", {}), ("supplier", {}), ("domain", {})]
    # The Ask Cortex page's suggested questions. Keep identical to
    # DOMAIN_SUGGESTIONS in client/src/pages/AskCortexPage.tsx.
    asks += [("domain", {"question": q}) for q in DOMAIN_SUGGESTIONS]
    # first PO line of each "why" bucket, i.e. what the Digital Thread page opens on
    seen = set()
    for c in summary["chains"]:
        if c["why"] not in seen:
            seen.add(c["why"])
            asks.append(("po", {"po": c["po_line_id"]}))
    asks += [("class", {"class": c}) for c in classes]
    for pr in presets:
        d = {k: pr[k] for k in ("kind", "targets", "severity", "durationDays")}
        if pr.get("suppliers"):
            d["suppliers"] = pr["suppliers"]
        d["label"] = pr.get("label", pr["id"])
        asks += [(t, {"disruption": d}) for t in ("scenario", "ripple", "mitigation")]
    baked, failed = {}, 0

    def one(item):
        topic, args = item
        req = urllib.request.Request(
            HOST + "/api/ask-cortex",
            data=json.dumps({"topic": topic, "args": args,
                             "question": args.get("question", "")}).encode(),
            headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=180) as r:
            return ask_key(topic, args), json.load(r)["text"]

    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=6) as ex:
        for fut in [ex.submit(one, a) for a in asks]:
            try:
                k, text = fut.result()
                baked[k] = text
            except Exception as e:  # one slow model call should not sink the bake
                failed += 1
                print(f"  SKIP  ask-cortex -> {e}")
    (OUT / "ask_cortex.json").write_text(json.dumps(public(baked)))
    total += (OUT / "ask_cortex.json").stat().st_size
    print(f"  baked {len(baked)} Ask Cortex answer(s), {failed} failed")

    # The scenario AI needs Snowflake, so report it unavailable rather than
    # advertising a model nobody can reach.
    (OUT / "scenario_reasoning_status.json").write_text(json.dumps(
        {"ok": False, "missing": ["public build has no Snowflake connection"]}))
    print("  overrode scenario_reasoning_status.json")

    # the Sense preview is a dated snapshot; a refresh would otherwise delete it with everything else
    try:
        total += bake_sense()
    except SystemExit as e:
        print(f"  Cortex Sense preview not baked: {e}")

    files = sorted(OUT.glob("*.json"))
    print(f"\n  {len(files)} files, {total / 1048576:.2f} MB total")
    big = sorted(files, key=lambda f: -f.stat().st_size)[:5]
    print("  largest:")
    for f in big:
        print(f"     {f.name:44} {f.stat().st_size / 1024:8.1f} KB")


if __name__ == "__main__":
    main()
    leak_check()
