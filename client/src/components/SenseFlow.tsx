import { useMemo } from "react";
import type { SenseStatus, SenseDrafts } from "../lib/api";

// The hero of the Cortex Sense page: what Sense reads on the left, what it builds in the middle, what it proposes on
// the right. Every label comes from the live context (scope, build status, drafts); nothing here is illustrative.
// Pulses only move while the build is ready or running, and stop for prefers-reduced-motion.

const W = 1100, H = 450;
const CORE = { x: 560, y: 215, r: 78 };

const STATE_COLOR: Record<string, string> = { ready: "#059669", building: "#0284c7", finalizing: "#0284c7", queued: "#d97706", failed: "#e11d48" };

export function SenseFlow({ status, drafts, onSource, onDrafts }: {
  status: SenseStatus; drafts: SenseDrafts | null; onSource?: (fqn: string) => void; onDrafts?: () => void;
}) {
  const sources = status.scope?.sources ?? [];
  const tiles = useMemo(() => {
    // the semantic view first, then the views; long scopes collapse into a "+N more" tile
    const sorted = [...sources].sort((a, b) => (a.source === "semantic_views" ? -1 : b.source === "semantic_views" ? 1 : a.pattern.localeCompare(b.pattern)));
    const max = 11;
    const shown = sorted.slice(0, sorted.length > max ? max - 1 : max);
    const rest = sorted.length - shown.length;
    return { shown, rest };
  }, [sources]);
  const n = tiles.shown.length + (tiles.rest ? 1 : 0);
  const gap = Math.min(34, (H - 90) / Math.max(n, 1));
  const top = Math.max(56, CORE.y - ((n - 1) * gap) / 2);
  const groupOk = (src: string) => status.sources.find((s) => s.name === src)?.status;
  const moving = ["ready", "building", "finalizing"].includes(status.state);
  const created = drafts?.terms.filter((t) => !t.edit) ?? [];
  const edits = drafts?.terms.filter((t) => t.edit) ?? [];
  const right = [...created.slice(0, 5).map((t) => ({ name: t.name, kind: t.kind, edit: false })),
                 ...edits.slice(0, 2).map((t) => ({ name: t.name, kind: t.kind, edit: true }))];
  const rgap = 38, rtop = 58;
  const stateColor = STATE_COLOR[status.state] ?? "#64748b";

  return (
    <div className="overflow-hidden rounded-lg border border-gray-200 bg-gradient-to-br from-slate-900 via-slate-900 to-sky-950">
      <style>{`
        @keyframes sense-dash { to { stroke-dashoffset: -40; } }
        @keyframes sense-pulse { 0% { r: 78; opacity: .55 } 100% { r: 118; opacity: 0 } }
        @keyframes sense-fade { from { opacity: 0; transform: translateX(-8px) } to { opacity: 1; transform: none } }
        .sense-flow { stroke-dasharray: 4 6; animation: sense-dash 1.6s linear infinite; }
        .sense-ring { animation: sense-pulse 2.4s ease-out infinite; }
        .sense-out { animation: sense-fade .6s ease-out both; }
        @media (prefers-reduced-motion: reduce) { .sense-flow, .sense-ring, .sense-out { animation: none; } }
      `}</style>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img"
        aria-label={`Cortex Sense reads ${sources.length} sources, ${status.verdict.toLowerCase()} and proposes ${created.length} new concepts`}>
        <defs>
          <radialGradient id="sense-core" cx="50%" cy="45%" r="60%">
            <stop offset="0%" stopColor="#38bdf8" /><stop offset="100%" stopColor="#0c4a6e" />
          </radialGradient>
        </defs>

        <text x={30} y={26} fill="#94a3b8" fontSize={11} fontWeight={600} letterSpacing={1.2}>WHAT SENSE READS</text>
        <text x={CORE.x} y={26} fill="#94a3b8" fontSize={11} fontWeight={600} letterSpacing={1.2} textAnchor="middle">WHAT IT BUILDS</text>
        <text x={W - 30} y={26} fill="#94a3b8" fontSize={11} fontWeight={600} letterSpacing={1.2} textAnchor="end">WHAT IT PROPOSES</text>

        {/* sources -> core */}
        {tiles.shown.map((s, i) => {
          const y = top + i * gap;
          const ok = groupOk(s.source);
          const sv = s.source === "semantic_views";
          return (
            <g key={s.pattern} className="cursor-pointer" onClick={() => onSource?.(s.pattern)}>
              <path d={`M 250 ${y} C 380 ${y}, 420 ${CORE.y}, ${CORE.x - CORE.r} ${CORE.y}`} fill="none"
                stroke={sv ? "#a78bfa" : "#38bdf8"} strokeOpacity={0.45} strokeWidth={1.5} className={moving ? "sense-flow" : ""}
                style={{ animationDelay: `${(i * 0.13).toFixed(2)}s` }} />
              <rect x={30} y={y - 13} width={220} height={26} rx={6} fill={sv ? "#4c1d95" : "#0f2a44"} stroke={ok === "failed" ? "#e11d48" : "#1e3a5f"} />
              <circle cx={44} cy={y} r={4} fill={ok === "succeeded" ? "#34d399" : ok === "failed" ? "#fb7185" : "#64748b"} />
              <text x={56} y={y + 4} fill="#e2e8f0" fontSize={11} fontFamily="ui-monospace, monospace">
                {(s.pattern.split(".").pop() ?? s.pattern).slice(0, 26)}
              </text>
            </g>
          );
        })}
        {tiles.rest > 0 && (
          <g>
            <rect x={30} y={top + tiles.shown.length * gap - 13} width={220} height={26} rx={6} fill="none" stroke="#1e3a5f" strokeDasharray="3 3" />
            <text x={140} y={top + tiles.shown.length * gap + 4} fill="#94a3b8" fontSize={11} textAnchor="middle">+{tiles.rest} more views</text>
          </g>
        )}

        {/* core */}
        {moving && <circle cx={CORE.x} cy={CORE.y} r={CORE.r} fill="none" stroke="#38bdf8" strokeWidth={2} className="sense-ring" />}
        <circle cx={CORE.x} cy={CORE.y} r={CORE.r} fill="url(#sense-core)" stroke="#7dd3fc" strokeOpacity={0.6} />
        <text x={CORE.x} y={CORE.y - 14} fill="#fff" fontSize={16} fontWeight={700} textAnchor="middle">Cortex Sense</text>
        <text x={CORE.x} y={CORE.y + 6} fill="#e0f2fe" fontSize={10.5} textAnchor="middle">meaning · joins · rules</text>
        <text x={CORE.x} y={CORE.y + 22} fill="#e0f2fe" fontSize={10.5} textAnchor="middle">example questions</text>
        <rect x={CORE.x - 46} y={CORE.y + 32} width={92} height={18} rx={9} fill={stateColor} />
        <text x={CORE.x} y={CORE.y + 45} fill="#fff" fontSize={10} fontWeight={700} textAnchor="middle">{status.state.replace("_", " ").toUpperCase()}</text>
        <text x={CORE.x} y={CORE.y + CORE.r + 26} fill="#94a3b8" fontSize={10.5} textAnchor="middle">
          {status.progress.total ? `${status.progress.done} of ${status.progress.total} source groups built` : status.verdict}
        </text>

        {/* core -> agents (grounded context) */}
        <path d={`M ${CORE.x} ${CORE.y + CORE.r} L ${CORE.x} ${H - 40}`} stroke="#34d399" strokeOpacity={0.5} strokeWidth={1.5}
          className={moving ? "sense-flow" : ""} fill="none" />
        <rect x={CORE.x - 110} y={H - 40} width={220} height={26} rx={6} fill="#064e3b" />
        <text x={CORE.x} y={H - 23} fill="#d1fae5" fontSize={11} textAnchor="middle">grounded context for every agent</text>

        {/* core -> proposals */}
        {right.map((d, i) => {
          const y = rtop + i * rgap;
          return (
            <g key={d.name} className="sense-out cursor-pointer" style={{ animationDelay: `${0.3 + i * 0.12}s` }} onClick={onDrafts}>
              <path d={`M ${CORE.x + CORE.r} ${CORE.y} C 720 ${CORE.y}, 740 ${y}, 820 ${y}`} fill="none"
                stroke={d.edit ? "#fbbf24" : "#38bdf8"} strokeOpacity={0.5} strokeWidth={1.5} strokeDasharray="3 4" />
              <rect x={820} y={y - 14} width={250} height={28} rx={14} fill="none" stroke={d.edit ? "#fbbf24" : "#7dd3fc"} strokeDasharray="4 3" />
              <text x={836} y={y + 4} fill="#f1f5f9" fontSize={11}>{d.edit ? "✎ " : "+ "}{d.name.slice(0, 26)}</text>
              <text x={1060} y={y + 4} fill="#94a3b8" fontSize={9} textAnchor="end">{d.kind?.toLowerCase()}</text>
            </g>
          );
        })}
        {drafts && (
          <g className="cursor-pointer" onClick={onDrafts}>
            <text x={W - 30} y={rtop + right.length * rgap - 6} fill="#7dd3fc" fontSize={11} textAnchor="end">
              {created.length} new concepts · {edits.length} edits — waiting for a steward →
            </text>
          </g>
        )}
        <g>
          <rect x={820} y={H - 70} width={250} height={44} rx={8} fill="#0f2a44" stroke="#1e3a5f" />
          <text x={945} y={H - 50} fill="#e2e8f0" fontSize={12} fontWeight={700} textAnchor="middle">
            {status.domain} domain
          </text>
          <text x={945} y={H - 35} fill="#94a3b8" fontSize={10} textAnchor="middle">
            {drafts ? `${drafts.published.nodes} governed concepts · steward approves` : "governed concepts"}
          </text>
        </g>
      </svg>
    </div>
  );
}
