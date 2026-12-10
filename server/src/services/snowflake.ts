// One Snowflake connection for the server's only live calls: AI_COMPLETE for the
// Ask Cortex explanations and scenario reasoning. Everything the pages show is
// read from JSON exported through Business Ontology, so the app runs without it.
//
// Auth is key-pair (SNOWFLAKE_JWT) from SNOWFLAKE_PRIVATE_KEY_PATH. The private
// key never leaves this process.
import path from "node:path";

import snowflake from "snowflake-sdk";

/** Usage watermark (same JSON QUERY_TAG as mfg-use-cases framework/tools/wc_tag.py): every session this server opens
 *  carries it, so the app's queries are attributable in QUERY_HISTORY / QUERY_ATTRIBUTION_HISTORY. IDs only. */
export const QUERY_TAG = JSON.stringify({
  wm: "sf_solutions",
  uc: "p2p_ontology",
  v: process.env.WC_VERSION ?? "1.0.0",
  dep: process.env.WC_DEPLOYMENT_ID ?? "internal",
  cmp: "app_server",
});
// ALTER SESSION takes no binds, so the tag goes in as an escaped literal.
const SET_QUERY_TAG = `ALTER SESSION SET QUERY_TAG = '${QUERY_TAG.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

function resolveHome(p: string): string {
  return p.startsWith("~/") ? path.join(process.env.HOME ?? "", p.slice(2)) : p;
}

let connPromise: Promise<snowflake.Connection> | null = null;
function connect(): Promise<snowflake.Connection> {
  if (connPromise) return connPromise;
  connPromise = new Promise((resolve, reject) => {
    const conn = snowflake.createConnection({
      account: process.env.SNOWFLAKE_ACCOUNT ?? "",
      username: process.env.SNOWFLAKE_USER ?? "",
      authenticator: "SNOWFLAKE_JWT",
      privateKeyPath: resolveHome(process.env.SNOWFLAKE_PRIVATE_KEY_PATH ?? ""),
      role: process.env.SNOWFLAKE_ROLE ?? "ACCOUNTADMIN",
      warehouse: process.env.SNOWFLAKE_WAREHOUSE ?? "COMPUTE_WH",
      database: "SAP_SUPPLY_CHAIN",
      schema: "ONTOLOGY",
      clientSessionKeepAlive: true,
    } as snowflake.ConnectionOptions);
    conn.connect((err) => {
      if (err) return reject(err);
      conn.execute({ sqlText: SET_QUERY_TAG, complete: (tagErr) => (tagErr ? reject(tagErr) : resolve(conn)) });
    });
  });
  // a failed connect must not be cached, or every later request reuses the failure
  connPromise.catch(() => {
    connPromise = null;
  });
  return connPromise;
}

const MAX_ROWS = 500;

/** A session Snowflake has closed (idle timeout, expired token): drop the cached connection and connect again. */
const DEAD = /terminated connection|session (no longer exists|has expired)|authentication token has expired|not connected/i;

export async function runSql(sql: string, binds: snowflake.Binds = []): Promise<{ columns: string[]; rows: unknown[][] }> {
  try {
    return await execute(await connect(), sql, binds);
  } catch (e: any) {
    if (!DEAD.test(String(e?.message ?? e))) throw e;
    connPromise = null;
    return execute(await connect(), sql, binds);
  }
}

function execute(conn: snowflake.Connection, sql: string, binds: snowflake.Binds): Promise<{ columns: string[]; rows: unknown[][] }> {
  return new Promise((resolve, reject) => {
    conn.execute({
      sqlText: sql,
      binds,
      complete: (err, stmt, rows) => {
        if (err) return reject(err);
        const cols = (stmt.getColumns() ?? []).map((c) => c.getName());
        const out = ((rows ?? []) as Record<string, unknown>[])
          .slice(0, MAX_ROWS)
          .map((r) => cols.map((c) => r[c] ?? null));
        resolve({ columns: cols, rows: out });
      },
    });
  });
}
