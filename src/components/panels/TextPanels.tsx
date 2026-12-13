"use client";
import { AlertTriangle, Lightbulb, Terminal } from "lucide-react";
import { motion } from "framer-motion";
import type { ExplainLevel, RunError, Snapshot } from "@/engine/types";
import { cx, PanelHeader } from "@/components/ui";

const EVENT_LABEL: Record<string, string> = {
  variable_declaration: "Variable created", variable_update: "Variable updated", expression_evaluation: "Expression", function_definition: "Function defined", class_definition: "Class defined",
  function_call: "Function call", function_return: "Return", stack_pop: "Stack frame removed", condition_check: "Condition check", loop_start: "Loop starts", loop_iteration: "Loop iteration",
  loop_end: "Loop ends", array_creation: "List created", array_access: "Item read", array_update: "Collection changed", object_creation: "Object created", stack_push: "Stack push",
  output: "Output", error: "Error", program_end: "Program finished", statement: "Statement", import: "Import",
};
export const eventLabel = (e: string) => EVENT_LABEL[e] ?? e;

const LEVELS: { id: ExplainLevel; label: string }[] = [{ id: "beginner", label: "Beginner" }, { id: "intermediate", label: "Intermediate" }, { id: "advanced", label: "Advanced" }];

export function ExplanationPanel({ snap, level, onLevel, empty }: { snap: Snapshot | null; level: ExplainLevel; onLevel: (l: ExplainLevel) => void; empty?: string }) {
  return (
    <section aria-label="What's happening">
      <PanelHeader
        title="What's happening?" icon={<Lightbulb className="size-3 text-warn" />}
        right={
          <div className="flex rounded-md border border-line p-0.5" role="group" aria-label="Explanation level">
            {LEVELS.map((l) => (
              <button key={l.id} onClick={() => onLevel(l.id)} aria-pressed={level === l.id} className={cx("rounded px-1.5 py-0.5 text-[10px]", level === l.id ? "bg-accent/20 text-accent" : "text-muted hover:text-fg")}>{l.label}</button>
            ))}
          </div>
        }
      />
      <div className="p-3" aria-live="polite">
        {snap ? (
          <motion.div key={snap.step} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <div className="mb-1.5 flex items-center gap-2">
              <span className={cx("rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide", snap.event === "error" ? "bg-err/15 text-err" : "bg-accent/15 text-accent")}>{eventLabel(snap.event)}</span>
              <span className="text-[11px] text-dim">line {snap.line}</span>
            </div>
            <p className="text-[13.5px] leading-relaxed text-fg">{snap.explain[level]}</p>
          </motion.div>
        ) : <p className="text-sm text-muted">{empty ?? "Press Run, then step through the program. Every step gets a plain-language explanation built from the real execution event."}</p>}
      </div>
    </section>
  );
}

export function ConsolePanel({ snap, error, atEnd }: { snap: Snapshot | null; error?: RunError; atEnd: boolean }) {
  const text = snap?.stdout ?? "";
  return (
    <div className="h-full overflow-auto p-3 font-mono text-[13px]" aria-label="Console output">
      {!text && !(error && atEnd) && <span className="text-dim">{snap ? "(no output yet)" : "Console output will appear here when you run the program."}</span>}
      <pre className="whitespace-pre-wrap text-fg">{text}</pre>
      {error && atEnd && <div className="mt-1 text-err">{error.type}: {error.message}{error.line ? ` (line ${error.line})` : ""}</div>}
    </div>
  );
}

export function ErrorPanel({ error, truncated }: { error?: RunError; truncated?: string }) {
  if (!error && !truncated) return <div className="p-3 text-sm text-muted">No errors. Syntax and runtime problems are shown here with a plain-language explanation.</div>;
  return (
    <div className="space-y-2 p-3 text-sm">
      {error && (
        <div className="rounded-md border border-err/40 bg-err/10 p-3">
          <div className="flex items-center gap-2 font-mono text-[13px] text-err"><AlertTriangle className="size-4" />{error.type}: {error.message}</div>
          <div className="mt-1 text-xs text-muted">Line {error.line}</div>
          <p className="mt-2 text-[13px] leading-relaxed text-fg"><span className="font-semibold text-warn">What it means: </span>{error.hint}</p>
        </div>
      )}
      {truncated && <div className="rounded-md border border-warn/40 bg-warn/10 p-3 text-[13px] text-warn">{truncated}</div>}
    </div>
  );
}

export function HistoryPanel({ snaps, index, onPick }: { snaps: Snapshot[]; index: number; onPick: (i: number) => void }) {
  if (!snaps.length) return <div className="p-3 text-sm text-muted">The execution history lists every step once you run the program. Click a row to jump to it.</div>;
  return (
    <ol className="h-full overflow-auto p-1.5 text-xs">
      {snaps.map((s, i) => (
        <li key={s.step}>
          <button onClick={() => onPick(i)} className={cx("flex w-full items-center gap-2 rounded px-2 py-1 text-left", i === index ? "bg-accent/15 text-fg" : "text-muted hover:bg-raise")} ref={(el) => { if (el && i === index) el.scrollIntoView({ block: "nearest" }); }}>
            <span className="w-8 shrink-0 font-mono text-dim">{s.step}</span>
            <span className="w-10 shrink-0 font-mono text-dim">L{s.line}</span>
            <span className="w-36 shrink-0 truncate text-accent">{eventLabel(s.event)}</span>
            <span className="truncate">{s.value ?? s.variable ?? ""}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

export const ConsoleIcon = Terminal;
