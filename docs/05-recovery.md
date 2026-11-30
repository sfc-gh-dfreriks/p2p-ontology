# 5. Mitigation and recovery

How the recovery plan is built (`server/src/services/mitigate.ts`), and how it
becomes governed S/4HANA changes.

---

## The rule

A lost material-group line can move only to a supplier that already **holds a
contract for the same material group** (Purchase Order Line *is released against*
Contract; Contract *covers* Material Group), inside that contract's **headroom**.
Headroom is 1.3 × the alternate's peak month in 24 months, less its run rate.

Allocation is greedy by value at risk: the most valuable lost line picks first.
Alternates are ranked: contract in the same company code first (no new legal
entity onboarding), then lowest risk, highest OTIF, cheapest contract price.
Headroom is consumed across lines, so two lines cannot spend it twice. A line may
split over at most two alternates.

Payment blocks are set where the situation demands it: `SUPPLIER_FAILURE` for a
failed supplier's open AP, `SANCTIONS` for a sanctions hit.

## Two kinds of "cannot be covered"

- **No contracted alternate** — nobody else holds a contract for the material
  group, or the only ones are sanctioned or caught in the same event: source a new one.
- **No headroom** — alternates exist but are full: expand the contract or spot-buy.

## The headline plan: Crescent Pacific

| Plant | Material group | Protected | Contract | Headroom left after |
|---|---|---|---|---|
| Monterrey (1200) | Electric motors | $648K | 4600500014 | $3.08M/mo |
| Leipzig (2100) | Electric motors | $545K | 4600500014 | $2.58M/mo |
| Detroit (1000) | Electric motors | $544K | 4600000013 | $3.17M/mo |
| Charlotte (1100) | Electric motors | $478K | 4600000013 | $2.74M/mo |
| Stuttgart (2000) | Electric motors | $305K | 4600500014 | $2.31M/mo |
| Suzhou (2200) | Electric motors | $265K | 4600500031 | $3.43M/mo |

All six lines go to Baja Allied Components Co., Ltd. (CN, LOW risk): $2.53M a month
and $1.75M of open commitments move. **100% of $2.78M is protected**, nothing is
left uncovered, and Crescent Pacific's **$4.43M open AP is payment-blocked** in
company codes 1000, 1200, 2000 and 2200.

The plan's caveats, shown on the page:

- Allocation is greedy by value at risk, not a proven optimum.
- Alternate headroom = 1.3 × the supplier's peak month in 24 months, less its run rate.
- Part qualification and lead time at the alternate are not modelled.

The risk the plan reveals: every motor line now depends on one alternate. Running
the **Baja Allied Components** preset shows that its own failure puts $1.97M at risk.

## Other presets

| Preset | Reroutes | Payment blocks | Protected | Not covered |
|---|---|---|---|---|
| China ports event | 82 | 0 | 99.7% | 0 lines |
| Germany port strike | 68 | 0 | 43.5% | 20 lines |
| Copper +25% | 30 (to contracted prices) | 0 | 73.3% ($1.24M avoided) | — |
| Steel +15% | 16 | 0 | 33.4% | — |
| Invoice capture outage | 0 | 0 | 0% — the response is operational | 5 company-code items |
| Sanctions: Falcon Precision Metals | 1 | 1 | 100% | 0 |

## AI on top

**Brief me** and the follow-up questions on Mitigation & Recovery send the computed
result and plan to `AI_COMPLETE` (`reason.ts`). The model explains and ranks; it is
not asked to compute. Its wording varies by run; the figures do not.

## From plan to S/4HANA

**Execute in S/4HANA →** carries the plan to the governed writeback. The baked
Crescent Pacific change request holds 53 items, 52 eligible: 6 purchase orders with
Baja Allied against its contracts, 43 PO items of Crescent Pacific flagged for
deletion, and 4 payment blocks (one per company code). Posting writes 52 OData-shaped
calls and 57 change documents. See [09 — S/4HANA writeback](09-s4-writeback.md).

Next: [the digital thread](06-digital-thread.md).
