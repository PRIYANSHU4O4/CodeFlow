"use client";
import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import type { AlgoViz, BarMark, BarsState, GraphState, SeqState, TreeState } from "@/engine/algorithms/types";
import { cx } from "@/components/ui";

const MARK_COLOR: Record<BarMark, string> = { compare: "#f4b860", swap: "#f16b75", sorted: "#35c98a", pivot: "#8b7cff", found: "#35c98a", range: "#41537a", min: "#5eb3ff", active: "#8b7cff", dim: "#222a39" };
const MARK_LABEL: Record<BarMark, string> = { compare: "comparing", swap: "swapping / writing", sorted: "sorted / final", pivot: "pivot", found: "found / best", range: "current range", min: "minimum", active: "active", dim: "ruled out" };

export function SortingVisualizer({ state }: { state: BarsState }) {
  const [sel, setSel] = useState<number | null>(null);
  const { values: v, marks } = state;
  const max = Math.max(1, ...v.map((x) => Math.abs(x))); const hasNeg = v.some((x) => x < 0);
  const W = 640, H = 230, slot = W / Math.max(v.length, 1), bw = Math.min(54, slot * 0.72);
  const base = hasNeg ? H * 0.55 : H - 4; const scale = (hasNeg ? H * 0.5 : H - 26) / max;
  const used = [...new Set(Object.values(marks))] as BarMark[];
  const ptrs = Object.entries(state.pointers ?? {});
  const idx = sel !== null && sel < v.length ? sel : null;
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H + 46}`} className="w-full" role="img" aria-label={`Bars: ${v.join(", ")}`}>
        {state.window && <rect x={state.window[0] * slot + 1} y={2} width={(state.window[1] - state.window[0] + 1) * slot - 2} height={H + 6} rx={6} fill="none" stroke="#8b7cff" strokeWidth={2} strokeDasharray="5 4" />}
        {hasNeg && <line x1={0} x2={W} y1={base} y2={base} stroke="#334056" />}
        {v.map((x, i) => {
          const h = Math.max(3, Math.abs(x) * scale); const m = marks[i]; const cx0 = i * slot + slot / 2;
          const y = x >= 0 ? base - h : base;
          return (
            <g key={i} onClick={() => setSel(i)} className="cursor-pointer" role="button" aria-label={`index ${i}, value ${x}`}>
              <motion.rect x={cx0 - bw / 2} width={bw} rx={4} animate={{ y, height: h, fill: m ? MARK_COLOR[m] : "#5d6b82" }} transition={{ type: "spring", stiffness: 380, damping: 32 }} stroke={idx === i ? "#fff" : "none"} strokeWidth={2} />
              <text x={cx0} y={x >= 0 ? y - 5 : y + h + 13} textAnchor="middle" fill="#e2e8f0" fontSize={13} fontFamily="ui-monospace, monospace">{x}</text>
              <text x={cx0} y={H + 14} textAnchor="middle" fill="#64748b" fontSize={11} fontFamily="ui-monospace, monospace">{i}</text>
            </g>
          );
        })}
        {ptrs.map(([name, i]) => (
          <g key={name}><text x={i * slot + slot / 2 + (ptrs.filter(([, j]) => j === i).findIndex(([n]) => n === name) * 14)} y={H + 34} textAnchor="middle" fill="#8b7cff" fontSize={12} fontWeight={700}>▲{name}</text></g>
        ))}
      </svg>
      {state.rows?.map((r) => (
        <div key={r.label} className="mt-1.5 flex items-center gap-1.5 text-xs">
          <span className="w-14 shrink-0 text-right text-muted">{r.label}</span>
          <div className="flex flex-wrap gap-1">{r.items.length ? r.items.map((it, i) => <span key={i} className="min-w-7 rounded border border-line bg-bg2 px-1.5 py-0.5 text-center font-mono">{it}</span>) : <span className="text-dim">(empty)</span>}</div>
        </div>
      ))}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
        {used.map((m) => <span key={m} className="flex items-center gap-1"><span className="inline-block size-2.5 rounded-sm" style={{ background: MARK_COLOR[m] }} />{MARK_LABEL[m]}</span>)}
      </div>
      <div className="mt-2 min-h-[22px] rounded-md border border-line bg-bg2 px-3 py-1 text-xs text-muted">
        {idx !== null ? <>Inspecting <span className="font-mono text-fg">index {idx}</span>: value <span className="font-mono text-warn">{v[idx]}</span>{marks[idx] ? <> · role: <span className="text-fg">{MARK_LABEL[marks[idx]]}</span></> : " · not highlighted in this step"}</> : "Click any bar to inspect it."}
      </div>
    </div>
  );
}

const NODE_FILL: Record<string, string> = { visited: "#41537a", frontier: "#5eb3ff", current: "#8b7cff", done: "#35c98a", path: "#f4b860" };
export function GraphVisualizer({ state }: { state: GraphState }) {
  const pos = Object.fromEntries(state.nodes.map((n) => [n.id, n]));
  const [sel, setSel] = useState<string | null>(null);
  const eKey = (a: string, b: string) => [a, b].sort().join("-");
  return (
    <div>
      {state.structure && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="w-28 shrink-0 text-muted">{state.structure.name}:</span>
          {state.structure.items.length ? state.structure.items.map((it, i) => <motion.span layout key={it + i} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} className={cx("rounded border px-1.5 py-0.5 font-mono", i === 0 ? "border-accent bg-accent/15" : "border-line bg-bg2")}>{it}</motion.span>) : <span className="text-dim">(empty)</span>}
        </div>
      )}
      <svg viewBox="0 0 600 340" className="w-full" role="img" aria-label="Graph">
        {state.edges.map((e) => {
          const a = pos[e.from], b = pos[e.to]; const st = state.edgeState[eKey(e.from, e.to)];
          const col = st === "path" ? "#f4b860" : st === "tree" ? "#35c98a" : st === "active" ? "#8b7cff" : "#334056";
          return (
            <g key={e.from + e.to}>
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={col} strokeWidth={st ? 3.5 : 2} className={st === "active" ? "flow-dash" : undefined} />
              <rect x={(a.x + b.x) / 2 - 11} y={(a.y + b.y) / 2 - 9} width={22} height={18} rx={4} fill="#11151d" />
              <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 + 4} textAnchor="middle" fill="#94a3b8" fontSize={12}>{e.w}</text>
            </g>
          );
        })}
        {state.nodes.map((n) => {
          const st = state.nodeState[n.id];
          return (
            <g key={n.id} onClick={() => setSel(n.id)} className="cursor-pointer" role="button" aria-label={`node ${n.id}`}>
              <motion.circle cx={n.x} cy={n.y} r={22} animate={{ fill: st ? NODE_FILL[st] : "#1b2230" }} stroke={sel === n.id ? "#fff" : st === "current" ? "#c4baff" : "#334056"} strokeWidth={sel === n.id || st === "current" ? 3 : 2} />
              <text x={n.x} y={n.y + 5} textAnchor="middle" fill="#fff" fontSize={15} fontWeight={700}>{n.id}</text>
              {state.labels[n.id] !== undefined && <text x={n.x} y={n.y + 41} textAnchor="middle" fill="#f4b860" fontSize={13} fontFamily="ui-monospace, monospace">{state.labels[n.id]}</text>}
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">
        {[["frontier", "discovered"], ["current", "current"], ["done", "finished"], ["path", "final path"]].map(([k, l]) => <span key={k} className="flex items-center gap-1"><span className="inline-block size-2.5 rounded-full" style={{ background: NODE_FILL[k] }} />{l}</span>)}
      </div>
      <div className="mt-2 rounded-md border border-line bg-bg2 px-3 py-1 text-xs text-muted">
        {sel ? <>Node <span className="font-mono text-fg">{sel}</span> · neighbours: {state.edges.filter((e) => e.from === sel || e.to === sel).map((e) => `${e.from === sel ? e.to : e.from}(${e.w})`).join(", ")} · state: {state.nodeState[sel] ?? "unvisited"}{state.labels[sel] ? ` · label ${state.labels[sel]}` : ""}</> : "Click a node to inspect it."}
      </div>
    </div>
  );
}

const TREE_FILL: Record<string, string> = { idle: "#1b2230", active: "#8b7cff", done: "#1d4d3b", waiting: "#41537a", found: "#35c98a" };
export function TreeVisualizer({ state }: { state: TreeState }) {
  const [sel, setSel] = useState<string | null>(null);
  const layout = useMemo(() => {
    const kids: Record<string, typeof state.nodes> = {};
    let root: (typeof state.nodes)[number] | undefined;
    for (const n of state.nodes) { if (n.parent) (kids[n.parent] ??= []).push(n); else root = n; }
    const pos: Record<string, { x: number; y: number }> = {}; let leaf = 0; let maxD = 0;
    const go = (n: (typeof state.nodes)[number], d: number): number => {
      maxD = Math.max(maxD, d);
      const c = kids[n.id] ?? []; let x: number;
      if (!c.length) x = leaf++;
      else {
        const xs = c.map((k) => go(k, d + 1));
        x = c.length === 1 ? (c[0].side === "L" ? xs[0] + 0.5 : c[0].side === "R" ? xs[0] - 0.5 : xs[0]) : (xs[0] + xs[xs.length - 1]) / 2;
      }
      pos[n.id] = { x, y: d }; return x;
    };
    if (root) go(root, 0);
    return { pos, leaves: Math.max(leaf, 1), maxD };
  }, [state]);
  const SX = 66, SY = 62; const W = Math.max(300, layout.leaves * SX + 40), H = (layout.maxD + 1) * SY + 20;
  const minX = Math.min(0, ...Object.values(layout.pos).map((p) => p.x));
  const P = (id: string) => ({ x: (layout.pos[id].x - minX) * SX + 40, y: layout.pos[id].y * SY + 28 });
  const node = state.nodes.find((n) => n.id === sel);
  return (
    <div>
      <svg viewBox={`0 0 ${W + 20} ${H + 10}`} className="mx-auto w-full" style={{ maxHeight: 420 }} role="img" aria-label="Tree">
        {state.nodes.filter((n) => n.parent).map((n) => { const a = P(n.parent!), b = P(n.id); return <line key={"e" + n.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#334056" strokeWidth={2} />; })}
        {state.nodes.map((n) => {
          const p = P(n.id);
          return (
            <g key={n.id} onClick={() => setSel(n.id)} className="cursor-pointer" role="button" aria-label={n.label}>
              <motion.rect x={p.x - 29} y={p.y - 18} width={58} height={n.value !== undefined ? 38 : 30} rx={8} animate={{ fill: TREE_FILL[n.state] }} stroke={sel === n.id ? "#fff" : n.state === "active" ? "#c4baff" : "#334056"} strokeWidth={2} />
              <text x={p.x} y={p.y - 2} textAnchor="middle" fill="#fff" fontSize={12} fontFamily="ui-monospace, monospace" fontWeight={700}>{n.label}</text>
              {n.value !== undefined && <text x={p.x} y={p.y + 13} textAnchor="middle" fill="#35c98a" fontSize={12} fontFamily="ui-monospace, monospace">= {n.value}</text>}
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-muted">
        {[["active", "running / visited"], ["waiting", "waiting for a call"], ["done", "returned"], ["found", "found / new"]].map(([k, l]) => <span key={k} className="flex items-center gap-1"><span className="inline-block size-2.5 rounded-sm" style={{ background: TREE_FILL[k] }} />{l}</span>)}
      </div>
      <div className="mt-2 rounded-md border border-line bg-bg2 px-3 py-1 text-xs text-muted">
        {node ? <>Node <span className="font-mono text-fg">{node.label}</span> · state: {node.state}{node.value !== undefined ? ` · returned ${node.value}` : ""}{node.parent ? ` · called by ${state.nodes.find((n) => n.id === node.parent)?.label}` : " · root"}</> : "Click a node to inspect it."}
      </div>
    </div>
  );
}

export function SeqVisualizer({ state }: { state: SeqState }) {
  const { variant, items, active } = state;
  if (variant === "stack") {
    return (
      <div className="flex min-h-[220px] flex-col items-center justify-end gap-1 pb-2">
        <div className="text-xs text-muted">top ↓</div>
        <div className="flex w-40 flex-col-reverse gap-1 rounded-b-md border-x-2 border-b-2 border-line p-1.5">
          {items.map((it, i) => <motion.div layout key={i + it} initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} className={cx("rounded border px-3 py-2 text-center font-mono", i === active || i === items.length - 1 ? "border-accent bg-accent/20" : "border-line bg-bg2")}>{it}</motion.div>)}
          {!items.length && <div className="py-6 text-center text-xs text-dim">empty</div>}
        </div>
      </div>
    );
  }
  return (
    <div className="flex min-h-[160px] flex-wrap items-center gap-1 py-4">
      {variant === "queue" && <span className="mr-1 text-xs text-muted">front →</span>}
      {variant === "list" && <span className="mr-1 rounded border border-warn/50 px-1.5 py-0.5 text-xs text-warn">head</span>}
      {items.map((it, i) => (
        <motion.div layout key={i + it} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} className="flex items-center gap-1">
          {variant === "list" && i === 0 && <span className="text-dim">→</span>}
          <div className={cx("flex overflow-hidden rounded-md border font-mono", i === active ? "border-accent bg-accent/20" : "border-line bg-bg2")}>
            <span className="px-3 py-2">{it}</span>
            {variant === "list" && <span className="border-l border-line px-2 py-2 text-dim">{i === items.length - 1 ? "∅" : "•"}</span>}
          </div>
          {variant === "list" && i < items.length - 1 && <span className="text-dim">→</span>}
        </motion.div>
      ))}
      {variant === "queue" && <span className="ml-1 text-xs text-muted">← back</span>}
      {!items.length && <span className="text-sm text-dim">(empty)</span>}
      {state.note && <div className="w-full text-xs text-muted">{state.note}</div>}
    </div>
  );
}

export function AlgoCanvas({ viz }: { viz: AlgoViz }) {
  switch (viz.kind) {
    case "bars": return <SortingVisualizer state={viz} />;
    case "graph": return <GraphVisualizer state={viz} />;
    case "tree": return <TreeVisualizer state={viz} />;
    case "seq": return <SeqVisualizer state={viz} />;
  }
}
