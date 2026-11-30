# Procure to Pay Ontology

A Snowflake Native App: the Procure to Pay Ontology React app on Snowpark Container Services. It shows the
governed **Procure to Pay** domain in Snowflake Business Ontology (22 concepts, 4 Action nodes, typed
relationships and representations) and everything built on it: the executive dashboard, the Crescent Pacific
guided demo, Scenario Studio with eight presets, the Ripple Map, Mitigation & Recovery, the governed S/4HANA
writeback, and the requisition-to-payment digital thread.

**What is inside:** a snapshot of every page's data (the same snapshot as the public demo). The app reads no
tables, needs no warehouse and sends nothing out of the account. Ask Cortex shows the pre-computed answer for
each preset view, and Execute in S/4HANA shows a worked example; live questions, custom scenarios and the
writeback need the full deployment from the source repository. All company, supplier and transaction data is
synthetic (Meridian Industrial).

## After installing

```sql
GRANT CREATE COMPUTE POOL, BIND SERVICE ENDPOINT ON ACCOUNT TO APPLICATION <app>;
CALL <app>.CORE.VERSION_INIT();      -- starts the service (about 2 minutes)
CALL <app>.CORE.APP_URL();           -- the web UI
CALL <app>.CORE.GET_SERVICE_STATUS();
CALL <app>.CORE.SUSPEND_SERVICE();   -- stop the compute pool when not in use
CALL <app>.CORE.RESUME_SERVICE();
```

Source and documentation: https://github.com/sfc-gh-dfreriks/p2p-ontology
Public demo: https://sfc-gh-dfreriks.github.io/p2p-ontology/
