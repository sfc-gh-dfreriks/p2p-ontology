/**
 * The fixed preset scenarios. Scenario Studio lists them after the live presets
 * (operations.presets in data/p2p_thread.json: the high-risk supplier failure and
 * the sanctions hit), and the domain-wide Ask Cortex runs every one of them.
 */
export const STATIC_PRESETS = [
  { id: "country-cn", label: "Country event — China ports and trade disruption",
    kind: "country", targets: ["CN"], severity: 0.6, durationDays: 30,
    blurb: "Every Chinese supplier loses 60% of its supply for a month: Suzhou and the " +
           "component lanes into Europe feel it first." },
  { id: "port-strike-de", label: "Germany port and rail strike",
    kind: "country", targets: ["DE"], severity: 0.4, durationDays: 21,
    blurb: "German suppliers deliver at 60% for three weeks; Stuttgart and Leipzig lean on " +
           "contracted alternates elsewhere." },
  { id: "price-copper", label: "Copper price shock +25%",
    kind: "price", targets: ["RM-COPPER"], severity: 0.25, durationDays: 90,
    blurb: "No supply is lost; off-contract copper reprices in full. Moving it onto " +
           "contracted prices avoids most of the increase." },
  { id: "price-steel", label: "Steel price shock +15%",
    kind: "price", targets: ["RM-STEEL"], severity: 0.15, durationDays: 90,
    blurb: "Steel spend reprices for a quarter; on-contract lines pass through only a quarter " +
           "of the increase." },
  { id: "capture-outage", label: "Invoice capture outage — all company codes",
    kind: "capture", targets: ["ALL"], severity: 1, durationDays: 10,
    blurb: "AP automation is down for 10 days: invoices pile up, discounts lapse and " +
           "payments go late. Nothing to reroute — the response is operational." },
  { id: "supplier-topspend", label: "Supplier failure — Baja Allied Components",
    kind: "supplier", targets: ["SUP-229087916"], severity: 1, durationDays: 45,
    blurb: "The largest low-risk supplier fails: risk scores do not protect concentrated spend." },
];
