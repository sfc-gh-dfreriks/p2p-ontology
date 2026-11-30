#!/usr/bin/env python3
"""Guided Snowsight screenshot capture for locked-down Macs (no Screen Recording, no profile access, no new login).

Opens each Business Ontology page in your front, signed-in Google Chrome window via AppleScript, then waits
for you to take the screenshot with the built-in macOS shortcut:

    Cmd-Shift-4, then Space, then click the Chrome window

The new screenshot file is picked up from your screenshot folder (Desktop by default), moved into
client/public/snowsight/ under the expected name, and the next page opens. shots.json is written at the end.

    python3 tools/shoot_snowsight_chrome.py
"""
import datetime
import json
import pathlib
import shutil
import subprocess
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from shoot_snowsight import SHOTS  # noqa: E402  same targets/captions as the Playwright version

OUT = pathlib.Path(__file__).resolve().parents[1] / "client" / "public" / "snowsight"


def osa(script: str) -> str:
    return subprocess.run(["osascript", "-e", script], capture_output=True, text=True, check=True).stdout.strip()


def shot_dir() -> pathlib.Path:
    r = subprocess.run(["defaults", "read", "com.apple.screencapture", "location"], capture_output=True, text=True)
    p = pathlib.Path(r.stdout.strip()).expanduser() if r.returncode == 0 and r.stdout.strip() else None
    return p if p and p.is_dir() else pathlib.Path.home() / "Desktop"


def wait_new_png(folder: pathlib.Path, seen: set) -> pathlib.Path:
    while True:
        new = [p for p in folder.glob("*.png") if p not in seen and not p.name.startswith(".")]
        if new:
            p = max(new, key=lambda q: q.stat().st_mtime)
            time.sleep(1.5)  # let macOS finish writing the file
            return p
        time.sleep(0.5)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    folder = shot_dir()
    print(f"Watching {folder} for screenshots. For each page: Cmd-Shift-4, Space, click the Chrome window.\n")
    done = []
    for i, s in enumerate(SHOTS, 1):
        seen = set(folder.glob("*.png"))
        osa('tell application "Google Chrome" to activate')
        osa(f'tell application "Google Chrome" to set URL of active tab of front window to "{s["url"]}"')
        extra = f' -- first click the "{s["tab"]}" tab' if s["tab"] else ""
        print(f"[{i}/{len(SHOTS)}] {s['title']}  ({s['where']}){extra}")
        print("        ...waiting for your screenshot", flush=True)
        src = wait_new_png(folder, seen)
        shutil.move(str(src), OUT / s["file"])
        done.append({k: s[k] for k in ("file", "title", "where", "points", "why")})
        print(f"        saved {s['file']}\n", flush=True)
    (OUT / "shots.json").write_text(json.dumps(
        {"captured": datetime.date.today().isoformat(), "shots": done}, indent=2) + "\n")
    print("All done -- wrote", OUT / "shots.json")


if __name__ == "__main__":
    main()
