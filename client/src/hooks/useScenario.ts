import { useCallback, useEffect, useMemo, useState } from "react";
import {
  api, type Disruption, type MitigationPlan, type Preset,
  type ScNetwork, type ScenarioResult,
} from "../lib/api";

/**
 * Shared scenario state for the Studio, Ripple and Mitigation pages.
 *
 * Held in a module-level store rather than React context so a scenario survives
 * navigation between the three pages. Running a disruption in the Studio and then
 * losing it on the way to the Ripple view would make the section unusable, and
 * threading context through the existing switch-based router would mean rewriting
 * the app shell for one feature.
 */

interface Store {
  disruption: Disruption | null;
  result: ScenarioResult | null;
  plan: MitigationPlan | null;
  error: string | null;
  running: boolean;
}

let store: Store = {
  disruption: null, result: null, plan: null, error: null, running: false,
};
const listeners = new Set<() => void>();

function set(patch: Partial<Store>) {
  store = { ...store, ...patch };
  listeners.forEach((l) => l());
}

export const DEFAULT_DISRUPTION: Disruption = {
  kind: "supplier", targets: ["SUP-186893310"], severity: 1, durationDays: 45,
  label: "Crescent Pacific Components Inc. fails",
};

export function useScenario() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);

  const run = useCallback(async (d: Disruption) => {
    set({ running: true, error: null, disruption: d });
    try {
      const { result, plan } = await api.scSimulate(d);
      set({ result, plan, running: false });
    } catch (e: any) {
      set({ error: String(e?.message || e), running: false, result: null, plan: null });
    }
  }, []);

  const reset = useCallback(() => {
    set({ disruption: null, result: null, plan: null, error: null });
  }, []);

  return { ...store, run, reset };
}

/** Network, presets and derived lookups. Fetched once and cached module-wide. */
let netCache: ScNetwork | null = null;
let presetCache: Preset[] | null = null;

export function useNetwork() {
  const [net, setNet] = useState<ScNetwork | null>(netCache);
  const [presets, setPresets] = useState<Preset[] | null>(presetCache);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let dead = false;
    if (!netCache) {
      api.scNetwork()
        .then((n) => { netCache = n; if (!dead) setNet(n); })
        .catch((e) => { if (!dead) setError(String(e.message || e)); });
    }
    if (!presetCache) {
      api.scPresets()
        .then((p) => { presetCache = p; if (!dead) setPresets(p); })
        .catch(() => { /* presets are a convenience, not required */ });
    }
    return () => { dead = true; };
  }, []);

  /**
   * Single points of failure: supplier nodes that are the only contracted source of a
   * material group (no alternate holds a contract for it). A disruption there has no
   * structural fallback — a property of the network, not of any one scenario.
   */
  const spof = useMemo(() => {
    const s = new Set<string>();
    if (!net) return s;
    const single = new Set(net.totals.single_source_groups ?? []);
    for (const f of net.flows) {
      if (f.flow_type !== "Supply") continue;
      if ((f.lines ?? []).some((l) => single.has(l.material_group))) s.add(f.source_id);
    }
    return s;
  }, [net]);

  return { net, presets, error, spof };
}

/** Lookups the map and graph both need, keyed for O(1) styling. */
export function useScenarioMaps(result: ScenarioResult | null) {
  return useMemo(() => {
    const affected = new Map(result?.flows.map((f) => [f.flow_id, f]) ?? []);
    const impaired = new Map(
      [...(result?.origin ?? []), ...(result?.impaired ?? [])].map((n) => [n.node_id, n]));
    return { affected, impaired };
  }, [result]);
}

export const KIND_LABEL: Record<string, string> = {
  supplier: "Supplier failure",
  sanctions: "Sanctions hit",
  country: "Country event",
  price: "Price shock",
  capture: "Invoice capture outage",
};

export const KIND_HINT: Record<string, string> = {
  supplier: "A supplier fails (insolvency, fire, quality stop). Every plant it supplies loses " +
            "that share of supply once the spend-category buffer runs out.",
  sanctions: "A sanctions screening hit: buying must stop at once and open invoices must be " +
             "payment-blocked. Severity is always 100%.",
  country: "A trade, port, weather or political event degrades every supplier in a country by " +
           "the severity, for the duration.",
  price: "A commodity price shock on material groups or categories. No supply is lost; the " +
         "impact is the cost increase on spend and open commitments.",
  capture: "Invoice capture / AP automation is down at the chosen company codes: invoices pile " +
           "up, discounts lapse and payments go late.",
};
