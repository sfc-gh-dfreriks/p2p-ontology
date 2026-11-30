#!/usr/bin/env python3
"""Automated Snowsight screenshot capture using screencapture + Chrome AppleScript.

Navigates the signed-in front Chrome window to each Business Ontology URL,
waits for Snowsight to render, measures Chrome's browser-chrome height via JS,
and captures only the content area (stripping the address bar that exposes the
account URL slug).  Tabs (Graph, History) are clicked via JS injection.

    python3 tools/auto_shoot_snowsight.py

Writes client/public/snowsight/1x_*.png and shots.json.
"""
import datetime
import json
import pathlib
import subprocess
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from shoot_snowsight import SHOTS  # noqa: E402

OUT = pathlib.Path(__file__).resolve().parents[1] / "client" / "public" / "snowsight"


def osa(script: str) -> str:
    r = subprocess.run(["osascript", "-e", script], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"osascript error: {r.stderr.strip()}")
    return r.stdout.strip()


def js(code: str) -> str:
    safe = code.replace("\\", "\\\\").replace('"', '\\"')
    return osa(f'tell application "Google Chrome" to execute active tab of front window javascript "{safe}"')


def window_bounds():
    """Return (x, y, w, h) of Chrome front window in screen logical coordinates."""
    raw = osa("tell application \"Google Chrome\" to get bounds of front window")
    l, t, r, b = [int(v.strip()) for v in raw.split(",")]
    return l, t, r - l, b - t


def browser_chrome_px() -> int:
    """Height of Chrome's tab+address bar in CSS px (outerHeight - innerHeight)."""
    try:
        result = js("JSON.stringify(window.outerHeight - window.innerHeight)")
        return int(json.loads(result))
    except Exception:
        return 95  # safe fallback


def capture(dest: pathlib.Path):
    wx, wy, ww, wh = window_bounds()
    # outerHeight - innerHeight = browser chrome height (tab bar + address bar).
    # On some page states this under-reports; enforce a 125px floor so the tab
    # bar (which shows account/tab names) is always cropped out.
    try:
        raw = int(json.loads(js("JSON.stringify(window.outerHeight - window.innerHeight)")))
        chrome_h = max(raw, 125)
    except Exception:
        chrome_h = 130
    cw = ww - 50  # strip right edge (Snowsight user avatar)
    ch = wh - chrome_h
    subprocess.run(["screencapture", "-x", f"-R{wx},{wy + chrome_h},{cw},{ch}", str(dest)], check=True)


def click_tab(name: str) -> str:
    """Click a Snowsight tab by text, trying progressively broader selectors."""
    selectors = [
        # Standard ARIA tabs
        f"Array.from(document.querySelectorAll('[role=tab]')).find(el=>el.textContent.trim()==='{name}')",
        # Any button/anchor with that exact text
        f"Array.from(document.querySelectorAll('button,a')).find(el=>el.textContent.trim()==='{name}')",
        # Snowsight often uses div/span with click handlers — any leaf node with cursor:pointer
        f"Array.from(document.querySelectorAll('*')).find(el=>el.childElementCount===0&&el.textContent.trim()==='{name}'&&getComputedStyle(el).cursor==='pointer')",
        # XPath fallback
        f"document.evaluate('//*[normalize-space(.)=\"{name}\"]',document,null,9,null).singleNodeValue",
    ]
    for sel in selectors:
        try:
            code = f"(function(){{var t={sel};if(t){{t.click();return 'clicked'}}return 'not found';}})();"
            result = js(code)
            if result == "clicked":
                return "clicked"
        except RuntimeError:
            return "js-blocked"
    return "not found"


def main():
    # --from N  resumes from shot N (1-based); skips already-saved files
    start = 1
    if "--from" in sys.argv:
        start = int(sys.argv[sys.argv.index("--from") + 1])

    OUT.mkdir(parents=True, exist_ok=True)

    osa("tell application \"Google Chrome\" to activate")
    time.sleep(0.5)
    osa("tell application \"Google Chrome\" to set bounds of front window to {0, 23, 1600, 1023}")
    time.sleep(0.5)

    done = []
    # Carry forward shots already captured
    shots_json = OUT / "shots.json"
    if shots_json.exists() and start > 1:
        existing = json.loads(shots_json.read_text()).get("shots", [])
        done.extend(existing)

    for i, s in enumerate(SHOTS, 1):
        if i < start:
            print(f"[{i}/{len(SHOTS)}] skipping {s['file']} (already done)")
            continue
        print(f"[{i}/{len(SHOTS)}] {s['title']}")
        osa(f"tell application \"Google Chrome\" to set URL of active tab of front window to \"{s['url']}\"")
        print("  navigating...", flush=True)
        time.sleep(12)  # Snowsight SPA needs time to render

        if s["tab"]:
            print(f"  clicking tab '{s['tab']}'...", flush=True)
            result = click_tab(s["tab"])
            print(f"  tab: {result}", flush=True)
            time.sleep(6)

        capture(OUT / s["file"])
        done.append({k: s[k] for k in ("file", "title", "where", "points", "why")})
        print(f"  saved {s['file']}\n", flush=True)

    manifest = {"captured": datetime.date.today().isoformat(), "shots": done}
    (OUT / "shots.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"Done — {len(done)} screenshots + shots.json written to {OUT}")


if __name__ == "__main__":
    main()
