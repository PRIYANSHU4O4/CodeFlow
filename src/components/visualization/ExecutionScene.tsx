"use client";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Check, X } from "lucide-react";
import type { Snapshot } from "@/engine/types";
import { cx, PanelHeader } from "@/components/ui";
import { VariableBox } from "@/components/panels/DataPanels";

const Arrow = ({ delay = 0 }: { delay?: number }) => (
  <motion.span initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay }} className="text-accent"><ArrowRight className="size-4" /></motion.span>
);
const Chip = ({ label, value, tone = "info", delay = 0 }: { label?: string; value: string; tone?: "info" | "accent" | "ok"; delay?: number }) => (
  <motion.div initial={{ opacity: 0, y: 8, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ delay }}
    className={cx("rounded-md border px-3 py-1.5 text-center font-mono", tone === "info" ? "border-info/50 bg-info/10" : tone === "ok" ? "border-ok/50 bg-ok/10" : "border-accent/60 bg-accent/15")}>
    {label && <div className="text-[10px] text-muted">{label}</div>}
    <div className="text-[15px] font-semibold">{value}</div>
  </motion.div>
);

function ExpressionFlow({ snap }: { snap: Snapshot }) {
  const e = snap.viz.expr!;
  const target = snap.viz.writes;
  const op = e.op;
  return (
    <div>
      <div className="mb-2 font-mono text-xs text-muted">{target ? `${target} = ` : ""}{e.text}</div>
      <div className="flex flex-wrap items-center gap-2">
        {e.operands.map((o, i) => (
          <span key={o.label} className="flex items-center gap-2">
            <Chip label={o.label} value={o.value} delay={i * 0.12} />
            {op && i < e.operands.length - 1 && <motion.span initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.1 + i * 0.12 }} className="font-mono text-lg font-bold text-warn">{op}</motion.span>}
          </span>
        ))}
        {e.operands.length > 0 && <Arrow delay={0.3} />}
        <Chip label="result" value={e.result} tone="ok" delay={0.35} />
        {target && <><Arrow delay={0.5} /><Chip label={target} value={e.result} tone="accent" delay={0.55} /></>}
      </div>
    </div>
  );
}

function ConditionFlow({ snap }: { snap: Snapshot }) {
  const c = snap.viz.cond!; const loop = !!c.loop || !!snap.viz.loop;
  const thenLabel = loop ? "run loop body" : "if-branch runs";
  const elseLabel = loop ? "exit the loop" : c.hasElse ? "else-branch runs" : "skip the block";
  const takenThen = c.result; const takenElse = !c.result;
  return (
    <div>
      <div className="mb-2 font-mono text-xs text-muted">{loop ? "while / loop test" : "if"} {c.text}</div>
      <div className="flex flex-wrap items-center gap-2">
        <Chip value={c.left} delay={0} />
        {c.op !== "truthy" && <motion.span initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="font-mono text-lg font-bold text-warn">{c.op}</motion.span>}
        {c.right !== "" && <Chip value={c.right} delay={0.1} />}
        <Arrow delay={0.25} />
        <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.3 }} className={cx("flex items-center gap-1 rounded-md border px-3 py-1.5 font-mono text-sm font-semibold", c.result ? "border-ok bg-ok/15 text-ok" : "border-err bg-err/15 text-err")}>
          {c.result ? <Check className="size-4" /> : <X className="size-4" />}{c.result ? "True" : "False"}
        </motion.div>
      </div>
      <div className="mt-3 grid gap-1.5 text-xs">
        {[{ k: "True", label: thenLabel, taken: takenThen }, { k: "False", label: elseLabel, taken: takenElse }].map((b, i) => (
          <motion.div key={b.k} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.4 + i * 0.08 }}
            className={cx("flex items-center gap-2 rounded-md border px-3 py-1.5", b.taken ? "border-ok/60 bg-ok/10 text-fg" : "border-line text-dim line-through decoration-dim/60")}>
            <span className={cx("font-mono font-semibold", b.taken ? (b.k === "True" ? "text-ok" : "text-err") : "")}>{b.k}</span>
            <span className="text-dim">──▶</span><span>{b.label}</span>
            <span className="ml-auto text-[10px] uppercase no-underline">{b.taken ? "taken" : "skipped"}</span>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

function LoopFlow({ snap }: { snap: Snapshot }) {
  const l = snap.viz.loop!;
  const total = l.total ?? 0; const pct = total ? Math.min(1, l.iteration / total) : 0;
  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-xs text-muted">
        <span className="font-mono">{l.variable ? `${l.variable} ` : ""}{l.kind === "for" ? "for-loop" : "while-loop"}</span>
        <span>{l.done ? "loop finished" : l.iteration === 0 ? "starting" : `iteration ${l.iteration}${total ? ` of ${total}` : ""}`}</span>
      </div>
      {l.items && (
        <div className="flex flex-wrap gap-1.5">
          {l.items.map((it, i) => {
            const cur = !l.done && l.iteration === i + 1; const done = l.done || l.iteration > i + 1;
            return (
              <motion.div key={i} animate={{ scale: cur ? 1.12 : 1 }} className={cx("min-w-9 rounded-md border px-2 py-1 text-center font-mono text-xs", cur ? "border-accent bg-accent/25 text-fg" : done ? "border-ok/40 bg-ok/10 text-ok" : "border-line text-muted")}>
                {it}{done && !cur && <Check className="mx-auto size-3" />}
              </motion.div>
            );
          })}
        </div>
      )}
      {total > 0 && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line"><motion.div className="h-full bg-accent" animate={{ width: `${pct * 100}%` }} /></div>}
      {l.value !== undefined && l.variable && <div className="mt-2 font-mono text-sm"><span className="text-muted">{l.variable} =</span> <span className="font-semibold text-warn">{l.value}</span></div>}
    </div>
  );
}

function CallFlow({ snap }: { snap: Snapshot }) {
  const c = snap.viz.call!;
  const returning = snap.event === "function_return";
  const popped = snap.event === "stack_pop";
  const sig = `${c.name}(${c.args.map((a) => a.value).join(", ")})`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Chip label="caller" value={popped ? "back here" : "calls"} />
      <Arrow />
      <motion.div initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: popped ? 0.35 : 1, scale: 1 }} className={cx("rounded-md border-2 px-3 py-2 font-mono", popped ? "border-dashed border-line" : "border-accent bg-accent/10")}>
        <div className="text-[10px] text-muted">{popped ? "frame removed" : "new stack frame"}</div>
        <div className="text-sm font-semibold">{sig}</div>
        <div className="mt-1 flex gap-1">{c.args.map((a) => <span key={a.name} className="rounded border border-line bg-panel px-1.5 text-[11px]"><span className="text-muted">{a.name}=</span>{a.value}</span>)}</div>
      </motion.div>
      {(returning || popped) && c.returnValue !== undefined && (<><Arrow delay={0.2} /><Chip label="returns" value={c.returnValue} tone="ok" delay={0.25} /></>)}
    </div>
  );
}

export function ExecutionScene({ snap }: { snap: Snapshot | null }) {
  const v = snap?.viz;
  const frame = snap?.frames[snap.frames.length - 1];
  const reads = new Set(v?.reads ?? []); const writes = new Set((v?.writes ?? "").split(", "));
  const vars = (frame?.vars ?? []).filter((x) => x.val.kind !== "func" && x.val.kind !== "class");
  return (
    <section aria-label="Live visualization">
      <PanelHeader title="Live visualization" right={snap && <span className="text-[10px] text-dim">{frame?.isGlobal ? "global" : frame?.name + "()"}</span>} />
      <div className="space-y-3 p-3">
        {!snap && <p className="text-sm text-muted">Run the program to see each step come alive: values flowing into variables, conditions choosing a branch, loops counting, functions creating stack frames.</p>}
        {snap && (
          <>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={snap.step} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} className="min-h-[88px] rounded-md border border-line bg-bg2 p-3">
                {v?.kind === "assign" && v.expr ? <ExpressionFlow snap={snap} />
                  : v?.kind === "condition" && v.cond ? <ConditionFlow snap={snap} />
                  : v?.kind === "loop" && v.loop ? <LoopFlow snap={snap} />
                  : (v?.kind === "call" || v?.kind === "return") && v.call ? <CallFlow snap={snap} />
                  : v?.kind === "output" ? <div className="font-mono text-sm"><span className="text-ok">▸ console</span><motion.div initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} className="mt-1 rounded bg-black/40 px-2 py-1.5 text-fg">{v.output?.replace(/\n$/, "") || "(empty line)"}</motion.div></div>
                  : v?.kind === "collection" ? <p className="text-sm text-muted">The collection in <span className="text-accent">memory</span> below changed in place. Look for the highlighted cell.</p>
                  : v?.kind === "define" ? <p className="text-sm"><span className="font-mono text-warn">ƒ {snap.variable}</span> <span className="text-muted">is now stored in a variable. Nothing runs until it is used.</span></p>
                  : v?.kind === "error" ? <p className="text-sm text-err">{snap.value}</p>
                  : <p className="text-sm text-muted">{snap.event === "program_end" ? "Program finished. Scrub the timeline to revisit any step." : "No data flow for this step - see the explanation."}</p>}
              </motion.div>
            </AnimatePresence>
            <div>
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-dim">Variables in scope</div>
              <div className="flex flex-wrap gap-2">
                {vars.map((x) => <VariableBox key={x.name} name={x.name} val={x.val} role={writes.has(x.name) ? "write" : reads.has(x.name) ? "read" : "idle"} />)}
                {!vars.length && <span className="text-xs text-dim">none yet</span>}
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
