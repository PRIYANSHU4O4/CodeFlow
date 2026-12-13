/* Core execution event + snapshot schema shared by every language adapter and every visualization. */

export type EventType =
  | "variable_declaration" | "variable_update" | "expression_evaluation"
  | "function_definition" | "class_definition" | "function_call" | "function_return"
  | "condition_check" | "loop_start" | "loop_iteration" | "loop_end"
  | "array_creation" | "array_access" | "array_update" | "object_creation"
  | "stack_push" | "stack_pop" | "output" | "error" | "program_end" | "statement" | "import";

export type ValKind = "int" | "float" | "str" | "bool" | "none" | "ref" | "func" | "class" | "undefined" | "other";

export interface ValView { kind: ValKind; text: string; ref?: number }
export interface VarView { name: string; val: ValView }
export interface FrameView { name: string; line: number; vars: VarView[]; isGlobal: boolean }

export interface HeapView {
  id: number;
  type: "list" | "tuple" | "dict" | "set" | "object" | "array";
  typeName: string;
  items: ValView[];
  entries: { key: ValView; val: ValView }[];
  more: number;
}

export interface Explain { beginner: string; intermediate: string; advanced: string }
export type ExplainLevel = keyof Explain;

export interface VizMeta {
  kind: "none" | "assign" | "condition" | "loop" | "call" | "return" | "output" | "collection" | "define" | "error";
  reads?: string[];
  writes?: string;
  expr?: { text: string; operands: { label: string; value: string }[]; op?: string; result: string };
  cond?: { text: string; left: string; right: string; op: string; result: boolean; branch: "then" | "else" | "none"; hasElse: boolean; loop?: boolean };
  loop?: { kind: "for" | "while"; variable?: string; iteration: number; total?: number; value?: string; items?: string[]; done?: boolean };
  call?: { name: string; args: { name: string; value: string }[]; returnValue?: string };
  focusRef?: number;
  focusIndex?: number | string;
  output?: string;
}

export interface Snapshot {
  step: number;
  line: number;
  event: EventType;
  variable?: string;
  value?: string;
  frames: FrameView[];
  heap: Record<number, HeapView>;
  stdout: string;
  explain: Explain;
  viz: VizMeta;
  depth: number;
}

export interface RunError { type: string; message: string; line: number; hint: string }

export interface RunResult {
  ok: boolean;
  snapshots: Snapshot[];
  stdout: string;
  error?: RunError;
  truncated?: string;
  durationMs: number;
}

export interface RunOptions { maxSteps?: number; maxMs?: number }

export type LanguageStatus = "ready" | "planned";
export interface LanguageAdapter {
  id: string;
  name: string;
  status: LanguageStatus;
  monacoId: string;
  file: string;
  notes: string;
  run(code: string, opts?: RunOptions): RunResult;
}

export const ex = (beginner: string, intermediate?: string, advanced?: string): Explain => ({
  beginner,
  intermediate: intermediate ?? beginner,
  advanced: advanced ?? intermediate ?? beginner,
});
