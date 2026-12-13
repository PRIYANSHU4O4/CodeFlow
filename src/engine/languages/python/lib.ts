/* Python builtins, builtin-type methods and a few stdlib modules for the CodeFlow interpreter. */
import {
  PyBound, PyBuiltin, PyClass, PyDict, PyFloat, PyFunc, PyList, PyModule, PyObj, PyRange, PySet, PyTuple,
  binop, classAttr, compare, contains, eq, exc, formatSpec, hkey, hooks, isInt, isNumeric, isSubclass, iterate, norm, num,
  repr, str, truthy, typeName, EXC,
} from "./values";

type Kw = Record<string, any>;
const bi = (name: string, fn: (a: any[], kw: Kw) => any) => new PyBuiltin(name, fn);
const call = (f: any, args: any[], kw?: Kw) => hooks.call(f, args, kw);
const none = null;

function argc(name: string, a: any[], min: number, max = min) {
  if (a.length < min || a.length > max) throw exc("TypeError", `${name}() takes ${min === max ? min : `${min} to ${max}`} argument${max === 1 ? "" : "s"} (${a.length} given)`);
}
const toIdx = (v: any, what = "indices"): number => {
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v !== "number") throw exc("TypeError", `${what} must be integers, not ${typeName(v)}`);
  return v;
};

export function sortItems(items: any[], key: any, reverse: boolean): any[] {
  const keyed = items.map((v) => ({ v, k: key ? call(key, [v]) : v }));
  keyed.sort((a, b) => compare("<", a.k, b.k));
  if (reverse) { keyed.reverse(); /* keep stability for equal keys */ let i = 0; while (i < keyed.length) { let j = i; while (j + 1 < keyed.length && eq(keyed[j + 1].k, keyed[i].k)) j++; const seg = keyed.slice(i, j + 1).reverse(); keyed.splice(i, seg.length, ...seg); i = j + 1; } }
  return keyed.map((x) => x.v);
}

function bankers(x: number): number {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

export function toInt(x: any, base?: any): any {
  if (typeof x === "boolean") return x ? 1 : 0;
  if (isInt(x)) return x;
  if (x instanceof PyFloat) { if (!Number.isFinite(x.v)) throw exc("OverflowError", "cannot convert float infinity or NaN to integer"); return Math.trunc(x.v); }
  if (typeof x === "string") {
    const s = x.trim().replace(/_/g, "");
    const b = base ? Number(base) : 10;
    const ok = b === 10 ? /^[+-]?\d+$/.test(s) : s !== "" && !Number.isNaN(parseInt(s, b));
    if (!ok) throw exc("ValueError", `invalid literal for int() with base ${b}: ${repr(x)}`);
    const n = b === 10 ? BigInt(s) : BigInt(parseInt(s, b));
    return norm(n);
  }
  throw exc("TypeError", `int() argument must be a string or a number, not '${typeName(x)}'`);
}
export function toFloat(x: any): PyFloat {
  if (isNumeric(x)) return new PyFloat(num(x));
  if (typeof x === "string") {
    const s = x.trim().toLowerCase();
    if (s === "inf" || s === "infinity") return new PyFloat(Infinity);
    if (s === "-inf") return new PyFloat(-Infinity);
    if (s === "nan") return new PyFloat(NaN);
    if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/.test(s)) throw exc("ValueError", `could not convert string to float: ${repr(x)}`);
    return new PyFloat(parseFloat(s));
  }
  throw exc("TypeError", `float() argument must be a string or a number, not '${typeName(x)}'`);
}

export function makeSet(items: any[]): PySet {
  const s = new PySet();
  for (const i of items) s.map.set(hkey(i), i);
  return s;
}
export function dictSet(d: PyDict, k: any, v: any) { d.map.set(hkey(k), [k, v]); }

export const TYPE_NAMES = new Set(["int", "float", "str", "bool", "list", "tuple", "dict", "set", "range"]);

export function makeBuiltins(write: (s: string) => void): Map<string, any> {
  const B = new Map<string, any>();
  const def = (name: string, fn: (a: any[], kw: Kw) => any) => B.set(name, bi(name, fn));

  def("print", (a, kw) => {
    const sep = kw.sep === undefined || kw.sep === null ? " " : str(kw.sep);
    const end = kw.end === undefined || kw.end === null ? "\n" : str(kw.end);
    write(a.map(str).join(sep) + end); return none;
  });
  def("len", (a) => {
    argc("len", a, 1); const x = a[0];
    if (typeof x === "string") return Array.from(x).length;
    if (x instanceof PyList || x instanceof PyTuple) return x.items.length;
    if (x instanceof PyDict || x instanceof PySet) return x.map.size;
    if (x instanceof PyRange) return x.length;
    if (x instanceof PyObj) { const f = classAttr(x.cls, "__len__"); if (f) return call(f, [x]); }
    throw exc("TypeError", `object of type '${typeName(x)}' has no len()`);
  });
  def("range", (a) => {
    argc("range", a, 1, 3);
    a.forEach((v) => { if (!isInt(v) && typeof v !== "boolean") throw exc("TypeError", `'${typeName(v)}' object cannot be interpreted as an integer`); });
    const n = a.map(Number);
    const r = n.length === 1 ? new PyRange(0, n[0], 1) : new PyRange(n[0], n[1], n[2] ?? 1);
    if (r.step === 0) throw exc("ValueError", "range() arg 3 must not be zero");
    return r;
  });
  def("int", (a) => (a.length ? toInt(a[0], a[1]) : 0));
  def("float", (a) => (a.length ? toFloat(a[0]) : new PyFloat(0)));
  def("str", (a) => (a.length ? str(a[0]) : ""));
  def("bool", (a) => (a.length ? truthy(a[0]) : false));
  def("list", (a) => new PyList(a.length ? iterate(a[0]) : []));
  def("tuple", (a) => new PyTuple(a.length ? iterate(a[0]) : []));
  def("set", (a) => makeSet(a.length ? iterate(a[0]) : []));
  def("dict", (a, kw) => {
    const d = new PyDict();
    if (a.length) {
      if (a[0] instanceof PyDict) for (const [k, v] of a[0].map.values()) dictSet(d, k, v);
      else for (const p of iterate(a[0])) { const pr = iterate(p); if (pr.length !== 2) throw exc("ValueError", "dictionary update sequence element has wrong length"); dictSet(d, pr[0], pr[1]); }
    }
    for (const [k, v] of Object.entries(kw)) dictSet(d, k, v);
    return d;
  });
  def("sum", (a) => { let t: any = a[1] ?? 0; for (const x of iterate(a[0])) t = binop("+", t, x); return t; });
  const minmax = (name: string, sign: number) => def(name, (a, kw) => {
    const items = a.length === 1 ? iterate(a[0]) : a;
    if (!items.length) { if ("default" in kw) return kw.default; throw exc("ValueError", `${name}() arg is an empty sequence`); }
    let best = items[0], bk = kw.key ? call(kw.key, [best]) : best;
    for (const x of items.slice(1)) { const k = kw.key ? call(kw.key, [x]) : x; if (compare(sign < 0 ? "<" : ">", k, bk) * sign < 0) { best = x; bk = k; } }
    return best;
  });
  minmax("min", 1); minmax("max", -1);
  def("abs", (a) => { const x = a[0]; if (x instanceof PyFloat) return new PyFloat(Math.abs(x.v)); if (isNumeric(x)) return binop("*", x, compare("<", x, 0) < 0 ? -1 : 1); throw exc("TypeError", `bad operand type for abs(): '${typeName(x)}'`); });
  def("sorted", (a, kw) => new PyList(sortItems(iterate(a[0]), kw.key, truthy(kw.reverse))));
  def("reversed", (a) => new PyList(iterate(a[0]).reverse()));
  def("enumerate", (a, kw) => { const s = Number(a[1] ?? kw.start ?? 0); return new PyList(iterate(a[0]).map((v, i) => new PyTuple([i + s, v]))); });
  def("zip", (a) => { const ls = a.map(iterate); const n = Math.min(...ls.map((l) => l.length)); return new PyList(Array.from({ length: ls.length ? n : 0 }, (_, i) => new PyTuple(ls.map((l) => l[i])))); });
  def("map", (a) => new PyList(iterate(a[1]).map((x) => call(a[0], [x]))));
  def("filter", (a) => new PyList(iterate(a[1]).filter((x) => (a[0] === null ? truthy(x) : truthy(call(a[0], [x]))))));
  def("any", (a) => iterate(a[0]).some(truthy));
  def("all", (a) => iterate(a[0]).every(truthy));
  def("round", (a) => {
    const x = a[0];
    if (!isNumeric(x)) throw exc("TypeError", `type ${typeName(x)} doesn't define __round__ method`);
    if (a.length < 2 || a[1] === null) return isInt(x) ? x : bankers(num(x));
    const f = Math.pow(10, Number(a[1]));
    return x instanceof PyFloat ? new PyFloat(bankers(x.v * f) / f) : x;
  });
  def("pow", (a) => binop("**", a[0], a[1]));
  def("divmod", (a) => new PyTuple([binop("//", a[0], a[1]), binop("%", a[0], a[1])]));
  def("chr", (a) => String.fromCodePoint(Number(a[0])));
  def("ord", (a) => { if (typeof a[0] !== "string" || a[0].length !== 1) throw exc("TypeError", "ord() expected a character"); return a[0].codePointAt(0); });
  def("repr", (a) => repr(a[0]));
  def("id", (a) => (a[0] as any)?.id ?? 0);
  def("callable", (a) => a[0] instanceof PyFunc || a[0] instanceof PyBuiltin || a[0] instanceof PyBound || a[0] instanceof PyClass);
  def("hasattr", (a) => { try { return hooks.call(B.get("getattr"), [a[0], a[1]]) !== undefined; } catch { return false; } });
  def("getattr", (a) => { try { return hooks.call(B.get("__getattr"), [a[0], a[1]]); } catch (e) { if (a.length > 2) return a[2]; throw e; } });
  def("setattr", (a) => { if (a[0] instanceof PyObj) a[0].attrs.set(a[1], a[2]); return none; });
  def("input", () => { throw exc("EOFError", "input() is not available in this sandbox (no stdin). Assign the value in your code instead, e.g. name = 'Ada'"); });
  def("isinstance", (a) => {
    const check = (t: any): boolean => {
      if (t instanceof PyTuple) return t.items.some(check);
      if (t instanceof PyClass) return a[0] instanceof PyObj && isSubclass(a[0].cls, t);
      if (t instanceof PyBuiltin) { const tn = typeName(a[0]); return tn === t.name || (t.name === "int" && tn === "bool"); }
      return false;
    };
    return check(a[1]);
  });
  def("type", (a) => { const x = a[0]; if (x instanceof PyObj) return x.cls; const n = typeName(x); return B.get(n) ?? new PyClass(n, []); });
  for (const n of ["int", "float", "str", "bool", "list", "tuple", "dict", "set", "range"]) { /* type constructors double as type objects */ }
  for (const [n, c] of Object.entries(EXC)) B.set(n, c);
  B.set("True", true); B.set("False", false);
  return B;
}

// ---------- methods on builtin types ----------
const m = (self: any, name: string, fn: (a: any[], kw: Kw) => any) => bi(name, fn);

export function getMethod(o: any, name: string): any {
  if (o instanceof PyList) {
    switch (name) {
      case "append": return m(o, name, (a) => { argc("append", a, 1); o.items.push(a[0]); return none; });
      case "extend": return m(o, name, (a) => { o.items.push(...iterate(a[0])); return none; });
      case "insert": return m(o, name, (a) => { let i = toIdx(a[0]); if (i < 0) i = Math.max(0, o.items.length + i); o.items.splice(Math.min(i, o.items.length), 0, a[1]); return none; });
      case "pop": return m(o, name, (a) => {
        if (!o.items.length) throw exc("IndexError", "pop from empty list");
        let i = a.length ? toIdx(a[0]) : o.items.length - 1; if (i < 0) i += o.items.length;
        if (i < 0 || i >= o.items.length) throw exc("IndexError", "pop index out of range");
        return o.items.splice(i, 1)[0];
      });
      case "remove": return m(o, name, (a) => { const i = o.items.findIndex((x) => eq(x, a[0])); if (i < 0) throw exc("ValueError", "list.remove(x): x not in list"); o.items.splice(i, 1); return none; });
      case "index": return m(o, name, (a) => { const i = o.items.findIndex((x) => eq(x, a[0])); if (i < 0) throw exc("ValueError", `${repr(a[0])} is not in list`); return i; });
      case "count": return m(o, name, (a) => o.items.filter((x) => eq(x, a[0])).length);
      case "sort": return m(o, name, (_a, kw) => { o.items = sortItems(o.items, kw.key, truthy(kw.reverse)); return none; });
      case "reverse": return m(o, name, () => { o.items.reverse(); return none; });
      case "copy": return m(o, name, () => new PyList(o.items.slice()));
      case "clear": return m(o, name, () => { o.items.length = 0; return none; });
    }
  } else if (typeof o === "string") {
    switch (name) {
      case "upper": return m(o, name, () => o.toUpperCase());
      case "lower": return m(o, name, () => o.toLowerCase());
      case "title": return m(o, name, () => o.toLowerCase().replace(/(^|[^a-z])([a-z])/g, (_x, p, c) => p + c.toUpperCase()));
      case "capitalize": return m(o, name, () => o.charAt(0).toUpperCase() + o.slice(1).toLowerCase());
      case "strip": return m(o, name, (a) => (a.length ? trimChars(o, a[0], true, true) : o.trim()));
      case "lstrip": return m(o, name, (a) => (a.length ? trimChars(o, a[0], true, false) : o.trimStart()));
      case "rstrip": return m(o, name, (a) => (a.length ? trimChars(o, a[0], false, true) : o.trimEnd()));
      case "split": return m(o, name, (a, kw) => {
        const sep = a[0] ?? kw.sep ?? null; const max = Number(a[1] ?? kw.maxsplit ?? -1);
        let parts: string[];
        if (sep === null) parts = o.trim().split(/\s+/).filter((x) => x !== "");
        else { if (sep === "") throw exc("ValueError", "empty separator"); parts = o.split(sep); }
        if (max >= 0 && parts.length > max + 1) parts = [...parts.slice(0, max), parts.slice(max).join(sep ?? " ")];
        return new PyList(parts);
      });
      case "splitlines": return m(o, name, () => new PyList(o.split(/\r?\n/)));
      case "join": return m(o, name, (a) => iterate(a[0]).map((x) => { if (typeof x !== "string") throw exc("TypeError", `sequence item: expected str instance, ${typeName(x)} found`); return x; }).join(o));
      case "replace": return m(o, name, (a) => o.split(a[0]).join(a[1]));
      case "startswith": return m(o, name, (a) => (a[0] instanceof PyTuple ? a[0].items.some((p: string) => o.startsWith(p)) : o.startsWith(a[0])));
      case "endswith": return m(o, name, (a) => (a[0] instanceof PyTuple ? a[0].items.some((p: string) => o.endsWith(p)) : o.endsWith(a[0])));
      case "find": return m(o, name, (a) => o.indexOf(a[0]));
      case "index": return m(o, name, (a) => { const i = o.indexOf(a[0]); if (i < 0) throw exc("ValueError", "substring not found"); return i; });
      case "count": return m(o, name, (a) => (a[0] === "" ? o.length + 1 : o.split(a[0]).length - 1));
      case "isdigit": return m(o, name, () => /^\d+$/.test(o));
      case "isalpha": return m(o, name, () => /^[A-Za-z]+$/.test(o));
      case "isalnum": return m(o, name, () => /^[A-Za-z0-9]+$/.test(o));
      case "isupper": return m(o, name, () => o !== o.toLowerCase() && o === o.toUpperCase());
      case "islower": return m(o, name, () => o !== o.toUpperCase() && o === o.toLowerCase());
      case "isspace": return m(o, name, () => /^\s+$/.test(o));
      case "zfill": return m(o, name, (a) => o.padStart(Number(a[0]), "0"));
      case "ljust": return m(o, name, (a) => o.padEnd(Number(a[0]), a[1] ?? " "));
      case "rjust": return m(o, name, (a) => o.padStart(Number(a[0]), a[1] ?? " "));
      case "center": return m(o, name, (a) => { const w = Number(a[0]); const pad = Math.max(0, w - o.length); return " ".repeat(Math.floor(pad / 2)) + o + " ".repeat(Math.ceil(pad / 2)); });
      case "format": return m(o, name, (a, kw) => {
        let auto = 0;
        return o.replace(/\{\{|\}\}|\{([^{}:!]*)(?:!([rs]))?(?::([^{}]*))?\}/g, (s, key, conv, spec) => {
          if (s === "{{") return "{"; if (s === "}}") return "}";
          let v: any;
          if (key === "") v = a[auto++]; else if (/^\d+$/.test(key)) v = a[Number(key)]; else v = kw[key];
          if (v === undefined) throw exc("IndexError", "Replacement index out of range for format()");
          return formatSpec(conv === "r" ? repr(v) : v, spec ?? "");
        });
      });
    }
  } else if (o instanceof PyDict) {
    switch (name) {
      case "get": return m(o, name, (a) => { const e = o.map.get(hkey(a[0])); return e ? e[1] : a[1] ?? none; });
      case "keys": return m(o, name, () => new PyList([...o.map.values()].map((e) => e[0])));
      case "values": return m(o, name, () => new PyList([...o.map.values()].map((e) => e[1])));
      case "items": return m(o, name, () => new PyList([...o.map.values()].map((e) => new PyTuple([e[0], e[1]]))));
      case "pop": return m(o, name, (a) => { const k = hkey(a[0]); const e = o.map.get(k); if (!e) { if (a.length > 1) return a[1]; throw exc("KeyError", repr(a[0])); } o.map.delete(k); return e[1]; });
      case "update": return m(o, name, (a, kw) => { if (a[0] instanceof PyDict) for (const [k, v] of a[0].map.values()) dictSet(o, k, v); for (const [k, v] of Object.entries(kw)) dictSet(o, k, v); return none; });
      case "setdefault": return m(o, name, (a) => { const e = o.map.get(hkey(a[0])); if (e) return e[1]; dictSet(o, a[0], a[1] ?? none); return a[1] ?? none; });
      case "copy": return m(o, name, () => { const d = new PyDict(); for (const [k, v] of o.map.values()) dictSet(d, k, v); return d; });
      case "clear": return m(o, name, () => { o.map.clear(); return none; });
    }
  } else if (o instanceof PySet) {
    const other = (a: any[]) => makeSet(iterate(a[0]));
    switch (name) {
      case "add": return m(o, name, (a) => { o.map.set(hkey(a[0]), a[0]); return none; });
      case "remove": return m(o, name, (a) => { if (!o.map.delete(hkey(a[0]))) throw exc("KeyError", repr(a[0])); return none; });
      case "discard": return m(o, name, (a) => { o.map.delete(hkey(a[0])); return none; });
      case "pop": return m(o, name, () => { const k = o.map.keys().next(); if (k.done) throw exc("KeyError", "'pop from an empty set'"); const v = o.map.get(k.value); o.map.delete(k.value); return v; });
      case "clear": return m(o, name, () => { o.map.clear(); return none; });
      case "copy": return m(o, name, () => makeSet([...o.map.values()]));
      case "update": return m(o, name, (a) => { for (const x of iterate(a[0])) o.map.set(hkey(x), x); return none; });
      case "union": return m(o, name, (a) => binop("|", o, other(a)));
      case "intersection": return m(o, name, (a) => binop("&", o, other(a)));
      case "difference": return m(o, name, (a) => binop("-", o, other(a)));
      case "issubset": return m(o, name, (a) => { const t = other(a); return [...o.map.keys()].every((k) => t.map.has(k)); });
    }
  } else if (o instanceof PyTuple) {
    if (name === "index") return m(o, name, (a) => { const i = o.items.findIndex((x) => eq(x, a[0])); if (i < 0) throw exc("ValueError", "tuple.index(x): x not in tuple"); return i; });
    if (name === "count") return m(o, name, (a) => o.items.filter((x) => eq(x, a[0])).length);
  }
  return undefined;
}

function trimChars(s: string, chars: string, left: boolean, right: boolean) {
  let a = 0, b = s.length;
  if (left) while (a < b && chars.includes(s[a])) a++;
  if (right) while (b > a && chars.includes(s[b - 1])) b--;
  return s.slice(a, b);
}

export const MUTATORS = new Set(["append", "extend", "insert", "pop", "remove", "sort", "reverse", "clear", "add", "discard", "update", "setdefault"]);

// ---------- modules ----------
export function getModule(name: string): PyModule | undefined {
  const mk = (entries: Record<string, any>) => new PyModule(name, new Map(Object.entries(entries)));
  const f1 = (n: string, fn: (x: number) => number) => bi(n, (a) => new PyFloat(fn(num(a[0]))));
  if (name === "math") {
    return mk({
      pi: new PyFloat(Math.PI), e: new PyFloat(Math.E), inf: new PyFloat(Infinity),
      sqrt: bi("sqrt", (a) => { if (num(a[0]) < 0) throw exc("ValueError", "math domain error"); return new PyFloat(Math.sqrt(num(a[0]))); }),
      floor: bi("floor", (a) => Math.floor(num(a[0]))), ceil: bi("ceil", (a) => Math.ceil(num(a[0]))),
      sin: f1("sin", Math.sin), cos: f1("cos", Math.cos), tan: f1("tan", Math.tan), fabs: f1("fabs", Math.abs),
      log: bi("log", (a) => { if (num(a[0]) <= 0) throw exc("ValueError", "math domain error"); return new PyFloat(a[1] ? Math.log(num(a[0])) / Math.log(num(a[1])) : Math.log(num(a[0]))); }),
      pow: bi("pow", (a) => new PyFloat(Math.pow(num(a[0]), num(a[1])))),
      gcd: bi("gcd", (a) => { let x = Math.abs(Number(a[0])), y = Math.abs(Number(a[1])); while (y) [x, y] = [y, x % y]; return x; }),
      factorial: bi("factorial", (a) => { let r: any = 1; for (let i = 2; i <= Number(a[0]); i++) r = binop("*", r, i); return r; }),
    });
  }
  if (name === "random") {
    // Deterministic-per-run PRNG so every replay of a recorded trace is identical.
    let seed = 42;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    return mk({
      random: bi("random", () => new PyFloat(rnd())),
      randint: bi("randint", (a) => Number(a[0]) + Math.floor(rnd() * (Number(a[1]) - Number(a[0]) + 1))),
      choice: bi("choice", (a) => { const l = iterate(a[0]); if (!l.length) throw exc("IndexError", "Cannot choose from an empty sequence"); return l[Math.floor(rnd() * l.length)]; }),
      seed: bi("seed", (a) => { seed = Number(a[0]) >>> 0; return none; }),
    });
  }
  return undefined;
}

export { contains };
