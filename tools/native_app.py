#!/usr/bin/env python3
"""Ship the app as a Snowflake Native App and an organization listing, per demo account.

The app is the static client build (the baked snapshot, same as the public site) served by nginx on
Snowpark Container Services; see native_app/. Target accounts come from native_app/accounts.local.json
(copy native_app/accounts.example.json); each key is a connection in ~/.snowflake/connections.toml.

    python3 tools/native_app.py build --push us_demo eu_demo   # docker build, push to each account's registry
    python3 tools/native_app.py deploy --target us_demo         # package, version/patch, install, start, status
    python3 tools/native_app.py list --target us_demo           # create/update the organization listing
    python3 tools/native_app.py status --target us_demo
    python3 tools/native_app.py all                             # build+push, deploy and list in every account
"""
import argparse
import json
import pathlib
import subprocess
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parents[1]
NA = ROOT / "native_app"
PKG, APP, LISTING, IMAGE, VERSION = "P2P_ONTOLOGY_PKG", "P2P_ONTOLOGY_APP", "P2P_ONTOLOGY_ORG", "p2p_ontology", "V1"
TITLE = "Procure to Pay Ontology"
DESCRIPTION = (
    "Procure to Pay Ontology (React on Snowpark Container Services): a procure-to-pay risk and recovery app built "
    "entirely on Snowflake Business Ontology. The governed Procure to Pay domain (22 concepts, typed relationships, "
    "representations and 4 Action nodes) drives every page: executive dashboard, guided demo of a high-risk supplier "
    "failure, Scenario Studio (supplier failure, sanctions, country event, price shock, invoice capture outage), "
    "Ripple Map, Mitigation & Recovery with contracted alternates and payment blocks, a governed S/4HANA writeback "
    "with second-person approval, and the requisition-to-payment digital thread. Bundled snapshot of synthetic data; "
    "no setup beyond granting a compute pool and endpoint.")


def cfg():
    f = NA / "accounts.local.json"
    if not f.exists():
        sys.exit(f"missing {f.relative_to(ROOT)}: copy native_app/accounts.example.json and fill in your accounts")
    return json.loads(f.read_text())


def connect(name):
    import snowflake.connector
    try:
        import tomllib
    except ModuleNotFoundError:
        import tomli as tomllib
    c = dict(tomllib.loads((pathlib.Path.home() / ".snowflake" / "connections.toml").read_text())[name])
    if "private_key_path" in c:
        c["private_key_file"] = str(pathlib.Path(c.pop("private_key_path")).expanduser())
    c.pop("database", None), c.pop("schema", None)
    return snowflake.connector.connect(**c)


def rows(cur, sql):
    cur.execute(sql)
    cols = [d[0].lower() for d in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]


def build(push):
    c = cfg()
    local = f"{IMAGE}:latest"
    subprocess.run(["docker", "buildx", "build", "--platform", "linux/amd64", "--load", "-t", local,
                    "-f", str(NA / "Dockerfile"), str(ROOT)], check=True)
    for acct in push:
        remote = f"{c['accounts'][acct]['registry']}/{c['image_repo']}/{IMAGE}:latest"
        subprocess.run(["snow", "spcs", "image-registry", "login", "-c", acct], check=True)
        subprocess.run(["docker", "tag", local, remote], check=True)
        subprocess.run(["docker", "push", remote], check=True)
        print(f"{acct}: pushed {remote}")


def deploy(target, label):
    cur = connect(target).cursor()
    cur.execute(f"CREATE APPLICATION PACKAGE IF NOT EXISTS {PKG} COMMENT = '{TITLE}'")
    cur.execute(f"CREATE SCHEMA IF NOT EXISTS {PKG}.PUBLIC")
    cur.execute(f"CREATE STAGE IF NOT EXISTS {PKG}.PUBLIC.APP_STAGE DIRECTORY = (ENABLE = TRUE)")
    for f in sorted((NA / "app").iterdir()):
        cur.execute(f"PUT 'file://{f}' @{PKG}.PUBLIC.APP_STAGE AUTO_COMPRESS=FALSE OVERWRITE=TRUE")
    if not any(v["version"] == VERSION for v in rows(cur, f"SHOW VERSIONS IN APPLICATION PACKAGE {PKG}")):
        cur.execute(f"ALTER APPLICATION PACKAGE {PKG} REGISTER VERSION {VERSION} USING '@{PKG}.PUBLIC.APP_STAGE' LABEL = %s",
                    (label,))
    else:
        cur.execute(f"ALTER APPLICATION PACKAGE {PKG} ADD PATCH FOR VERSION {VERSION} USING '@{PKG}.PUBLIC.APP_STAGE' "
                    f"LABEL = %s", (label,))
    patch = max(int(v["patch"]) for v in rows(cur, f"SHOW VERSIONS IN APPLICATION PACKAGE {PKG}") if v["version"] == VERSION)
    chans = rows(cur, f"SHOW RELEASE CHANNELS IN APPLICATION PACKAGE {PKG}")
    if not any(VERSION in str(ch.get("versions", "")) for ch in chans if ch.get("name") == "DEFAULT"):
        cur.execute(f"ALTER APPLICATION PACKAGE {PKG} MODIFY RELEASE CHANNEL DEFAULT ADD VERSION {VERSION}")
    cur.execute(f"ALTER APPLICATION PACKAGE {PKG} MODIFY RELEASE CHANNEL DEFAULT "
                f"SET DEFAULT RELEASE DIRECTIVE VERSION = {VERSION} PATCH = {patch}")
    print(f"{target}: {PKG} {VERSION}.{patch} on the DEFAULT release channel")
    if rows(cur, f"SHOW APPLICATIONS LIKE '{APP}'"):
        cur.execute(f"ALTER APPLICATION {APP} UPGRADE USING VERSION {VERSION} PATCH {patch}")
        print(f"{target}: {APP} upgraded")
    else:
        cur.execute(f"CREATE APPLICATION {APP} FROM APPLICATION PACKAGE {PKG} USING VERSION {VERSION} PATCH {patch}")
        print(f"{target}: {APP} created")
    for g in ("GRANT CREATE COMPUTE POOL ON ACCOUNT", "GRANT BIND SERVICE ENDPOINT ON ACCOUNT"):
        cur.execute(f"{g} TO APPLICATION {APP}")
    cur.execute(f"CALL {APP}.CORE.VERSION_INIT()")
    print(f"{target}: version_init -> {cur.fetchone()[0]}")
    status(target, cur)


def status(target, cur=None):
    cur = cur or connect(target).cursor()
    st = "PENDING"
    for _ in range(40):
        cur.execute(f"CALL {APP}.CORE.GET_SERVICE_STATUS()")
        try:
            st = json.loads(cur.fetchone()[0])[0]["status"]
        except Exception:
            st = "PENDING"
        if st == "READY":
            break
        time.sleep(15)
    print(f"{target}: service {st}")
    url = ""
    for _ in range(20):
        cur.execute(f"CALL {APP}.CORE.APP_URL()")
        url = cur.fetchone()[0] or ""
        if "." in url and " " not in url:
            break
        time.sleep(15)
    print(f"{target}: app_url -> https://{url}")
    return st, url


def listing(target):
    c = cfg()
    desc = DESCRIPTION.replace('"', "'")
    manifest = f'''title: "{TITLE}"
description: "{desc}"
organization_profile: "INTERNAL"
organization_targets:
  access:
  - all_internal_accounts: true
  discovery:
  - all_internal_accounts: true
locations:
  access_regions:
  - name: "{c['accounts'][target]['region']}"
approver_contact: "{c['contact']}"
support_contact: "{c['contact']}"
request_approval_type: "REQUEST_AND_APPROVE_OUTSIDE_SNOWFLAKE"
resharing:
  enabled: false
'''
    cur = connect(target).cursor()
    if rows(cur, f"SHOW LISTINGS LIKE '{LISTING}'"):
        cur.execute(f"ALTER LISTING {LISTING} AS $$\n{manifest}$$")
        print(f"{target}: {LISTING} updated")
    else:
        cur.execute(f"CREATE ORGANIZATION LISTING {LISTING} APPLICATION PACKAGE {PKG} AS $$\n{manifest}$$ PUBLISH = TRUE")
        print(f"{target}: {LISTING} created")
    r = rows(cur, f"SHOW LISTINGS LIKE '{LISTING}'")[0]
    print(f"{target}: {LISTING} state={r.get('state')} locator={r.get('uniform_listing_locator')}")
    return r


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", choices=["build", "deploy", "list", "status", "all"])
    ap.add_argument("--target")
    ap.add_argument("--push", nargs="*", default=[])
    ap.add_argument("--label", default="Procure to Pay Ontology")
    a = ap.parse_args()
    accts = list(cfg()["accounts"])
    if a.target and a.target not in accts:
        sys.exit(f"unknown target {a.target}; known: {', '.join(accts)}")
    if a.command == "build":
        build(a.push)
    elif a.command == "all":
        build(accts)
        for t in accts:
            deploy(t, a.label)
            listing(t)
    else:
        if not a.target:
            sys.exit("--target is required")
        {"deploy": lambda: deploy(a.target, a.label), "list": lambda: listing(a.target),
         "status": lambda: status(a.target)}[a.command]()
