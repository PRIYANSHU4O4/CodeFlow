"use client";
import { useRef } from "react";
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import { SPEEDS, type Playback } from "@/hooks/usePlayback";
import { cx } from "@/components/ui";

export function ExecutionControls({ pb, compact, disabled }: { pb: Playback; compact?: boolean; disabled?: boolean }) {
  const none = disabled || pb.total === 0;
  const btn = "grid size-8 place-items-center rounded-md border border-line bg-panel text-fg transition-colors hover:border-accent/60 hover:bg-raise disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Execution controls">
      <button className={btn} onClick={pb.restart} disabled={none} title="Restart" aria-label="Restart"><RotateCcw className="size-4" /></button>
      <button className={btn} onClick={pb.prev} disabled={none || pb.index === 0} title="Previous step" aria-label="Previous step"><SkipBack className="size-4" /></button>
      <button
        className={cx(btn, "w-9 border-accent/50 bg-accent/15 text-accent hover:bg-accent/25")}
        onClick={pb.playing ? pb.pause : pb.play} disabled={none} title={pb.playing ? "Pause" : "Play"} aria-label={pb.playing ? "Pause" : "Play"}
      >
        {pb.playing ? <Pause className="size-4" /> : <Play className="size-4" />}
      </button>
      <button className={btn} onClick={pb.next} disabled={none || pb.atEnd} title="Next step" aria-label="Next step"><SkipForward className="size-4" /></button>
      <label className="ml-1 flex items-center gap-1.5 text-xs text-muted">
        {!compact && <span>Speed</span>}
        <select value={pb.speed} onChange={(e) => pb.setSpeed(Number(e.target.value))} className="h-8 rounded-md border border-line bg-panel px-1.5 text-xs text-fg" aria-label="Playback speed">
          {SPEEDS.map((s) => <option key={s} value={s}>{s}x</option>)}
        </select>
      </label>
      <span className="ml-1 font-mono text-xs text-muted" aria-live="polite">{pb.total ? `Step ${pb.index + 1} / ${pb.total}` : "No steps"}</span>
    </div>
  );
}

const TICK: Record<string, string> = {
  condition_check: "#f4b860", loop_start: "#5eb3ff", loop_iteration: "#5eb3ff", loop_end: "#5eb3ff", function_call: "#8b7cff", function_return: "#8b7cff", stack_pop: "#8b7cff",
  output: "#35c98a", error: "#f16b75", array_creation: "#ff9ec0", array_update: "#ff9ec0", object_creation: "#ff9ec0",
};

/** Clickable, draggable, keyboard accessible timeline. Each tick is one execution snapshot. */
export function ExecutionTimeline({ pb, kinds, labels }: { pb: Playback; kinds?: string[]; labels?: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const n = Math.max(1, pb.total);
  const at = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    pb.setIndex(Math.floor(((clientX - r.left) / r.width) * n));
  };
  const w = 100 / n;
  return (
    <div className="px-3 py-2">
      <div
        ref={ref} role="slider" tabIndex={0} aria-label="Execution timeline" aria-valuemin={1} aria-valuemax={pb.total} aria-valuenow={pb.index + 1}
        aria-valuetext={labels?.[pb.index]}
        className="relative h-7 cursor-pointer touch-none select-none rounded-md border border-line bg-bg2"
        onPointerDown={(e) => { drag.current = true; e.currentTarget.setPointerCapture(e.pointerId); at(e.clientX); }}
        onPointerMove={(e) => { if (drag.current) at(e.clientX); }}
        onPointerUp={() => { drag.current = false; }}
        onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); pb.next(); } else if (e.key === "ArrowLeft") { e.preventDefault(); pb.prev(); } else if (e.key === "Home") pb.setIndex(0); else if (e.key === "End") pb.setIndex(pb.total - 1); }}
      >
        <svg className="absolute inset-0 size-full" preserveAspectRatio="none" viewBox="0 0 100 10" aria-hidden>
          {Array.from({ length: pb.total }, (_, i) => (
            <rect key={i} x={i * w + w * 0.1} y={i <= pb.index ? 0 : 2} width={Math.max(w * 0.8, 0.12)} height={i <= pb.index ? 10 : 6} fill={i === pb.index ? "#ffffff" : TICK[kinds?.[i] ?? ""] ?? "#64748b"} opacity={i === pb.index ? 1 : i < pb.index ? 0.85 : 0.35} rx={0.15} />
          ))}
        </svg>
      </div>
      {labels && pb.total > 0 && <div className="mt-1 truncate text-[11px] text-muted">{labels[pb.index]}</div>}
    </div>
  );
}
