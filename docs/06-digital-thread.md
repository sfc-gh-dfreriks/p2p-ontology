# 6. The digital thread

Requisition to payment for any purchase order line, and the Supplier 360 watchlist
(`tools/export_thread.py`, `server/src/services/thread.ts`, page `#thread`).

---

## The thread, as governed relationships

```
Requisition -is converted to-> Purchase Order Line -is released against-> Contract <-awards- Sourcing Event
Goods Receipt -receives-> Purchase Order Line <-bills- Supplier Invoice <-is posted as- Invoice Capture
AP Open Item -is open for-> Supplier Invoice <-settles- Payment
Purchase Order Line -is placed with-> Supplier, -is ordered for-> Plant -belongs to-> Company Code
```

Every query starts from a governed concept and reads the objects the steward linked
to it as representations; the exporter names no table.

## What it holds

| Part | Content |
|---|---|
| classes | 18 concepts with parent (IS_A), kind and instance counts — 24,703 PO lines, 23,019 requisitions, 24,504 goods receipts, 23,804 supplier invoices, 24,112 invoice captures, 15,110 payments, 1,345 AP open items, 112 contracts, 130 sourcing events |
| relations | 11 governed relationships with row counts (e.g. 21,619 requisition → PO line edges, 14,972 PO line → contract) |
| chains | 379 PO lines worth tracing: 80 completed, 80 high-risk supplier, 80 open commitment, 80 invoice exception, 43 duplicate invoice, 16 sanctioned supplier |
| trace | per indexed PO line: its requisition, contract, sourcing event, goods receipts and invoices |
| suppliers | Supplier 360 for a 60-supplier watchlist: risk, spend, open exposure, invoice quality |
| operations | the dashboard pulse: KPIs, by company code, exception causes, live presets |

## The pulse (Executive Dashboard)

| KPI | Value |
|---|---|
| Spend (24 months) | $407.30M |
| On contract | 58.1% ($47.06M maverick) |
| Supplier OTIF | 76.6% |
| Invoices · first-pass match · touchless | 23,804 · 82.6% · 58.9% |
| Paid on time | 91.3% |
| Discounts captured · lost | $528K · $544K |
| Duplicate invoices | 43 ($823K) |
| Open AP · overdue | $20.29M · $4.54M |
| HIGH-risk spend · sanctioned suppliers | $68.75M · 2 |

Largest exception cause: no goods receipt (NO_GR) — 2,184 invoices, $30.24M, 8.3
days on average.

## Using it

Pick a reason chip (e.g. **Duplicate invoice · 43**), pick a PO line, and the page
draws every document before and after it. **Analyse this PO line** sends that trace
to `AI_COMPLETE` as facts. The **Supplier 360 watchlist** tab ranks suppliers by
risk with spend, open commitment, open AP and invoice quality side by side.

Next: [the agent](07-agent.md).
