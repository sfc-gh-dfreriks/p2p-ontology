"""Deploy sql/ontology/10_s4_writeback.sql (the simulated S/4HANA writeback) to MFG_PROCURE_TO_PAY.

Procedure bodies contain semicolons, so the file is run with the connector's
execute_string, which splits statements outside $$ ... $$ only.

    python3 tools/deploy_writeback.py
"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from sf_conn import connect  # noqa: E402

SQL = pathlib.Path(__file__).parent.parent / "sql/ontology/10_s4_writeback.sql"


def main():
    con = connect()
    from snowflake.connector.util_text import split_statements
    import io
    cur = con.cursor()
    for stmt, _ in split_statements(io.StringIO(SQL.read_text()), remove_comments=True):
        first = stmt.strip().splitlines()[0][:90]
        try:
            cur.execute(stmt)
        except Exception as e:
            sys.exit(f"ERR {first}\n    {e}")
        row = cur.fetchone() if cur.description else None
        print("ok ", first, "->", str(row[0])[:120] if row else "")
    cur.execute("SELECT CURRENT_USER()")
    user = cur.fetchone()[0]
    for role in ("P2P_RECOVERY_PLANNER", "P2P_RECOVERY_APPROVER"):
        cur.execute(f'GRANT ROLE {role} TO USER "{user}"')
    print("ok  granted P2P_RECOVERY_PLANNER and P2P_RECOVERY_APPROVER to", user)


if __name__ == "__main__":
    main()
