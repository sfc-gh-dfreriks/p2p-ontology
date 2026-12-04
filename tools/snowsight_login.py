#!/usr/bin/env python3
"""One-time Snowsight SSO sign-in for tools/shoot_snowsight.py (sturdier than the video tooling's version).

Opens a visible browser on Snowsight and waits up to --timeout seconds for you to finish SSO. If every tab
closes (Chrome quitting on first launch, or the SSO flow closing its tab) it reopens Snowsight and keeps
waiting instead of giving up. When Snowsight's navigation has rendered, the session cookies are saved to
~/.snowflake/video/snowsight_state.json (owner-only; never commit it) and the browser closes.

    python3 tools/snowsight_login.py [--chrome] [--timeout 900]

--chrome uses the installed Google Chrome (needed only if SSO requires a macOS passkey / Touch ID);
the default is Playwright's bundled Chromium, which does not depend on your Chrome install or profile.
"""
import argparse
import os
import pathlib
import time

STATE = pathlib.Path.home() / ".snowflake" / "video" / "snowsight_state.json"
def _snowsight_url():
    """SNOWSIGHT_URL from the environment, else from server/.env (gitignored)."""
    v = os.environ.get("SNOWSIGHT_URL", "")
    env = pathlib.Path(__file__).resolve().parents[1] / "server" / ".env"
    if not v and env.exists():
        for line in env.read_text().splitlines():
            if line.startswith("SNOWSIGHT_URL="):
                v = line.split("=", 1)[1].strip()
    if not v:
        raise SystemExit("set SNOWSIGHT_URL=https://app.snowflake.com/<org>/<account> (environment or server/.env)")
    return v.rstrip("/") + "/"


URL = _snowsight_url()  # e.g. https://app.snowflake.com/<org>/<account>/


def signed_in(page) -> bool:
    try:
        return "app.snowflake.com" in page.url and page.get_by_role("navigation").count() > 0
    except Exception:  # page mid-navigation
        return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--timeout", type=int, default=900)
    ap.add_argument("--chrome", action="store_true")
    a = ap.parse_args()
    from playwright.sync_api import sync_playwright
    STATE.parent.mkdir(parents=True, exist_ok=True)
    os.chmod(STATE.parent, 0o700)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=False, channel="chrome" if a.chrome else None)
        ctx = browser.new_context(viewport={"width": 1500, "height": 950})
        ctx.new_page().goto(URL)
        print(f"Sign in to Snowsight in the browser window (waiting up to {a.timeout}s).", flush=True)
        deadline, done = time.monotonic() + a.timeout, False
        while time.monotonic() < deadline and not done:
            pages = [p for p in ctx.pages if not p.is_closed()]
            if not pages:
                if not browser.is_connected():
                    raise SystemExit("The browser quit. Re-run (add --chrome if SSO needs Touch ID).")
                ctx.new_page().goto(URL)  # the last tab closed: reopen rather than give up
                continue
            done = any(signed_in(p) for p in pages)
            if not done:
                time.sleep(2)
        if not done:
            browser.close()
            raise SystemExit("Timed out before Snowsight finished loading; nothing saved.")
        time.sleep(4)  # let Snowsight finish setting its cookies
        ctx.storage_state(path=str(STATE))
        os.chmod(STATE, 0o600)
        browser.close()
    print(f"Saved Snowsight session to {STATE}")


if __name__ == "__main__":
    main()
