/* Runtime value model + core semantics (operators, equality, repr, formatting) for the Python subset. */
import type { CapturedState } from "../../snapshots/recorder";

let idCounter = 1;
export const resetIds = () => { idCounter = 1; };
export const nid = () => idCounter++;

export class PyFloat { constructor(public v: number) {} }
export class PyList { id = nid(); constructor(public items: any[]) {} }
export class PyTuple { id = nid(); constructor(public items: any[]) {} }
export class PyDict { id = nid(); map = new Map<string, [any, any]>(); }
export class PySet { id = nid(); map = new Map<string, any>(); }
export class PyRange {
  constructor(public start: number, public stop: number, public step: number) {}
  get length() { return Math.max(0, Math.ceil((this.stop - this.start) / this.step)); }
}
export interface ScopeInfo {
  locals: Set<string>;
  globals: Set<string>;
  nonlocals: Set<string>;
}

export class Frame {
  vars = new Map<string, any>();
  locals = new Set<string>();
  globals = new Set<string>();
  nonlocals = new Set<string>();
  isClass = false;
  line = 0;
  constructor(public name: string, public parent: Frame | null, public isGlobal = false) {}
}
export class PyFunc {
  id = nid();
  constructor(
    public name: string,
    public params: { name: string; star: string }[],
    public body: any,
    public closure: Frame | null,
    public isLambda: boolean,
    public defaults: Map<string, any>,
    public cls: PyClass | null = null,
    public scope?: ScopeInfo,
  ) {}
}
export class PyBuiltin { constructor(public name: string, public fn: (args: any[], kw: Record<string, any>) => any) {} }
export class PyClass {
  id = nid(); attrs = new Map<string, any>();
  constructor(public name: string, public bases: PyClass[]) {}
}
export class PyObj { id = nid(); attrs = new Map<string, any>(); constructor(public cls: PyClass) {} }
export class PyBound { constructor(public self: any, public fn: any) {} }
export class PyModule { constructor(public name: string, public attrs: Map<string, any>) {} }
export class PySuper { constructor(public self: any, public cls: PyClass) {} }

export class PyThrow extends Error {
  state?: CapturedState;
  line = 0;
  constructor(public obj: PyObj) { super("PyThrow"); }
}

export const hooks: { call: (f: any, args: any[], kw?: Record<string, any>) => any } = { call: () => { throw new Error("no runtime"); } };

// ---------- classes / exceptions ----------
export function mro(c: PyClass): PyClass[] {
  const out: PyClass[] = [];
  const visit = (k: PyClass) => { if (!out.includes(k)) { out.push(k); k.bases.forEach(visit); } };
  visit(c);
  return out;
}
export function classAttr(c: PyClass, name: string): any {
  for (const k of mro(c)) if (k.attrs.has(name)) return k.attrs.get(name);
  return undefined;
}
export const isSubclass = (c: PyClass, p: PyClass) => mro(c).includes(p);

export const EXC: Record<string, PyClass> = {};
const excTree: [string, string | null][] = [
  ["BaseException", null], ["Exception", "BaseException"], ["ArithmeticError", "Exception"], ["ZeroDivisionError", "ArithmeticError"],
  ["OverflowError", "ArithmeticError"], ["LookupError", "Exception"], ["IndexError", "LookupError"], ["KeyError", "LookupError"],
  ["ValueError", "Exception"], ["TypeError", "Exception"], ["NameError", "Exception"], ["UnboundLocalError", "NameError"],
  ["AttributeError", "Exception"], ["RuntimeError", "Exception"], ["RecursionError", "RuntimeError"], ["NotImplementedError", "RuntimeError"],
  ["AssertionError", "Exception"], ["StopIteration", "Exception"], ["EOFError", "Exception"], ["ImportError", "Exception"], ["ModuleNotFoundError", "ImportError"],
];
for (const [n, p] of excTree) EXC[n] = new PyClass(n, p ? [EXC[p]] : []);
EXC.BaseException.attrs.set("__init__", new PyBuiltin("__init__", (a) => { (a[0] as PyObj).attrs.set("args", new PyTuple(a.slice(1))); return null; }));

export function exc(name: string, msg: string): PyThrow {
  const o = new PyObj(EXC[name]);
  o.attrs.set("args", new PyTuple([msg]));
  return new PyThrow(o);
}
export function excMessage(o: PyObj): string {
  const a = o.attrs.get("args");
  const items: any[] = a instanceof PyTuple ? a.items : [];
  if (items.length === 0) return "";
  if (items.length === 1) return str(items[0]);
  return repr(a);
}

// ---------- predicates ----------
export const isInt = (x: any): x is number | bigint => typeof x === "number" || typeof x === "bigint";
export const isNumeric = (x: any) => isInt(x) || x instanceof PyFloat || typeof x === "boolean";
export const num = (x: any): number => (typeof x === "boolean" ? (x ? 1 : 0) : x instanceof PyFloat ? x.v : Number(x));
export const norm = (b: bigint): number | bigint => (b >= BigInt(Number.MIN_SAFE_INTEGER) && b <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(b) : b);

export function typeName(x: any): string {
  if (x === null || x === undefined) return "NoneType";
  if (typeof x === "boolean") return "bool";
  if (isInt(x)) return "int";
  if (x instanceof PyFloat) return "float";
  if (typeof x === "string") return "str";
  if (x instanceof PyList) return "list";
  if (x instanceof PyTuple) return "tuple";
  if (x instanceof PyDict) return "dict";
  if (x instanceof PySet) return "set";
  if (x instanceof PyRange) return "range";
  if (x instanceof PyFunc) return "function";
  if (x instanceof PyBuiltin || x instanceof PyBound) return "builtin_function_or_method";
  if (x instanceof PyClass) return "type";
  if (x instanceof PyObj) return x.cls.name;
  if (x instanceof PyModule) return "module";
  return "object";
}

export function truthy(x: any): boolean {
  if (x === null || x === undefined || x === false) return false;
  if (x === true) return true;
  if (typeof x === "number") return x !== 0;
  if (typeof x === "bigint") return x !== BigInt(0);
  if (x instanceof PyFloat) return x.v !== 0;
  if (typeof x === "string") return x.length > 0;
  if (x instanceof PyList || x instanceof PyTuple) return x.items.length > 0;
  if (x instanceof PyDict || x instanceof PySet) return x.map.size > 0;
  if (x instanceof PyRange) return x.length > 0;
  if (x instanceof PyObj) {
    const f = classAttr(x.cls, "__bool__");
    if (f) return truthy(hooks.call(f, [x]));
    const l = classAttr(x.cls, "__len__");
    if (l) return truthy(hooks.call(l, [x]));
  }
  return true;
}

// ---------- hashing & equality ----------
export function hkey(x: any): string {
  if (x === null || x === undefined) return "N";
  if (typeof x === "boolean") return "n" + (x ? 1 : 0);
  if (isInt(x)) return "n" + x;
  if (x instanceof PyFloat) return "n" + x.v;
  if (typeof x === "string") return "s" + x;
  if (x instanceof PyTuple) return "t(" + x.items.map(hkey).join(",") + ")";
  if (x instanceof PyList || x instanceof PyDict || x instanceof PySet) throw exc("TypeError", `unhashable type: '${typeName(x)}'`);
  if (x instanceof PyObj || x instanceof PyFunc || x instanceof PyClass) return "o" + (x as any).id;
  return "?" + String(x);
}

export function eq(a: any, b: any): boolean {
  if (isNumeric(a) && isNumeric(b)) {
    if (typeof a === "bigint" || typeof b === "bigint") {
      if (a instanceof PyFloat || b instanceof PyFloat) return num(a) === num(b);
      return BigInt(typeof a === "boolean" ? +a : a) === BigInt(typeof b === "boolean" ? +b : b);
    }
    return num(a) === num(b);
  }
  if (a === b) return true;
  if ((a === null || a === undefined) || (b === null || b === undefined)) return false;
  if (typeof a === "string" || typeof b === "string") return false;
  if ((a instanceof PyList && b instanceof PyList) || (a instanceof PyTuple && b instanceof PyTuple)) {
    return a.items.length === b.items.length && a.items.every((x: any, i: number) => eq(x, b.items[i]));
  }
  if (a instanceof PyDict && b instanceof PyDict) {
    if (a.map.size !== b.map.size) return false;
    for (const [k, [, v]] of a.map) { const o = b.map.get(k); if (!o || !eq(v, o[1])) return false; }
    return true;
  }
  if (a instanceof PySet && b instanceof PySet) {
    if (a.map.size !== b.map.size) return false;
    for (const k of a.map.keys()) if (!b.map.has(k)) return false;
    return true;
  }
  if (a instanceof PyObj) { const f = classAttr(a.cls, "__eq__"); if (f) return truthy(hooks.call(f, [a, b])); }
  return false;
}

const OPNAMES: Record<string, string> = { "<": "<", ">": ">", "<=": "<=", ">=": ">=" };
export function compare(op: string, a: any, b: any): number {
  if (isNumeric(a) && isNumeric(b)) {
    if (typeof a === "bigint" || typeof b === "bigint") {
      if (!(a instanceof PyFloat) && !(b instanceof PyFloat)) { const x = BigInt(typeof a === "boolean" ? +a : a), y = BigInt(typeof b === "boolean" ? +b : b); return x < y ? -1 : x > y ? 1 : 0; }
    }
    const x = num(a), y = num(b); return x < y ? -1 : x > y ? 1 : 0;
  }
  if (typeof a === "string" && typeof b === "string") return a < b ? -1 : a > b ? 1 : 0;
  if ((a instanceof PyList && b instanceof PyList) || (a instanceof PyTuple && b instanceof PyTuple)) {
    const n = Math.min(a.items.length, b.items.length);
    for (let i = 0; i < n; i++) { if (!eq(a.items[i], b.items[i])) return compare(op, a.items[i], b.items[i]); }
    return a.items.length - b.items.length < 0 ? -1 : a.items.length === b.items.length ? 0 : 1;
  }
  if (a instanceof PyObj) {
    const nm = ({ "<": "__lt__", ">": "__gt__", "<=": "__le__", ">=": "__ge__" } as any)[op];
    const f = classAttr(a.cls, nm);
    if (f) { const r = truthy(hooks.call(f, [a, b])); return op === "<" || op === "<=" ? (r ? -1 : 1) : (r ? 1 : -1); }
  }
  throw exc("TypeError", `'${OPNAMES[op] ?? op}' not supported between instances of '${typeName(a)}' and '${typeName(b)}'`);
}

// ---------- repr / str ----------
export function fmtFloat(v: number): string {
  if (Number.isNaN(v)) return "nan";
  if (!Number.isFinite(v)) return v > 0 ? "inf" : "-inf";
  if (Number.isInteger(v) && Math.abs(v) < 1e16) return v.toFixed(1);
  let s = String(v);
  if (/e/.test(s)) s = s.replace(/e([+-])(\d)$/, "e$10$2");
  return s;
}
export function reprStr(s: string): string {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  let out = s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\t/g, "\\t").replace(/\r/g, "\\r");
  if (q === "'") out = out.replace(/'/g, "\\'");
  return q + out + q;
}
export function repr(x: any, depth = 0): string {
  if (x === null || x === undefined) return "None";
  if (typeof x === "boolean") return x ? "True" : "False";
  if (isInt(x)) return String(x);
  if (x instanceof PyFloat) return fmtFloat(x.v);
  if (typeof x === "string") return reprStr(x);
  if (depth > 5) return "...";
  if (x instanceof PyList) return "[" + x.items.map((i) => repr(i, depth + 1)).join(", ") + "]";
  if (x instanceof PyTuple) return "(" + x.items.map((i) => repr(i, depth + 1)).join(", ") + (x.items.length === 1 ? ",)" : ")");
  if (x instanceof PyDict) return "{" + [...x.map.values()].map(([k, v]) => repr(k, depth + 1) + ": " + repr(v, depth + 1)).join(", ") + "}";
  if (x instanceof PySet) return x.map.size ? "{" + [...x.map.values()].map((i) => repr(i, depth + 1)).join(", ") + "}" : "set()";
  if (x instanceof PyRange) return x.step === 1 ? `range(${x.start}, ${x.stop})` : `range(${x.start}, ${x.stop}, ${x.step})`;
  if (x instanceof PyFunc) return `<function ${x.name}>`;
  if (x instanceof PyBuiltin) return ["int","float","str","bool","list","tuple","dict","set","range"].includes(x.name) ? `<class '${x.name}'>` : `<built-in function ${x.name}>`;
  if (x instanceof PyBound) return `<bound method ${x.fn?.name ?? ""}>`;
  if (x instanceof PyClass) return `<class '${x.name}'>`;
  if (x instanceof PyModule) return `<module '${x.name}'>`;
  if (x instanceof PyObj) {
    const f = classAttr(x.cls, "__repr__");
    if (f) return str(hooks.call(f, [x]));
    if (isSubclass(x.cls, EXC.BaseException)) return `${x.cls.name}(${repr(x.attrs.get("args")?.items?.[0] ?? "")})`;
    return `<${x.cls.name} object at 0x${(0x7f3a0000 + x.id * 32).toString(16)}>`;
  }
  return String(x);
}
export function str(x: any): string {
  if (typeof x === "string") return x;
  if (x instanceof PyObj) {
    const f = classAttr(x.cls, "__str__");
    if (f) return str(hooks.call(f, [x]));
    if (isSubclass(x.cls, EXC.BaseException)) return excMessage(x);
  }
  return repr(x);
}

// ---------- number formatting ----------
export function formatSpec(v: any, spec: string): string {
  if (!spec) return str(v);
  const m = /^(?:(.)?([<>^=]))?([+\- ])?(0)?(\d+)?(,)?(?:\.(\d+))?([a-zA-Z%])?$/.exec(spec);
  if (!m) throw exc("ValueError", `Invalid format specifier '${spec}'`);
  const [, fill, align, sign, zero, width, comma, prec, type] = m;
  let body: string;
  const isNum = isNumeric(v);
  if (type === "f" || type === "F" || type === "e" || type === "%") {
    if (!isNum) throw exc("ValueError", `Unknown format code '${type}' for object of type '${typeName(v)}'`);
    const n = num(v); const p = prec === undefined ? 6 : Number(prec);
    body = type === "%" ? (n * 100).toFixed(p) + "%" : type === "e" ? n.toExponential(p).replace(/e([+-])(\d)$/, "e$10$2") : n.toFixed(p);
  } else if (type === "d") {
    if (!isInt(v) && typeof v !== "boolean") throw exc("ValueError", `Unknown format code 'd' for object of type '${typeName(v)}'`);
    body = String(typeof v === "boolean" ? +v : v);
  } else if (type === "x" || type === "b" || type === "o") {
    body = Number(v).toString(type === "x" ? 16 : type === "b" ? 2 : 8);
  } else {
    if (typeof v === "string") body = prec !== undefined ? v.slice(0, Number(prec)) : v;
    else if (v instanceof PyFloat && prec !== undefined) body = String(Number(v.v.toPrecision(Number(prec))));
    else body = str(v);
  }
  if (comma && isNum) body = body.replace(/^(-?\d+)/, (d) => d.replace(/\B(?=(\d{3})+(?!\d))/g, ","));
  if (sign === "+" && isNum && !body.startsWith("-")) body = "+" + body;
  else if (sign === " " && isNum && !body.startsWith("-")) body = " " + body;
  const w = width ? Number(width) : 0;
  if (body.length < w) {
    const f = zero && !align ? "0" : fill ?? " ";
    const a = zero && !align ? "=" : align ?? (isNum ? ">" : "<");
    const pad = w - body.length;
    if (a === "<") body += f.repeat(pad);
    else if (a === ">") body = f.repeat(pad) + body;
    else if (a === "^") body = f.repeat(Math.floor(pad / 2)) + body + f.repeat(Math.ceil(pad / 2));
    else { const sg = /^[+\- ]/.test(body) ? body[0] : ""; body = sg + f.repeat(pad) + body.slice(sg.length); }
  }
  return body;
}

// ---------- operators ----------
function intOp(op: string, x: number | bigint, y: number | bigint): any {
  if (typeof x === "number" && typeof y === "number") {
    let r: number | undefined;
    switch (op) {
      case "+": r = x + y; break;
      case "-": r = x - y; break;
      case "*": r = x * y; break;
      case "//": if (y === 0) throw exc("ZeroDivisionError", "integer division or modulo by zero"); r = Math.floor(x / y); break;
      case "%": if (y === 0) throw exc("ZeroDivisionError", "integer modulo by zero"); r = x - Math.floor(x / y) * y; break;
      case "**": if (y < 0) { if (x === 0) throw exc("ZeroDivisionError", "0.0 cannot be raised to a negative power"); return new PyFloat(Math.pow(x, y)); } r = Math.pow(x, y); break;
    }
    if (r !== undefined && Number.isSafeInteger(r)) return r === 0 ? 0 : r;
  }
  const a = BigInt(x), b = BigInt(y), Z = BigInt(0);
  switch (op) {
    case "+": return norm(a + b);
    case "-": return norm(a - b);
    case "*": return norm(a * b);
    case "//": { if (b === Z) throw exc("ZeroDivisionError", "integer division or modulo by zero"); let q = a / b; if (a % b !== Z && (a < Z) !== (b < Z)) q -= BigInt(1); return norm(q); }
    case "%": { if (b === Z) throw exc("ZeroDivisionError", "integer modulo by zero"); return norm(((a % b) + b) % b); }
    case "**": if (b > BigInt(5000)) throw exc("OverflowError", "exponent too large for this sandbox"); return norm(a ** b);
    case "<<": return norm(a << b);
    case ">>": return norm(a >> b);
    case "&": return norm(a & b);
    case "|": return norm(a | b);
    case "^": return norm(a ^ b);
  }
  throw exc("TypeError", `unsupported operand type(s) for ${op}`);
}

function floatOp(op: string, x: number, y: number): PyFloat {
  switch (op) {
    case "+": return new PyFloat(x + y);
    case "-": return new PyFloat(x - y);
    case "*": return new PyFloat(x * y);
    case "/": if (y === 0) throw exc("ZeroDivisionError", "division by zero"); return new PyFloat(x / y);
    case "//": if (y === 0) throw exc("ZeroDivisionError", "float floor division by zero"); return new PyFloat(Math.floor(x / y));
    case "%": if (y === 0) throw exc("ZeroDivisionError", "float modulo by zero"); return new PyFloat(x - Math.floor(x / y) * y);
    case "**": return new PyFloat(Math.pow(x, y));
  }
  throw exc("TypeError", `unsupported operand type(s) for ${op}: 'float' and 'float'`);
}

export function iterate(x: any): any[] {
  if (x instanceof PyList || x instanceof PyTuple) return x.items.slice();
  if (typeof x === "string") return Array.from(x);
  if (x instanceof PyDict) return [...x.map.values()].map(([k]) => k);
  if (x instanceof PySet) return [...x.map.values()];
  if (x instanceof PyRange) { const out: number[] = []; for (let i = 0, v = x.start; i < x.length; i++, v += x.step) out.push(v); return out; }
  if (x instanceof PyObj) {
    const it = classAttr(x.cls, "__iter__");
    if (it) {
      const iter = hooks.call(it, [x]); const nx = iter instanceof PyObj ? classAttr(iter.cls, "__next__") : null;
      if (iter instanceof PyList || iter instanceof PyTuple) return iter.items.slice();
      if (nx) { const out: any[] = []; for (let n = 0; n < 100000; n++) { try { out.push(hooks.call(nx, [iter])); } catch (e) { if (e instanceof PyThrow && isSubclass(e.obj.cls, EXC.StopIteration)) break; throw e; } } return out; }
    }
  }
  throw exc("TypeError", `'${typeName(x)}' object is not iterable`);
}

/** Sequence repetition element cap, aligned with the 200,000-item range() sandbox limit. */
export const MAX_SEQ_LEN = 200000;

/**
 * Validates and normalizes a Python sequence repetition multiplier without
 * lossy BigInt-to-Number conversion before bounds checking.
 */
export function seqRepeatCount(len: number, n: number | bigint | boolean): number {
  if (typeof n === "boolean") return n ? 1 : 0;
  if (typeof n === "bigint") {
    if (n <= BigInt(0) || len === 0) return 0;
    const maxK = BigInt(Math.floor(MAX_SEQ_LEN / len));
    if (n > maxK) throw exc("OverflowError", `repeated sequence too large for this sandbox (max ${MAX_SEQ_LEN} items)`);
    return Number(n);
  }
  if (n <= 0 || len === 0) return 0;
  if (!Number.isSafeInteger(n) || n > Math.floor(MAX_SEQ_LEN / len)) {
    throw exc("OverflowError", `repeated sequence too large for this sandbox (max ${MAX_SEQ_LEN} items)`);
  }
  return n;
}

export function binop(op: string, a: any, b: any): any {
  if (isNumeric(a) && isNumeric(b)) {
    const af = a instanceof PyFloat, bf = b instanceof PyFloat;
    if (af || bf || op === "/") {
      if (["<<", ">>", "&", "|", "^"].includes(op)) throw exc("TypeError", `unsupported operand type(s) for ${op}: '${typeName(a)}' and '${typeName(b)}'`);
      return floatOp(op, num(a), num(b));
    }
    const x = typeof a === "boolean" ? +a : a, y = typeof b === "boolean" ? +b : b;
    return intOp(op, x, y);
  }
  if (op === "+") {
    if (typeof a === "string" && typeof b === "string") return a + b;
    if (a instanceof PyList && b instanceof PyList) return new PyList([...a.items, ...b.items]);
    if (a instanceof PyTuple && b instanceof PyTuple) return new PyTuple([...a.items, ...b.items]);
  }
  if (op === "*") {
    const rep = (s: any, n: number | bigint | boolean) => {
      const len = typeof s === "string" ? s.length : s.items.length;
      const k = seqRepeatCount(len, n);
      if (typeof s === "string") return s.repeat(k);
      const out: any[] = [];
      for (let i = 0; i < k; i++) for (const x of s.items) out.push(x);
      return s instanceof PyList ? new PyList(out) : new PyTuple(out);
    };
    const seq = (x: any) => typeof x === "string" || x instanceof PyList || x instanceof PyTuple;
    const isMult = (x: any): x is number | bigint | boolean => isInt(x) || typeof x === "boolean";
    if (seq(a) && isMult(b)) return rep(a, b);
    if (seq(b) && isMult(a)) return rep(b, a);
  }
  if (op === "%" && typeof a === "string") {
    const args = b instanceof PyTuple ? b.items : [b]; let i = 0;
    return a.replace(/%([-+0 #]*)(\d+)?(?:\.(\d+))?([sdfr%])/g, (_m, fl, w, p, t) => {
      if (t === "%") return "%";
      const v = args[i++]; if (i > args.length + 0 && v === undefined) throw exc("TypeError", "not enough arguments for format string");
      return formatSpec(t === "r" ? repr(v) : v, `${fl.includes("-") ? "<" : ">"}${fl.includes("0") ? "0" : ""}${w ?? ""}${p !== undefined ? "." + p : ""}${t === "d" ? "d" : t === "f" ? "f" : "s"}`);
    });
  }
  if (a instanceof PySet && b instanceof PySet) {
    const r = new PySet();
    if (op === "|") { for (const [k, v] of a.map) r.map.set(k, v); for (const [k, v] of b.map) r.map.set(k, v); return r; }
    if (op === "&") { for (const [k, v] of a.map) if (b.map.has(k)) r.map.set(k, v); return r; }
    if (op === "-") { for (const [k, v] of a.map) if (!b.map.has(k)) r.map.set(k, v); return r; }
  }
  if (a instanceof PyObj) {
    const nm = ({ "+": "__add__", "-": "__sub__", "*": "__mul__", "/": "__truediv__", "//": "__floordiv__", "%": "__mod__", "**": "__pow__" } as any)[op];
    const f = nm && classAttr(a.cls, nm);
    if (f) return hooks.call(f, [a, b]);
  }
  throw exc("TypeError", `unsupported operand type(s) for ${op}: '${typeName(a)}' and '${typeName(b)}'`);
}

export function contains(container: any, item: any): boolean {
  if (typeof container === "string") {
    if (typeof item !== "string") throw exc("TypeError", `'in <string>' requires string as left operand, not ${typeName(item)}`);
    return container.includes(item);
  }
  if (container instanceof PyDict) return container.map.has(hkey(item));
  if (container instanceof PySet) return container.map.has(hkey(item));
  if (container instanceof PyList || container instanceof PyTuple) return container.items.some((x) => eq(x, item));
  if (container instanceof PyRange) return iterate(container).some((x) => eq(x, item));
  throw exc("TypeError", `argument of type '${typeName(container)}' is not iterable`);
}
