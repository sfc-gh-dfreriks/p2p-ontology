# 4. The scenario engine

How a disruption is propagated across the spend network (`server/src/services/scenario.ts`).

---

## The network

Built by `tools/export_ontology_network.py` by walking the domain: 74 nodes
(64 supplier nodes, 6 plants, 4 company codes) and 307 flows (supply flows from
supplier to plant, split into material-group lines, and payables flows from plant
to company code). 231 suppliers carry spend; the 57 that make up 95% of it are
nodes in their own right and the long tail is rolled up into one node per country,
so every dollar is still counted. Monthly spend through the network is $15.37M,
with $19.82M of open commitments and $20.30M of unpaid invoices.

Two material groups are single-source: MRO-TOOL and SV-IT.

## The model

| Hop | Nodes | What is computed |
|---|---|---|
| 0 | the disrupted suppliers (or, for an invoice capture outage, the company codes whose AP intake stops) | impairment = severity |
| 1 | plants, via supply flows | each material-group line loses `impactFactor` of its monthly value once the spend-category buffer runs out |
| 2 | company codes, via payables flows | open commitments stuck with the supplier, unpaid invoices, early-payment discounts at risk |

```
daysAtRisk  = max(0, duration - buffer_days)
valueAtRisk = monthly_value x impactFactor x daysAtRisk / 30
```

Continuity buffers per spend category: Components 12 days, Raw materials 18,
Packaging 25, MRO 30, Services 5.

## Five event types

| Kind | What happens |
|---|---|
| supplier | the supplier loses `severity` of its supply for the duration |
| sanctions | buying stops (100%) and payments must be blocked |
| country | every supplier in the country loses `severity` of its supply |
| price | no supply is lost; spend and open commitments reprice; on-contract lines pass through 25% |
| capture | AP intake stops at the company codes: invoice backlog, discounts lost, late payments |

## Presets and their baked results

| Preset | Days | Value at risk | % of network | Protected |
|---|---|---|---|---|
| Crescent Pacific Components Inc. fails (live, pulse) | 45 | $2.78M | 18.1% | 100% |
| Sanctions: Falcon Precision Metals GmbH (live, pulse) | 90 | $5K | 0.0% | 100% |
| Country event — China ports and trade disruption | 30 | $1.28M | 8.3% | 99.7% |
| Germany port and rail strike | 21 | $255K | 1.7% | 43.5% |
| Copper price shock +25% | 90 | $1.69M | 11.0% | 73.3% |
| Steel price shock +15% | 90 | $64K | 0.4% | 33.4% |
| Invoice capture outage — all company codes | 10 | $52K | 0.3% | 0% (operational response) |
| Supplier failure — Baja Allied Components | 45 | $1.97M | 12.8% | 100% |

The two live presets come from the pulse (`operations.presets` in
`data/p2p_thread.json`): the highest-spend HIGH-risk supplier and the sanctions hit.

## The headline: Crescent Pacific fails for 45 days

- Origin: one supplier node, 100% for 45 days; Components buffer 12 days, so 33
  days at risk.
- Hop 1: six Electric-motor (CP-MOTOR) lines into all six plants — Monterrey
  $648K, Leipzig $545K, Detroit $544K, Charlotte $478K, Stuttgart $305K, Suzhou $265K.
- Hop 2: all four company codes carry the commitments and AP.
- Totals: **$2.78M supply value at risk (18.1%)**, $1.75M open commitments and
  $4.43M unpaid invoices at risk, **$6.18M financial exposure**.

## Results are grouped by response

Scenario Studio buckets the result by the response each item needs rather than by
size, so a reader knows who has to act.

Next: [recovery](05-recovery.md).
