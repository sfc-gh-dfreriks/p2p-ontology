# 1. Overview

What the Procure to Pay Ontology app is, who it is for, and the story it tells.

---

## The problem

Procure-to-pay does not live in one system. Meridian Industrial, the synthetic
manufacturer in this demo, runs SAP ECC and S/4HANA side by side across four
company codes (1000 US, 1200 Mexico, 2000 Germany, 2200 China) and six plants
(Detroit, Charlotte, Monterrey, Stuttgart, Leipzig, Suzhou). The same supplier
appears under several ERP vendor numbers; contracts sit in the procurement suite;
invoices arrive through an AP automation tool; payments leave from a bank file.

Each system answers its own question well. None of them answers the one a
procurement director asks when a supplier wobbles: *what do we lose, where, when,
and what can we do about it without breaking a contract or paying a sanctioned
party?* That needs the relationships between the documents, and those
relationships are usually re-derived from column names in every report.

## The answer

The app keeps those relationships in one governed place: the **Procure to Pay**
domain in Snowflake Business Ontology. It holds 22 concepts
(16 entities, 3 metrics, 3 dimensions), 33 relationships and 17 representations
that link concepts to the Snowflake views holding their data, plus 4 Action nodes
that define the S/4HANA changes the business may make. With the Actions the
domain has 26 nodes and 37 relationships.

Every page reads its inputs by walking that domain. No page names a table.

## The story

| Element | Value |
|---|---|
| Company | Meridian Industrial (synthetic; SAP ECC + S/4HANA) |
| Golden suppliers | 261 (231 carry PO spend in the scenario network) |
| Spend | $407.30M over 24 months, $15.37M a month through the network |
| Plants · company codes | 6 · 4 |
| Headline event | Crescent Pacific Components Inc. — the highest-spend supplier rated HIGH risk — fails for 45 days |
| Exposure | $2.78M of supply value at risk (18.1% of monthly network spend), $6.18M financial exposure |
| Recovery | 6 Electric-motor lines rerouted to Baja Allied Components under 3 existing contracts; $4.43M open AP payment-blocked; 100% covered |
| Execution | change request raised by Elena Ruiz (Category Manager), approved by Marcus Webb (Procurement Director), posted to a simulated S/4HANA: 6 purchase orders, 43 PO items flagged for deletion, 4 payment blocks; reversible |

## Pages

| Page | Route | Purpose |
|---|---|---|
| Ontology | `#model` | The governed domain: graph, definitions, relationships, representations, history |
| Executive Dashboard | `#overview` | Procure-to-pay pulse, the domain and the spend network |
| Snowflake Ontology Details | `#snowflake` | Placeholder for Snowsight screenshots of the domain |
| Ask Cortex | `#ask` | Questions across procure-to-pay, grounded in the domain, operations, the thread and every scenario |
| Guided Demo | `#demo` | Eight steps through the Crescent Pacific failure to the S/4HANA writeback |
| Scenario Studio | `#scenario` | Five event types; eight presets |
| Ripple Map | `#ripple` | Supplier → plant → company code, one lane at a time |
| Mitigation & Recovery | `#mitigation` | Reroutes to contracted alternates, payment blocks, what cannot be covered |
| Execute in S/4HANA | `#execute` | The plan as governed S/4HANA changes with a second-person approval |
| Digital Thread | `#thread` | Requisition to payment for a PO line; Supplier 360 watchlist |

## What is real and what is not

| Element | Status |
|---|---|
| Business Ontology domain, relationships, representations, Action nodes | Real, governed in Snowflake |
| Procure-to-pay data (POs, receipts, invoices, payments, contracts, suppliers) | Synthetic, in `MFG_PROCURE_TO_PAY` |
| Scenario figures | Computed deterministically by the engine from that data |
| AI briefings and Ask Cortex | Live `AI_COMPLETE` over the computed figures; wording varies run to run |
| S/4HANA | Simulated in `MFG_PROCURE_TO_PAY.S4_WRITEBACK`; no real S/4HANA connection |

Next: [architecture](02-architecture.md).
