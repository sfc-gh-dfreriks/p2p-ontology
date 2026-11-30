import type { ScNode } from "./api";

/** Golden supplier id -> the network node that carries it (a head supplier or a country tail). */
export function supplierNodeIndex(nodes: ScNode[]): Map<string, ScNode> {
  const m = new Map<string, ScNode>();
  for (const n of nodes) for (const s of n.suppliers ?? []) if (!m.has(s)) m.set(s, n);
  return m;
}
