/* Deterministic algorithm trace schema. Every algorithm is run to completion up-front and produces an
 * array of self-contained steps, so "previous step" is an exact restore and the timeline is clickable. */

export type BarMark = "compare" | "swap" | "sorted" | "pivot" | "found" | "range" | "min" | "active" | "dim";

export interface BarsState {
  kind: "bars";
  values: number[];
  marks: Record<number, BarMark>;
  pointers?: Record<string, number>;
  window?: [number, number];
  rows?: { label: string; items: (number | string)[] }[];
}
export interface GraphNode { id: string; x: number; y: number }
export interface GraphEdge { from: string; to: string; w: number }
export interface GraphState {
  kind: "graph";
  nodes: GraphNode[];
  edges: GraphEdge[];
  directed: boolean;
  nodeState: Record<string, "visited" | "frontier" | "current" | "done" | "path">;
  edgeState: Record<string, "tree" | "active" | "path">;
  labels: Record<string, string>;
  structure?: { name: string; items: string[] };
}
export interface TreeNodeView { id: string; label: string; parent: string | null; side?: "L" | "R"; value?: string; state: "idle" | "active" | "done" | "waiting" | "found" }
export interface TreeState { kind: "tree"; nodes: TreeNodeView[] }
export interface SeqState { kind: "seq"; variant: "stack" | "queue" | "list"; items: string[]; active?: number; note?: string }
export type AlgoViz = BarsState | GraphState | TreeState | SeqState;

export interface AlgoStep { viz: AlgoViz; line: number; op: string; text: string; stats: Record<string, number | string> }

export type AlgoInputKind = "array" | "array-param" | "graph" | "number" | "ops" | "array-bst";
export interface AlgoInput { values: number[]; param: number; text: string; start: string; goal: string }

export interface AlgoDef {
  id: string;
  name: string;
  category: "Sorting" | "Searching" | "Recursion" | "Graphs" | "Array Techniques" | "Data Structures";
  level: "Beginner" | "Intermediate" | "Advanced";
  summary: string;
  input: AlgoInputKind;
  paramLabel?: string;
  defaults: AlgoInput;
  pseudo: string[];
  complexity: { best: string; average: string; worst: string; space: string };
  keyIdea: string;
  python?: string;
  generate: (input: AlgoInput) => AlgoStep[];
}
