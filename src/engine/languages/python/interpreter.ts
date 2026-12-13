/* Tracing tree-walking interpreter for a practical Python subset.
 * It never uses eval/Function: user code is parsed into an AST and interpreted here, so it cannot touch
 * the host page, DOM, network or filesystem. An operation/time/step budget stops infinite loops. */
import { ex, type RunError, type RunResult, type RunOptions, type ValView, type HeapView, type FrameView, type VizMeta, type Explain } from "../../types";
import { LimitError, Recorder, FRIENDLY_HINTS, type CapturedState } from "../../snapshots/recorder";
import { parsePython, PySyntaxError, type N } from "./parser";
import {
  EXC, Frame, PyBound, PyBuiltin, PyClass, PyDict, PyFloat, PyFunc, PyList, PyModule, PyObj, PyRange, PySet, PySuper, PyThrow, PyTuple,
  binop, classAttr, compare, contains, eq, exc, excMessage, formatSpec, hkey, hooks, isInt, isNumeric, isSubclass, iterate, num, repr, resetIds, seqRepeatCount, str, truthy, typeName,
  type ScopeInfo,
} from "./values";
import { MUTATORS, dictSet, getMethod, getModule, makeBuiltins, makeSet } from "./lib";

class PySlice { constructor(public lo: any, public up: any, public st: any) {} }
type Completion = undefined | { k: "b" } | { k: "c" } | { k: "r"; v: any };
const BRK: Completion = { k: "b" };
const CNT: Completion = { k: "c" };

const short = (s: string, n = 38) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const rv = (v: any) => short(repr(v));
const VERBS: Record<string, [string, string]> = {
  "+": ["adds", "added to"], "-": ["subtracts", "subtracted from"], "*": ["multiplies", "multiplied by"], "/": ["divides", "divided by"],
  "//": ["floor-divides", "floor-divided by"], "%": ["takes the remainder of", "remainder with"], "**": ["raises to the power of", "raised to"],
};
const AUGVERB: Record<string, string> = { "+": "increased by", "-": "decreased by", "*": "multiplied by", "/": "divided by", "//": "floor-divided by", "%": "reduced modulo", "**": "raised to the power" };

const EXPR_TYPES = new Set([
  "Num", "Str", "Const", "Name", "FStr", "IfExp", "BoolOp", "UnaryOp", "Compare", "BinOp",
  "Call", "Starred", "Subscript", "Slice", "Attribute", "List", "Tuple", "Set", "Dict", "Lambda", "Comp",
]);

type ScopeKind = "module" | "function" | "class" | "comp";

interface StaticScope {
  kind: ScopeKind;
  parent: StaticScope | null;
  locals: Set<string>;
  globals: Map<string, number>;
  nonlocals: Map<string, number>;
  assigned: Set<string>;
}

type TargetMode = "assign" | "augassign" | "delete" | "loop";

function invalidTargetMessage(t: N, mode: TargetMode): string {
  if (mode === "augassign") {
    return `'${t.type.toLowerCase()}' is an illegal expression for augmented assignment`;
  }
  const verb = mode === "delete" ? "delete" : "assign to";
  if (t.type === "Num" || t.type === "Str" || t.type === "FStr" || t.type === "Const") {
    return `cannot ${verb} literal`;
  }
  if (t.type === "Call") return `cannot ${verb} function call`;
  if (t.type === "Comp") return `cannot ${verb} comprehension`;
  if (t.type === "Lambda") return `cannot ${verb} lambda`;
  return `cannot ${verb} expression`;
}

function validateTarget(t: N, mode: TargetMode): void {
  switch (t.type) {
    case "Name":
    case "Attribute":
    case "Subscript":
      return;
    case "Tuple":
    case "List":
      if (mode === "augassign") {
        throw new PySyntaxError(invalidTargetMessage(t, mode), t.line);
      }
      for (const elt of t.elts) validateTarget(elt, mode);
      return;
    default:
      if (!EXPR_TYPES.has(t.type)) {
        throw new Error(`Scope analyzer encountered unsupported target node: ${t.type} (line ${t.line})`);
      }
      throw new PySyntaxError(invalidTargetMessage(t, mode), t.line);
  }
}

function importBindName(name: string, alias: string | null): string {
  return alias ?? name.split(".")[0];
}

function validateNonlocal(name: string, line: number, enclosing: StaticScope | null): void {
  for (let p = enclosing; p; p = p.parent) {
    if (p.kind === "module") break;
    if (p.kind === "class" || p.kind === "comp") continue;
    if (p.globals.has(name)) break;
    if (p.locals.has(name) || p.nonlocals.has(name)) return;
  }
  throw new PySyntaxError(`no binding for nonlocal '${name}' found`, line);
}

function analyzeComp(comp: N, enclosing: StaticScope, scopeMap: Map<N, ScopeInfo>): void {
  const compScope: StaticScope = {
    kind: "comp", parent: enclosing,
    locals: new Set(), globals: new Map(), nonlocals: new Map(), assigned: new Set(),
  };
  const addTarget = (t: N) => {
    if (t.type === "Name") compScope.locals.add(t.id);
    else if (t.type === "Tuple" || t.type === "List") t.elts.forEach(addTarget);
    else if (t.type === "Attribute" || t.type === "Subscript") return;
    else {
      throw new Error(`Scope analyzer encountered unsupported comprehension target node: ${t.type} (line ${t.line})`);
    }
  };
  for (const g of comp.gens) {
    validateTarget(g.target, "loop");
    addTarget(g.target);
  }
  scopeMap.set(comp, { locals: compScope.locals, globals: new Set(), nonlocals: new Set() });

  // gens[0].iter was analyzed in `enclosing`; analyze remaining comprehension expressions in `compScope`.
  const innerExprs: N[] = [];
  comp.gens.forEach((g: { target: N; iter: N; ifs: N[] }, idx: number) => {
    if (idx > 0) innerExprs.push(g.iter);
    if (g.target.type === "Subscript" || g.target.type === "Attribute") innerExprs.push(g.target);
    else if (g.target.type === "Tuple" || g.target.type === "List") {
      const pushNestedTargetExprs = (t: N) => {
        if (t.type === "Subscript" || t.type === "Attribute") innerExprs.push(t);
        else if (t.type === "Tuple" || t.type === "List") t.elts.forEach(pushNestedTargetExprs);
      };
      pushNestedTargetExprs(g.target);
    }
    innerExprs.push(...g.ifs);
  });
  innerExprs.push(comp.elt);
  if (comp.val) innerExprs.push(comp.val);
  for (const e of innerExprs) analyzeScopeBody(e, compScope, [], scopeMap, true);
}

function analyzeScopeBody(
  nodes: N[] | N,
  scope: StaticScope,
  params: { name: string; def: N | null; star: string }[],
  scopeMap: Map<N, ScopeInfo>,
  isExprBody: boolean,
): void {
  const collectTarget = (t: N) => {
    if (t.type === "Name") scope.assigned.add(t.id);
    else if (t.type === "Tuple" || t.type === "List") t.elts.forEach(collectTarget);
    else if (t.type === "Attribute" || t.type === "Subscript") return;
    else throw new Error(`Scope analyzer encountered unsupported target node: ${t.type} (line ${t.line})`);
  };

  const collectStmts = (stmts: N[]) => {
    for (const s of stmts) {
      switch (s.type) {
        case "Assign":
          for (const t of s.targets) {
            validateTarget(t, "assign");
            collectTarget(t);
          }
          break;
        case "AugAssign":
          validateTarget(s.target, "augassign");
          if (s.target.type === "Name") scope.assigned.add(s.target.id);
          break;
        case "Delete":
          for (const t of s.targets) {
            validateTarget(t, "delete");
            collectTarget(t);
          }
          break;
        case "For":
          validateTarget(s.target, "loop");
          collectTarget(s.target);
          collectStmts(s.body);
          collectStmts(s.orelse);
          break;
        case "While":
          collectStmts(s.body);
          collectStmts(s.orelse);
          break;
        case "If":
          collectStmts(s.body);
          collectStmts(s.orelse);
          break;
        case "Try":
          collectStmts(s.body);
          for (const h of s.handlers) {
            if (h.name) scope.assigned.add(h.name);
            collectStmts(h.body);
          }
          collectStmts(s.orelse);
          collectStmts(s.finalbody);
          break;
        case "Import":
          for (const x of s.names) scope.assigned.add(importBindName(x.name, x.alias));
          break;
        case "ImportFrom":
          for (const x of s.names) if (x.name !== "*") scope.assigned.add(x.alias ?? x.name);
          break;
        case "FunctionDef":
        case "ClassDef":
          scope.assigned.add(s.name);
          break;
        case "Global":
          for (const nm of s.names) if (!scope.globals.has(nm)) scope.globals.set(nm, s.line);
          break;
        case "Nonlocal":
          if (scope.kind === "module") {
            throw new PySyntaxError("nonlocal declaration not allowed at module level", s.line);
          }
          for (const nm of s.names) if (!scope.nonlocals.has(nm)) scope.nonlocals.set(nm, s.line);
          break;
        case "Pass":
        case "Break":
        case "Continue":
        case "Return":
        case "Raise":
        case "Assert":
        case "ExprStmt":
          break;
        default:
          throw new Error(`Scope analyzer encountered unsupported statement node: ${s.type} (line ${s.line})`);
      }
    }
  };

  for (const p of params) scope.assigned.add(p.name);
  if (!isExprBody && Array.isArray(nodes)) collectStmts(nodes);

  if (scope.kind === "function" || scope.kind === "class") {
    for (const p of params) {
      if (scope.globals.has(p.name)) throw new PySyntaxError(`name '${p.name}' is parameter and global`, scope.globals.get(p.name)!);
      if (scope.nonlocals.has(p.name)) throw new PySyntaxError(`name '${p.name}' is parameter and nonlocal`, scope.nonlocals.get(p.name)!);
    }
    for (const [nm, line] of scope.nonlocals) {
      if (scope.globals.has(nm)) throw new PySyntaxError(`name '${nm}' is nonlocal and global`, line);
      validateNonlocal(nm, line, scope.parent);
    }
  }

  if (scope.kind === "function" || scope.kind === "comp") {
    for (const nm of scope.assigned) {
      if (!scope.globals.has(nm) && !scope.nonlocals.has(nm)) scope.locals.add(nm);
    }
  }

  const seenRead = new Set<string>();
  const seenAssign = new Set<string>();
  const checkOrder = scope.kind === "function" || scope.kind === "class";

  const walkExpr = (e: N | null | undefined): void => {
    if (!e) return;
    switch (e.type) {
      case "Num":
      case "Str":
      case "Const":
        return;
      case "Name":
        seenRead.add(e.id);
        return;
      case "FStr":
        for (const p of e.parts) if (typeof p !== "string") walkExpr(p.expr);
        return;
      case "IfExp":
        walkExpr(e.test);
        walkExpr(e.body);
        walkExpr(e.orelse);
        return;
      case "BoolOp":
        for (const v of e.values) walkExpr(v);
        return;
      case "UnaryOp":
        walkExpr(e.operand);
        return;
      case "Compare":
        walkExpr(e.left);
        for (const c of e.comps) walkExpr(c);
        return;
      case "BinOp":
        walkExpr(e.left);
        walkExpr(e.right);
        return;
      case "Call":
        walkExpr(e.func);
        for (const a of e.args) walkExpr(a);
        for (const kw of e.kwargs) walkExpr(kw.value);
        return;
      case "Starred":
        walkExpr(e.value);
        return;
      case "Subscript":
        walkExpr(e.value);
        walkExpr(e.index);
        return;
      case "Slice":
        walkExpr(e.lower);
        walkExpr(e.upper);
        walkExpr(e.step);
        return;
      case "Attribute":
        walkExpr(e.value);
        return;
      case "List":
      case "Tuple":
      case "Set":
        for (const elt of e.elts) walkExpr(elt);
        return;
      case "Dict":
        for (const k of e.keys) walkExpr(k);
        for (const v of e.values) walkExpr(v);
        return;
      case "Lambda": {
        for (const p of e.params) if (p.def) walkExpr(p.def);
        const child: StaticScope = {
          kind: "function", parent: scope,
          locals: new Set(), globals: new Map(), nonlocals: new Map(), assigned: new Set(),
        };
        analyzeScopeBody(e.body, child, e.params, scopeMap, true);
        scopeMap.set(e, { locals: child.locals, globals: new Set(), nonlocals: new Set() });
        return;
      }
      case "Comp": {
        if (e.gens.length > 0) walkExpr(e.gens[0].iter);
        analyzeComp(e, scope, scopeMap);
        return;
      }
      default:
        throw new Error(`Scope analyzer encountered unsupported expression node: ${e.type} (line ${e.line})`);
    }
  };

  const walkTarget = (t: N): void => {
    if (t.type === "Name") { seenAssign.add(t.id); return; }
    if (t.type === "Tuple" || t.type === "List") { t.elts.forEach(walkTarget); return; }
    if (t.type === "Subscript") { walkExpr(t.value); walkExpr(t.index); return; }
    if (t.type === "Attribute") { walkExpr(t.value); return; }
    throw new Error(`Scope analyzer encountered unsupported target node: ${t.type} (line ${t.line})`);
  };

  const walkStmts = (stmts: N[]): void => {
    for (const s of stmts) {
      switch (s.type) {
        case "Assign":
          walkExpr(s.value);
          s.targets.forEach(walkTarget);
          break;
        case "AugAssign":
          if (s.target.type === "Name") seenRead.add(s.target.id);
          else if (s.target.type === "Subscript" || s.target.type === "Attribute") walkTarget(s.target);
          else throw new Error(`Scope analyzer encountered unsupported AugAssign target node: ${s.target.type} (line ${s.line})`);
          walkExpr(s.value);
          if (s.target.type === "Name") seenAssign.add(s.target.id);
          break;
        case "ExprStmt":
          walkExpr(s.value);
          break;
        case "Return":
          walkExpr(s.value);
          break;
        case "Raise":
          walkExpr(s.exc);
          break;
        case "Assert":
          walkExpr(s.test);
          walkExpr(s.msg);
          break;
        case "Delete":
          for (const t of s.targets) walkTarget(t);
          break;
        case "Import":
          for (const x of s.names) seenAssign.add(importBindName(x.name, x.alias));
          break;
        case "ImportFrom":
          for (const x of s.names) if (x.name !== "*") seenAssign.add(x.alias ?? x.name);
          break;
        case "If":
          walkExpr(s.test);
          walkStmts(s.body);
          walkStmts(s.orelse);
          break;
        case "While":
          walkExpr(s.test);
          walkStmts(s.body);
          walkStmts(s.orelse);
          break;
        case "For":
          walkExpr(s.iter);
          walkTarget(s.target);
          walkStmts(s.body);
          walkStmts(s.orelse);
          break;
        case "Try":
          walkStmts(s.body);
          for (const h of s.handlers) {
            walkExpr(h.etype);
            if (h.name) seenAssign.add(h.name);
            walkStmts(h.body);
          }
          walkStmts(s.orelse);
          walkStmts(s.finalbody);
          break;
        case "Global":
        case "Nonlocal":
          if (checkOrder) {
            const kind = s.type === "Global" ? "global" : "nonlocal";
            for (const nm of s.names) {
              if (seenAssign.has(nm)) throw new PySyntaxError(`name '${nm}' is assigned to before ${kind} declaration`, s.line);
              if (seenRead.has(nm)) throw new PySyntaxError(`name '${nm}' is used prior to ${kind} declaration`, s.line);
            }
          }
          break;
        case "FunctionDef": {
          for (const p of s.params) if (p.def) walkExpr(p.def);
          seenAssign.add(s.name);
          const child: StaticScope = {
            kind: "function", parent: scope,
            locals: new Set(), globals: new Map(), nonlocals: new Map(), assigned: new Set(),
          };
          analyzeScopeBody(s.body, child, s.params, scopeMap, false);
          scopeMap.set(s, {
            locals: child.locals,
            globals: new Set(child.globals.keys()),
            nonlocals: new Set(child.nonlocals.keys()),
          });
          break;
        }
        case "ClassDef": {
          for (const b of s.bases) walkExpr(b);
          seenAssign.add(s.name);
          const child: StaticScope = {
            kind: "class", parent: scope,
            locals: new Set(), globals: new Map(), nonlocals: new Map(), assigned: new Set(),
          };
          analyzeScopeBody(s.body, child, [], scopeMap, false);
          scopeMap.set(s, {
            locals: new Set(),
            globals: new Set(child.globals.keys()),
            nonlocals: new Set(child.nonlocals.keys()),
          });
          break;
        }
        case "Pass":
        case "Break":
        case "Continue":
          break;
        default:
          throw new Error(`Scope analyzer encountered unsupported statement node: ${s.type} (line ${s.line})`);
      }
    }
  };

  if (isExprBody) walkExpr(nodes as N);
  else walkStmts(nodes as N[]);
}

export function analyzePythonScopes(ast: N): Map<N, ScopeInfo> {
  if (ast.type !== "Module") {
    throw new Error(`Scope analyzer expected Module root node, got: ${ast.type} (line ${ast.line})`);
  }
  const scopeMap = new Map<N, ScopeInfo>();
  const modScope: StaticScope = {
    kind: "module", parent: null,
    locals: new Set(), globals: new Map(), nonlocals: new Map(), assigned: new Set(),
  };
  analyzeScopeBody(ast.body, modScope, [], scopeMap, false);
  return scopeMap;
}

class Interp {
  rec: Recorder;
  globalFrame = new Frame("<module>", null, true);
  stack: Frame[] = [this.globalFrame];
  builtins: Map<string, any>;
  curLine = 0;
  lastCmp: { left: string; right: string; op: string } | null = null;
  lastWrite = "";
  printFn: PyBuiltin;
  handling: PyObj[] = [];
  scopes: Map<N, ScopeInfo>;

  constructor(opts: RunOptions, scopes: Map<N, ScopeInfo> = new Map()) {
    this.scopes = scopes;
    resetIds();
    this.rec = new Recorder(() => this.capture(), opts.maxSteps ?? 3000, opts.maxMs ?? 3500);
    this.builtins = makeBuiltins((s) => { this.lastWrite = s; this.rec.write(s); });
    this.printFn = this.builtins.get("print");
    this.builtins.set("__getattr", new PyBuiltin("__getattr", (a) => this.getAttr(a[0], a[1])));
    this.builtins.set("super", new PyBuiltin("super", () => {
      const fr: any = this.stack[this.stack.length - 1];
      const fn: PyFunc | undefined = fr.fn;
      if (!fn || !fn.cls) throw exc("RuntimeError", "super(): no arguments - only works inside a method of a class");
      return new PySuper(fr.vars.get(fn.params[0].name), fn.cls);
    }));
    hooks.call = (f, args, kw) => this.callValue(f, args, kw ?? {});
  }

  // ---------- state capture ----------
  capture(): CapturedState {
    const heap: Record<number, HeapView> = {};
    const ser = (v: any): ValView => {
      if (v === null || v === undefined) return { kind: "none", text: "None" };
      if (typeof v === "boolean") return { kind: "bool", text: v ? "True" : "False" };
      if (isInt(v)) return { kind: "int", text: String(v) };
      if (v instanceof PyFloat) return { kind: "float", text: repr(v) };
      if (typeof v === "string") return { kind: "str", text: short(repr(v), 44) };
      if (v instanceof PyFunc || v instanceof PyBuiltin || v instanceof PyBound) return { kind: "func", text: `function ${(v as any).name ?? ""}`.trim() };
      if (v instanceof PyClass) return { kind: "class", text: `class ${v.name}` };
      if (v instanceof PyModule) return { kind: "other", text: `module ${v.name}` };
      if (v instanceof PyRange) return { kind: "other", text: repr(v) };
      if (v instanceof PyList || v instanceof PyTuple || v instanceof PyDict || v instanceof PySet || v instanceof PyObj) {
        const id = (v as any).id as number;
        if (!heap[id]) {
          const type = v instanceof PyList ? "list" : v instanceof PyTuple ? "tuple" : v instanceof PyDict ? "dict" : v instanceof PySet ? "set" : "object";
          const h: HeapView = { id, type, typeName: v instanceof PyObj ? v.cls.name : type, items: [], entries: [], more: 0 };
          heap[id] = h;
          if (v instanceof PyList || v instanceof PyTuple) { h.items = v.items.slice(0, 60).map(ser); h.more = Math.max(0, v.items.length - 60); }
          else if (v instanceof PySet) { h.items = [...v.map.values()].slice(0, 60).map(ser); }
          else if (v instanceof PyDict) { h.entries = [...v.map.values()].slice(0, 40).map(([k, x]) => ({ key: ser(k), val: ser(x) })); h.more = Math.max(0, v.map.size - 40); }
          else h.entries = [...v.attrs].map(([k, x]) => ({ key: { kind: "str", text: k }, val: ser(x) }));
        }
        return { kind: "ref", text: v instanceof PyObj ? v.cls.name : `${typeName(v)}`, ref: id };
      }
      return { kind: "other", text: String(v) };
    };
    const frames: FrameView[] = this.stack.map((f) => ({
      name: f.name, line: f.line, isGlobal: f.isGlobal,
      vars: [...f.vars].filter(([k, v]) => !k.startsWith("__") && !(f.isGlobal && v instanceof PyModule)).map(([name, v]) => ({ name, val: ser(v) })),
    }));
    return { frames, heap, depth: this.stack.length - 1 };
  }

  emit(line: number, ev: Parameters<Recorder["emit"]>[1], explain: Explain, viz: VizMeta = { kind: "none" }, extra: Parameters<Recorder["emit"]>[4] = {}) {
    this.rec.emit(line, ev, explain, viz, extra);
  }

  // ---------- scopes ----------
  lookup(name: string, f: Frame): any {
    if (f.globals.has(name)) {
      if (this.globalFrame.vars.has(name)) return this.globalFrame.vars.get(name);
      if (this.builtins.has(name)) return this.builtins.get(name);
      throw exc("NameError", `name '${name}' is not defined`);
    }
    if (f.nonlocals.has(name)) {
      for (let p = f.parent; p && !p.isGlobal; p = p.parent) {
        if (p.isClass) continue;
        if (p.globals.has(name)) break;
        if (p.nonlocals.has(name)) continue;
        if (p.locals.has(name)) {
          if (p.vars.has(name)) return p.vars.get(name);
          throw exc("NameError", `cannot access free variable '${name}' where it is not associated with a value in enclosing scope`);
        }
      }
      throw exc("NameError", `cannot access free variable '${name}' where it is not associated with a value in enclosing scope`);
    }
    if (!f.isGlobal && f.locals.has(name)) {
      if (f.vars.has(name)) return f.vars.get(name);
      throw exc("UnboundLocalError", `cannot access local variable '${name}' where it is not associated with a value`);
    }
    if (f.vars.has(name)) return f.vars.get(name);
    for (let fr = f.parent; fr && !fr.isGlobal; fr = fr.parent) {
      if (fr.isClass) continue;
      if (fr.globals.has(name)) break;
      if (fr.nonlocals.has(name)) continue;
      if (fr.locals.has(name)) {
        if (fr.vars.has(name)) return fr.vars.get(name);
        throw exc("NameError", `cannot access free variable '${name}' where it is not associated with a value in enclosing scope`);
      }
      if (fr.vars.has(name)) return fr.vars.get(name);
    }
    if (this.globalFrame.vars.has(name)) return this.globalFrame.vars.get(name);
    if (this.builtins.has(name)) return this.builtins.get(name);
    throw exc("NameError", `name '${name}' is not defined`);
  }
  resolveTargetFrame(name: string, f: Frame): Frame {
    if (f.globals.has(name)) return this.globalFrame;
    if (f.nonlocals.has(name)) {
      for (let p = f.parent; p && !p.isGlobal; p = p.parent) {
        if (p.isClass) continue;
        if (p.globals.has(name)) break;
        if (p.locals.has(name)) return p;
      }
      throw exc("NameError", `no binding for nonlocal '${name}' found`);
    }
    return f;
  }
  setVar(name: string, val: any, f: Frame) {
    const target = this.resolveTargetFrame(name, f);
    const isNew = !target.vars.has(name); const old = target.vars.get(name);
    target.vars.set(name, val);
    return { isNew, old };
  }

  // ---------- statements ----------
  execBlock(stmts: N[], f: Frame): Completion {
    for (const s of stmts) { const c = this.exec(s, f); if (c) return c; }
    return undefined;
  }

  exec(n: N, f: Frame): Completion {
    this.rec.tick(); this.curLine = n.line; f.line = n.line;
    switch (n.type) {
      case "Assign": return this.execAssign(n, f);
      case "AugAssign": return this.execAug(n, f);
      case "ExprStmt": {
        const before = this.rec.snaps.length;
        const v = this.ev(n.value, f);
        if (n.value.type !== "Call" || (this.rec.snaps.length === before && !(n.value.func.type === "Name" && this.builtins.has(n.value.func.id) && n.value.func.id !== "print"))) {
          if (n.value.type !== "Call" && !(n.value.type === "Str")) {
            this.emit(n.line, "expression_evaluation", ex(`The expression ${n.value.text} is evaluated and gives ${rv(v)}. The result is not stored anywhere.`, undefined, `Expression statement: the value ${rv(v)} (${typeName(v)}) is computed and discarded.`), { kind: "none" });
          }
        }
        return;
      }
      case "If": return this.execIf(n, f);
      case "While": return this.execWhile(n, f);
      case "For": return this.execFor(n, f);
      case "FunctionDef": {
        const defaults = new Map<string, any>();
        for (const p of n.params) if (p.def) defaults.set(p.name, this.ev(p.def, f));
        const fn = new PyFunc(n.name, n.params, n.body, f, false, defaults, null, this.scopes.get(n));
        const r = this.setVar(n.name, fn, f);
        const sig = n.params.map((p: any) => p.star + p.name).join(", ");
        this.emit(n.line, "function_definition", ex(
          `Python creates a function named ${n.name}(${sig}) and stores it under that name. The body does not run yet - it only runs when the function is called.`,
          `A function object is created and bound to the name ${n.name}. Parameters (${sig || "none"}) become local variables on each call.`,
          `MAKE_FUNCTION: a function object capturing its defining scope (closure) is created and bound to ${n.name}${r.isNew ? "" : ", replacing the previous binding"}.`,
        ), { kind: "define", writes: n.name }, { variable: n.name, value: `function ${n.name}` });
        return;
      }
      case "ClassDef": return this.execClass(n, f);
      case "Return": {
        if (this.stack.length < 2) throw exc("RuntimeError", "'return' outside function");
        const v = n.value ? this.ev(n.value, f) : null;
        const fr: any = f;
        this.emit(n.line, "function_return", ex(
          `${f.name} finishes and sends back the value ${rv(v)} to the code that called it.`,
          `The return statement evaluates ${n.value ? "`" + n.value.text + "`" : "nothing (None)"} and hands ${rv(v)} back to the caller. The frame for ${f.name} is about to be removed.`,
          `RETURN_VALUE: ${rv(v)} (${typeName(v)}) is passed to the caller; the frame is popped next.`,
        ), { kind: "return", call: { name: f.name, args: fr.argViews ?? [], returnValue: rv(v) }, reads: this.operandsOf(n.value, f).map((o) => o.label) }, { value: rv(v) });
        return { k: "r", v };
      }
      case "Pass": case "Global": case "Nonlocal":
        return;
      case "Break":
        this.emit(n.line, "loop_end", ex("break stops the loop right now, even if there are items left. Python jumps to the first line after the loop.", undefined, "BREAK_LOOP: the innermost loop block is popped and control continues after it."), { kind: "loop", loop: { kind: "for", iteration: 0, done: true } });
        return BRK;
      case "Continue":
        this.emit(n.line, "statement", ex("continue skips the rest of this pass and jumps straight to the next iteration of the loop."), { kind: "none" });
        return CNT;
      case "Import": case "ImportFrom": return this.execImport(n, f);
      case "Raise": {
        let o: any;
        if (!n.exc) { o = this.handling[this.handling.length - 1]; if (!o) throw exc("RuntimeError", "No active exception to re-raise"); }
        else { o = this.ev(n.exc, f); if (o instanceof PyClass) o = this.callValue(o, [], {}); }
        if (!(o instanceof PyObj) || !isSubclass(o.cls, EXC.BaseException)) throw exc("TypeError", "exceptions must derive from BaseException");
        throw new PyThrow(o);
      }
      case "Assert": {
        if (!truthy(this.ev(n.test, f))) throw exc("AssertionError", n.msg ? str(this.ev(n.msg, f)) : "");
        return;
      }
      case "Delete": {
        for (const t of n.targets) this.deleteTarget(t, f, n.line);
        return;
      }
      case "Try": return this.execTry(n, f);
    }
    throw new PySyntaxError(`unsupported statement ${n.type}`, n.line);
  }

  execImport(n: N, f: Frame): Completion {
    const bind = (modName: string, as: string | null, names?: { name: string; alias: string | null }[]) => {
      const mod = getModule(modName);
      if (!mod) throw exc("ModuleNotFoundError", `No module named '${modName}' (CodeFlow's sandbox only provides: math, random)`);
      if (names) { for (const x of names) { if (x.name === "*") { for (const [k, v] of mod.attrs) this.setVar(k, v, f); continue; } if (!mod.attrs.has(x.name)) throw exc("ImportError", `cannot import name '${x.name}' from '${modName}'`); this.setVar(x.alias ?? x.name, mod.attrs.get(x.name), f); } }
      else this.setVar(importBindName(modName, as), mod, f);
    };
    if (n.type === "Import") for (const x of n.names) bind(x.name, x.alias);
    else bind(n.module, null, n.names);
    const what = n.type === "Import" ? n.names.map((x: any) => x.name).join(", ") : n.module;
    this.emit(n.line, "import", ex(`Python loads the ${what} module so its tools can be used in this program.`, undefined, "IMPORT_NAME: the module object is loaded (cached in sys.modules) and bound to a name."), { kind: "none" });
    return;
  }

  // names/expressions read by a node, with their current values (evaluated *before* the statement runs)
  operandsOf(node: N | null, f: Frame): { label: string; value: string }[] {
    if (!node) return [];
    const out: { label: string; value: string }[] = []; const seen = new Set<string>();
    const hasCall = (x: any): boolean => !!x && typeof x === "object" && (x.type === "Call" || Object.values(x).some((c) => (Array.isArray(c) ? c.some(hasCall) : typeof c === "object" ? hasCall(c) : false)));
    const walk = (x: any) => {
      if (!x || typeof x !== "object" || out.length >= 4) return;
      if (Array.isArray(x)) { x.forEach(walk); return; }
      if (x.type === "Lambda") return;
      if (x.type === "Name" || ((x.type === "Attribute" || x.type === "Subscript") && !hasCall(x))) {
        const label = x.text ?? x.id;
        if (label && !seen.has(label)) {
          seen.add(label);
          try { const v = this.ev(x, f); if (!(v instanceof PyFunc) && !(v instanceof PyBuiltin) && !(v instanceof PyClass) && !(v instanceof PyModule)) out.push({ label, value: rv(v) }); } catch { /* ignore */ }
        }
        return;
      }
      if (x.type === "Call") { walk(x.args); walk(x.kwargs?.map((k: any) => k.value)); if (x.func.type === "Attribute") walk(x.func.value); return; }
      for (const k of Object.keys(x)) if (k !== "line" && k !== "text") walk(x[k]);
    };
    walk(node);
    return out;
  }

  execAssign(n: N, f: Frame): Completion {
    const operands = this.operandsOf(n.value, f);
    const val = this.ev(n.value, f);
    const infos: { name: string; isNew: boolean; old: any }[] = [];
    let sub: { obj: any; key: any; old: any; text: string } | null = null;
    let attr: { obj: any; name: string; text: string } | null = null;
    const assign = (t: N, v: any) => {
      switch (t.type) {
        case "Name": { const r = this.setVar(t.id, v, f); infos.push({ name: t.id, isNew: r.isNew, old: r.old }); return; }
        case "Tuple": case "List": {
          const items = iterate(v);
          if (items.length !== t.elts.length) throw exc("ValueError", items.length > t.elts.length ? `too many values to unpack (expected ${t.elts.length})` : `not enough values to unpack (expected ${t.elts.length}, got ${items.length})`);
          t.elts.forEach((e: N, i: number) => assign(e, items[i])); return;
        }
        case "Subscript": {
          const obj = this.ev(t.value, f), key = this.ev(t.index, f);
          sub = { obj, key, old: this.peekItem(obj, key), text: t.value.text ?? "?" };
          this.setItem(obj, key, v); return;
        }
        case "Attribute": {
          const obj = this.ev(t.value, f);
          const isNew = this.setAttr(obj, t.attr, v);
          attr = { obj, name: t.attr, text: t.text ?? t.attr }; infos.push({ name: t.attr, isNew, old: undefined }); return;
        }
      }
      throw new PySyntaxError("cannot assign to this expression", n.line);
    };
    for (const t of n.targets) assign(t, val);

    const text = n.value.text ?? "";
    const vtxt = rv(val);
    const opNode = n.value.type === "BinOp" ? n.value : null;
    const viz: VizMeta = {
      kind: "assign", reads: operands.map((o) => o.label), writes: infos.map((i) => i.name).join(", "),
      expr: { text, operands, op: opNode?.op, result: vtxt },
    };
    const names = infos.map((i) => i.name).join(", ");
    const operandTxt = operands.length ? operands.map((o) => `${o.label} (${o.value})`).join(" and ") : "";
    if (sub) {
      const s: any = sub;
      const isDict = s.obj instanceof PyDict;
      this.emit(n.line, "array_update", ex(
        s.old === undefined ? `A new entry is stored: ${s.text}[${rv(s.key)}] = ${vtxt}.` : `${s.text}[${rv(s.key)}] was ${rv(s.old)}. It is replaced with ${vtxt}, so the ${isDict ? "dictionary" : "list"} now holds the new value at that position.`,
        `${isDict ? "Dictionary key" : "Index"} ${rv(s.key)} of ${s.text} is overwritten in place. The variable ${s.text} still points to the same object - only its contents changed.`,
        `STORE_SUBSCR: ${typeName(s.obj)}.__setitem__(${rv(s.key)}, ${vtxt}) mutates the heap object (id ${s.obj.id}); no new object is allocated and every alias sees the change.`,
      ), { ...viz, kind: "collection", focusRef: s.obj.id, focusIndex: isDict ? hkeyDisplay(s.key) : Number(s.key) < 0 ? s.obj.items.length + Number(s.key) : Number(s.key) }, { variable: s.text, value: vtxt });
      return;
    }
    if (attr) {
      const a: any = attr;
      this.emit(n.line, "variable_update", ex(
        `The object's attribute ${a.name} is set to ${vtxt}. Attributes are variables that belong to an object.`,
        `${a.text} = ${vtxt}: the object (id ${a.obj.id}) stores ${a.name} in its own attribute table.`,
        `STORE_ATTR: ${a.name} is written into the instance __dict__ of object ${a.obj.id}.`,
      ), { ...viz, kind: "collection", focusRef: a.obj.id, focusIndex: a.name }, { variable: a.text, value: vtxt });
      return;
    }
    const first = infos[0]; const old = first?.old;
    let type: Parameters<Recorder["emit"]>[1] = first?.isNew ? "variable_declaration" : "variable_update";
    const vt = n.value.type;
    if (val instanceof PyList && (vt === "List" || (vt === "Comp" && n.value.kind === "list"))) type = "array_creation";
    else if ((val instanceof PyDict || val instanceof PySet || val instanceof PyObj) && vt !== "Name") type = "object_creation";
    const focus = val instanceof PyList || val instanceof PyDict || val instanceof PySet || val instanceof PyTuple || val instanceof PyObj ? (val as any).id : undefined;
    let b: string, i: string, a: string;
    const where = this.stack.length > 1 ? "local" : "global";
    if (type === "array_creation") {
      const len = (val as PyList).items.length;
      b = `Python builds a list with ${len} element${len === 1 ? "" : "s"} in memory. The variable ${names} does not contain the items itself - it holds a reference (arrow) to that list.`;
      i = `A new list object is allocated on the heap with ${len} items at indexes 0 to ${Math.max(0, len - 1)}. ${names} is bound to a reference to it.`;
      a = `BUILD_LIST ${len}: a list object (id ${(val as PyList).id}) is allocated; the ${where} name ${names} is bound to a pointer to it. Lists are mutable and aliasable.`;
    } else if (type === "object_creation") {
      b = `Python creates a new ${typeName(val)} object in memory and the variable ${names} points to it.`;
      i = `A ${typeName(val)} object is created on the heap${val instanceof PyObj ? " by calling the class constructor (__init__ ran above)" : ""}; ${names} stores a reference to it.`;
      a = `The ${typeName(val)} (id ${(val as any).id}) lives on the heap; the ${where} name ${names} is bound to its reference.`;
    } else if (vt === "Num" || vt === "Str" || vt === "Const" || vt === "FStr" || vt === "UnaryOp" && n.value.operand.type === "Num") {
      b = first?.isNew ? `Python creates a variable called ${names} and stores the value ${vtxt} in it.` : `The variable ${names} now holds ${vtxt}. Its old value ${rv(old)} is replaced.`;
      i = first?.isNew ? `A ${typeName(val)} value ${vtxt} is created and the name ${names} is bound to it in the ${where} namespace. The variable inspector now shows ${names} = ${vtxt}.` : `The name ${names} is re-bound from ${rv(old)} to ${vtxt}.`;
      a = `STORE_${this.stack.length > 1 ? "FAST" : "NAME"} ${names}: binds the name to a ${typeName(val)} object${typeName(val) === "int" || typeName(val) === "str" ? " (immutable)" : ""}.`;
    } else if (vt === "Call") {
      b = `Python runs ${text}, gets the result ${vtxt}, and stores it in ${names}.`;
      i = `The call ${text} finishes and its return value ${vtxt} is assigned to ${names}.${first && !first.isNew ? ` The old value ${rv(old)} is replaced.` : ""}`;
      a = `CALL then STORE: the returned ${typeName(val)} object is bound to ${names}.`;
    } else {
      const verb = opNode ? VERBS[opNode.op]?.[0] : undefined;
      b = operands.length
        ? `The program reads ${operandTxt.replace(/\) and /g, ") and ")}, evaluates ${text}${verb && operands.length >= 2 ? ` (it ${verb} them)` : ""}, and stores the result ${vtxt} in ${names}.`
        : `Python evaluates ${text || "the expression"} and stores the result ${vtxt} in ${names}.`;
      i = `${text} is evaluated using the current values (${operands.map((o) => `${o.label} = ${o.value}`).join(", ") || "no variables"}). The result ${vtxt} is stored in ${names}${first && !first.isNew ? `, replacing ${rv(old)}` : ""}.`;
      a = `The expression is compiled to stack operations (LOAD, ${opNode ? "BINARY_OP " + opNode.op : "evaluate"}, STORE); the resulting ${typeName(val)} is bound to ${names}.`;
    }
    this.emit(n.line, type, ex(b, i, a), { ...viz, focusRef: focus }, { variable: names, value: vtxt });
    return;
  }

  peekItem(obj: any, key: any): any {
    try {
      if (obj instanceof PyList) { let i = Number(key); if (i < 0) i += obj.items.length; return obj.items[i]; }
      if (obj instanceof PyDict) return obj.map.get(hkey(key))?.[1];
    } catch { /* ignore */ }
    return undefined;
  }

  applyAug(op: string, old: any, rhs: any): any {
    if (old instanceof PyList && op === "+") {
      const added = iterate(rhs);
      for (const x of added) old.items.push(x);
      return old;
    }
    if (old instanceof PyList && op === "*" && (isInt(rhs) || typeof rhs === "boolean")) {
      const k = seqRepeatCount(old.items.length, rhs);
      if (k === 0) {
        old.items.length = 0;
        return old;
      }
      if (k === 1) return old;
      const base = old.items.slice();
      for (let i = 1; i < k; i++) {
        for (const x of base) old.items.push(x);
      }
      return old;
    }
    return binop(op, old, rhs);
  }

  execAug(n: N, f: Frame): Completion {
    const t = n.target;
    const verb = AUGVERB[n.op] ?? `combined (${n.op}=) with`;
    if (t.type === "Name") {
      const old = this.lookup(t.id, f);
      const rhs = this.ev(n.value, f);
      const res = this.applyAug(n.op, old, rhs);
      this.setVar(t.id, res, f);
      const o = rv(old), r = rv(rhs), nv = rv(res);
      const ops = [{ label: t.id, value: o }, { label: n.value.text ?? r, value: r }].filter((x, idx, arr) => arr.findIndex((y) => y.label === x.label) === idx);
      this.emit(n.line, "variable_update", ex(
        isNumeric(old) ? `The current value of ${t.id} is ${verb} ${r}. The variable changes from ${o} to ${nv}.` : `${t.id} is updated using ${n.op}= ${r}. It changes from ${o} to ${nv}.`,
        `${t.id} ${n.op}= ${n.value.text} is shorthand for ${t.id} = ${t.id} ${n.op} ${n.value.text}. It reads ${o}, combines it with ${r}, and stores ${nv}.`,
        `INPLACE ${n.op}: ${typeName(old)}.__i${opName(n.op)}__ is tried first${old instanceof PyList ? " (lists mutate in place)" : "; immutable values create a new object and the name is re-bound"}.`,
      ), { kind: "assign", reads: ops.map((x) => x.label), writes: t.id, expr: { text: `${t.id} ${n.op}= ${n.value.text}`, operands: ops, op: n.op, result: nv }, focusRef: res instanceof PyList ? res.id : undefined }, { variable: t.id, value: nv });
      return;
    }
    if (t.type === "Subscript") {
      const obj = this.ev(t.value, f), key = this.ev(t.index, f);
      const old = this.getItem(obj, key);
      const rhs = this.ev(n.value, f);
      const res = this.applyAug(n.op, old, rhs);
      this.setItem(obj, key, res);
      this.emit(n.line, "array_update", ex(
        `${t.text} changes from ${rv(old)} to ${rv(res)} (it is ${verb} ${rv(rhs)}).`,
        `The element ${rv(key)} of ${t.value.text} is read, combined with ${rv(rhs)}, and written back to the same position.`,
        `BINARY_SUBSCR then STORE_SUBSCR on the same object (id ${(obj as any).id}).`,
      ), { kind: "collection", focusRef: (obj as any).id, focusIndex: obj instanceof PyDict ? hkeyDisplay(key) : Number(key) < 0 ? obj.items.length + Number(key) : Number(key), writes: t.text }, { variable: t.text, value: rv(res) });
      return;
    }
    if (t.type === "Attribute") {
      const obj = this.ev(t.value, f);
      const old = this.getAttr(obj, t.attr);
      const rhs = this.ev(n.value, f);
      const res = this.applyAug(n.op, old, rhs);
      this.setAttr(obj, t.attr, res);
      this.emit(n.line, "variable_update", ex(`The attribute ${t.attr} changes from ${rv(old)} to ${rv(res)}.`), { kind: "collection", focusRef: (obj as any).id, focusIndex: t.attr }, { variable: t.text, value: rv(res) });
      return;
    }
    throw new PySyntaxError("illegal expression for augmented assignment", n.line);
  }

  evalCond(test: N, f: Frame) {
    this.lastCmp = null;
    const operands = this.operandsOf(test, f);
    const v = this.ev(test, f); const res = truthy(v);
    const cmp = (test.type === "Compare" ? this.lastCmp : null) as Interp["lastCmp"];
    return { res, v, cmp, operands };
  }
  condText(test: N, c: ReturnType<Interp["evalCond"]>, res: boolean): string {
    const vars = c.operands.length ? ` (${c.operands.map((o) => `${o.label} = ${o.value}`).join(", ")})` : "";
    if (c.cmp) return `Python evaluates the condition ${test.text}${vars}. It compares ${c.cmp.left} ${c.cmp.op} ${c.cmp.right}, and the answer is ${res ? "True" : "False"}.`;
    return `Python evaluates ${test.text}${vars}. The value is ${rv(c.v)}, which Python treats as ${res ? "True" : "False"}.`;
  }

  execIf(n: N, f: Frame): Completion {
    const c = this.evalCond(n.test, f);
    const hasElse = n.hasElse;
    const branch: "then" | "else" | "none" = c.res ? "then" : hasElse ? "else" : "none";
    const cond = { text: n.test.text ?? "", left: c.cmp?.left ?? rv(c.v), right: c.cmp?.right ?? "", op: c.cmp?.op ?? "truthy", result: c.res, branch, hasElse };
    const tail = c.res ? ` So the if-branch runs${hasElse ? " and the else-branch is skipped" : ""}.` : hasElse ? " So the if-branch is skipped and the next branch runs instead." : " So the body is skipped and the program continues after the if block.";
    this.emit(n.line, "condition_check", ex(this.condText(n.test, c, c.res) + tail,
      `${this.condText(n.test, c, c.res)} A condition always produces True or False; Python only enters a branch when it is True.`,
      `POP_JUMP_IF_${c.res ? "FALSE (not taken)" : "FALSE (taken)"}: the comparison yields ${c.res}; ${c.res ? "execution falls through into the block" : "control jumps to the next branch"}.`,
    ), { kind: "condition", cond, reads: c.operands.map((o) => o.label) }, { value: String(c.res) });
    if (c.res) return this.execBlock(n.body, f);
    return this.execBlock(n.orelse, f);
  }

  execWhile(n: N, f: Frame): Completion {
    let iter = 0;
    for (;;) {
      this.rec.tick(); this.curLine = n.line; f.line = n.line;
      const c = this.evalCond(n.test, f); iter++;
      const cond = { text: n.test.text ?? "", left: c.cmp?.left ?? rv(c.v), right: c.cmp?.right ?? "", op: c.cmp?.op ?? "truthy", result: c.res, branch: (c.res ? "then" : "none") as "then" | "none", hasElse: false, loop: true };
      this.emit(n.line, c.res ? "condition_check" : "loop_end", ex(
        c.res ? `${this.condText(n.test, c, true)} The loop body runs once more (check #${iter}).` : `${this.condText(n.test, c, false)} The condition is False, so the while loop ends.`,
        `A while loop re-checks its condition before every pass. Check #${iter}: ${c.res ? "True - run the body" : "False - exit the loop"}.`,
        `The loop test is evaluated at the top of each iteration; ${c.res ? "a backward jump repeats the body" : "a forward jump leaves the loop"}.`,
      ), { kind: "condition", cond, loop: { kind: "while", iteration: iter, done: !c.res }, reads: c.operands.map((o) => o.label) } as VizMeta, { value: String(c.res) });
      if (!c.res) { return this.execBlock(n.orelse, f); }
      const r = this.execBlock(n.body, f);
      if (r === BRK) return;
      if (r && r.k === "r") return r;
    }
  }

  execFor(n: N, f: Frame): Completion {
    const src = this.ev(n.iter, f);
    if (src instanceof PyRange && src.length > 200000) throw exc("OverflowError", "range too large for this sandbox");
    const items = iterate(src); const total = items.length;
    const names = n.target.type === "Name" ? n.target.id : n.target.text ?? "item";
    const shown = items.slice(0, 14).map(rv); if (total > 14) shown.push("…");
    const kindTxt = src instanceof PyRange ? `range(...) produces ${total} value${total === 1 ? "" : "s"}` : `the ${typeName(src)} has ${total} item${total === 1 ? "" : "s"}`;
    this.emit(n.line, "loop_start", ex(
      `A for loop starts. ${kindTxt[0].toUpperCase() + kindTxt.slice(1)}: ${shown.join(", ") || "nothing"}. ${names} will take each value in turn and the indented code runs once for each.`,
      `Python gets an iterator over ${n.iter.text}. Before each pass it asks the iterator for the next value and assigns it to ${names}.`,
      `GET_ITER on ${typeName(src)}; FOR_ITER repeatedly calls __next__() until StopIteration (${total} iterations).`,
    ), { kind: "loop", loop: { kind: "for", variable: names, iteration: 0, total, items: shown } });
    for (let k = 0; k < total; k++) {
      this.rec.tick(); this.curLine = n.line; f.line = n.line;
      this.assignLoopTarget(n.target, items[k], f);
      this.emit(n.line, "loop_iteration", ex(
        `Iteration ${k + 1} of ${total}: ${names} is set to ${rv(items[k])}, then the loop body runs.`,
        `Pass ${k + 1}/${total}. The loop variable ${names} receives the next value ${rv(items[k])}. Progress: ${k + 1} of ${total} values used.`,
        `FOR_ITER yields ${rv(items[k])}; STORE ${names}. Iterator position: ${k + 1}/${total}.`,
      ), { kind: "loop", loop: { kind: "for", variable: names, iteration: k + 1, total, value: rv(items[k]), items: shown }, writes: names }, { variable: names, value: rv(items[k]) });
      const r = this.execBlock(n.body, f);
      if (r === BRK) return;
      if (r && r.k === "r") return r;
    }
    this.curLine = n.line; f.line = n.line;
    this.emit(n.line, "loop_end", ex(`All ${total} value${total === 1 ? "" : "s"} have been used, so the loop is finished. The program continues with the next line after the loop.${n.target.type === "Name" && total ? ` (${names} keeps its last value, ${rv(items[total - 1])}.)` : ""}`, undefined, "FOR_ITER raised StopIteration internally; the loop block is exited."), { kind: "loop", loop: { kind: "for", variable: names, iteration: total, total, items: shown, done: true } });
    return this.execBlock(n.orelse, f);
  }
  deleteTarget(t: N, f: Frame, line: number) {
    if (t.type === "Name") {
      const target = this.resolveTargetFrame(t.id, f);
      if (!target.vars.delete(t.id)) {
        if (target === f && !f.isGlobal && f.locals.has(t.id)) {
          throw exc("UnboundLocalError", `cannot access local variable '${t.id}' where it is not associated with a value`);
        }
        if (target !== f && target.locals.has(t.id)) {
          throw exc("NameError", `cannot access free variable '${t.id}' where it is not associated with a value in enclosing scope`);
        }
        throw exc("NameError", `name '${t.id}' is not defined`);
      }
      this.emit(line, "statement", ex(`The variable ${t.id} is deleted from scope.`), { kind: "none" });
      return;
    }
    if (t.type === "Tuple" || t.type === "List") {
      for (const elt of t.elts) this.deleteTarget(elt, f, line);
      return;
    }
    if (t.type === "Subscript") {
      const o = this.ev(t.value, f), k = this.ev(t.index, f);
      if (o instanceof PyList) o.items.splice(this.normIndex(o.items.length, k, "list assignment"), 1);
      else if (o instanceof PyDict) { if (!o.map.delete(hkey(k))) throw exc("KeyError", repr(k)); }
      else throw exc("TypeError", `'${typeName(o)}' object doesn't support item deletion`);
      this.emit(line, "array_update", ex(`The item at ${rv(k)} is deleted from ${t.value.text}.`), { kind: "collection", focusRef: (o as any).id });
      return;
    }
    if (t.type === "Attribute") {
      const o = this.ev(t.value, f);
      if (o instanceof PyObj || o instanceof PyClass) {
        if (!o.attrs.delete(t.attr)) {
          throw exc("AttributeError", o instanceof PyClass ? `type object '${o.name}' has no attribute '${t.attr}'` : `'${o.cls.name}' object has no attribute '${t.attr}'`);
        }
        this.emit(line, "statement", ex(`The attribute ${t.attr} is deleted from ${t.value.text ?? "object"}.`), { kind: "collection", focusRef: o.id });
        return;
      }
      throw exc("AttributeError", `'${typeName(o)}' object has no attribute '${t.attr}'`);
    }
    throw new PySyntaxError("cannot delete this expression", line);
  }
  assignLoopTarget(t: N, v: any, f: Frame) {
    if (t.type === "Name") this.setVar(t.id, v, f);
    else if (t.type === "Tuple" || t.type === "List") {
      const items = iterate(v);
      if (items.length !== t.elts.length) throw exc("ValueError", `cannot unpack ${items.length} values into ${t.elts.length} variables`);
      t.elts.forEach((e: N, i: number) => this.assignLoopTarget(e, items[i], f));
    } else if (t.type === "Subscript") this.setItem(this.ev(t.value, f), this.ev(t.index, f), v);
    else if (t.type === "Attribute") this.setAttr(this.ev(t.value, f), t.attr, v);
    else throw new PySyntaxError("invalid loop target", t.line);
  }

  execClass(n: N, f: Frame): Completion {
    const bases = n.bases.map((b: N) => this.ev(b, f));
    for (const b of bases) if (!(b instanceof PyClass)) throw exc("TypeError", "base class must be a class");
    const cf = new Frame(n.name, f);
    cf.isClass = true;
    const cs = this.scopes.get(n);
    if (cs) {
      cf.globals = new Set(cs.globals);
      cf.nonlocals = new Set(cs.nonlocals);
    }
    this.execBlock(n.body, cf);
    const k = new PyClass(n.name, bases.length ? bases : []);
    for (const [name, v] of cf.vars) { if (v instanceof PyFunc) { v.cls = k; if (v.closure === cf) v.closure = f; } k.attrs.set(name, v); }
    this.setVar(n.name, k, f);
    this.emit(n.line, "class_definition", ex(
      `Python creates a class called ${n.name}. A class is a blueprint: calling ${n.name}(...) later builds objects that have the methods defined here.`,
      `The class body ran once and its names (${[...k.attrs.keys()].join(", ") || "none"}) became the class's attributes. ${n.name} is now a variable holding the class.`,
      `BUILD_CLASS: a type object with a namespace dict is created${bases.length ? ` inheriting from ${bases.map((b: PyClass) => b.name).join(", ")}` : ""}; the MRO is ${[...mroNames(k)].join(" → ")}.`,
    ), { kind: "define", writes: n.name }, { variable: n.name, value: `class ${n.name}` });
    return;
  }

  execTry(n: N, f: Frame): Completion {
    let comp: Completion; let pending: any = null;
    const depth = this.stack.length;
    try {
      comp = this.execBlock(n.body, f);
      if (!comp && n.orelse.length) comp = this.execBlock(n.orelse, f);
    } catch (e) {
      if (!(e instanceof PyThrow)) throw e;
      this.stack.length = depth;
      let handler: any = null;
      for (const h of n.handlers) {
        if (!h.etype) { handler = h; break; }
        const t = this.ev(h.etype, f);
        const ts = t instanceof PyTuple ? t.items : [t];
        if (ts.some((c: any) => c instanceof PyClass && isSubclass(e.obj.cls, c))) { handler = h; break; }
      }
      if (handler) {
        this.curLine = handler.line; f.line = handler.line;
        if (handler.name) this.setVar(handler.name, e.obj, f);
        this.emit(handler.line, "error", ex(
          `An error happened: ${e.obj.cls.name}: ${excMessage(e.obj)}. Because this except block matches it, Python jumps here instead of crashing.`,
          `An exception object of type ${e.obj.cls.name} was raised. Python skipped the rest of the try block and found a matching except clause.`,
          `Exception unwinding: the block stack is searched; the handler for ${e.obj.cls.name} matched via isinstance().`,
        ), { kind: "error" }, { value: `${e.obj.cls.name}: ${excMessage(e.obj)}` });
        this.handling.push(e.obj);
        try { comp = this.execBlock(handler.body, f); } catch (e2) { if (!(e2 instanceof PyThrow)) throw e2; pending = e2; }
        this.handling.pop();
      } else pending = e;
    }
    if (n.finalbody.length) { const fc = this.execBlock(n.finalbody, f); if (fc) return fc; }
    if (pending) throw pending;
    return comp;
  }

  // ---------- calls ----------
  callValue(callee: any, args: any[], kw: Record<string, any>): any {
    if (callee instanceof PyBuiltin) return callee.fn(args, kw);
    if (callee instanceof PyFunc) return this.callFunction(callee, args, kw);
    if (callee instanceof PyBound) return this.callValue(callee.fn, [callee.self, ...args], kw);
    if (callee instanceof PyClass) {
      const o = new PyObj(callee);
      const init = classAttr(callee, "__init__");
      if (init) this.callValue(init, [o, ...args], kw);
      else if (args.length || Object.keys(kw).length) throw exc("TypeError", `${callee.name}() takes no arguments`);
      return o;
    }
    if (callee instanceof PyObj) { const c = classAttr(callee.cls, "__call__"); if (c) return this.callValue(c, [callee, ...args], kw); }
    throw exc("TypeError", `'${typeName(callee)}' object is not callable`);
  }

  callFunction(fn: PyFunc, args: any[], kw: Record<string, any>): any {
    const frame = new Frame(fn.name, fn.closure);
    if (fn.scope) {
      frame.locals = new Set(fn.scope.locals);
      frame.globals = new Set(fn.scope.globals);
      frame.nonlocals = new Set(fn.scope.nonlocals);
    }
    const k = { ...kw }; let ai = 0; const missing: string[] = [];
    for (const p of fn.params) {
      if (p.star === "*") { frame.vars.set(p.name, new PyTuple(args.slice(ai))); ai = args.length; }
      else if (p.star === "**") { const d = new PyDict(); for (const [a, b] of Object.entries(k)) dictSet(d, a, b); for (const key of Object.keys(k)) delete k[key]; frame.vars.set(p.name, d); }
      else if (ai < args.length) { if (p.name in k) throw exc("TypeError", `${fn.name}() got multiple values for argument '${p.name}'`); frame.vars.set(p.name, args[ai++]); }
      else if (p.name in k) { frame.vars.set(p.name, k[p.name]); delete k[p.name]; }
      else if (fn.defaults.has(p.name)) frame.vars.set(p.name, fn.defaults.get(p.name));
      else missing.push(p.name);
    }
    const positional = fn.params.filter((p) => !p.star).length;
    if (ai < args.length) throw exc("TypeError", `${fn.name}() takes ${positional} positional argument${positional === 1 ? "" : "s"} but ${args.length} ${args.length === 1 ? "was" : "were"} given`);
    if (missing.length) throw exc("TypeError", `${fn.name}() missing ${missing.length} required positional argument${missing.length === 1 ? "" : "s"}: ${missing.map((m) => `'${m}'`).join(" and ")}`);
    const extra = Object.keys(k)[0];
    if (extra) throw exc("TypeError", `${fn.name}() got an unexpected keyword argument '${extra}'`);

    if (fn.isLambda) { frame.parent = fn.closure; return this.ev(fn.body, frame); }
    if (this.stack.length > 250) throw exc("RecursionError", "maximum recursion depth exceeded");
    const callLine = this.curLine;
    const argViews = fn.params.filter((p) => frame.vars.has(p.name)).map((p) => ({ name: p.name, value: rv(frame.vars.get(p.name)) }));
    const fr: any = frame; fr.fn = fn; fr.argViews = argViews;
    frame.line = fn.body[0]?.line ?? callLine;
    this.stack.push(frame);
    const sig = `${fn.name}(${argViews.map((a) => a.value).join(", ")})`;
    this.emit(callLine, "function_call", ex(
      `The program calls ${sig}. Python creates a new stack frame for ${fn.name} and fills in its parameters: ${argViews.map((a) => `${a.name} = ${a.value}`).join(", ") || "none"}.`,
      `Calling ${fn.name} pushes a new frame on the call stack (depth ${this.stack.length - 1}). The arguments are matched to the parameters and become local variables inside that frame.`,
      `CALL: a new frame object is created and pushed (call depth ${this.stack.length - 1}); positional args are bound to the code's co_varnames; control transfers to line ${frame.line}.`,
    ), { kind: "call", call: { name: fn.name, args: argViews } }, { variable: fn.name });
    let comp: Completion;
    try { comp = this.execBlock(fn.body, frame); }
    catch (e) { if (e instanceof PyThrow && !e.state) e.state = this.capture(); this.stack.pop(); throw e; }
    const ret = comp && comp.k === "r" ? comp.v : null;
    if (!comp) {
      this.emit(frame.line, "function_return", ex(`${fn.name} reaches its end without a return statement, so it gives back None.`, undefined, "Implicit RETURN_VALUE None."), { kind: "return", call: { name: fn.name, args: argViews, returnValue: "None" } }, { value: "None" });
    }
    this.stack.pop();
    this.curLine = callLine;
    this.emit(callLine, "stack_pop", ex(
      `The frame for ${fn.name} is removed from the call stack - its local variables disappear. The value ${rv(ret)} is handed back to the line that made the call.`,
      `The stack frame of ${fn.name} is popped. Control returns to line ${callLine}, where ${sig} is replaced by its result ${rv(ret)}.`,
      `Frame popped (depth now ${this.stack.length - 1}); locals are released; return value ${rv(ret)} is pushed on the caller's evaluation stack.`,
    ), { kind: "return", call: { name: fn.name, args: argViews, returnValue: rv(ret) } }, { value: rv(ret) });
    return ret;
  }

  // ---------- attributes / items ----------
  getAttr(o: any, name: string): any {
    if (o instanceof PyObj) {
      if (o.attrs.has(name)) return o.attrs.get(name);
      const c = classAttr(o.cls, name);
      if (c !== undefined) return c instanceof PyFunc || c instanceof PyBuiltin ? new PyBound(o, c) : c;
      throw exc("AttributeError", `'${o.cls.name}' object has no attribute '${name}'`);
    }
    if (o instanceof PyClass) { const c = classAttr(o, name); if (c !== undefined) return c; throw exc("AttributeError", `type object '${o.name}' has no attribute '${name}'`); }
    if (o instanceof PyModule) { if (o.attrs.has(name)) return o.attrs.get(name); throw exc("AttributeError", `module '${o.name}' has no attribute '${name}'`); }
    if (o instanceof PySuper) {
      for (const k of mroOf(o.cls).slice(1)) if (k.attrs.has(name)) { const c = k.attrs.get(name); return c instanceof PyFunc || c instanceof PyBuiltin ? new PyBound(o.self, c) : c; }
      throw exc("AttributeError", `'super' object has no attribute '${name}'`);
    }
    if (o instanceof PyFloat && name === "is_integer") return new PyBuiltin(name, () => Number.isInteger(o.v));
    const m = getMethod(o, name);
    if (m) return m;
    throw exc("AttributeError", `'${typeName(o)}' object has no attribute '${name}'`);
  }

  setAttr(o: any, name: string, v: any): boolean {
    if (!(o instanceof PyObj) && !(o instanceof PyClass)) {
      throw exc("AttributeError", `'${typeName(o)}' object has no attribute '${name}' (cannot set attributes on built-in types)`);
    }
    const isNew = !o.attrs.has(name);
    o.attrs.set(name, v);
    return isNew;
  }

  normIndex(len: number, k: any, what: string): number {
    if (typeof k === "boolean") k = +k;
    if (typeof k === "bigint") {
      const idx = k < BigInt(0) ? k + BigInt(len) : k;
      if (idx < BigInt(0) || idx >= BigInt(len)) throw exc("IndexError", `${what} index out of range`);
      return Number(idx);
    }
    if (typeof k !== "number") throw exc("TypeError", `${what} indices must be integers or slices, not ${typeName(k)}`);
    const i = k < 0 ? k + len : k;
    if (i < 0 || i >= len) throw exc("IndexError", `${what} index out of range`);
    return i;
  }
  sliceRange(len: number, s: PySlice): number[] {
    const st = s.st === null ? 1 : Number(s.st);
    if (st === 0) throw exc("ValueError", "slice step cannot be zero");
    const clamp = (v: any, def: number) => { if (v === null) return def; let x = Number(v); if (x < 0) x += len; return st > 0 ? Math.min(Math.max(x, 0), len) : Math.min(Math.max(x, -1), len - 1); };
    const lo = clamp(s.lo, st > 0 ? 0 : len - 1), up = clamp(s.up, st > 0 ? len : -1);
    const out: number[] = [];
    for (let i = lo; st > 0 ? i < up : i > up; i += st) out.push(i);
    return out;
  }
  getItem(o: any, k: any): any {
    if (o instanceof PyList || o instanceof PyTuple) {
      if (k instanceof PySlice) { const r = this.sliceRange(o.items.length, k).map((i) => o.items[i]); return o instanceof PyList ? new PyList(r) : new PyTuple(r); }
      return o.items[this.normIndex(o.items.length, k, o instanceof PyList ? "list" : "tuple")];
    }
    if (typeof o === "string") {
      if (k instanceof PySlice) return this.sliceRange(o.length, k).map((i) => o[i]).join("");
      return o[this.normIndex(o.length, k, "string")];
    }
    if (o instanceof PyDict) { const e = o.map.get(hkey(k)); if (!e) throw exc("KeyError", repr(k)); return e[1]; }
    if (o instanceof PyRange) return iterate(o)[this.normIndex(o.length, k, "range")];
    if (o instanceof PyObj) { const g = classAttr(o.cls, "__getitem__"); if (g) return this.callValue(g, [o, k], {}); }
    throw exc("TypeError", `'${typeName(o)}' object is not subscriptable`);
  }
  setItem(o: any, k: any, v: any) {
    if (o instanceof PyList) { o.items[this.normIndex(o.items.length, k, "list assignment")] = v; return; }
    if (o instanceof PyDict) { dictSet(o, k, v); return; }
    if (o instanceof PyObj) { const g = classAttr(o.cls, "__setitem__"); if (g) { this.callValue(g, [o, k, v], {}); return; } }
    throw exc("TypeError", `'${typeName(o)}' object does not support item assignment`);
  }

  // ---------- expressions ----------
  ev(n: N, f: Frame): any {
    this.rec.tick();
    switch (n.type) {
      case "Num": return n.isFloat ? new PyFloat(n.value) : n.value;
      case "Str": return n.value;
      case "Const": return n.value;
      case "Name": return this.lookup(n.id, f);
      case "FStr": return n.parts.map((p: any) => (typeof p === "string" ? p : formatSpec(p.conv === "r" ? repr(this.ev(p.expr, f)) : this.ev(p.expr, f), p.spec))).join("");
      case "BinOp": return binop(n.op, this.ev(n.left, f), this.ev(n.right, f));
      case "BoolOp": {
        let v: any;
        for (const x of n.values) { v = this.ev(x, f); if (n.op === "and" ? !truthy(v) : truthy(v)) return v; }
        return v;
      }
      case "UnaryOp": {
        if (n.op === "not") return !truthy(this.ev(n.operand, f));
        const v = this.ev(n.operand, f);
        if (!isNumeric(v)) throw exc("TypeError", `bad operand type for unary ${n.op}: '${typeName(v)}'`);
        if (n.op === "-") return v instanceof PyFloat ? new PyFloat(-v.v) : binop("*", v, -1);
        if (n.op === "~") return binop("-", binop("*", v, -1), 1);
        return v instanceof PyFloat ? v : typeof v === "boolean" ? +v : v;
      }
      case "Compare": {
        let left = this.ev(n.left, f);
        for (let i = 0; i < n.ops.length; i++) {
          const right = this.ev(n.comps[i], f); const op = n.ops[i];
          const r = this.cmp(op, left, right);
          this.lastCmp = { left: rv(left), right: rv(right), op };
          if (!r) return false;
          left = right;
        }
        return true;
      }
      case "IfExp": return truthy(this.ev(n.test, f)) ? this.ev(n.body, f) : this.ev(n.orelse, f);
      case "Call": return this.evCall(n, f);
      case "Attribute": return this.getAttr(this.ev(n.value, f), n.attr);
      case "Subscript": return this.getItem(this.ev(n.value, f), n.index.type === "Slice" ? this.ev(n.index, f) : this.ev(n.index, f));
      case "Slice": return new PySlice(n.lower ? this.ev(n.lower, f) : null, n.upper ? this.ev(n.upper, f) : null, n.step ? this.ev(n.step, f) : null);
      case "List": return new PyList(this.evItems(n.elts, f));
      case "Tuple": return new PyTuple(this.evItems(n.elts, f));
      case "Set": return makeSet(this.evItems(n.elts, f));
      case "Dict": { const d = new PyDict(); n.keys.forEach((k: N, i: number) => dictSet(d, this.ev(k, f), this.ev(n.values[i], f))); return d; }
      case "Lambda": {
        const defaults = new Map<string, any>();
        for (const p of n.params) if (p.def) defaults.set(p.name, this.ev(p.def, f));
        return new PyFunc("<lambda>", n.params, n.body, f, true, defaults, null, this.scopes.get(n));
      }
      case "Comp": return this.evComp(n, f);
      case "Starred": throw new PySyntaxError("can't use starred expression here", n.line);
    }
    throw new PySyntaxError(`unsupported expression ${n.type}`, n.line);
  }
  evItems(elts: N[], f: Frame): any[] {
    const out: any[] = [];
    for (const e of elts) { if (e.type === "Starred") out.push(...iterate(this.ev(e.value, f))); else out.push(this.ev(e, f)); }
    return out;
  }
  cmp(op: string, a: any, b: any): boolean {
    switch (op) {
      case "==": return eq(a, b);
      case "!=": return !eq(a, b);
      case "<": return compare("<", a, b) < 0;
      case ">": return compare(">", a, b) > 0;
      case "<=": return compare("<=", a, b) <= 0;
      case ">=": return compare(">=", a, b) >= 0;
      case "in": return contains(b, a);
      case "not in": return !contains(b, a);
      case "is": return a === b || (a instanceof PyFloat && b instanceof PyFloat && a.v === b.v);
      case "is not": return !(a === b);
    }
    throw exc("TypeError", `unsupported comparison ${op}`);
  }
  evComp(n: N, f: Frame): any {
    const scope = new Frame("<comprehension>", f);
    const cs = this.scopes.get(n);
    if (cs) scope.locals = new Set(cs.locals);
    const out: any[] = []; const dict = n.kind === "dict" ? new PyDict() : null;
    const run = (gi: number) => {
      if (gi === n.gens.length) {
        if (dict) dictSet(dict, this.ev(n.elt, scope), this.ev(n.val, scope)); else out.push(this.ev(n.elt, scope));
        return;
      }
      const g = n.gens[gi];
      for (const item of iterate(this.ev(g.iter, gi === 0 ? f : scope))) {
        this.rec.tick();
        this.assignLoopTarget(g.target, item, scope);
        if (g.ifs.every((c: N) => truthy(this.ev(c, scope)))) run(gi + 1);
      }
    };
    run(0);
    if (dict) return dict;
    return n.kind === "set" ? makeSet(out) : new PyList(out);
  }

  evCall(n: N, f: Frame): any {
    let callee: any; let recv: any;
    if (n.func.type === "Attribute") { recv = this.ev(n.func.value, f); callee = this.getAttr(recv, n.func.attr); }
    else callee = this.ev(n.func, f);
    const args = this.evItems(n.args, f);
    const kw: Record<string, any> = {};
    for (const k of n.kwargs) {
      if (k.name === null) { const d = this.ev(k.value, f); if (d instanceof PyDict) for (const [kk, v] of d.map.values()) kw[String(kk)] = v; }
      else kw[k.name] = this.ev(k.value, f);
    }
    this.curLine = n.line;
    const track = recv !== undefined && callee instanceof PyBuiltin && MUTATORS.has(n.func.attr) && (recv instanceof PyList || recv instanceof PyDict || recv instanceof PySet);
    const before = track ? repr(recv) : "";
    const lenBefore = recv instanceof PyList ? recv.items.length : 0;
    let result: any;
    try { result = this.callValue(callee, args, kw); }
    catch (e) { if (e instanceof RangeError) throw exc("RecursionError", "maximum recursion depth exceeded"); throw e; }
    if (callee === this.printFn) {
      const out = this.lastWrite;
      this.emit(n.line, "output", ex(
        `print() sends ${args.length ? args.map((a) => rv(a)).join(", ") : "an empty line"} to the console. The console panel now shows: ${short(JSON.stringify(out.replace(/\n$/, "")), 50)}.`,
        `print() converts each argument to text with str(), joins them with a space, adds a newline, and writes them to standard output.`,
        `sys.stdout.write(${short(JSON.stringify(out), 50)}) - captured by the sandbox instead of a real terminal.`,
      ), { kind: "output", output: out, reads: n.args.filter((a: N) => a.type === "Name").map((a: N) => a.id) }, { value: out.replace(/\n$/, "") });
    } else if (track) {
      const name = n.func.attr, rt = n.func.value.text ?? "list", id = (recv as any).id;
      const argTxt = args.map(rv).join(", ");
      const msgs: Record<string, string> = {
        append: `append(${argTxt}) adds ${argTxt} to the end of ${rt}. The list grows from ${lenBefore} to ${(recv as PyList).items?.length} items.`,
        pop: `pop(${argTxt}) removes ${args.length ? "the item at index " + argTxt : "the last item"} from ${rt} and returns ${rv(result)}.`,
        insert: `insert(${argTxt}) puts ${rv(args[1])} at index ${rv(args[0])} and shifts the later items to the right.`,
        remove: `remove(${argTxt}) deletes the first item equal to ${argTxt} from ${rt}.`,
        sort: `sort() rearranges the items of ${rt} in place (smallest first).`,
        reverse: `reverse() flips the order of the items of ${rt} in place.`,
        extend: `extend(...) adds every item of the given collection to the end of ${rt}.`,
      };
      this.emit(n.line, "array_update", ex(
        msgs[name] ?? `${rt}.${name}(${argTxt}) changes the ${typeName(recv)} ${rt}. It was ${short(before, 30)} and is now ${short(repr(recv), 30)}.`,
        `${rt}.${name}(${argTxt}) mutates the object in place - every variable that refers to the same ${typeName(recv)} sees the change. Before: ${short(before, 36)}. After: ${short(repr(recv), 36)}.`,
        `${typeName(recv)}.${name}() mutates heap object ${id} (${name === "append" || name === "pop" ? "amortized O(1) at the end" : name === "insert" || name === "remove" ? "O(n) - elements shift" : name === "sort" ? "O(n log n) Timsort" : "see docs"}).`,
      ), { kind: "collection", focusRef: id, focusIndex: name === "append" ? lenBefore : name === "insert" ? Number(args[0]) : undefined, reads: [rt] }, { variable: rt, value: short(repr(recv), 40) });
    }
    return result;
  }
}

const hkeyDisplay = (k: any) => repr(k);
const mroOf = (c: PyClass): PyClass[] => { const out: PyClass[] = []; const v = (k: PyClass) => { if (!out.includes(k)) { out.push(k); k.bases.forEach(v); } }; v(c); return out; };
const mroNames = (c: PyClass) => mroOf(c).map((k) => k.name);
const opName = (op: string) => ({ "+": "add", "-": "sub", "*": "mul", "/": "truediv", "//": "floordiv", "%": "mod", "**": "pow" } as any)[op] ?? "op";

export function runPython(code: string, opts: RunOptions = {}): RunResult {
  const t0 = performance.now();
  let ast: N;
  let scopes: Map<N, ScopeInfo>;
  try {
    ast = parsePython(code);
    scopes = analyzePythonScopes(ast);
  }
  catch (e) {
    if (e instanceof PySyntaxError) {
      return { ok: false, snapshots: [], stdout: "", durationMs: performance.now() - t0, error: { type: e.kind, message: e.message, line: e.line, hint: FRIENDLY_HINTS[e.kind] ?? FRIENDLY_HINTS.SyntaxError } };
    }
    throw e;
  }
  const it = new Interp(opts, scopes);
  let error: RunError | undefined; let truncated: string | undefined;
  try {
    it.execBlock(ast.body, it.globalFrame);
    it.curLine = Math.max(1, code.split("\n").length);
    it.emit(it.curLine, "program_end", ex("The program has finished. Every line has run. Use the timeline to go back and inspect any earlier step.", undefined, "Module code object returned; interpreter shutdown."), { kind: "none" });
  } catch (e) {
    try {
      if (e instanceof PyThrow) {
        const type = e.obj.cls.name, message = excMessage(e.obj);
        error = { type, message, line: it.curLine, hint: FRIENDLY_HINTS[type] ?? FRIENDLY_HINTS[mroOf(e.obj.cls).map((c) => c.name).find((nm) => FRIENDLY_HINTS[nm]) ?? ""] ?? "An exception stopped the program. Read the message above to see what went wrong." };
        it.emit(it.curLine, "error", ex(
          `The program stopped with an error - ${type}: ${message}. ${error.hint}`,
          `${type} was raised at line ${it.curLine} and nothing caught it, so execution stops. ${error.hint}`,
          `Uncaught ${type}: the exception propagated through ${e.state?.depth ?? 0} frame(s) to the top level.`,
        ), { kind: "error" }, { value: `${type}: ${message}`, state: e.state });
      } else if (e instanceof LimitError) {
        truncated = e.message;
        error = { type: "LimitExceeded", message: e.message, line: it.curLine, hint: FRIENDLY_HINTS.LimitExceeded };
        if (e.kind === "steps") error = undefined;
      } else if (e instanceof PySyntaxError) {
        error = { type: e.kind, message: e.message, line: e.line, hint: FRIENDLY_HINTS[e.kind] ?? "" };
      } else if (e instanceof RangeError) {
        error = { type: "RecursionError", message: "maximum recursion depth exceeded", line: it.curLine, hint: FRIENDLY_HINTS.RecursionError };
      } else {
        error = { type: "InternalError", message: String((e as Error)?.message ?? e), line: it.curLine, hint: "This looks like a bug in the CodeFlow engine, not in your code." };
      }
    } catch (e2) { if (e2 instanceof LimitError) truncated = e2.message; }
  }
  return { ok: !error && !truncated, snapshots: it.rec.snaps, stdout: it.rec.stdout, error, truncated, durationMs: performance.now() - t0 };
}
