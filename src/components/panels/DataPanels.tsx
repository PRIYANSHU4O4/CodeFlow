"use client";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Layers } from "lucide-react";
import type { FrameView, HeapView, Snapshot, ValView } from "@/engine/types";
import { cx, PanelHeader } from "@/components/ui";

const KIND_COLOR: Record<string, string> = { int: "#f4b860", float: "#f4b860", str: "#8fe3b0", bool: "#c4a7ff", none: "#94a3b8", undefined: "#94a3b8", ref: "#5eb3ff", func: "#ff9ec0", class: "#ff9ec0", other: "#94a3b8" };

export function ValueText({ v }: { v: ValView }) {
  if (v.kind === "ref") return <span className="inline-flex items-center gap-1" style={{ color: KIND_COLOR.ref }}><ArrowRight className="size-3" />{v.text}<span className="text-dim">@{v.ref}</span></span>;
  return <span style={{ color: KIND_COLOR[v.kind] }}>{v.text}</span>;
}

export function VariableBox({ name, val, role = "idle" }: { name: string; val: ValView; role?: "read" | "write" | "idle" }) {
  return (
    <motion.div
      layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
      className={cx("min-w-[72px] rounded-md border px-3 py-1.5 text-center", role === "write" ? "pulse-ring border-accent bg-accent/15" : role === "read" ? "border-info bg-info/10" : "border-line bg-bg2")}
    >
      <div className="font-mono text-[11px] text-muted">{name}{role === "read" && <span className="ml-1 text-info">read</span>}{role === "write" && <span className="ml-1 text-accent">write</span>}</div>
      <motion.div key={val.text} initial={{ y: -6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="mt-0.5 font-mono text-[15px] font-semibold"><ValueText v={val} /></motion.div>
    </motion.div>
  );
}

function diffKey(frames: FrameView[] | undefined, depth: number, name: string) {
  return frames?.[depth]?.vars.find((v) => v.name === name)?.val.text;
}

export function VariableInspector({ snap, prev }: { snap: Snapshot | null; prev: Snapshot | null }) {
  const written = (snap?.viz.writes ?? "").split(", ");
  return (
    <section aria-label="Variable inspector">
      <PanelHeader title="Variable inspector" />
      <div className="max-h-56 overflow-auto p-2">
        {!snap && <p className="p-2 text-xs text-muted">Run the program to inspect variables.</p>}
        {snap?.frames.slice().reverse().map((f, ri) => {
          const depth = snap.frames.length - 1 - ri;
          return (
            <div key={`${depth}-${f.name}`} className="mb-2 rounded-md border border-line bg-bg2">
              <div className="flex items-center justify-between border-b border-line px-2 py-1 text-[11px] text-muted">
                <span className="font-mono">{f.isGlobal ? "global scope" : `${f.name}()`}</span><span>line {f.line}</span>
              </div>
              {f.vars.length === 0 ? <div className="px-2 py-1.5 text-xs text-dim">no variables yet</div> : (
                <table className="w-full text-xs"><tbody>
                  {f.vars.map((v) => {
                    const before = diffKey(prev?.frames, depth, v.name);
                    const changed = before !== undefined ? before !== v.val.text : prev !== null;
                    const isW = depth === snap.frames.length - 1 && written.includes(v.name);
                    return (
                      <tr key={v.name} className={cx("border-t border-line/60 first:border-0", isW && "bg-accent/10")}>
                        <td className="w-1/3 px-2 py-1 font-mono text-fg">{v.name}</td>
                        <td className="px-2 py-1 font-mono">
                          <motion.span key={v.val.text} initial={changed ? { backgroundColor: "rgba(244,184,96,0.45)" } : false} animate={{ backgroundColor: "rgba(244,184,96,0)" }} transition={{ duration: 0.9 }} className="rounded px-1"><ValueText v={v.val} /></motion.span>
                        </td>
                        <td className="px-2 py-1 text-right text-[10px] uppercase text-dim">{v.val.kind === "ref" ? v.val.text : v.val.kind}</td>
                      </tr>
                    );
                  })}
                </tbody></table>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function StackFrame({ frame, depth, top, returning }: { frame: FrameView; depth: number; top: boolean; returning?: string }) {
  return (
    <motion.div
      layout initial={{ opacity: 0, y: -16, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, x: 24, scale: 0.95 }}
      className={cx("rounded-md border px-2.5 py-1.5", top ? "border-accent/70 bg-accent/10" : "border-line bg-bg2")}
    >
      <div className="flex items-center justify-between font-mono text-xs">
        <span className={top ? "text-accent" : "text-fg"}>{frame.isGlobal ? "<module>" : `${frame.name}()`}</span>
        <span className="text-[10px] text-dim">frame {depth} · line {frame.line}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-1">
        {frame.vars.filter((v) => v.val.kind !== "func" && v.val.kind !== "class").slice(0, 8).map((v) => (
          <span key={v.name} className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px]"><span className="text-muted">{v.name}=</span><ValueText v={v.val} /></span>
        ))}
        {frame.vars.length === 0 && <span className="text-[11px] text-dim">empty</span>}
      </div>
      {returning !== undefined && <div className="mt-1 text-[11px] text-ok">↩ returning {returning}</div>}
    </motion.div>
  );
}

export function CallStackPanel({ snap }: { snap: Snapshot | null }) {
  const frames = snap?.frames ?? [];
  const returning = snap?.viz.kind === "return" && snap.event === "function_return" ? snap.viz.call?.returnValue : undefined;
  return (
    <section aria-label="Call stack">
      <PanelHeader title="Call stack" icon={<Layers className="size-3" />} right={<span className="text-[10px] text-dim">depth {Math.max(0, frames.length - 1)}</span>} />
      <div className="flex max-h-60 flex-col gap-1.5 overflow-auto p-2">
        <AnimatePresence initial={false} mode="popLayout">
          {frames.slice().reverse().map((f, ri) => {
            const depth = frames.length - 1 - ri;
            return <StackFrame key={`${depth}-${f.name}`} frame={f} depth={depth} top={ri === 0} returning={ri === 0 ? returning : undefined} />;
          })}
        </AnimatePresence>
        {!frames.length && <p className="text-xs text-muted">The stack is empty until you run the program.</p>}
      </div>
    </section>
  );
}

/** Reusable array/list visualization: indexed cells. */
export function ArrayVisualizer({ items, focusIndex, more = 0, label }: { items: ValView[]; focusIndex?: number | string; more?: number; label?: string }) {
  return (
    <div className="flex flex-wrap items-end gap-0.5" role="list" aria-label={label}>
      {items.length === 0 && <span className="text-xs text-dim">(empty)</span>}
      {items.map((it, i) => {
        const hot = focusIndex === i;
        return (
          <div key={i} className="flex flex-col items-center" role="listitem">
            <motion.div
              key={it.text} initial={hot ? { scale: 1.25, backgroundColor: "rgba(139,124,255,0.6)" } : { opacity: 0.6 }} animate={{ scale: 1, opacity: 1, backgroundColor: hot ? "rgba(139,124,255,0.25)" : "rgba(21,26,35,1)" }}
              className={cx("grid h-9 min-w-10 place-items-center rounded border px-2 font-mono text-[13px]", hot ? "border-accent" : "border-line")}
            ><ValueText v={it} /></motion.div>
            <span className={cx("mt-0.5 font-mono text-[10px]", hot ? "text-accent" : "text-dim")}>{i}</span>
          </div>
        );
      })}
      {more > 0 && <span className="pb-4 pl-1 text-xs text-dim">+{more} more</span>}
    </div>
  );
}

function HeapCard({ h, aliases, focus, focusIndex }: { h: HeapView; aliases: string[]; focus: boolean; focusIndex?: number | string }) {
  return (
    <motion.div layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={cx("rounded-md border bg-bg2 p-2", focus ? "border-accent/70" : "border-line")}>
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
        <span className="font-mono text-muted">{h.typeName}{h.type === "list" || h.type === "array" || h.type === "tuple" || h.type === "set" ? ` [${h.items.length + h.more}]` : ""} <span className="text-dim">@{h.id}</span></span>
        <span className="flex flex-wrap justify-end gap-1">{aliases.map((a) => <span key={a} className="rounded bg-info/15 px-1.5 py-0.5 font-mono text-info">{a} →</span>)}{!aliases.length && <span className="text-dim">unreferenced / inner</span>}</span>
      </div>
      {h.type === "dict" || h.type === "object" ? (
        <table className="w-full text-xs"><tbody>
          {h.entries.map((e, i) => (
            <tr key={i} className={cx("border-t border-line/60 first:border-0", focusIndex !== undefined && (focusIndex === e.key.text || `'${focusIndex}'` === e.key.text || focusIndex === e.key.text.replace(/^'|'$/g, "")) && "bg-accent/15")}>
              <td className="px-2 py-1 font-mono text-muted"><ValueText v={e.key} /></td><td className="px-1 text-dim">→</td><td className="px-2 py-1 font-mono"><ValueText v={e.val} /></td>
            </tr>
          ))}
          {!h.entries.length && <tr><td className="px-2 py-1 text-dim">(empty)</td></tr>}
        </tbody></table>
      ) : <ArrayVisualizer items={h.items} focusIndex={focus ? focusIndex : undefined} more={h.more} label={h.typeName} />}
    </motion.div>
  );
}

export function MemoryPanel({ snap }: { snap: Snapshot | null }) {
  const heap = snap ? Object.values(snap.heap) : [];
  const aliases: Record<number, string[]> = {};
  snap?.frames.forEach((f) => f.vars.forEach((v) => { if (v.val.ref !== undefined) (aliases[v.val.ref] ??= []).push(f.isGlobal ? v.name : `${f.name}.${v.name}`); }));
  return (
    <section aria-label="Memory">
      <PanelHeader title="Memory (heap)" right={<span className="text-[10px] text-dim" title="Ids stand in for real memory addresses - a simplified educational view.">simplified view</span>} />
      <div className="flex max-h-64 flex-col gap-2 overflow-auto p-2">
        {heap.map((h) => <HeapCard key={h.id} h={h} aliases={aliases[h.id] ?? []} focus={snap?.viz.focusRef === h.id} focusIndex={snap?.viz.focusIndex} />)}
        {!heap.length && <p className="text-xs text-muted">Lists, dictionaries and objects live here. Variables hold arrows (references) pointing to them. Create one to see it.</p>}
      </div>
    </section>
  );
}
