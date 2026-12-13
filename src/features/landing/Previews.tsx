"use client";
import { useEffect, useMemo, useState } from "react";
import { Play } from "lucide-react";
import { CodeEditor } from "@/components/editor/CodeEditor";
import { ExecutionControls, ExecutionTimeline } from "@/components/controls/ExecutionControls";
import { ExecutionScene } from "@/components/visualization/ExecutionScene";
import { ExplanationPanel, ConsolePanel } from "@/components/panels/TextPanels";
import { VariableInspector } from "@/components/panels/DataPanels";
import { SortingVisualizer } from "@/components/visualization/AlgoVisualizers";
import { usePlayback } from "@/hooks/usePlayback";
import { runPython } from "@/engine/languages/python/interpreter";
import { bubbleSort } from "@/engine/algorithms/arrays";
import { useProgress } from "@/store/progress";
import { Panel } from "@/components/ui";

const SAMPLE = "total = 0\nfor i in range(4):\n    total = total + i\nprint(total)\n";

export function CodePreview() {
  const [code, setCode] = useState(SAMPLE);
  const [result, setResult] = useState(() => runPython(SAMPLE));
  const level = useProgress((s) => s.level); const setLevel = useProgress((s) => s.setLevel);
  const snaps = result.snapshots;
  const pb = usePlayback(snaps.length, 900);
  const snap = snaps[pb.index] ?? null;
  const [stale, setStale] = useState(false);
  useEffect(() => { const t = setTimeout(() => pb.play(), 600); return () => clearTimeout(t); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [result]);
  // loop the demo
  useEffect(() => { if (!pb.playing && pb.atEnd && snaps.length && !stale) { const t = setTimeout(() => { pb.restart(); pb.play(); }, 3500); return () => clearTimeout(t); } }, [pb, snaps.length, stale]);
  const run = () => { setResult(runPython(code)); setStale(false); pb.restart(); };
  return (
    <Panel className="overflow-hidden shadow-2xl shadow-black/40">
      <div className="flex items-center justify-between border-b border-line bg-bg2 px-3 py-2">
        <span className="font-mono text-xs text-muted">main.py · live, editable</span>
        <button onClick={run} className="flex h-7 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-semibold text-[#0b0d12] hover:bg-[#a094ff]"><Play className="size-3 fill-current" />Run</button>
      </div>
      <div className="grid lg:grid-cols-[1fr_1.1fr]">
        <div className="flex min-w-0 flex-col border-b border-line lg:border-b-0 lg:border-r">
          <div className="h-[150px]"><CodeEditor value={code} onChange={(v) => { setCode(v); setStale(true); }} language="python" activeLine={stale ? undefined : snap?.line} onRun={run} /></div>
          <div className="border-t border-line px-3 py-2"><ExecutionControls pb={pb} compact /></div>
          <ExecutionTimeline pb={pb} kinds={snaps.map((s) => s.event)} />
          <div className="h-16 border-t border-line"><ConsolePanel snap={snap} error={result.error} atEnd={pb.atEnd} /></div>
        </div>
        <div className="divide-y divide-line">
          <ExecutionScene snap={snap} />
          <ExplanationPanel snap={snap} level={level} onLevel={setLevel} />
          <div className="hidden xl:block"><VariableInspector snap={snap} prev={pb.index > 0 ? snaps[pb.index - 1] : null} /></div>
        </div>
      </div>
    </Panel>
  );
}

export function AlgoPreview() {
  const steps = useMemo(() => bubbleSort([5, 3, 8, 1, 2]), []);
  const pb = usePlayback(steps.length, 700);
  useEffect(() => { const t = setTimeout(() => pb.play(), 500); return () => clearTimeout(t); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  useEffect(() => { if (!pb.playing && pb.atEnd) { const t = setTimeout(() => { pb.restart(); pb.play(); }, 2500); return () => clearTimeout(t); } }, [pb]);
  const s = steps[pb.index];
  return (
    <Panel className="p-4">
      <div className="mb-2 flex items-center justify-between text-xs text-muted"><span>Bubble sort · [5, 3, 8, 1, 2]</span><span className="font-mono">{s.op}</span></div>
      <SortingVisualizer state={s.viz as Parameters<typeof SortingVisualizer>[0]["state"]} />
      <p className="mt-3 min-h-[44px] text-sm text-muted">{s.text}</p>
      <div className="mt-2"><ExecutionControls pb={pb} compact /></div>
    </Panel>
  );
}
