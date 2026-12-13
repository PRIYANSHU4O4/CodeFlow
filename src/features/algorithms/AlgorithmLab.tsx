"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, Code2, Lightbulb, Shuffle } from "lucide-react";
import { ALGORITHMS, DEFAULT_GRAPH, getAlgo, parseNumberList, type AlgoDef, type AlgoInput, type AlgoStep } from "@/engine/algorithms";
import { AlgoCanvas } from "@/components/visualization/AlgoVisualizers";
import { ExecutionControls, ExecutionTimeline } from "@/components/controls/ExecutionControls";
import { LevelBadge, Panel, PanelHeader, cx } from "@/components/ui";
import { usePlayback } from "@/hooks/usePlayback";
import { useProgress } from "@/store/progress";

const rnd = (n: number, max = 20) => Array.from({ length: n }, () => 1 + Math.floor(Math.random() * max));

function randomInput(a: AlgoDef): AlgoInput {
  const base = { ...a.defaults };
  const n = 6 + Math.floor(Math.random() * 3);
  if (a.input === "array") base.values = a.id === "kadane" ? Array.from({ length: 9 }, () => Math.floor(Math.random() * 15) - 6) : rnd(n);
  else if (a.input === "array-bst") { const v = [...new Set(rnd(7, 30))]; base.values = v; base.param = Math.random() < 0.7 ? v[Math.floor(Math.random() * v.length)] : 99; }
  else if (a.input === "array-param") {
    const v = rnd(n); base.values = v;
    if (a.id === "two-pointers") { const s = [...v].sort((x, y) => x - y); base.param = s[0] + s[s.length - 1] + (Math.random() < 0.5 ? 0 : -1); }
    else if (a.id === "sliding-window") base.param = 3;
    else if (a.id === "prefix-sum") base.param = 2;
    else base.param = v[Math.floor(Math.random() * v.length)];
  } else if (a.input === "number") base.param = a.id === "factorial" ? 3 + Math.floor(Math.random() * 6) : 3 + Math.floor(Math.random() * 4);
  return base;
}

export function AlgorithmLab({ id }: { id: string }) {
  const algo = getAlgo(id)!;
  const [valuesText, setValuesText] = useState(algo.defaults.values.join(", "));
  const [paramText, setParamText] = useState(String(algo.defaults.param));
  const [graphText, setGraphText] = useState(algo.defaults.text);
  const [startText, setStartText] = useState(algo.defaults.start);
  const [goalText, setGoalText] = useState(algo.defaults.goal);
  const [opsText, setOpsText] = useState(algo.defaults.text);
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState<AlgoStep[]>(() => algo.generate(algo.defaults));
  const pb = usePlayback(steps.length, 850);
  const step = steps[pb.index];
  const visit = useProgress((s) => s.visit);
  useEffect(() => { visit({ type: "algo", id: algo.id, title: algo.name, href: `/algorithms/${algo.id}` }); }, [algo.id, algo.name, visit]);

  const apply = (input?: AlgoInput) => {
    try {
      let inp: AlgoInput;
      if (input) inp = input;
      else {
        inp = { ...algo.defaults };
        if (algo.input === "array" || algo.input === "array-param" || algo.input === "array-bst") {
          inp.values = parseNumberList(valuesText);
          if (algo.input !== "array") { const p = Number(paramText); if (!Number.isFinite(p)) throw new Error(`"${paramText}" is not a number for ${algo.paramLabel}.`); inp.param = p; }
        } else if (algo.input === "number") { const p = Number(paramText); if (!Number.isInteger(p) || p < 0) throw new Error("Enter a whole number 0 or greater."); inp.param = p; }
        else if (algo.input === "graph") { inp.text = graphText; inp.start = startText.trim(); inp.goal = goalText.trim(); }
        else inp.text = opsText;
      }
      const s = algo.generate(inp);
      if (!s.length) throw new Error("This input produced no steps.");
      setSteps(s); setError(null); pb.restart();
    } catch (e) { setError((e as Error).message); }
  };
  const randomize = () => {
    const r = randomInput(algo);
    setValuesText(r.values.join(", ")); setParamText(String(r.param));
    apply(r);
  };
  const reset = () => {
    setValuesText(algo.defaults.values.join(", ")); setParamText(String(algo.defaults.param)); setGraphText(algo.defaults.text); setStartText(algo.defaults.start); setGoalText(algo.defaults.goal); setOpsText(algo.defaults.text);
    apply(algo.defaults);
  };
  const kinds = useMemo(() => steps.map(() => ""), [steps]);
  const labels = useMemo(() => steps.map((s, i) => `${i + 1}. ${s.op}`), [steps]);
  const input = "h-9 rounded-md border border-line bg-bg2 px-2.5 font-mono text-sm outline-none focus:border-accent";

  return (
    <div className="mx-auto grid max-w-[1400px] gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-4">
        <div>
          <div className="flex flex-wrap items-center gap-2"><Link href="/algorithms" className="text-xs text-muted hover:text-accent">Algorithms</Link><span className="text-dim">/</span><span className="text-xs text-muted">{algo.category}</span><LevelBadge level={algo.level} /></div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{algo.name}</h1>
          <p className="mt-1 text-sm text-muted">{algo.summary}</p>
        </div>

        <Panel className="p-3">
          <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); apply(); }}>
            {(algo.input === "array" || algo.input === "array-param" || algo.input === "array-bst") && (
              <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-xs text-muted">Array (comma-separated numbers)
                <input value={valuesText} onChange={(e) => setValuesText(e.target.value)} className={input} aria-label="Array input" />
              </label>
            )}
            {(algo.input === "array-param" || algo.input === "array-bst" || algo.input === "number") && (
              <label className="flex w-36 flex-col gap-1 text-xs text-muted">{algo.paramLabel}
                <input value={paramText} onChange={(e) => setParamText(e.target.value)} className={input} aria-label={algo.paramLabel} />
              </label>
            )}
            {algo.input === "graph" && (
              <>
                <label className="flex min-w-[260px] flex-1 flex-col gap-1 text-xs text-muted">Edges (A-B:4 means an edge A–B with weight 4)
                  <input value={graphText} onChange={(e) => setGraphText(e.target.value)} className={input} aria-label="Graph edges" />
                </label>
                <label className="flex w-20 flex-col gap-1 text-xs text-muted">Start<input value={startText} onChange={(e) => setStartText(e.target.value)} className={input} aria-label="Start node" /></label>
                <label className="flex w-20 flex-col gap-1 text-xs text-muted">Goal<input value={goalText} onChange={(e) => setGoalText(e.target.value)} className={input} aria-label="Goal node" /></label>
              </>
            )}
            {algo.input === "ops" && (
              <label className="flex min-w-[260px] flex-1 flex-col gap-1 text-xs text-muted">Operations (comma-separated)
                <input value={opsText} onChange={(e) => setOpsText(e.target.value)} className={input} aria-label="Operations" />
              </label>
            )}
            <button type="submit" className="h-9 rounded-md bg-accent px-3.5 text-sm font-semibold text-[#0b0d12] hover:bg-[#a094ff]">Apply input</button>
            {algo.input !== "ops" && algo.input !== "graph" && <button type="button" onClick={randomize} className="flex h-9 items-center gap-1.5 rounded-md border border-line bg-panel px-3 text-sm hover:border-accent/60"><Shuffle className="size-4" />Randomize</button>}
            {algo.input === "graph" && <button type="button" onClick={() => { setGraphText(DEFAULT_GRAPH); }} className="h-9 rounded-md border border-line bg-panel px-3 text-sm hover:border-accent/60">Default graph</button>}
            <button type="button" onClick={reset} className="h-9 rounded-md border border-line bg-panel px-3 text-sm text-muted hover:text-fg">Reset</button>
          </form>
          {error && <div role="alert" className="mt-3 flex items-start gap-2 rounded-md border border-err/40 bg-err/10 p-2.5 text-sm text-err"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{error}</div>}
        </Panel>

        <Panel>
          <PanelHeader title="Visualization" right={<span className="font-mono text-xs text-muted">{step?.op}</span>} />
          <div className="p-4"><motion.div key={pb.index} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }} transition={{ duration: 0.12 }}><AlgoCanvas viz={step.viz} /></motion.div></div>
          <div className="border-t border-line bg-bg2 px-3 py-2"><ExecutionControls pb={pb} /></div>
          <div className="border-t border-line bg-bg2"><ExecutionTimeline pb={pb} kinds={kinds} labels={labels} /></div>
        </Panel>

        <Panel>
          <PanelHeader title="What's happening?" icon={<Lightbulb className="size-3 text-warn" />} />
          <motion.p key={pb.index} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="min-h-[72px] p-4 text-[15px] leading-relaxed" aria-live="polite">{step.text}</motion.p>
        </Panel>
      </div>

      <div className="space-y-4">
        <Panel>
          <PanelHeader title="Pseudocode" />
          <ol className="py-2 font-mono text-[12.5px]">
            {algo.pseudo.map((l, i) => (
              <li key={i} className={cx("flex gap-3 px-3 py-0.5", i === step.line ? "bg-accent/20 text-fg shadow-[inset_2px_0_0_var(--color-accent)]" : "text-muted")}>
                <span className="w-4 shrink-0 text-right text-dim">{i + 1}</span><span className="whitespace-pre">{l || " "}</span>
              </li>
            ))}
          </ol>
          {algo.python && <div className="border-t border-line p-2.5"><Link href={`/studio?algo=${algo.id}`} className="flex items-center justify-center gap-1.5 rounded-md border border-line bg-bg2 py-1.5 text-xs hover:border-accent/60"><Code2 className="size-3.5" />Run the real Python code in the Studio</Link></div>}
        </Panel>
        <Panel>
          <PanelHeader title="Live statistics" />
          <dl className="grid grid-cols-2 gap-px bg-line text-sm">
            <div className="bg-panel p-2.5"><dt className="text-[10px] uppercase text-dim">Step</dt><dd className="font-mono">{pb.index + 1} / {steps.length}</dd></div>
            {Object.entries(step.stats).map(([k, v]) => <div key={k} className="bg-panel p-2.5"><dt className="text-[10px] uppercase text-dim">{k}</dt><dd className="font-mono text-warn">{String(v)}</dd></div>)}
          </dl>
        </Panel>
        <Panel>
          <PanelHeader title="Complexity" />
          <table className="w-full text-sm"><tbody>
            {([["Best case", algo.complexity.best], ["Average case", algo.complexity.average], ["Worst case", algo.complexity.worst], ["Space", algo.complexity.space]] as const).map(([k, v]) => (
              <tr key={k} className="border-b border-line last:border-0"><td className="px-3 py-1.5 text-muted">{k}</td><td className="px-3 py-1.5 text-right font-mono text-ok">{v}</td></tr>
            ))}
          </tbody></table>
        </Panel>
        <Panel className="p-3"><div className="text-[10px] font-semibold uppercase tracking-wide text-dim">Key idea</div><p className="mt-1 text-sm leading-relaxed">{algo.keyIdea}</p></Panel>
        <div className="flex flex-wrap gap-1.5">
          {ALGORITHMS.filter((a) => a.category === algo.category && a.id !== algo.id).map((a) => <Link key={a.id} href={`/algorithms/${a.id}`} className="rounded-md border border-line px-2 py-1 text-xs text-muted hover:border-accent/60 hover:text-fg">{a.name}</Link>)}
        </div>
      </div>
    </div>
  );
}
