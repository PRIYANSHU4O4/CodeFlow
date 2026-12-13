"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, ChevronRight, Code2, ExternalLink, Play, RotateCcw } from "lucide-react";
import { CodeEditor } from "@/components/editor/CodeEditor";
import { ExecutionControls, ExecutionTimeline } from "@/components/controls/ExecutionControls";
import { ExecutionScene } from "@/components/visualization/ExecutionScene";
import { CallStackPanel, MemoryPanel, VariableInspector } from "@/components/panels/DataPanels";
import { ConsolePanel, ErrorPanel, ExplanationPanel, HistoryPanel, eventLabel } from "@/components/panels/TextPanels";
import { cx, LangDot, LevelBadge } from "@/components/ui";
import { usePlayback } from "@/hooks/usePlayback";
import { useProgress } from "@/store/progress";
import { LANGUAGES, STARTERS, getLanguage } from "@/engine/languages";
import { LESSONS } from "@/data/lessons";
import { ALGORITHMS, ALGO_CATEGORIES } from "@/engine/algorithms";
import type { RunResult } from "@/engine/types";

export interface LoadRequest { code: string; key: number; language?: string; original?: string }
interface Props {
  initialLanguage?: string;
  initialCode?: string;
  variant?: "studio" | "lesson";
  loadRequest?: LoadRequest | null;
  onResult?: (r: { result: RunResult; code: string; language: string }) => void;
  onCodeChange?: (code: string) => void;
  onReset?: () => void;
  originalCode?: string;
}

function ResizeHandle({ dir, onDelta }: { dir: "x" | "y"; onDelta: (d: number) => void }) {
  const [active, setActive] = useState(false);
  const last = useRef(0);
  return (
    <div
      role="separator" aria-orientation={dir === "x" ? "vertical" : "horizontal"} tabIndex={0}
      className={cx("hidden shrink-0 touch-none bg-line transition-colors lg:block", dir === "x" ? "w-1 cursor-col-resize resize-x" : "h-1 cursor-row-resize resize-y", active && "resize-active")}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); last.current = dir === "x" ? e.clientX : e.clientY; setActive(true); }}
      onPointerMove={(e) => { if (!active) return; const p = dir === "x" ? e.clientX : e.clientY; onDelta(p - last.current); last.current = p; }}
      onPointerUp={() => setActive(false)}
      onKeyDown={(e) => { const k = e.key; if (dir === "x" && (k === "ArrowLeft" || k === "ArrowRight")) onDelta(k === "ArrowLeft" ? -20 : 20); if (dir === "y" && (k === "ArrowUp" || k === "ArrowDown")) onDelta(k === "ArrowUp" ? -20 : 20); }}
    />
  );
}

type Tab = "console" | "errors" | "history" | "compare";

export function Workspace({ initialLanguage = "python", initialCode, variant = "studio", loadRequest, onResult, onCodeChange, onReset, originalCode }: Props) {
  const isStudio = variant === "studio";
  const level = useProgress((s) => s.level);
  const setLevel = useProgress((s) => s.setLevel);
  const explore = useProgress((s) => s.explore);
  const initLanguage = isStudio ? (loadRequest?.language ?? initialLanguage) : initialLanguage;
  const initCode = loadRequest?.code ?? initialCode ?? STARTERS[initLanguage]?.[0]?.code ?? "";
  const initOriginal = loadRequest?.original ?? loadRequest?.code ?? originalCode ?? initialCode ?? STARTERS[initLanguage]?.[0]?.code ?? "";
  const [language, setLanguage] = useState(initLanguage);
  const adapter = getLanguage(language);
  const [code, setCode] = useState(initCode);
  const [original, setOriginal] = useState(initOriginal);
  const [prevLoadKey, setPrevLoadKey] = useState<number | null>(loadRequest?.key ?? null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [ranCode, setRanCode] = useState<string | null>(null);
  const [prevOut, setPrevOut] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("console");
  const [rightW, setRightW] = useState(isStudio ? 430 : 400);
  const [bottomH, setBottomH] = useState(isStudio ? 250 : 210);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const snaps = useMemo(() => result?.snapshots ?? [], [result]);
  const pb = usePlayback(snaps.length, 800);
  const snap = snaps.length ? snaps[pb.index] : null;
  const prev = pb.index > 0 ? snaps[pb.index - 1] : null;
  const stale = ranCode !== null && ranCode !== code;
  const err = result?.error;
  const atEnd = pb.atEnd || snaps.length === 0;

  if (loadRequest && loadRequest.key !== prevLoadKey) {
    setPrevLoadKey(loadRequest.key);
    setLanguage(isStudio ? (loadRequest.language ?? language) : initialLanguage);
    setCode(loadRequest.code);
    setOriginal(loadRequest.original ?? loadRequest.code);
    setResult(null);
    setRanCode(null);
    setPrevOut(null);
    pb.restart();
  }

  const run = useCallback(() => {
    if (adapter.status !== "ready") { setResult(adapter.run(code)); setRanCode(code); setTab("errors"); return; }
    const res = adapter.run(code);
    setPrevOut(result ? result.stdout : null);
    setResult(res); setRanCode(code);
    setTab(res.error && !res.snapshots.length ? "errors" : "console");
    explore("studio-run"); explore(`run-${language}`);
    onResult?.({ result: res, code, language });
  }, [adapter, code, language, result, explore, onResult]);

  // auto-play the freshly recorded trace
  const runKey = useRef<RunResult | null>(null);
  useEffect(() => {
    if (result && runKey.current !== result && result.snapshots.length) { runKey.current = result; pb.restart(); pb.play(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const load = (c: string, lang = language) => {
    const nextLang = isStudio ? lang : initialLanguage;
    setLanguage(nextLang); setCode(c); setOriginal(c); setResult(null); setRanCode(null); setPrevOut(null); pb.restart(); onCodeChange?.(c); onReset?.();
  };
  const reset = () => { setCode(original); setResult(null); setRanCode(null); pb.restart(); onCodeChange?.(original); onReset?.(); };
  const switchLang = (id: string) => {
    if (!isStudio) return;
    const l = getLanguage(id); if (l.status !== "ready") return; useProgress.getState().setLanguage(id); load(STARTERS[id]?.[0]?.code ?? "", id);
  };
  const handleCodeChange = (next: string) => { setCode(next); onCodeChange?.(next); };

  const activeLine = snap && !stale ? snap.line : undefined;
  const errorLine = err && (snaps.length === 0 || atEnd) && !stale ? err.line : undefined;
  const kinds = useMemo(() => snaps.map((s) => s.event), [snaps]);
  const labels = useMemo(() => snaps.map((s) => `Step ${s.step} · line ${s.line} · ${eventLabel(s.event)}${s.value ? " · " + s.value : ""}`), [snaps]);
  const tabs: { id: Tab; label: string; badge?: boolean }[] = [{ id: "console", label: "Console" }, { id: "errors", label: "Errors", badge: !!(err || result?.truncated) }, { id: "history", label: "History" }, { id: "compare", label: "Output compare" }];

  const sidebar = isStudio && (
    <aside className={cx("shrink-0 flex-col overflow-y-auto border-line bg-bg2 lg:border-r", sidebarOpen ? "flex lg:w-60" : "hidden")} aria-label="Studio navigation">
      <div className="p-3">
        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-dim">Language</div>
        <div className="grid grid-cols-2 gap-1">
          {LANGUAGES.map((l) => (
            <button key={l.id} disabled={l.status !== "ready"} onClick={() => switchLang(l.id)} title={l.notes}
              className={cx("flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-left text-xs", language === l.id ? "border-accent/60 bg-accent/15 text-fg" : "border-line text-muted hover:text-fg", l.status !== "ready" && "cursor-not-allowed opacity-45")}>
              <LangDot id={l.id} />{l.name}{l.status !== "ready" && <span className="ml-auto text-[9px] uppercase text-dim">soon</span>}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] leading-snug text-dim">{adapter.notes}</p>
      </div>
      <div className="border-t border-line p-3">
        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-dim">Concepts · {adapter.name}</div>
        {(["Beginner", "Intermediate", "Advanced"] as const).map((lv) => {
          const ls = LESSONS.filter((l) => l.language === language && l.level === lv);
          if (!ls.length) return null;
          return (
            <div key={lv} className="mb-2">
              <LevelBadge level={lv} />
              <ul className="mt-1">
                {ls.map((l) => (
                  <li key={l.id} className="group flex items-center">
                    <button onClick={() => load(l.code)} className="flex-1 truncate rounded px-1.5 py-1 text-left text-xs text-muted hover:bg-raise hover:text-fg">{l.title}</button>
                    <Link href={`/learn/${l.id}`} className="rounded p-1 text-dim opacity-0 hover:text-accent group-hover:opacity-100 focus:opacity-100" aria-label={`Open lesson ${l.title}`}><BookOpen className="size-3" /></Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        <div className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-dim">Starter programs</div>
        <ul className="mt-1">{(STARTERS[language] ?? []).map((s) => <li key={s.id}><button onClick={() => load(s.code)} className="w-full truncate rounded px-1.5 py-1 text-left text-xs text-muted hover:bg-raise hover:text-fg">{s.title}</button></li>)}</ul>
      </div>
      <div className="border-t border-line p-3">
        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-dim">Algorithm categories</div>
        <ul>{ALGO_CATEGORIES.filter((c) => c !== "Data Structures").map((c) => <li key={c}><Link href={`/algorithms?cat=${encodeURIComponent(c)}`} className="flex items-center justify-between rounded px-1.5 py-1 text-xs text-muted hover:bg-raise hover:text-fg">{c}<ChevronRight className="size-3" /></Link></li>)}</ul>
        <div className="mb-1.5 mt-3 text-[10px] font-semibold uppercase tracking-wide text-dim">Data structures</div>
        <ul>{ALGORITHMS.filter((a) => a.category === "Data Structures").map((a) => <li key={a.id}><Link href={`/algorithms/${a.id}`} className="flex items-center justify-between rounded px-1.5 py-1 text-xs text-muted hover:bg-raise hover:text-fg">{a.name}<ChevronRight className="size-3" /></Link></li>)}</ul>
        {language === "python" && (
          <>
            <div className="mb-1.5 mt-3 text-[10px] font-semibold uppercase tracking-wide text-dim">Algorithm source code</div>
            <ul>{ALGORITHMS.filter((a) => a.python).map((a) => <li key={a.id}><button onClick={() => load(a.python!)} className="w-full truncate rounded px-1.5 py-1 text-left text-xs text-muted hover:bg-raise hover:text-fg">{a.name}</button></li>)}</ul>
          </>
        )}
      </div>
    </aside>
  );

  return (
    <div className={cx("flex flex-col lg:flex-row", isStudio ? "lg:h-[calc(100vh-48px)]" : "lg:h-[720px]", "min-h-0 overflow-hidden")} style={{ ["--rw" as string]: `${rightW}px`, ["--bh" as string]: `${bottomH}px` }}>
      {sidebar}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          {/* CENTER: editor */}
          <div className="flex min-h-[360px] min-w-0 flex-1 flex-col border-b border-line lg:min-h-0 lg:border-b-0">
            <div className="flex flex-wrap items-center gap-2 border-b border-line bg-bg2 px-3 py-2">
              {isStudio && <button onClick={() => setSidebarOpen((o) => !o)} className="hidden rounded p-1 text-muted hover:text-fg lg:block" aria-label="Toggle sidebar"><Code2 className="size-4" /></button>}
              <span className="flex items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1 font-mono text-xs"><LangDot id={language} />{adapter.file}</span>
              {stale && <span className="rounded bg-warn/15 px-1.5 py-0.5 text-[10px] text-warn">edited - run again to update</span>}
              <div className="ml-auto flex items-center gap-1.5">
                <button onClick={reset} className="flex h-8 items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 text-xs text-muted hover:border-accent/50 hover:text-fg" title="Restore the original example"><RotateCcw className="size-3.5" />Reset</button>
                <button onClick={run} className="flex h-8 items-center gap-1.5 rounded-md bg-accent px-3.5 text-xs font-semibold text-[#0b0d12] hover:bg-[#a094ff]" title="Run (Ctrl+Enter)"><Play className="size-3.5 fill-current" />Run</button>
              </div>
            </div>
            <div className="border-b border-line bg-bg px-3 py-1.5"><ExecutionControls pb={pb} /></div>
            <div className="min-h-0 flex-1"><CodeEditor value={code} onChange={handleCodeChange} language={language} activeLine={activeLine} errorLine={errorLine} onRun={run} minHeight={isStudio ? 0 : 240} /></div>
          </div>
          <ResizeHandle dir="x" onDelta={(d) => setRightW((w) => Math.max(320, Math.min(720, w - d)))} />
          {/* RIGHT: visualization */}
          <div className="max-h-[70vh] w-full shrink-0 divide-y divide-line overflow-y-auto bg-bg2/40 lg:max-h-none lg:w-[var(--rw)]" aria-label="Visualization panels">
            <ExecutionScene snap={snap} />
            <ExplanationPanel snap={snap} level={level} onLevel={setLevel} />
            <VariableInspector snap={snap} prev={prev} />
            <CallStackPanel snap={snap} />
            <MemoryPanel snap={snap} />
            <div className="p-3 text-[11px] text-dim">
              <div className="mb-1 font-semibold uppercase tracking-wide">Execution info</div>
              {result ? <>Engine: {adapter.name} tracing interpreter · {snaps.length} steps · {result.durationMs.toFixed(1)} ms · {snap ? `call depth ${snap.depth}` : "no trace"}. Limits: 3000 steps, 3.5 s, no file/network access.</> : "Not run yet."}
            </div>
          </div>
        </div>
        <ResizeHandle dir="y" onDelta={(d) => setBottomH((h) => Math.max(120, Math.min(480, h - d)))} />
        {/* BOTTOM */}
        <div className="flex h-[260px] shrink-0 flex-col border-t border-line bg-bg lg:h-[var(--bh)] lg:border-t-0">
          <div className="border-b border-line bg-bg2"><ExecutionTimeline pb={pb} kinds={kinds} labels={labels} /></div>
          <div className="flex items-center gap-1 border-b border-line bg-bg2 px-2" role="tablist">
            {tabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={cx("relative px-2.5 py-1.5 text-xs", tab === t.id ? "text-fg" : "text-muted hover:text-fg")}>
                {t.label}{t.badge && <span className="ml-1 inline-block size-1.5 rounded-full bg-err" />}
                {tab === t.id && <span className="absolute inset-x-1 -bottom-px h-0.5 bg-accent" />}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {tab === "console" && <ConsolePanel snap={snap} error={err} atEnd={atEnd} />}
            {tab === "errors" && <ErrorPanel error={err} truncated={result?.truncated} />}
            {tab === "history" && <HistoryPanel snaps={snaps} index={pb.index} onPick={pb.setIndex} />}
            {tab === "compare" && (
              <div className="grid gap-px bg-line font-mono text-xs sm:grid-cols-2">
                <div className="bg-bg p-3"><div className="mb-1 font-sans text-[10px] uppercase tracking-wide text-dim">Previous run</div><pre className="whitespace-pre-wrap">{prevOut ?? "(no earlier run - edit the code and run again to compare)"}</pre></div>
                <div className="bg-bg p-3"><div className="mb-1 font-sans text-[10px] uppercase tracking-wide text-dim">Latest run {prevOut !== null && result && prevOut !== result.stdout && <span className="text-warn">· output changed</span>}{prevOut !== null && result && prevOut === result.stdout && <span className="text-ok">· same output</span>}</div><pre className="whitespace-pre-wrap">{result ? result.stdout || "(no output)" : "(not run)"}</pre></div>
              </div>
            )}
          </div>
          {!isStudio && <div className="border-t border-line px-3 py-1 text-[11px] text-dim"><Link href="/studio" className="inline-flex items-center gap-1 hover:text-accent">Open full Code Studio <ExternalLink className="size-3" /></Link></div>}
        </div>
      </div>
    </div>
  );
}
