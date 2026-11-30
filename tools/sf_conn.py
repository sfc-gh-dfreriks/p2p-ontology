"""Snowflake connection for the exporters, from ~/.snowflake/connections.toml."""
import pathlib


def _default_name(cfg):
    import os
    return os.environ.get("SNOWFLAKE_CONNECTION_NAME") or cfg.get("default_connection_name") or "default"


def conn_params(name=None):
    try:
        import tomllib
    except ModuleNotFoundError:
        import tomli as tomllib
    p = pathlib.Path.home() / ".snowflake" / "connections.toml"
    cfg = tomllib.loads(p.read_text())
    # connections.toml keeps entries at the top level, not under [connections].
    c = dict(cfg.get("connections", cfg)[name or _default_name(cfg)])
    if "private_key_path" in c:
        c["private_key_file"] = str(pathlib.Path(c.pop("private_key_path")).expanduser())
    c.setdefault("warehouse", "COMPUTE_WH")
    c["database"], c["schema"] = "MFG_PROCURE_TO_PAY", "ONTOLOGY"
    return c


def connect(name=None):
    import snowflake.connector
    return snowflake.connector.connect(**conn_params(name))
