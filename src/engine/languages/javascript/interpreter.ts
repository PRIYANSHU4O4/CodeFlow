/* Tracing tree-walking interpreter for modern JavaScript (parsed by acorn).
 * Code is interpreted, never eval'd, so it cannot reach the host page. Dangerous reflection paths
 * (constructor / __proto__ / writes to built-ins) are blocked and a step/time budget stops infinite loops. */
import * as acorn from "acorn";
import { ex, type Explain, type FrameView, type HeapView, type RunError, type RunOptions, type RunResult, type ValView, type VizMeta } from "../../types";
import { FRIENDLY_HINTS, LimitError, Recorder, type CapturedState } from "../../snapshots/recorder";

type Node = any;
type Completion = undefined | { k: "b" } | { k: "c" } | { k: "r"; v: any };
const BRK: Completion = { k: "b" };
const CNT: Completion = { k: "c" };
const SHORT = Symbol("short-circuit");

class JsThrow {
  state?: CapturedState;
  constructor(public value: unknown) {}
}

interface Binding { v: any; kind: "var" | "let" | "const" | "func" | "param" | "class"; uninit?: boolean }
class Scope {
  vars = new Map<string, Binding>();
  constructor(public parent: Scope | null, public frame: JFrame) {}
}
class JFrame {
  scopes: Scope[] = [];
  line = 0;
  thisRef: { v: any } = { v: undefined };
  newTarget: any;
  fnMeta?: FnMeta;
  args: { name: string; value: string }[] = [];
  constructor(public name: string, public isGlobal: boolean) {}
}
interface FnMeta { node: Node | null; scope: Scope; name: string; arrow: boolean; isClass: boolean; parent?: any; fields: Node[]; home?: any; exprBody?: boolean }

const BLOCKED = new Set(["constructor", "__proto__", "__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__"]);
const MUT_ARRAY = new Set(["push", "pop", "shift", "unshift", "splice", "sort", "reverse", "fill"]);
const MUT_OTHER = new Set(["add", "set", "delete", "clear"]);

function inspect(v: any, d = 0, top = false): string {
  if (typeof v === "string") return top ? v : `'${v.replace(/'/g, "\\'")}'`;
  if (v === null) return "null";
  if (v === undefined) return "undefined";
  if (typeof v === "number") return Object.is(v, -0) ? "-0" : String(v);
  if (typeof v === "bigint") return `${v}n`;
  if (typeof v === "boolean" || typeof v === "symbol") return String(v);
  if (typeof v === "function") { const isC = /^class\b/.test(Function.prototype.toString.call(v)) || (v as any).__isClass; return isC ? `[class ${v.name}]` : `[Function: ${v.name || "anonymous"}]`; }
  if (d > 2) return Array.isArray(v) ? "[Array]" : "[Object]";
  if (Array.isArray(v)) return v.length ? `[ ${v.slice(0, 30).map((x) => inspect(x, d + 1)).join(", ")}${v.length > 30 ? ", ..." : ""} ]` : "[]";
  if (v instanceof Map) return `Map(${v.size}) { ${[...v].map(([k, x]) => `${inspect(k, d + 1)} => ${inspect(x, d + 1)}`).join(", ")} }`;
  if (v instanceof Set) return `Set(${v.size}) { ${[...v].map((x) => inspect(x, d + 1)).join(", ")} }`;
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  const ctor = Object.getPrototypeOf(v)?.constructor?.name;
  const keys = Object.keys(v);
  const body = keys.length ? `{ ${keys.map((k) => `${k}: ${inspect(v[k], d + 1)}`).join(", ")} }` : "{}";
  return ctor && ctor !== "Object" ? `${ctor} ${body}` : body;
}
const short = (s: string, n = 38) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const rv = (v: any) => short(inspect(v));
const typeOf = (v: any) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

interface AssignInfo { kind: "id" | "member" | "pattern"; label: string; old: any; val: any; isNew: boolean; obj?: any; key?: any; ops: { label: string; value: string }[]; op: string; declKind?: string; shortCircuited?: boolean }

class JsInterp {
  rec: Recorder;
  src: string;
  global = new JFrame("<global>", true);
  stack: JFrame[] = [this.global];
  metas = new WeakMap<object, FnMeta>();
  ids = new WeakMap<object, number>();
  nextId = 1;
  curLine = 0;
  globals: Record<string, any>;
  protectedObjs = new Set<any>();
  consoleLog: any;
  topScope: Scope;

  constructor(src: string, opts: RunOptions) {
    this.src = src;
    this.rec = new Recorder(() => this.capture(), opts.maxSteps ?? 3000, opts.maxMs ?? 3500);
    const log = (...a: any[]) => { this.rec.write(a.map((x) => inspect(x, 0, true)).join(" ") + "\n"); };
    this.consoleLog = log;
    const G: Record<string, any> = {
      console: { log, info: log, warn: log, error: log, debug: log },
      Math, JSON, Number, String, Boolean, Array, Map, Set, Error, TypeError, RangeError, SyntaxError, ReferenceError, parseInt, parseFloat, isNaN, isFinite,
      Infinity, NaN, undefined: undefined,
      Object: {
        keys: Object.keys, values: Object.values, entries: Object.entries, fromEntries: Object.fromEntries, freeze: Object.freeze, isFrozen: Object.isFrozen,
        assign: (t: any, ...s: any[]) => { if (this.protectedObjs.has(t)) throw new TypeError("Cannot modify a built-in object in the CodeFlow sandbox"); return Object.assign(t, ...s); },
      },
    };
    this.globals = G;
    for (const v of Object.values(G)) this.protectedObjs.add(v);
    for (const v of [Array.prototype, String.prototype, Number.prototype, Object.prototype, Map.prototype, Set.prototype, Boolean.prototype]) this.protectedObjs.add(v);
    this.topScope = new Scope(null, this.global);
    this.global.scopes.push(this.topScope);
  }

  // ---------- capture ----------
  oid(o: object) { let i = this.ids.get(o); if (!i) { i = this.nextId++; this.ids.set(o, i); } return i; }
  capture(): CapturedState {
    const heap: Record<number, HeapView> = {};
    const ser = (v: any): ValView => {
      if (v === undefined) return { kind: "undefined", text: "undefined" };
      if (v === null) return { kind: "none", text: "null" };
      if (typeof v === "boolean") return { kind: "bool", text: String(v) };
      if (typeof v === "number") return { kind: Number.isInteger(v) ? "int" : "float", text: String(v) };
      if (typeof v === "bigint") return { kind: "int", text: `${v}n` };
      if (typeof v === "string") return { kind: "str", text: short(`'${v}'`, 44) };
      if (typeof v === "function") return { kind: this.metas.get(v)?.isClass ? "class" : "func", text: `${this.metas.get(v)?.isClass ? "class" : "function"} ${v.name || ""}`.trim() };
      if (typeof v === "symbol") return { kind: "other", text: String(v) };
      const id = this.oid(v);
      if (!heap[id]) {
        const isArr = Array.isArray(v);
        const type: HeapView["type"] = isArr ? "array" : v instanceof Map ? "dict" : v instanceof Set ? "set" : "object";
        const h: HeapView = { id, type, typeName: isArr ? "Array" : v instanceof Map ? "Map" : v instanceof Set ? "Set" : v instanceof Error ? v.name : Object.getPrototypeOf(v)?.constructor?.name ?? "Object", items: [], entries: [], more: 0 };
        heap[id] = h;
        if (isArr) { h.items = v.slice(0, 60).map(ser); h.more = Math.max(0, v.length - 60); }
        else if (v instanceof Set) h.items = [...v].slice(0, 60).map(ser);
        else if (v instanceof Map) h.entries = [...v].slice(0, 40).map(([k, x]) => ({ key: ser(k), val: ser(x) }));
        else h.entries = Object.keys(v).slice(0, 40).map((k) => ({ key: { kind: "str", text: k } as ValView, val: ser(v[k]) }));
      }
      return { kind: "ref", text: heap[id].typeName, ref: id };
    };
    const frames: FrameView[] = this.stack.map((f) => {
      const seen = new Map<string, ValView>();
      for (const sc of f.scopes) for (const [name, b] of sc.vars) seen.set(name, b.uninit ? { kind: "other", text: "<uninitialized>" } : ser(b.v));
      return { name: f.name, line: f.line, isGlobal: f.isGlobal, vars: [...seen].map(([name, val]) => ({ name, val })) };
    });
    return { frames, heap, depth: this.stack.length - 1 };
  }
  emit(line: number, ev: Parameters<Recorder["emit"]>[1], explain: Explain, viz: VizMeta = { kind: "none" }, extra: Parameters<Recorder["emit"]>[4] = {}) {
    this.rec.emit(line, ev, explain, viz, extra);
  }
  text(n: Node) { return this.src.slice(n.start, n.end); }
  line(n: Node) { return n.loc.start.line; }

  // ---------- scopes ----------
  lookupB(name: string, scope: Scope): Binding | undefined {
    for (let s: Scope | null = scope; s; s = s.parent) { const b = s.vars.get(name); if (b) return b; }
    return undefined;
  }
  lookup(name: string, scope: Scope): any {
    const b = this.lookupB(name, scope);
    if (b) { if (b.uninit) throw new ReferenceError(`Cannot access '${name}' before initialization`); return b.v; }
    if (name in this.globals) return this.globals[name];
    throw new ReferenceError(`${name} is not defined`);
  }
  declare(scope: Scope, name: string, v: any, kind: Binding["kind"]) {
    if (kind === "var") {
      const fs = scope.frame.scopes[0];
      const ex = fs.vars.get(name);
      if (ex) { ex.v = v; return; }
      fs.vars.set(name, { v, kind });
    } else scope.vars.set(name, { v, kind, uninit: false });
  }
  assignName(name: string, v: any, scope: Scope) {
    const b = this.lookupB(name, scope);
    if (!b) { if (name in this.globals) throw new TypeError(`Cannot assign to built-in '${name}'`); throw new ReferenceError(`${name} is not defined`); }
    if (b.uninit) throw new ReferenceError(`Cannot access '${name}' before initialization`);
    if (b.kind === "const") throw new TypeError("Assignment to constant variable.");
    b.v = v;
  }
  push(scope: Scope): Scope { const s = new Scope(scope, scope.frame); scope.frame.scopes.push(s); return s; }
  pop(scope: Scope) { const a = scope.frame.scopes; const i = a.lastIndexOf(scope); if (i > 0) a.splice(i, 1); }

  getProp(o: any, k: any): any {
    if (o === null || o === undefined) throw new TypeError(`Cannot read properties of ${o} (reading '${String(k)}')`);
    if (typeof k === "string" && BLOCKED.has(k)) throw new TypeError(`Access to '${k}' is blocked in the CodeFlow sandbox`);
    if (k === "prototype" && typeof o === "function" && !this.metas.has(o)) throw new TypeError("Access to built-in prototypes is blocked in the CodeFlow sandbox");
    return o[k];
  }
  setProp(o: any, k: any, v: any) {
    if (o === null || o === undefined) throw new TypeError(`Cannot set properties of ${o} (setting '${String(k)}')`);
    if (typeof k === "string" && BLOCKED.has(k)) throw new TypeError(`Access to '${k}' is blocked in the CodeFlow sandbox`);
    if (this.protectedObjs.has(o)) throw new TypeError("Cannot modify a built-in object in the CodeFlow sandbox");
    o[k] = v;
  }

  // ---------- functions ----------
  makeFn(meta: FnMeta): any {
    const self = this;
    const w = function (this: any, ...args: any[]) { return self.invoke(meta, this, args, new.target); };
    Object.defineProperty(w, "name", { value: meta.name, configurable: true });
    this.metas.set(w, meta);
    return w;
  }
  hoist(body: Node[], scope: Scope) {
    const vars = (n: Node) => {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) { n.forEach(vars); return; }
      if (n.type === "FunctionDeclaration" || n.type === "FunctionExpression" || n.type === "ArrowFunctionExpression" || n.type === "ClassDeclaration") return;
      if (n.type === "VariableDeclaration" && n.kind === "var") for (const d of n.declarations) this.patternNames(d.id).forEach((nm) => { if (!scope.frame.scopes[0].vars.has(nm)) scope.frame.scopes[0].vars.set(nm, { v: undefined, kind: "var" }); });
      for (const k of Object.keys(n)) if (k !== "loc") vars(n[k]);
    };
    vars(body);
    this.hoistFns(body, scope);
    this.hoistLexical(body, scope);
  }
  hoistFns(body: Node[], scope: Scope) {
    for (const s of body) if (s.type === "FunctionDeclaration") scope.vars.set(s.id.name, { v: this.makeFn({ node: s, scope, name: s.id.name, arrow: false, isClass: false, fields: [] }), kind: "func" });
  }
  predeclare(names: string[], kind: Binding["kind"], scope: Scope) {
    for (const nm of names) if (!scope.vars.has(nm)) scope.vars.set(nm, { v: undefined, kind, uninit: true });
  }
  hoistLexical(body: Node[], scope: Scope) {
    for (const s of body) {
      if (s.type === "VariableDeclaration" && s.kind !== "var") {
        for (const d of s.declarations) this.predeclare(this.patternNames(d.id), s.kind, scope);
      } else if (s.type === "ClassDeclaration" && s.id) {
        this.predeclare([s.id.name], "class", scope);
      }
    }
  }
  patternNames(p: Node): string[] {
    if (!p) return [];
    switch (p.type) {
      case "Identifier": return [p.name];
      case "ArrayPattern": return p.elements.flatMap((e: Node) => this.patternNames(e));
      case "ObjectPattern": return p.properties.flatMap((pr: Node) => this.patternNames(pr.type === "RestElement" ? pr.argument : pr.value));
      case "AssignmentPattern": return this.patternNames(p.left);
      case "RestElement": return this.patternNames(p.argument);
    }
    return [];
  }
  bindPattern(p: Node, v: any, scope: Scope, kind: Binding["kind"] | null): void {
    switch (p.type) {
      case "Identifier": if (kind) this.declare(scope, p.name, v, kind); else this.assignName(p.name, v, scope); return;
      case "AssignmentPattern": this.bindPattern(p.left, v === undefined ? this.ev(p.right, scope) : v, scope, kind); return;
      case "ArrayPattern": {
        if (v === null || v === undefined || typeof v[Symbol.iterator] !== "function") throw new TypeError(`${rv(v)} is not iterable`);
        const arr = [...v];
        p.elements.forEach((e: Node, i: number) => { if (!e) return; if (e.type === "RestElement") this.bindPattern(e.argument, arr.slice(i), scope, kind); else this.bindPattern(e, arr[i], scope, kind); });
        return;
      }
      case "ObjectPattern": {
        if (v === null || v === undefined) throw new TypeError(`Cannot destructure '${rv(v)}' as it is ${v}.`);
        const used: string[] = [];
        for (const pr of p.properties) {
          if (pr.type === "RestElement") { const o: any = {}; for (const k of Object.keys(v)) if (!used.includes(k)) o[k] = v[k]; this.bindPattern(pr.argument, o, scope, kind); continue; }
          const key = pr.computed ? this.ev(pr.key, scope) : pr.key.type === "Identifier" ? pr.key.name : pr.key.value;
          used.push(key); this.bindPattern(pr.value, this.getProp(v, key), scope, kind);
        }
        return;
      }
      case "MemberExpression": this.setProp(this.ev(p.object, scope), p.computed ? this.ev(p.property, scope) : p.property.name, v); return;
    }
    throw new SyntaxError("Unsupported assignment target");
  }

  invoke(meta: FnMeta, thisVal: any, args: any[], newTarget: any): any {
    if (meta.isClass && !newTarget) throw new TypeError(`Class constructor ${meta.name} cannot be invoked without 'new'`);
    if (this.stack.length > 200) throw new RangeError("Maximum call stack size exceeded");
    const frame = new JFrame(meta.name || "(anonymous)", false);
    frame.fnMeta = meta.arrow ? meta.scope.frame.fnMeta : meta;
    frame.newTarget = meta.arrow ? meta.scope.frame.newTarget : newTarget;
    frame.thisRef = meta.arrow ? meta.scope.frame.thisRef : { v: thisVal };
    const scope = new Scope(meta.scope, frame);
    frame.scopes.push(scope);
    const node = meta.node;
    const callLine = this.curLine;
    if (meta.isClass) { frame.thisRef.v = meta.parent ? undefined : Object.create(newTarget.prototype); if (!meta.parent) this.initFields(meta, frame, scope); }
    // bind parameters
    if (node) {
      for (const p of node.params) this.predeclare(this.patternNames(p), "param", scope);
      node.params.forEach((p: Node, i: number) => {
        if (p.type === "RestElement") this.bindPattern(p.argument, args.slice(i), scope, "param");
        else this.bindPattern(p, args[i], scope, "param");
      });
      frame.args = node.params.flatMap((p: Node) => this.patternNames(p)).map((nm: string) => ({ name: nm, value: rv(scope.vars.get(nm)?.v) }));
    }
    this.stack.push(frame);
    const label = meta.isClass ? `new ${meta.name}` : meta.name || "anonymous";
    const sig = `${label}(${args.map(rv).join(", ")})`;
    frame.line = node?.body?.loc ? this.line(node.body) : callLine;
    this.emit(callLine, "function_call", ex(
      `The program calls ${sig}. JavaScript creates a new stack frame (execution context) and fills in the parameters: ${frame.args.map((a) => `${a.name} = ${a.value}`).join(", ") || "none"}.`,
      `Calling ${label} pushes a new execution context onto the call stack (depth ${this.stack.length - 1}). Each parameter becomes a local variable in that frame.`,
      `A new function Environment Record is created${meta.arrow ? " (arrow function: lexical this)" : ""}; arguments are bound to the formal parameters; call depth ${this.stack.length - 1}.`,
    ), { kind: "call", call: { name: label, args: frame.args } }, { variable: label });
    let ret: any;
    try {
      if (node) {
        if (node.body.type === "BlockStatement") {
          this.hoist(node.body.body, scope);
          const c = this.execList(node.body.body, scope);
          if (c && c.k === "r") ret = c.v;
          else if (!meta.isClass) this.emit(frame.line, "function_return", ex(`${label} reaches its end without a return statement, so it gives back undefined.`, undefined, "Implicit return undefined."), { kind: "return", call: { name: label, args: frame.args, returnValue: "undefined" } }, { value: "undefined" });
        } else {
          this.curLine = this.line(node.body); frame.line = this.curLine;
          ret = this.ev(node.body, scope);
          this.emit(this.curLine, "function_return", ex(`The arrow function evaluates ${this.text(node.body)} and returns ${rv(ret)}.`), { kind: "return", call: { name: label, args: frame.args, returnValue: rv(ret) } }, { value: rv(ret) });
        }
      } else if (meta.parent) this.superCall(frame, args, scope);
      if (meta.isClass) ret = ret !== null && (typeof ret === "object" || typeof ret === "function") ? ret : frame.thisRef.v;
    } catch (e) {
      if (e instanceof LimitError) { this.stack.pop(); throw e; }
      const jt = e instanceof JsThrow ? e : new JsThrow(e);
      jt.state ??= this.capture();
      this.stack.pop(); throw jt;
    }
    this.stack.pop();
    this.curLine = callLine;
    this.emit(callLine, "stack_pop", ex(
      `The frame for ${label} is removed from the call stack and its local variables disappear. The value ${rv(ret)} goes back to the line that made the call.`,
      `The execution context of ${label} is popped. Control returns to line ${callLine} with the result ${rv(ret)}.`,
      `Execution context popped (depth ${this.stack.length - 1}); the completion value ${rv(ret)} is returned to the caller.`,
    ), { kind: "return", call: { name: label, args: frame.args, returnValue: rv(ret) } }, { value: rv(ret) });
    return ret;
  }
  initFields(meta: FnMeta, frame: JFrame, scope: Scope) {
    for (const f of meta.fields) {
      const key = f.computed ? this.ev(f.key, scope) : f.key.name ?? f.key.value;
      frame.thisRef.v[key] = f.value ? this.ev(f.value, scope) : undefined;
    }
  }
  superCall(frame: JFrame, args: any[], scope: Scope) {
    const meta = frame.fnMeta!;
    if (frame.thisRef.v !== undefined) throw new ReferenceError("Super constructor may only be called once");
    frame.thisRef.v = Reflect.construct(meta.parent, args, frame.newTarget);
    this.initFields(meta, frame, scope);
  }

  // ---------- statements ----------
  execList(body: Node[], scope: Scope): Completion {
    for (const s of body) { const c = this.exec(s, scope); if (c) return c; }
    return undefined;
  }
  block(body: Node[], scope: Scope): Completion {
    const s = this.push(scope);
    try { this.hoistFns(body, s); this.hoistLexical(body, s); return this.execList(body, s); } finally { this.pop(s); }
  }
  operandsOf(node: Node | null | undefined, scope: Scope) {
    const out: { label: string; value: string }[] = []; const seen = new Set<string>();
    const pushVal = (x: Node, v: any) => {
      const label = this.text(x);
      if (!seen.has(label) && typeof v !== "function") { seen.add(label); out.push({ label, value: rv(v) }); }
    };
    const isPrim = (v: any) => (typeof v !== "object" || v === null) && typeof v !== "function";
    const peekMember = (x: Node): { ok: true; val: any } | { ok: false } => {
      let base: any;
      if (x.object.type === "Identifier") base = x.object.name === "undefined" ? undefined : this.lookup(x.object.name, scope);
      else if (x.object.type === "ThisExpression") base = scope.frame.thisRef.v;
      else if (x.object.type === "Literal") base = x.object.regex ? new RegExp(x.object.regex.pattern, x.object.regex.flags) : x.object.value;
      else if (x.object.type === "MemberExpression") { const sub = peekMember(x.object); if (!sub.ok) return sub; base = sub.val; }
      else return { ok: false };
      if (base === null || base === undefined) return x.optional ? { ok: true, val: undefined } : { ok: false };
      let propKey: PropertyKey;
      if (!x.computed) propKey = x.property.name;
      else {
        const kr = peekPrim(x.property);
        if (!kr.ok || !isPrim(kr.val)) return { ok: false };
        propKey = typeof kr.val === "symbol" ? kr.val : String(kr.val);
      }
      if (typeof propKey === "string" && BLOCKED.has(propKey)) return { ok: false };
      if (propKey === "prototype" && typeof base === "function" && !this.metas.has(base)) return { ok: false };
      const target = typeof base === "object" || typeof base === "function" ? base : Object(base);
      for (let cur: any = target; cur !== null && cur !== undefined; cur = Object.getPrototypeOf(cur)) {
        const desc = Object.getOwnPropertyDescriptor(cur, propKey);
        if (desc) return desc.get || desc.set ? { ok: false } : { ok: true, val: desc.value };
      }
      return { ok: true, val: undefined };
    };
    const peekPrim = (x: Node): { ok: true; val: any } | { ok: false } => {
      switch (x.type) {
        case "Literal": return { ok: true, val: x.regex ? undefined : x.value };
        case "Identifier": return { ok: true, val: x.name === "undefined" ? undefined : this.lookup(x.name, scope) };
        case "MemberExpression": return peekMember(x);
        case "UnaryExpression": {
          if (!["+", "-", "!", "~", "void", "typeof"].includes(x.operator)) return { ok: false };
          if (x.operator === "typeof" && x.argument.type === "Identifier" && !this.lookupB(x.argument.name, scope) && !(x.argument.name in this.globals)) return { ok: true, val: "undefined" };
          const r = peekPrim(x.argument);
          if (!r.ok || !isPrim(r.val)) return { ok: false };
          return { ok: true, val: x.operator === "!" ? !r.val : x.operator === "-" ? -r.val : x.operator === "+" ? +r.val : x.operator === "~" ? ~r.val : x.operator === "void" ? undefined : typeof r.val };
        }
        case "BinaryExpression": {
          const l = peekPrim(x.left); if (!l.ok || !isPrim(l.val)) return { ok: false };
          const r = peekPrim(x.right); if (!r.ok || !isPrim(r.val)) return { ok: false };
          return { ok: true, val: this.binary(x.operator, l.val, r.val) };
        }
      }
      return { ok: false };
    };
    const walk = (x: any) => {
      if (!x || typeof x !== "object" || out.length >= 4) return;
      if (Array.isArray(x)) { x.forEach(walk); return; }
      if (x.type === "ArrowFunctionExpression" || x.type === "FunctionExpression") return;
      if (x.type === "Identifier") {
        try { pushVal(x, x.name === "undefined" ? undefined : this.lookup(x.name, scope)); } catch { /* ignore */ }
        return;
      }
      if (x.type === "MemberExpression") {
        try { const r = peekMember(x); if (r.ok) { pushVal(x, r.val); return; } } catch { /* ignore */ }
        walk(x.object);
        if (x.computed) walk(x.property);
        return;
      }
      if (x.type === "CallExpression") { walk(x.arguments); if (x.callee.type === "MemberExpression") walk(x.callee.object); return; }
      for (const k of Object.keys(x)) if (k !== "loc" && k !== "type") walk(x[k]);
    };
    walk(node);
    return out;
  }

  exec(n: Node, scope: Scope): Completion {
    this.rec.tick(); this.curLine = this.line(n); scope.frame.line = this.curLine;
    switch (n.type) {
      case "VariableDeclaration": this.execDecl(n, scope); return;
      case "FunctionDeclaration": {
        const fn = this.lookup(n.id.name, scope);
        this.emit(this.line(n), "function_definition", ex(
          `A function named ${n.id.name}(${n.params.map((p: Node) => this.text(p)).join(", ")}) is created. Its body does not run until the function is called.`,
          `Function declarations are hoisted: ${n.id.name} is available from the top of its scope. The body runs only when called.`,
          `FunctionDeclarationInstantiation: a function object with a [[Call]] internal method is bound to ${n.id.name}.`,
        ), { kind: "define", writes: n.id.name }, { variable: n.id.name, value: `function ${(fn as any).name}` });
        return;
      }
      case "ClassDeclaration": {
        const C = this.evalClass(n, scope);
        this.declare(scope, n.id.name, C, "class");
        this.emit(this.line(n), "class_definition", ex(
          `A class named ${n.id.name} is created. Use new ${n.id.name}(...) to build objects from this blueprint.`,
          `The class holds a constructor and methods (stored on its prototype) that every instance shares.`,
          `ClassDefinitionEvaluation: constructor function + prototype object are created${n.superClass ? `; prototype chain linked to ${this.text(n.superClass)}.prototype` : ""}.`,
        ), { kind: "define", writes: n.id.name }, { variable: n.id.name, value: `class ${n.id.name}` });
        return;
      }
      case "ExpressionStatement": return this.execExprStmt(n, scope);
      case "ReturnStatement": {
        const frame = scope.frame;
        if (frame.isGlobal) throw new SyntaxError("Illegal return statement");
        const v = n.argument ? this.ev(n.argument, scope) : undefined;
        const label = frame.fnMeta?.isClass ? `new ${frame.name}` : frame.name;
        this.emit(this.line(n), "function_return", ex(
          `${label} finishes and sends back the value ${rv(v)} to the code that called it.`,
          `The return statement evaluates ${n.argument ? this.text(n.argument) : "nothing"} and hands ${rv(v)} back to the caller. The frame is about to be removed.`,
          `ReturnStatement: completion record {type: return, value: ${rv(v)}}; the execution context is popped next.`,
        ), { kind: "return", call: { name: label, args: frame.args, returnValue: rv(v) }, reads: this.operandsOf(n.argument, scope).map((o) => o.label) }, { value: rv(v) });
        return { k: "r", v };
      }
      case "IfStatement": return this.execIf(n, scope);
      case "ForStatement": return this.execFor(n, scope);
      case "WhileStatement": return this.execWhile(n, scope, false);
      case "DoWhileStatement": return this.execWhile(n, scope, true);
      case "ForOfStatement": case "ForInStatement": return this.execForOf(n, scope);
      case "BlockStatement": return this.block(n.body, scope);
      case "EmptyStatement": return;
      case "BreakStatement":
        this.emit(this.line(n), "loop_end", ex("break leaves the loop immediately. JavaScript continues with the first line after the loop."), { kind: "loop", loop: { kind: "for", iteration: 0, done: true } });
        return BRK;
      case "ContinueStatement":
        this.emit(this.line(n), "statement", ex("continue skips the rest of this pass and moves on to the next iteration."), { kind: "none" });
        return CNT;
      case "ThrowStatement": { const v = this.ev(n.argument, scope); throw new JsThrow(v); }
      case "TryStatement": return this.execTry(n, scope);
      case "SwitchStatement": return this.execSwitch(n, scope);
    }
    throw new SyntaxError(`Unsupported statement: ${n.type}`);
  }

  execDecl(n: Node, scope: Scope) {
    for (const d of n.declarations) {
      const ops = this.operandsOf(d.init, scope);
      const val = d.init ? this.ev(d.init, scope) : undefined;
      const names = this.patternNames(d.id);
      const had = names.length === 1 && n.kind === "var" && scope.frame.scopes[0].vars.get(names[0])?.v !== undefined;
      if (d.init && (d.init.type === "FunctionExpression" || d.init.type === "ArrowFunctionExpression") && d.id.type === "Identifier" && typeof val === "function" && !(val as any).name) Object.defineProperty(val, "name", { value: d.id.name });
      this.bindPattern(d.id, val, scope, n.kind);
      const label = names.join(", "); const vtxt = rv(val);
      const it = d.init?.type;
      const vz: VizMeta = { kind: "assign", reads: ops.map((o) => o.label), writes: label, expr: { text: d.init ? this.text(d.init) : "undefined", operands: ops, op: d.init?.type === "BinaryExpression" ? d.init.operator : undefined, result: vtxt } };
      let type: Parameters<Recorder["emit"]>[1] = had ? "variable_update" : "variable_declaration";
      let b: string, i: string, a: string;
      const kindNote = n.kind === "const" ? " const means the name cannot be reassigned later." : n.kind === "let" ? " let allows the value to change later." : "";
      if (it === "ArrayExpression") {
        type = "array_creation";
        b = `JavaScript builds an array with ${(val as any[]).length} element${(val as any[]).length === 1 ? "" : "s"} in memory. The variable ${label} holds a reference (arrow) to that array, not the items themselves.`;
        i = `A new Array object is allocated on the heap (indexes 0 to ${Math.max(0, (val as any[]).length - 1)}); ${label} is bound to a reference to it.${kindNote}`;
        a = `ArrayCreate: an exotic array object is allocated; the ${n.kind} binding ${label} stores a pointer to it. const protects the binding, not the array's contents.`;
      } else if (it === "ObjectExpression" || it === "NewExpression") {
        type = "object_creation";
        b = `JavaScript creates a new object in memory and the variable ${label} points to it.`;
        i = `An object is created on the heap${it === "NewExpression" ? " by running the constructor" : ""}; ${label} stores a reference to it.${kindNote}`;
        a = `OrdinaryObjectCreate: properties are stored on the heap object; the binding holds a reference.`;
      } else if (it === "ArrowFunctionExpression" || it === "FunctionExpression") {
        type = "function_definition";
        b = `A function is created and stored in ${label}. Its body does not run until you call ${label}(...).`;
        i = `Functions are values in JavaScript: ${label} now holds a function object that remembers the scope it was created in (a closure).`;
        a = `InstantiateFunctionObject: closure over the current LexicalEnvironment; bound to ${label}.`;
      } else if (!d.init) {
        b = `The variable ${label} is created, but it has no value yet, so it holds undefined.`;
        i = `${n.kind} ${label} is declared without an initializer: the binding is initialized to undefined.`; a = `CreateMutableBinding + InitializeBinding(undefined).`;
      } else if (it === "Literal" || it === "TemplateLiteral" || (it === "UnaryExpression" && d.init.argument.type === "Literal")) {
        b = `JavaScript creates a variable called ${label} and stores the value ${vtxt} in it.${kindNote}`;
        i = `The ${n.kind} binding ${label} is created in the current scope and initialized with the ${typeOf(val)} ${vtxt}.`;
        a = `CreateBinding(${label}, ${n.kind}) then InitializeBinding with a ${typeOf(val)} primitive${typeof val === "string" || typeof val === "number" ? " (immutable value type)" : ""}.`;
      } else if (it === "CallExpression") {
        b = `JavaScript runs ${this.text(d.init)}, gets the result ${vtxt}, and stores it in ${label}.`;
        i = `The call returns ${vtxt}; that value initializes the ${n.kind} variable ${label}.`; a = `Call evaluation completes, the returned value initializes the binding.`;
      } else {
        b = ops.length ? `The program reads ${ops.map((o) => `${o.label} (${o.value})`).join(" and ")}, evaluates ${this.text(d.init)}, and stores the result ${vtxt} in ${label}.` : `JavaScript evaluates ${this.text(d.init)} and stores the result ${vtxt} in ${label}.`;
        i = `${this.text(d.init)} is evaluated with the current values (${ops.map((o) => `${o.label} = ${o.value}`).join(", ")}). The result ${vtxt} initializes ${label}.`;
        a = `Expression evaluated to a ${typeOf(val)}; the binding ${label} is initialized with it.`;
      }
      const focus = val !== null && typeof val === "object" ? this.oid(val) : undefined;
      this.emit(this.line(d), type, ex(b, i, a), { ...vz, focusRef: focus }, { variable: label, value: vtxt });
    }
  }

  doAssign(n: Node, scope: Scope): AssignInfo {
    const t = n.left; const op = n.operator === "=" ? "=" : n.operator.slice(0, -1);
    const isLogical = n.operator === "&&=" || n.operator === "||=" || n.operator === "??=";
    const shortcut = (old: any) => (n.operator === "&&=" ? !old : n.operator === "||=" ? !!old : n.operator === "??=" ? old !== null && old !== undefined : false);
    const compute = (old: any, rhs: any) => (n.operator === "=" || isLogical ? rhs : this.binary(op, old, rhs));
    if (t.type === "Identifier") {
      if (n.operator === "=") {
        const b = this.lookupB(t.name, scope);
        const old = b?.uninit ? undefined : b?.v;
        const ops = this.operandsOf(n.right, scope);
        const val = this.ev(n.right, scope);
        if (!b) throw new ReferenceError(`${t.name} is not defined (assigning to an undeclared variable)`);
        this.assignName(t.name, val, scope);
        return { kind: "id", label: t.name, old, val, isNew: false, ops, op: n.operator };
      }
      const old = this.lookup(t.name, scope);
      if (isLogical && shortcut(old)) {
        return { kind: "id", label: t.name, old, val: old, isNew: false, ops: [{ label: t.name, value: rv(old) }], op: n.operator, shortCircuited: true };
      }
      const ops = this.operandsOf(n.right, scope);
      const rhs = this.ev(n.right, scope);
      const val = compute(old, rhs);
      this.assignName(t.name, val, scope);
      const o = { label: t.name, value: rv(old) }; if (!ops.find((x) => x.label === o.label)) ops.unshift(o);
      return { kind: "id", label: t.name, old, val, isNew: false, ops, op: n.operator };
    }
    if (t.type === "MemberExpression") {
      const obj = this.ev(t.object, scope); const key = t.computed ? this.ev(t.property, scope) : t.property.name;
      const old = this.getProp(obj, key);
      if (isLogical && shortcut(old)) {
        return { kind: "member", label: this.text(t), old, val: old, isNew: false, obj, key, ops: [], op: n.operator, shortCircuited: true };
      }
      const ops = this.operandsOf(n.right, scope);
      const rhs = this.ev(n.right, scope);
      const val = compute(old, rhs);
      this.setProp(obj, key, val);
      return { kind: "member", label: this.text(t), old, val, isNew: old === undefined, obj, key, ops, op: n.operator };
    }
    const ops = this.operandsOf(n.right, scope);
    const rhs = this.ev(n.right, scope);
    this.bindPattern(t, rhs, scope, null);
    return { kind: "pattern", label: this.text(t), old: undefined, val: rhs, isNew: false, ops, op: n.operator };
  }
  emitAssign(n: Node, info: AssignInfo, line: number) {
    const vtxt = rv(info.val), otxt = rv(info.old);
    const rhsT = n.right ? this.text(n.right) : "";
    if (info.shortCircuited) {
      const reason = info.op === "&&=" ? "falsy" : info.op === "||=" ? "truthy" : "already defined (not null/undefined)";
      const focusRef = info.obj !== null && (typeof info.obj === "object" || typeof info.obj === "function") ? this.oid(info.obj) : undefined;
      this.emit(line, "expression_evaluation", ex(
        `${info.label} is ${otxt} (${reason}), so ${info.label} ${info.op} ${rhsT} short-circuits: ${rhsT} is skipped and ${info.label} keeps ${otxt}.`,
        `Short-circuit logical assignment (${info.op}): because ${info.label} is ${reason} (${otxt}), ${rhsT} is not evaluated and no assignment occurs.`,
        `LogicalAssignment (${info.op}): LHS evaluated to ${otxt}; RHS evaluation and PutValue are skipped, evaluating to ${otxt}.`,
      ), { kind: "none", reads: [info.label], focusRef, focusIndex: info.key }, { variable: info.label, value: otxt });
      return;
    }
    if (info.kind === "member") {
      const isArr = Array.isArray(info.obj);
      this.emit(line, "array_update", ex(
        info.isNew ? `A new ${isArr ? "element" : "property"} is stored: ${info.label} = ${vtxt}.` : `${info.label} was ${otxt}. It is replaced with ${vtxt}, so the ${isArr ? "array" : "object"} now holds the new value at that position.`,
        `The ${isArr ? "index" : "property"} ${rv(info.key)} of the ${isArr ? "array" : "object"} is overwritten in place. Any other variable pointing to the same object sees the change.`,
        `Set(${typeof info.obj}, ${rv(info.key)}, ${vtxt}): the property is written on the heap object (id ${this.oid(info.obj)}).`,
      ), { kind: "collection", focusRef: this.oid(info.obj), focusIndex: info.key, reads: info.ops.map((o) => o.label) }, { variable: info.label, value: vtxt });
      return;
    }
    const compound = info.op !== "=";
    const verbs: Record<string, string> = { "+=": "increased by", "-=": "decreased by", "*=": "multiplied by", "/=": "divided by", "%=": "reduced modulo", "**=": "raised to the power" };
    this.emit(line, "variable_update", ex(
      compound ? `The current value of ${info.label} is ${verbs[info.op] ?? "combined (" + info.op + ") with"} ${rhsT}. The variable changes from ${otxt} to ${vtxt}.` : info.ops.length ? `The program reads ${info.ops.map((o) => `${o.label} (${o.value})`).join(" and ")}, evaluates ${rhsT}, and stores ${vtxt} in ${info.label}.` : `The variable ${info.label} now holds ${vtxt}. Its old value ${otxt} is replaced.`,
      compound ? `${info.label} ${info.op} ${rhsT} is shorthand for ${info.label} = ${info.label} ${info.op.slice(0, -1)} ${rhsT}: read ${otxt}, combine, store ${vtxt}.` : `The binding ${info.label} is re-assigned from ${otxt} to ${vtxt}.`,
      `PutValue: the binding ${info.label} in the current Environment Record is updated to ${vtxt} (${typeOf(info.val)}).`,
    ), { kind: "assign", reads: info.ops.map((o) => o.label), writes: info.label, expr: { text: `${info.label} ${info.op} ${rhsT}`.trim(), operands: info.ops, op: compound ? info.op.slice(0, -1) : undefined, result: vtxt } }, { variable: info.label, value: vtxt });
  }
  doUpdate(n: Node, scope: Scope): { label: string; old: any; val: any; obj?: any; key?: any } {
    const t = n.argument; const delta = n.operator === "++" ? 1 : -1;
    if (t.type === "Identifier") { const old = this.lookup(t.name, scope); const val = Number(old) + delta; this.assignName(t.name, typeof old === "bigint" ? old + BigInt(delta) : val, scope); return { label: t.name, old, val }; }
    const obj = this.ev(t.object, scope); const key = t.computed ? this.ev(t.property, scope) : t.property.name;
    const old = this.getProp(obj, key); const val = Number(old) + delta; this.setProp(obj, key, val);
    return { label: this.text(t), old, val, obj, key };
  }
  emitUpdate(n: Node, u: { label: string; old: any; val: any; obj?: any; key?: any }, line: number) {
    const inc = n.operator === "++";
    this.emit(line, u.obj ? "array_update" : "variable_update", ex(
      `${u.label}${n.operator} ${inc ? "adds" : "subtracts"} 1. The variable changes from ${rv(u.old)} to ${rv(u.val)}.`,
      `${u.label}${n.operator} is shorthand for ${u.label} ${inc ? "+" : "-"}= 1: read ${rv(u.old)}, ${inc ? "add" : "subtract"} 1, store ${rv(u.val)}.`,
      `UpdateExpression (${n.prefix ? "prefix" : "postfix"}): ToNumeric(old) ${inc ? "+" : "-"} 1 stored back into the binding.`,
    ), { kind: "assign", writes: u.label, reads: [u.label], expr: { text: `${u.label}${n.operator}`, operands: [{ label: u.label, value: rv(u.old) }], op: inc ? "+" : "-", result: rv(u.val) }, focusRef: u.obj ? this.oid(u.obj) : undefined, focusIndex: u.key }, { variable: u.label, value: rv(u.val) });
  }

  execExprStmt(n: Node, scope: Scope): Completion {
    const e = n.expression; const line = this.line(n);
    if (e.type === "AssignmentExpression") { const info = this.doAssign(e, scope); this.emitAssign(e, info, line); return; }
    if (e.type === "UpdateExpression") { const u = this.doUpdate(e, scope); this.emitUpdate(e, u, line); return; }
    const v = this.ev(e, scope);
    if (e.type !== "CallExpression" && e.type !== "NewExpression" && !(e.type === "Literal" && typeof e.value === "string")) {
      this.emit(line, "expression_evaluation", ex(`The expression ${this.text(e)} is evaluated and gives ${rv(v)}. The result is not stored anywhere.`), { kind: "none" });
    }
    return;
  }

  condOf(test: Node, scope: Scope) {
    const operands = this.operandsOf(test, scope);
    if (test.type === "BinaryExpression" && ["<", ">", "<=", ">=", "==", "===", "!=", "!=="].includes(test.operator)) {
      const l = this.ev(test.left, scope), r = this.ev(test.right, scope);
      const res = !!this.binary(test.operator, l, r);
      return { res, left: rv(l), right: rv(r), op: test.operator, operands, v: res };
    }
    const v = this.ev(test, scope);
    return { res: !!v, left: rv(v), right: "", op: "truthy", operands, v };
  }
  condText(test: Node, c: ReturnType<JsInterp["condOf"]>) {
    const vars = c.operands.length ? ` (${c.operands.map((o) => `${o.label} = ${o.value}`).join(", ")})` : "";
    if (c.op !== "truthy") return `JavaScript evaluates the condition ${this.text(test)}${vars}. It compares ${c.left} ${c.op} ${c.right}, and the answer is ${c.res}.`;
    return `JavaScript evaluates ${this.text(test)}${vars}. The value is ${c.left}, which counts as ${c.res ? "truthy" : "falsy"} (${c.res}).`;
  }
  execIf(n: Node, scope: Scope): Completion {
    const c = this.condOf(n.test, scope); const hasElse = !!n.alternate;
    const cond = { text: this.text(n.test), left: c.left, right: c.right, op: c.op, result: c.res, branch: (c.res ? "then" : hasElse ? "else" : "none") as "then" | "else" | "none", hasElse };
    const tail = c.res ? ` So the if-branch runs${hasElse ? " and the else-branch is skipped" : ""}.` : hasElse ? " So the if-branch is skipped and the else-branch runs instead." : " So the body is skipped and the program continues after the if statement.";
    this.emit(this.line(n), "condition_check", ex(this.condText(n.test, c) + tail,
      `${this.condText(n.test, c)} An if statement only enters its block when the condition is truthy.`,
      `IfStatement: ToBoolean(${c.left}) → ${c.res}; the ${c.res ? "consequent" : hasElse ? "alternate" : "empty completion"} is evaluated.`,
    ), { kind: "condition", cond, reads: c.operands.map((o) => o.label) }, { value: String(c.res) });
    if (c.res) return n.consequent.type === "BlockStatement" ? this.block(n.consequent.body, scope) : this.exec(n.consequent, scope);
    if (n.alternate) return n.alternate.type === "BlockStatement" ? this.block(n.alternate.body, scope) : this.exec(n.alternate, scope);
  }
  loopBody(body: Node, scope: Scope): Completion { return body.type === "BlockStatement" ? this.block(body.body, scope) : this.exec(body, scope); }
  execWhile(n: Node, scope: Scope, doWhile: boolean): Completion {
    let iter = 0;
    for (;;) {
      this.rec.tick();
      if (!(doWhile && iter === 0)) {
        this.curLine = this.line(n); scope.frame.line = this.curLine;
        const c = this.condOf(n.test, scope); iter++;
        const cond = { text: this.text(n.test), left: c.left, right: c.right, op: c.op, result: c.res, branch: (c.res ? "then" : "none") as "then" | "none", hasElse: false, loop: true };
        this.emit(this.line(n.test), c.res ? "condition_check" : "loop_end", ex(
          c.res ? `${this.condText(n.test, c)} The loop body runs once more (check #${iter}).` : `${this.condText(n.test, c)} The condition is false, so the loop ends.`,
          `A while loop re-checks its condition before every pass. Check #${iter}: ${c.res ? "true - run the body" : "false - exit the loop"}.`,
          `The loop test is evaluated at the top of each iteration; ${c.res ? "a backward jump repeats the body" : "control leaves the loop"}.`,
        ), { kind: "condition", cond, loop: { kind: "while", iteration: iter, done: !c.res }, reads: c.operands.map((o) => o.label) }, { value: String(c.res) });
        if (!c.res) return;
      } else iter++;
      const r = this.loopBody(n.body, scope);
      if (r === BRK) return;
      if (r && r.k === "r") return r;
      if (doWhile && iter >= 1) { /* test evaluated at loop top on next pass */ doWhile = false; }
    }
  }
  execFor(n: Node, scope: Scope): Completion {
    let loopScope = this.push(scope);
    const nextIterScope = () => {
      if (!loopScope.vars.size) return;
      const iterScope = this.push(scope);
      for (const [k, b] of loopScope.vars) iterScope.vars.set(k, { ...b });
      this.pop(loopScope); loopScope = iterScope;
    };
    try {
      if (n.init) {
        if (n.init.type === "VariableDeclaration") {
          if (n.init.kind !== "var") for (const d of n.init.declarations) this.predeclare(this.patternNames(d.id), n.init.kind, loopScope);
          this.execDecl(n.init, loopScope);
        }
        else { this.curLine = this.line(n); if (n.init.type === "AssignmentExpression") { const i = this.doAssign(n.init, loopScope); this.emitAssign(n.init, i, this.line(n)); } else this.ev(n.init, loopScope); }
      }
      nextIterScope();
      let iter = 0;
      for (;;) {
        this.rec.tick(); this.curLine = this.line(n); scope.frame.line = this.curLine;
        let res = true;
        if (n.test) {
          const c = this.condOf(n.test, loopScope); res = c.res; iter++;
          const cond = { text: this.text(n.test), left: c.left, right: c.right, op: c.op, result: c.res, branch: (c.res ? "then" : "none") as "then" | "none", hasElse: false, loop: true };
          this.emit(this.line(n), c.res ? "condition_check" : "loop_end", ex(
            c.res ? `${this.condText(n.test, c)} The loop body runs (pass #${iter}).` : `${this.condText(n.test, c)} The condition is false, so the for loop ends.`,
            `Before each pass the for loop checks its condition. Pass #${iter}: ${c.res ? "true - run the body" : "false - stop"}.`,
            `ForBodyEvaluation: test → ${c.res}; ${c.res ? "body, then CreatePerIterationEnvironment, then the update expression" : "loop completion"}.`,
          ), { kind: "condition", cond, loop: { kind: "for", iteration: iter, done: !c.res, variable: n.init?.declarations?.[0] ? this.text(n.init.declarations[0].id) : undefined }, reads: c.operands.map((o) => o.label) }, { value: String(c.res) });
        }
        if (!res) return;
        const r = this.loopBody(n.body, loopScope);
        if (r === BRK) return;
        if (r && r.k === "r") return r;
        // CreatePerIterationEnvironment before update so body closures retain this iteration's binding
        nextIterScope();
        if (n.update) {
          this.curLine = this.line(n); scope.frame.line = this.curLine;
          if (n.update.type === "UpdateExpression") { const u = this.doUpdate(n.update, loopScope); this.emitUpdate(n.update, u, this.line(n)); }
          else if (n.update.type === "AssignmentExpression") { const i = this.doAssign(n.update, loopScope); this.emitAssign(n.update, i, this.line(n)); }
          else this.ev(n.update, loopScope);
        }
      }
    } finally { this.pop(loopScope); }
  }
  execForOf(n: Node, scope: Scope): Completion {
    const isIn = n.type === "ForInStatement";
    const decl = n.left.type === "VariableDeclaration" ? n.left : null;
    const pat = decl ? decl.declarations[0].id : n.left;
    let src: any;
    if (decl && decl.kind !== "var") {
      const hs = this.push(scope);
      this.predeclare(this.patternNames(pat), decl.kind, hs);
      try { src = this.ev(n.right, hs); } finally { this.pop(hs); }
    } else {
      src = this.ev(n.right, scope);
    }
    let items: any[];
    if (isIn) { if (src === null || src === undefined) items = []; else items = []; for (const k in Object(src)) items.push(k); }
    else { if (src === null || src === undefined || typeof src[Symbol.iterator] !== "function") throw new TypeError(`${this.text(n.right)} is not iterable`); items = [...src]; }
    const total = items.length;
    const names = this.text(pat);
    const shown = items.slice(0, 14).map(rv); if (total > 14) shown.push("…");
    this.emit(this.line(n), "loop_start", ex(
      `A for...${isIn ? "in" : "of"} loop starts. There ${total === 1 ? "is" : "are"} ${total} ${isIn ? "key" : "value"}${total === 1 ? "" : "s"} to visit: ${shown.join(", ") || "nothing"}. ${names} will take each one in turn.`,
      `JavaScript gets an iterator for ${this.text(n.right)} and asks it for the next ${isIn ? "key" : "value"} before every pass, assigning it to ${names}.`,
      `${isIn ? "EnumerateObjectProperties" : "GetIterator(sync)"}; ForIn/OfBodyEvaluation calls next() until done (${total} iterations).`,
    ), { kind: "loop", loop: { kind: "for", variable: names, iteration: 0, total, items: shown } });
    for (let k = 0; k < total; k++) {
      this.rec.tick();
      const s = this.push(scope);
      try {
        if (decl && decl.kind !== "var") this.predeclare(this.patternNames(pat), decl.kind, s);
        this.bindPattern(pat, items[k], s, decl ? decl.kind : null);
        this.curLine = this.line(n); scope.frame.line = this.curLine;
        this.emit(this.line(n), "loop_iteration", ex(
          `Iteration ${k + 1} of ${total}: ${names} is set to ${rv(items[k])}, then the loop body runs.`,
          `Pass ${k + 1}/${total}. The loop variable ${names} receives ${rv(items[k])}. Progress: ${k + 1} of ${total}.`,
          `Iterator result {value: ${rv(items[k])}, done: false}; a new block scope binds ${names}.`,
        ), { kind: "loop", loop: { kind: "for", variable: names, iteration: k + 1, total, value: rv(items[k]), items: shown }, writes: names }, { variable: names, value: rv(items[k]) });
        const r = this.loopBody(n.body, s);
        if (r === BRK) return;
        if (r && r.k === "r") return r;
      } finally { this.pop(s); }
    }
    this.emit(this.line(n), "loop_end", ex(`All ${total} ${isIn ? "key" : "value"}${total === 1 ? " has" : "s have"} been visited, so the loop is finished. JavaScript continues after the loop.`), { kind: "loop", loop: { kind: "for", variable: names, iteration: total, total, items: shown, done: true } });
  }
  execSwitch(n: Node, scope: Scope): Completion {
    const d = this.ev(n.discriminant, scope);
    const s = this.push(scope);
    try {
      const stmts = n.cases.flatMap((c: Node) => c.consequent);
      this.hoistFns(stmts, s);
      this.hoistLexical(stmts, s);
      let idx = n.cases.findIndex((c: Node) => c.test && this.ev(c.test, s) === d);
      if (idx < 0) idx = n.cases.findIndex((c: Node) => !c.test);
      this.emit(this.line(n), "condition_check", ex(
        idx < 0 ? `switch compares ${rv(d)} with every case using ===. Nothing matches, so no branch runs.` : `switch compares ${rv(d)} with each case using ===. ${n.cases[idx].test ? `case ${this.text(n.cases[idx].test)} matches` : "No case matches, so default runs"}; execution starts there and continues until a break.`,
      ), { kind: "condition", cond: { text: this.text(n.discriminant), left: rv(d), right: idx >= 0 && n.cases[idx].test ? this.text(n.cases[idx].test) : "default", op: "===", result: idx >= 0, branch: idx >= 0 ? "then" : "none", hasElse: false } }, { value: rv(d) });
      if (idx < 0) return;
      for (let i = idx; i < n.cases.length; i++) {
        const c = this.execList(n.cases[i].consequent, s);
        if (c === BRK) return;
        if (c) return c;
      }
    } finally { this.pop(s); }
  }
  execTry(n: Node, scope: Scope): Completion {
    let comp: Completion; let pending: any; let hasPending = false;
    const depth = this.stack.length;
    try { comp = this.block(n.block.body, scope); }
    catch (e) {
      if (e instanceof LimitError) throw e;
      this.stack.length = depth;
      if (n.handler) {
        const val = e instanceof JsThrow ? e.value : e;
        const err = val as any;
        this.emit(this.line(n.handler), "error", ex(
          `An error happened: ${err?.name ?? "Error"}: ${err?.message ?? String(err)}. Because there is a catch block, JavaScript jumps here instead of stopping the program.`,
          `A value was thrown. Control skipped the rest of the try block and entered catch${n.handler.param ? ` with the thrown value available as ${this.text(n.handler.param)}` : ""}.`,
          `Abrupt completion of type throw is caught by the handler; the exception value is bound in a new catch environment.`,
        ), { kind: "error" }, { value: `${err?.name ?? "Error"}: ${err?.message ?? String(err)}` });
        const s = this.push(scope);
        try {
          if (n.handler.param) {
            this.predeclare(this.patternNames(n.handler.param), "let", s);
            this.bindPattern(n.handler.param, val, s, "let");
          }
          this.hoistFns(n.handler.body.body, s);
          this.hoistLexical(n.handler.body.body, s);
          comp = this.execList(n.handler.body.body, s);
        }
        catch (e2) { if (e2 instanceof LimitError) throw e2; pending = e2; hasPending = true; }
        finally { this.pop(s); }
      } else { pending = e; hasPending = true; }
    }
    if (n.finalizer) { const fc = this.block(n.finalizer.body, scope); if (fc) return fc; }
    if (hasPending) throw pending;
    return comp;
  }

  // ---------- expressions ----------
  binary(op: string, a: any, b: any): any {
    switch (op) {
      case "+": return a + b; case "-": return a - b; case "*": return a * b; case "/": return a / b; case "%": return a % b; case "**": return a ** b;
      case "==": return a == b; case "!=": return a != b; case "===": return a === b; case "!==": return a !== b;
      case "<": return a < b; case ">": return a > b; case "<=": return a <= b; case ">=": return a >= b;
      case "&": return a & b; case "|": return a | b; case "^": return a ^ b; case "<<": return a << b; case ">>": return a >> b; case ">>>": return a >>> b;
      case "in": if (typeof b !== "object" && typeof b !== "function") throw new TypeError("Cannot use 'in' operator on a non-object"); return a in b;
      case "instanceof": return a instanceof b;
    }
    throw new SyntaxError(`Unsupported operator ${op}`);
  }
  evalClass(n: Node, scope: Scope): any {
    const parent = n.superClass ? this.ev(n.superClass, scope) : undefined;
    if (n.superClass && typeof parent !== "function" && parent !== null) throw new TypeError("Class extends value is not a constructor");
    const cs = this.push(scope);
    try {
      const ctorNode = n.body.body.find((m: Node) => m.kind === "constructor");
      const meta: FnMeta = { node: ctorNode ? ctorNode.value : null, scope: cs, name: n.id?.name ?? "anonymous", arrow: false, isClass: true, parent, fields: n.body.body.filter((m: Node) => m.type === "PropertyDefinition" && !m.static) };
      const C = this.makeFn(meta);
      (C as any).__isClass = true;
      meta.home = C.prototype;
      if (n.id) cs.vars.set(n.id.name, { v: C, kind: "class" });
      if (parent) { Object.setPrototypeOf(C.prototype, parent.prototype); Object.setPrototypeOf(C, parent); }
      for (const m of n.body.body) {
        if (m.type === "MethodDefinition" && m.kind !== "constructor") {
          const key = m.computed ? this.ev(m.key, cs) : m.key.name ?? m.key.value;
          const target = m.static ? C : C.prototype;
          const fn = this.makeFn({ node: m.value, scope: cs, name: String(key), arrow: false, isClass: false, fields: [], home: target });
          if (m.kind === "get") Object.defineProperty(target, key, { get: fn, configurable: true });
          else if (m.kind === "set") Object.defineProperty(target, key, { set: fn, configurable: true });
          else Object.defineProperty(target, key, { value: fn, writable: true, configurable: true });
        } else if (m.type === "PropertyDefinition" && m.static) {
          const sf = new JFrame("static", false); sf.thisRef = { v: C }; const ss = new Scope(cs, sf); sf.scopes.push(ss);
          C[m.computed ? this.ev(m.key, cs) : m.key.name] = m.value ? this.ev(m.value, ss) : undefined;
        }
      }
      return C;
    } finally { this.pop(cs); }
  }
  ev(n: Node, scope: Scope): any {
    this.rec.tick();
    switch (n.type) {
      case "Literal": return n.regex ? new RegExp(n.regex.pattern, n.regex.flags) : n.value;
      case "Identifier": return n.name === "undefined" ? undefined : this.lookup(n.name, scope);
      case "ThisExpression": return scope.frame.thisRef.v;
      case "TemplateLiteral": return n.quasis.map((q: Node, i: number) => q.value.cooked + (i < n.expressions.length ? String(this.ev(n.expressions[i], scope)) : "")).join("");
      case "BinaryExpression": return this.binary(n.operator, this.ev(n.left, scope), this.ev(n.right, scope));
      case "LogicalExpression": {
        const l = this.ev(n.left, scope);
        if (n.operator === "&&") return l ? this.ev(n.right, scope) : l;
        if (n.operator === "||") return l ? l : this.ev(n.right, scope);
        return l !== null && l !== undefined ? l : this.ev(n.right, scope);
      }
      case "UnaryExpression": {
        if (n.operator === "typeof") { if (n.argument.type === "Identifier" && !this.lookupB(n.argument.name, scope) && !(n.argument.name in this.globals)) return "undefined"; return typeof this.ev(n.argument, scope); }
        if (n.operator === "delete") { const a = n.argument; if (a.type !== "MemberExpression") return true; const o = this.ev(a.object, scope); if (this.protectedObjs.has(o)) throw new TypeError("Cannot modify a built-in object"); return delete o[a.computed ? this.ev(a.property, scope) : a.property.name]; }
        const v = this.ev(n.argument, scope);
        switch (n.operator) { case "!": return !v; case "-": return -v; case "+": return +v; case "~": return ~v; case "void": return undefined; }
        break;
      }
      case "ConditionalExpression": return this.ev(n.test, scope) ? this.ev(n.consequent, scope) : this.ev(n.alternate, scope);
      case "AssignmentExpression": return this.doAssign(n, scope).val;
      case "UpdateExpression": { const u = this.doUpdate(n, scope); return n.prefix ? u.val : u.old; }
      case "SequenceExpression": { let v; for (const e of n.expressions) v = this.ev(e, scope); return v; }
      case "ArrayExpression": { const out: any[] = []; for (const e of n.elements) { if (!e) out.push(undefined); else if (e.type === "SpreadElement") out.push(...this.ev(e.argument, scope)); else out.push(this.ev(e, scope)); } return out; }
      case "ObjectExpression": {
        const o: any = {};
        for (const p of n.properties) {
          if (p.type === "SpreadElement") { Object.assign(o, this.ev(p.argument, scope)); continue; }
          const key = p.computed ? this.ev(p.key, scope) : p.key.type === "Identifier" ? p.key.name : p.key.value;
          if (key === "__proto__") throw new TypeError("__proto__ is blocked in the CodeFlow sandbox");
          const v = this.ev(p.value, scope);
          if (typeof v === "function" && !v.name && !p.computed) Object.defineProperty(v, "name", { value: String(key) });
          if (p.kind === "get") Object.defineProperty(o, key, { get: v, enumerable: true, configurable: true });
          else if (p.kind === "set") Object.defineProperty(o, key, { set: v, enumerable: true, configurable: true });
          else o[key] = v;
        }
        return o;
      }
      case "FunctionExpression": return this.makeFn({ node: n, scope, name: n.id?.name ?? "", arrow: false, isClass: false, fields: [] });
      case "ArrowFunctionExpression": return this.makeFn({ node: n, scope, name: "", arrow: true, isClass: false, fields: [] });
      case "ClassExpression": return this.evalClass(n, scope);
      case "MemberExpression": {
        if (n.object.type === "Super") { const home = scope.frame.fnMeta?.home; return Object.getPrototypeOf(home)[n.computed ? this.ev(n.property, scope) : n.property.name]; }
        const o = this.ev(n.object, scope);
        if (n.optional && (o === null || o === undefined)) throw SHORT;
        return this.getProp(o, n.computed ? this.ev(n.property, scope) : n.property.name);
      }
      case "ChainExpression": try { return this.ev(n.expression, scope); } catch (e) { if (e === SHORT) return undefined; throw e; }
      case "CallExpression": return this.evCall(n, scope);
      case "NewExpression": {
        const C = this.ev(n.callee, scope); const args = this.evArgs(n.arguments, scope);
        if (typeof C !== "function") throw new TypeError(`${this.text(n.callee)} is not a constructor`);
        this.curLine = this.line(n);
        return Reflect.construct(C, args);
      }
      case "SpreadElement": throw new SyntaxError("Unexpected spread");
      case "AwaitExpression": case "YieldExpression": throw new SyntaxError("async/await and generators are not supported by the CodeFlow JavaScript engine yet");
    }
    throw new SyntaxError(`Unsupported expression: ${n.type}`);
  }
  evArgs(args: Node[], scope: Scope): any[] {
    const out: any[] = [];
    for (const a of args) { if (a.type === "SpreadElement") out.push(...this.ev(a.argument, scope)); else out.push(this.ev(a, scope)); }
    return out;
  }
  evCall(n: Node, scope: Scope): any {
    const c = n.callee;
    if (c.type === "Super") {
      const args = this.evArgs(n.arguments, scope); const fr = scope.frame;
      this.curLine = this.line(n); this.superCall(fr, args, scope); return undefined;
    }
    let fn: any, thisVal: any; let recv: any; let method = "";
    if (c.type === "MemberExpression") {
      if (c.object.type === "Super") { thisVal = scope.frame.thisRef.v; fn = this.ev(c, scope); }
      else {
        recv = this.ev(c.object, scope);
        if (c.optional && (recv === null || recv === undefined)) throw SHORT;
        method = c.computed ? this.ev(c.property, scope) : c.property.name;
        thisVal = recv; fn = this.getProp(recv, method);
      }
    } else fn = this.ev(c, scope);
    if (n.optional && (fn === null || fn === undefined)) throw SHORT;
    const args = this.evArgs(n.arguments, scope);
    if (typeof fn !== "function") throw new TypeError(`${this.text(c)} is not a function`);
    this.curLine = this.line(n);
    const track = recv !== undefined && recv !== null && typeof method === "string" && ((Array.isArray(recv) && MUT_ARRAY.has(method)) || ((recv instanceof Map || recv instanceof Set) && MUT_OTHER.has(method)));
    const before = track ? inspect(recv) : "";
    const lenBefore = Array.isArray(recv) ? recv.length : 0;
    const logBefore = this.rec.stdout.length;
    const result = Reflect.apply(fn, thisVal, args);
    if (fn === this.consoleLog || (c.type === "MemberExpression" && c.object.type === "Identifier" && c.object.name === "console" && typeof this.globals.console[method] === "function")) {
      const out = this.rec.stdout.slice(logBefore);
      this.emit(this.line(n), "output", ex(
        `console.log() sends ${args.length ? args.map(rv).join(", ") : "an empty line"} to the console. The console panel now shows: ${short(JSON.stringify(out.replace(/\n$/, "")), 50)}.`,
        `console.log() converts each argument to text and prints them separated by spaces, followed by a newline.`,
        `console.log is a host function; its output is captured by the sandbox instead of the browser console.`,
      ), { kind: "output", output: out, reads: n.arguments.filter((a: Node) => a.type === "Identifier").map((a: Node) => a.name) }, { value: out.replace(/\n$/, "") });
    } else if (track) {
      const rt = this.text(c.object); const argT = args.map(rv).join(", ");
      const msgs: Record<string, string> = {
        push: `push(${argT}) adds ${argT} to the end of ${rt}. The array grows from ${lenBefore} to ${(recv as any[]).length} items.`,
        pop: `pop() removes the last item from ${rt} and returns ${rv(result)}.`,
        shift: `shift() removes the first item from ${rt} and returns ${rv(result)}; every other item moves one index to the left.`,
        unshift: `unshift(${argT}) inserts ${argT} at the start of ${rt}; every other item moves one index to the right.`,
        splice: `splice(${argT}) removes and/or inserts items inside ${rt} at the given index.`,
        sort: `sort() rearranges the items of ${rt} in place.`, reverse: `reverse() flips the order of the items of ${rt} in place.`,
      };
      this.emit(this.line(n), "array_update", ex(
        msgs[method] ?? `${rt}.${method}(${argT}) changes the ${recv instanceof Map ? "Map" : recv instanceof Set ? "Set" : "array"} ${rt}. It was ${short(before, 30)} and is now ${short(inspect(recv), 30)}.`,
        `${rt}.${method}(${argT}) mutates the object in place - every variable that refers to it sees the change. Before: ${short(before, 36)}. After: ${short(inspect(recv), 36)}.`,
        `${method} mutates heap object ${this.oid(recv)}${method === "push" || method === "pop" ? " (amortized O(1))" : method === "shift" || method === "unshift" || method === "splice" ? " (O(n) - elements move)" : ""}.`,
      ), { kind: "collection", focusRef: this.oid(recv), focusIndex: method === "push" ? lenBefore : undefined, reads: [rt] }, { variable: rt, value: short(inspect(recv), 40) });
    }
    return result;
  }
}

export function runJavaScript(code: string, opts: RunOptions = {}): RunResult {
  const t0 = performance.now();
  let ast: Node;
  try { ast = acorn.parse(code, { ecmaVersion: 2022, locations: true, sourceType: "script" }); }
  catch (e: any) {
    const line = e?.loc?.line ?? 1;
    return { ok: false, snapshots: [], stdout: "", durationMs: performance.now() - t0, error: { type: "SyntaxError", message: String(e?.message ?? e).replace(/\s*\(\d+:\d+\)$/, ""), line, hint: "JavaScript could not parse this code. Check for a missing bracket, brace, quote, or comma near this line." } };
  }
  const it = new JsInterp(code, opts);
  let error: RunError | undefined; let truncated: string | undefined;
  try {
    it.hoist(ast.body, it.topScope);
    it.execList(ast.body, it.topScope);
    const last = Math.max(1, code.split("\n").length);
    it.emit(last, "program_end", ex("The program has finished. Every line has run. Use the timeline to go back and inspect any earlier step.", undefined, "Script evaluation completed normally; the global environment is retained until the page is closed."), { kind: "none" });
  } catch (e: any) {
    try {
      if (e instanceof LimitError) { truncated = e.message; if (e.kind !== "steps") error = { type: "LimitExceeded", message: e.message, line: it.curLine, hint: FRIENDLY_HINTS.LimitExceeded }; }
      else {
        const val = e instanceof JsThrow ? e.value : e;
        const st = e instanceof JsThrow ? e.state : undefined;
        const type = (val as any)?.name && typeof (val as any).name === "string" ? (val as any).name : "Error";
        const message = val instanceof Error ? val.message : `Uncaught ${inspect(val)}`;
        const hint = FRIENDLY_HINTS[type] ?? (type === "TypeError" ? "An operation was applied to a value of the wrong type (for example calling something that is not a function, or reading a property of undefined/null)." : "An exception stopped the program. Read the message to see what went wrong.");
        error = { type, message, line: it.curLine, hint };
        it.emit(it.curLine, "error", ex(`The program stopped with an error - ${type}: ${message}. ${hint}`, undefined, `Uncaught ${type}: the exception propagated to the top level.`), { kind: "error" }, { value: `${type}: ${message}`, state: st });
      }
    } catch (e2) { if (e2 instanceof LimitError) truncated = e2.message; }
  }
  return { ok: !error && !truncated, snapshots: it.rec.snaps, stdout: it.rec.stdout, error, truncated, durationMs: performance.now() - t0 };
}
