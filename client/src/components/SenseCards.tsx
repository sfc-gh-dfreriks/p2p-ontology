import { STATIC } from "../lib/api";
import type { ReactNode } from "react";

// Small building blocks shared by the three Cortex Sense pages, in the app's sky / slate style.

export function Card({ title, subtitle, right, children, className = "" }: {
  title: string; subtitle?: string; right?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={`rounded-lg border border-gray-200 bg-white p-4 ${className}`}>
      <div className="mb-3 flex items-start gap-3">
        <div className="flex-1">
          <h2 className="text-sm font-bold text-slate-800">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-3xl font-bold text-slate-800">{value}</div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

/** Shown instead of a page when there is no live connection (public build, Native App) or the call failed. */
export function SenseUnavailable({ error }: { error: string }) {
  return (
    <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-4 text-sm text-slate-600">
      <div className="font-semibold text-slate-800">Cortex Sense</div>
      <p className="mt-1">{error}</p>
      <p className="mt-2 text-xs text-slate-500">The Cortex Sense context reads the procure-to-pay views and the semantic view, grounds agents in
        them, and proposes new concepts to the governed Procure to Pay domain as drafts. Its status, drafts and lookups are read live
        and are not part of this snapshot.</p>
    </div>
  );
}

/** Public build and Native App: the page shows a snapshot of the live context, so say when it was taken. */
export function SnapshotBanner({ bakedAt }: { bakedAt?: string }) {
  if (!STATIC) return null;
  const when = bakedAt ? new Date(bakedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "an earlier date";
  return (
    <div className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
      Snapshot of the live Cortex Sense context, taken {when}. Run the app locally for the live context and to ask
      Sense your own questions.
    </div>
  );
}
