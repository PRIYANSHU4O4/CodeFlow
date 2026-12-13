/* Step generators: recursion call trees, graph algorithms and data-structure simulations. */
import type { AlgoStep, GraphEdge, GraphNode, GraphState, SeqState, TreeNodeView, TreeState } from "./types";

// ---------------- recursion ----------------
const tree = (nodes: TreeNodeView[]): TreeState => ({ kind: "tree", nodes: nodes.map((n) => ({ ...n })) });

export function factorialTree(n0: number): AlgoStep[] {
  const n = Math.max(0, Math.min(n0, 9)); const nodes: TreeNodeView[] = []; const steps: AlgoStep[] = []; let calls = 0;
  const add = (line: number, op: string, text: string) => steps.push({ viz: tree(nodes), line, op, text, stats: { calls, depth: depthOf() } });
  const depthOf = () => nodes.filter((x) => x.state === "active" || x.state === "waiting").length;
  const rec = (k: number, parent: string | null): number => {
    const id = `f${calls++}`; const node: TreeNodeView = { id, label: `fact(${k})`, parent, state: "active" }; nodes.push(node);
    add(0, `Call fact(${k})`, `fact(${k}) is called and gets its own stack frame. ${k <= 1 ? "This is the base case." : `It needs fact(${k - 1}) first, so it must wait.`}`);
    let v: number;
    if (k <= 1) { v = 1; add(1, "Base case", `k = ${k} ≤ 1: the base case. Return 1 immediately - no more recursion.`); }
    else {
      node.state = "waiting";
      const sub = rec(k - 1, id);
      node.state = "active"; v = k * sub;
      add(3, `Multiply ${k} × ${sub}`, `fact(${k - 1}) returned ${sub}. Now fact(${k}) can finish: ${k} × ${sub} = ${v}.`);
    }
    node.state = "done"; node.value = String(v);
    add(2, `Return ${v}`, `fact(${k}) returns ${v} to its caller and its frame is removed.`);
    return v;
  };
  add(0, "Start", `Recursion: a function that calls itself with a smaller problem. We compute ${n}! = ${n} × (${n}-1)! down to the base case.`);
  rec(n, null);
  return steps;
}

export function fibonacciTree(n0: number): AlgoStep[] {
  const n = Math.max(0, Math.min(n0, 7)); const nodes: TreeNodeView[] = []; const steps: AlgoStep[] = []; let calls = 0;
  const add = (line: number, op: string, text: string) => steps.push({ viz: tree(nodes), line, op, text, stats: { calls } });
  const rec = (k: number, parent: string | null, side?: "L" | "R"): number => {
    const id = `b${calls++}`; const node: TreeNodeView = { id, label: `fib(${k})`, parent, side, state: "active" }; nodes.push(node);
    add(0, `Call fib(${k})`, `fib(${k}) is called (call #${calls}). ${k < 2 ? "Base case!" : `It needs fib(${k - 1}) and fib(${k - 2}).`}`);
    let v: number;
    if (k < 2) { v = k; add(1, "Base case", `k = ${k} < 2, so fib(${k}) = ${k}.`); }
    else {
      node.state = "waiting";
      const a = rec(k - 1, id, "L"); const b = rec(k - 2, id, "R");
      node.state = "active"; v = a + b;
      add(2, `Add ${a} + ${b}`, `Both children returned: fib(${k - 1}) = ${a} and fib(${k - 2}) = ${b}. So fib(${k}) = ${a} + ${b} = ${v}.`);
    }
    node.state = "done"; node.value = String(v);
    add(1, `Return ${v}`, `fib(${k}) returns ${v}.`);
    return v;
  };
  add(0, "Start", `Naive recursive Fibonacci recomputes the same values again and again - watch how many calls fib(${n}) needs.`);
  rec(n, null);
  steps.push({ ...steps[steps.length - 1], op: "Done", text: `fib(${n}) finished with ${calls} calls in total. Many of them repeated work - that is why memoization/dynamic programming helps.`, line: 2 });
  return steps;
}

// ---------------- graphs ----------------
export const DEFAULT_GRAPH = "A-B:4, A-C:2, B-C:1, B-D:5, C-D:8, C-E:10, D-E:2, D-F:6, E-F:3";
const POS: Record<string, [number, number]> = { A: [60, 170], B: [200, 60], C: [200, 285], D: [370, 105], E: [380, 255], F: [540, 170], G: [290, 175], H: [470, 40] };

export function parseGraph(text: string): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const edges: GraphEdge[] = []; const ids: string[] = [];
  for (const tok of text.split(/[,\n;]+/).map((t) => t.trim()).filter(Boolean)) {
    const m = /^([A-Za-z0-9_]+)\s*-\s*([A-Za-z0-9_]+)(?:\s*:\s*(\d+(?:\.\d+)?))?$/.exec(tok);
    if (!m) throw new Error(`Could not read "${tok}". Use the format A-B:4 (nodes A and B joined by an edge of weight 4).`);
    const [, a, b, w] = m;
    if (a === b) throw new Error(`Edge "${tok}" joins a node to itself.`);
    for (const x of [a, b]) if (!ids.includes(x)) ids.push(x);
    edges.push({ from: a, to: b, w: w ? Number(w) : 1 });
  }
  if (ids.length < 2) throw new Error("Add at least one edge such as A-B:4.");
  if (ids.length > 12) throw new Error("Please use 12 nodes or fewer so the graph stays readable.");
  const useDefault = ids.every((i) => POS[i]);
  const nodes = ids.map((id, i) => {
    if (useDefault) return { id, x: POS[id][0], y: POS[id][1] };
    const ang = (i / ids.length) * Math.PI * 2 - Math.PI / 2;
    return { id, x: 300 + Math.cos(ang) * 230, y: 175 + Math.sin(ang) * 125 };
  });
  return { nodes, edges };
}
const ek = (a: string, b: string) => [a, b].sort().join("-");

class GraphRec {
  steps: AlgoStep[] = [];
  nodeState: GraphState["nodeState"] = {}; edgeState: GraphState["edgeState"] = {}; labels: Record<string, string> = {};
  stats: Record<string, number | string> = {};
  constructor(public g: { nodes: GraphNode[]; edges: GraphEdge[] }) {}
  add(line: number, op: string, text: string, structure?: GraphState["structure"]) {
    this.steps.push({ viz: { kind: "graph", nodes: this.g.nodes, edges: this.g.edges, directed: false, nodeState: { ...this.nodeState }, edgeState: { ...this.edgeState }, labels: { ...this.labels }, structure: structure ? { ...structure, items: [...structure.items] } : undefined }, line, op, text, stats: { ...this.stats } });
  }
  nbrs(u: string) {
    return this.g.edges.flatMap((e) => (e.from === u ? [{ v: e.to, w: e.w }] : e.to === u ? [{ v: e.from, w: e.w }] : [])).sort((a, b) => a.v.localeCompare(b.v));
  }
  path(prev: Record<string, string | null>, goal: string) {
    const p: string[] = []; for (let c: string | null = goal; c; c = prev[c] ?? null) p.unshift(c);
    return p;
  }
  showPath(p: string[]) {
    for (let i = 0; i < p.length; i++) { this.nodeState[p[i]] = "path"; if (i) this.edgeState[ek(p[i - 1], p[i])] = "path"; }
  }
}

export function bfs(text: string, start: string, goal: string): AlgoStep[] {
  const g = parseGraph(text); if (!g.nodes.some((n) => n.id === start)) throw new Error(`Start node "${start}" is not in the graph.`);
  const r = new GraphRec(g); r.stats = { visited: 1, dequeued: 0 };
  const queue = [start]; const seen = new Set([start]); const prev: Record<string, string | null> = { [start]: null };
  r.nodeState[start] = "frontier";
  r.add(0, "Start", `BFS explores level by level. Put the start node ${start} in the queue and mark it visited.`, { name: "queue", items: [...queue] });
  while (queue.length) {
    const u = queue.shift()!; r.stats.dequeued = (r.stats.dequeued as number) + 1;
    r.nodeState[u] = "current";
    r.add(3, `Dequeue ${u}`, `Take ${u} from the front of the queue. Now look at all of its neighbours.`, { name: "queue", items: [...queue] });
    if (u === goal) { const p = r.path(prev, goal); r.showPath(p); r.add(8, "Goal reached", `${goal} was reached. The shortest path (fewest edges) is ${p.join(" → ")}.`, { name: "queue", items: [...queue] }); return r.steps; }
    for (const { v } of r.nbrs(u)) {
      const key = ek(u, v); r.edgeState[key] = "active";
      if (!seen.has(v)) {
        seen.add(v); prev[v] = u; queue.push(v); r.nodeState[v] = "frontier"; r.stats.visited = seen.size; 
        r.add(5, `Visit ${v}`, `${v} has not been visited. Mark it visited, remember it was reached from ${u}, and add it to the back of the queue.`, { name: "queue", items: [...queue] });
        r.edgeState[key] = "tree";
      } else { r.add(4, `Skip ${v}`, `${v} was already visited, so ignore it.`, { name: "queue", items: [...queue] }); if (r.edgeState[key] === "active") delete r.edgeState[key]; }
    }
    r.nodeState[u] = "done";
    r.add(7, `${u} finished`, `All neighbours of ${u} have been processed.`, { name: "queue", items: [...queue] });
  }
  r.add(9, "Done", `The queue is empty: every node reachable from ${start} has been visited, in breadth-first order.`, { name: "queue", items: [] });
  return r.steps;
}

export function dfs(text: string, start: string, goal: string): AlgoStep[] {
  const g = parseGraph(text); if (!g.nodes.some((n) => n.id === start)) throw new Error(`Start node "${start}" is not in the graph.`);
  const r = new GraphRec(g); r.stats = { visited: 0 };
  const seen = new Set<string>(); const stack: string[] = []; const prev: Record<string, string | null> = { [start]: null }; let found = false;
  const rec = (u: string) => {
    if (found) return;
    seen.add(u); stack.push(u); r.stats.visited = seen.size; r.nodeState[u] = "current";
    r.add(1, `Visit ${u}`, `Visit ${u} and mark it visited. It is pushed on the call stack.`, { name: "stack", items: [...stack] });
    if (u === goal) { found = true; const p = r.path(prev, goal); r.showPath(p); r.add(1, "Goal reached", `${goal} was reached via ${p.join(" → ")} (DFS finds *a* path, not necessarily the shortest).`, { name: "stack", items: [...stack] }); return; }
    for (const { v } of r.nbrs(u)) {
      if (found) return;
      const key = ek(u, v);
      if (!seen.has(v)) {
        r.edgeState[key] = "tree"; prev[v] = u;
        r.add(3, `Go deeper to ${v}`, `${v} is unvisited, so follow the edge ${u}–${v} and go as deep as possible from ${v}.`, { name: "stack", items: [...stack] });
        r.nodeState[u] = "visited"; rec(v); if (found) return; r.nodeState[u] = "current";
        r.add(4, `Back at ${u}`, `Finished exploring from ${v}. Backtrack to ${u} and try its next neighbour.`, { name: "stack", items: [...stack] });
      } else r.add(2, `Skip ${v}`, `${v} was already visited - skip it.`, { name: "stack", items: [...stack] });
    }
    stack.pop(); r.nodeState[u] = "done";
    r.add(5, `${u} finished`, `${u} has no unvisited neighbours left. Pop it off the stack and go back.`, { name: "stack", items: [...stack] });
  };
  r.add(0, "Start", `DFS goes as deep as possible along one path, then backtracks. Start at ${start}.`, { name: "stack", items: [] });
  rec(start);
  if (!found) r.add(5, "Done", "Every reachable node has been visited in depth-first order.", { name: "stack", items: [] });
  return r.steps;
}

export function dijkstra(text: string, start: string, goal: string): AlgoStep[] {
  const g = parseGraph(text); if (!g.nodes.some((n) => n.id === start)) throw new Error(`Start node "${start}" is not in the graph.`);
  const r = new GraphRec(g); r.stats = { settled: 0, relaxations: 0 };
  const dist: Record<string, number> = {}; const prev: Record<string, string | null> = {}; const done = new Set<string>();
  g.nodes.forEach((n) => { dist[n.id] = Infinity; r.labels[n.id] = "∞"; }); dist[start] = 0; r.labels[start] = "0"; prev[start] = null;
  const pq = [start]; r.nodeState[start] = "frontier";
  const pqView = () => ({ name: "priority queue", items: pq.map((n) => `${n}:${dist[n]}`) });
  r.add(0, "Start", `Dijkstra finds the cheapest path from ${start} to every node. Distances start at ∞, except ${start} = 0.`, pqView());
  while (pq.length) {
    pq.sort((a, b) => dist[a] - dist[b] || a.localeCompare(b));
    const u = pq.shift()!; if (done.has(u)) continue; done.add(u); r.stats.settled = done.size; r.nodeState[u] = "current";
    r.add(3, `Settle ${u} (dist ${dist[u]})`, `Take the node with the smallest known distance: ${u} = ${dist[u]}. Its distance is now final.`, pqView());
    if (u === goal) { const p = r.path(prev, goal); r.showPath(p); r.add(8, "Goal reached", `Cheapest path to ${goal}: ${p.join(" → ")} with total cost ${dist[goal]}.`, pqView()); return r.steps; }
    for (const { v, w } of r.nbrs(u)) {
      if (done.has(v)) continue;
      const alt = dist[u] + w; const key = ek(u, v); r.edgeState[key] = "active"; r.stats.relaxations = (r.stats.relaxations as number) + 1;
      if (alt < dist[v]) {
        const was = dist[v]; dist[v] = alt; prev[v] = u; r.labels[v] = String(alt); if (!pq.includes(v)) pq.push(v); r.nodeState[v] = "frontier";
        r.add(6, `Relax ${u}→${v}`, `Going to ${v} through ${u} costs ${dist[u]} + ${w} = ${alt}, better than ${was === Infinity ? "∞" : was}. Update dist[${v}] = ${alt}.`, pqView());
      } else r.add(6, `Relax ${u}→${v}`, `Going to ${v} through ${u} costs ${dist[u]} + ${w} = ${alt}, which is not better than the current ${dist[v]}. Keep it.`, pqView());
      delete r.edgeState[key];
    }
    r.nodeState[u] = "done";
    Object.keys(prev).forEach((n) => { if (prev[n] && done.has(n)) r.edgeState[ek(prev[n]!, n)] = "tree"; });
    r.add(7, `${u} done`, `All edges out of ${u} have been relaxed.`, pqView());
  }
  r.add(9, "Done", `All reachable nodes are settled. Final distances: ${g.nodes.map((n) => `${n.id}=${dist[n.id] === Infinity ? "∞" : dist[n.id]}`).join(", ")}.`, pqView());
  return r.steps;
}

export function aStar(text: string, start: string, goal: string): AlgoStep[] {
  const g = parseGraph(text);
  if (!g.nodes.some((n) => n.id === start)) throw new Error(`Start node "${start}" is not in the graph.`);
  if (!g.nodes.some((n) => n.id === goal)) throw new Error(`A* needs a goal node - "${goal}" is not in the graph.`);
  const pos = Object.fromEntries(g.nodes.map((n) => [n.id, n]));
  const eu = (a: string, b: string) => Math.hypot(pos[a].x - pos[b].x, pos[a].y - pos[b].y);
  const scale = Math.min(...g.edges.map((e) => e.w / eu(e.from, e.to)));
  const h = (n: string) => Math.round(eu(n, goal) * scale * 10) / 10;
  const r = new GraphRec(g); r.stats = { expanded: 0 };
  const gs: Record<string, number> = { [start]: 0 }; const prev: Record<string, string | null> = { [start]: null }; const open = [start]; const closed = new Set<string>();
  const f = (n: string) => gs[n] + h(n);
  r.labels[start] = `${gs[start]}+${h(start)}`; r.nodeState[start] = "frontier";
  const view = () => ({ name: "open set (by f = g + h)", items: [...open].sort((a, b) => f(a) - f(b)).map((n) => `${n}:${Math.round(f(n) * 10) / 10}`) });
  r.add(0, "Start", `A* is Dijkstra with a guide: it picks the node with the smallest f = g + h, where g is the cost so far and h is a straight-line estimate to ${goal} (scaled so it never overestimates).`, view());
  while (open.length) {
    open.sort((a, b) => f(a) - f(b) || a.localeCompare(b));
    const u = open.shift()!; closed.add(u); r.stats.expanded = closed.size; r.nodeState[u] = "current";
    r.add(3, `Expand ${u} (f = ${Math.round(f(u) * 10) / 10})`, `${u} has the lowest f-score (g = ${gs[u]}, h = ${h(u)}). Expand it.`, view());
    if (u === goal) { const p = r.path(prev, goal); r.showPath(p); r.add(5, "Goal reached", `Found ${goal}! Path: ${p.join(" → ")} with cost ${gs[goal]}. Only ${closed.size} nodes were expanded.`, view()); return r.steps; }
    for (const { v, w } of r.nbrs(u)) {
      if (closed.has(v)) continue;
      const tg = gs[u] + w; const key = ek(u, v); r.edgeState[key] = "active";
      if (gs[v] === undefined || tg < gs[v]) {
        gs[v] = tg; prev[v] = u; if (!open.includes(v)) open.push(v); r.nodeState[v] = "frontier"; r.labels[v] = `${tg}+${h(v)}`;
        r.add(7, `Update ${v}`, `Reaching ${v} through ${u} costs g = ${tg}. With the heuristic h = ${h(v)} its score is f = ${Math.round((tg + h(v)) * 10) / 10}.`, view());
      } else r.add(7, `Skip ${v}`, `A cheaper way to ${v} (g = ${gs[v]}) is already known.`, view());
      delete r.edgeState[key];
    }
    r.nodeState[u] = "done";
  }
  r.add(9, "No path", `The open set is empty: there is no path from ${start} to ${goal}.`, view());
  return r.steps;
}

// ---------------- data structures ----------------
const seq = (variant: SeqState["variant"], items: string[], active?: number, note?: string): SeqState => ({ kind: "seq", variant, items: [...items], active, note });
const opsOf = (text: string) => text.split(/[,;\n]+/).map((t) => t.trim()).filter(Boolean);

export function stackOps(text: string): AlgoStep[] {
  const st: string[] = []; const steps: AlgoStep[] = []; let ops = 0;
  const add = (line: number, op: string, t: string, active?: number) => steps.push({ viz: seq("stack", st, active), line, op, text: t, stats: { size: st.length, ops } });
  add(0, "Empty stack", "A stack is Last-In, First-Out (LIFO): you can only add or remove at the top, like a pile of plates.");
  for (const o of opsOf(text)) {
    const [cmd, arg] = o.split(/\s+/); ops++;
    if (cmd === "push" && arg !== undefined) { st.push(arg); add(1, `push(${arg})`, `Place ${arg} on top of the stack. The stack now has ${st.length} item${st.length === 1 ? "" : "s"}.`, st.length - 1); }
    else if (cmd === "pop") { if (!st.length) add(2, "pop()", "Stack underflow: the stack is empty, so there is nothing to pop."); else { const v = st.pop(); add(2, "pop()", `Remove and return the top item: ${v}. It was the most recently pushed item still on the stack.`); } }
    else if (cmd === "peek") { if (!st.length) add(3, "peek()", "The stack is empty - nothing to peek at."); else add(3, "peek()", `The top item is ${st[st.length - 1]}. peek only looks; it does not remove anything.`, st.length - 1); }
    else throw new Error(`Unknown operation "${o}". Use: push 3, pop, peek`);
  }
  return steps;
}

export function queueOps(text: string): AlgoStep[] {
  const q: string[] = []; const steps: AlgoStep[] = []; let ops = 0;
  const add = (line: number, op: string, t: string, active?: number) => steps.push({ viz: seq("queue", q, active), line, op, text: t, stats: { size: q.length, ops } });
  add(0, "Empty queue", "A queue is First-In, First-Out (FIFO): items join at the back and leave from the front, like people waiting in line.");
  for (const o of opsOf(text)) {
    const [cmd, arg] = o.split(/\s+/); ops++;
    if (cmd === "enqueue" && arg !== undefined) { q.push(arg); add(1, `enqueue(${arg})`, `${arg} joins the back of the queue. The queue now has ${q.length} item${q.length === 1 ? "" : "s"}.`, q.length - 1); }
    else if (cmd === "dequeue") { if (!q.length) add(2, "dequeue()", "Queue underflow: the queue is empty."); else { const v = q.shift(); add(2, "dequeue()", `${v} leaves from the front - it has been waiting the longest.`); } }
    else if (cmd === "front") { if (!q.length) add(3, "front()", "The queue is empty."); else add(3, "front()", `The front item is ${q[0]}. front only looks; nothing is removed.`, 0); }
    else throw new Error(`Unknown operation "${o}". Use: enqueue 3, dequeue, front`);
  }
  return steps;
}

export function linkedListOps(text: string): AlgoStep[] {
  const l: string[] = []; const steps: AlgoStep[] = []; let ops = 0;
  const add = (line: number, op: string, t: string, active?: number) => steps.push({ viz: seq("list", l, active), line, op, text: t, stats: { length: l.length, ops } });
  add(0, "Empty list", "A linked list is a chain of nodes. Each node stores a value and a pointer to the next node; the head pointer marks the start.");
  for (const o of opsOf(text)) {
    const [cmd, arg] = o.split(/\s+/); ops++;
    if (cmd === "append" && arg !== undefined) {
      for (let i = 0; i < l.length; i++) add(1, "Walk to the tail", `Follow the next pointers: at node ${l[i]}${i === l.length - 1 ? " - its next is empty, so this is the tail" : ", keep going"}.`, i);
      l.push(arg); add(1, `append(${arg})`, `Create a new node ${arg} and point the old tail's next pointer at it.`, l.length - 1);
    } else if (cmd === "prepend" && arg !== undefined) { l.unshift(arg); add(2, `prepend(${arg})`, `Create node ${arg}, point its next at the old head, and move head to it. This needs no traversal - O(1).`, 0); }
    else if (cmd === "delete" && arg !== undefined) {
      const i = l.indexOf(arg);
      for (let k = 0; k <= (i < 0 ? l.length - 1 : i); k++) add(3, "Search", `Look at node ${l[k]}: ${l[k] === arg ? "this is the node to delete." : "not it, move on."}`, k);
      if (i < 0) add(3, `delete(${arg})`, `${arg} is not in the list, so nothing changes.`);
      else { l.splice(i, 1); add(3, `delete(${arg})`, `Re-link the previous node's next pointer past ${arg}, so the node is no longer reachable.`, Math.max(0, i - 1)); }
    } else if (cmd === "find" && arg !== undefined) {
      const i = l.indexOf(arg);
      for (let k = 0; k <= (i < 0 ? l.length - 1 : i); k++) add(4, "Traverse", `Check node ${l[k]} (position ${k}): ${l[k] === arg ? "match!" : "no match."}`, k);
      add(4, `find(${arg})`, i < 0 ? `${arg} is not in the list.` : `${arg} found at position ${i}.`, i < 0 ? undefined : i);
    } else throw new Error(`Unknown operation "${o}". Use: append 3, prepend 1, delete 3, find 5`);
  }
  return steps;
}

export function bstOps(values: number[], target: number): AlgoStep[] {
  interface B { v: number; l?: B; r?: B }
  let root: B | undefined; const steps: AlgoStep[] = []; let count = 0;
  const flat = (hl: Record<string, TreeNodeView["state"]> = {}): TreeState => {
    const out: TreeNodeView[] = [];
    const walk = (n: B | undefined, parent: string | null, side?: "L" | "R") => { if (!n) return; out.push({ id: `n${n.v}`, label: String(n.v), parent, side, state: hl[`n${n.v}`] ?? "idle" }); walk(n.l, `n${n.v}`, "L"); walk(n.r, `n${n.v}`, "R"); };
    walk(root, null); return { kind: "tree", nodes: out };
  };
  const add = (hl: Record<string, TreeNodeView["state"]>, line: number, op: string, t: string) => steps.push({ viz: flat(hl), line, op, text: t, stats: { nodes: count } });
  steps.push({ viz: flat(), line: 0, op: "Start", text: "A binary search tree keeps smaller values in the left subtree and larger values in the right subtree, so searching can skip half the tree at each step.", stats: { nodes: 0 } });
  for (const v of [...new Set(values)]) {
    if (!root) { root = { v }; count++; add({ [`n${v}`]: "found" }, 1, `Insert ${v}`, `The tree is empty, so ${v} becomes the root.`); continue; }
    let cur = root; const path: string[] = [];
    for (;;) {
      path.push(`n${cur.v}`);
      const hl: Record<string, TreeNodeView["state"]> = Object.fromEntries(path.map((p) => [p, "active" as const]));
      add(hl, 2, `Compare ${v} with ${cur.v}`, `${v} ${v < cur.v ? "<" : ">"} ${cur.v}, so go ${v < cur.v ? "left" : "right"}.`);
      const nxt = v < cur.v ? cur.l : cur.r;
      if (!nxt) { const node = { v }; if (v < cur.v) cur.l = node; else cur.r = node; count++; add({ [`n${v}`]: "found" }, 3, `Insert ${v}`, `Found an empty spot - ${v} becomes the ${v < cur.v ? "left" : "right"} child of ${cur.v}.`); break; }
      cur = nxt;
    }
  }
  let cur = root; const path: string[] = [];
  add({}, 4, `Search ${target}`, `Now search for ${target}, starting from the root.`);
  while (cur) {
    path.push(`n${cur.v}`);
    if (cur.v === target) { add({ ...Object.fromEntries(path.map((p) => [p, "active" as const])), [`n${cur.v}`]: "found" }, 5, "Found", `${target} found after visiting ${path.length} node${path.length === 1 ? "" : "s"}.`); return steps; }
    add(Object.fromEntries(path.map((p) => [p, "active" as const])), 5, `Compare ${target} with ${cur.v}`, `${target} ${target < cur.v ? "<" : ">"} ${cur.v}, so go ${target < cur.v ? "left" : "right"}.`);
    cur = target < cur.v ? cur.l : cur.r;
  }
  add({}, 6, "Not found", `Reached an empty spot: ${target} is not in the tree (after ${path.length} comparisons).`);
  return steps;
}
