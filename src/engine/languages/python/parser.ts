/* Python subset lexer + parser (produces a plain AST consumed by the tracing interpreter). */

export class PySyntaxError extends Error {
  constructor(message: string, public line: number, public kind: string = "SyntaxError") {
    super(message);
  }
}

export type N = { type: string; line: number; text?: string; [k: string]: any };

interface Tok {
  t: "num" | "str" | "fstr" | "name" | "op" | "nl" | "indent" | "dedent" | "eof";
  v: any;
  line: number;
  s: number;
  e: number;
  isFloat?: boolean;
  raw?: boolean;
}

const OPS3 = ["**=", "//=", ">>=", "<<=", "..."];
const OPS2 = ["==", "!=", "<=", ">=", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "**", "//", "<<", ">>", "->", ":="];
const AUG = new Set(["+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "**=", "//=", ">>=", "<<="]);

export function unescape(s: string): string {
  return s.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|[\s\S])/g, (_m, c: string) => {
    if ((c[0] === "x" || c[0] === "u") && c.length > 1) return String.fromCharCode(parseInt(c.slice(1), 16));
    switch (c) {
      case "n": return "\n";
      case "t": return "\t";
      case "r": return "\r";
      case "0": return "\0";
      case "\\": return "\\";
      case "'": return "'";
      case '"': return '"';
      case "\n": return "";
      default: return "\\" + c;
    }
  });
}

export function tokenize(src: string): Tok[] {
  const s = src.replace(/\r\n?/g, "\n");
  const toks: Tok[] = [];
  const indents = [0];
  let i = 0, line = 1, depth = 0, atStart = true;
  const push = (t: Tok["t"], v: any, st: number, e: number, extra: Partial<Tok> = {}) => toks.push({ t, v, line, s: st, e, ...extra });
  while (i < s.length) {
    if (atStart && depth === 0) {
      let col = 0, j = i;
      while (s[j] === " " || s[j] === "\t") { col += s[j] === "\t" ? 8 : 1; j++; }
      if (j >= s.length || s[j] === "\n" || s[j] === "#") {
        while (j < s.length && s[j] !== "\n") j++;
        i = j + 1; line++; continue;
      }
      i = j;
      if (col > indents[indents.length - 1]) { indents.push(col); push("indent", null, i, i); }
      else {
        while (col < indents[indents.length - 1]) { indents.pop(); push("dedent", null, i, i); }
        if (col !== indents[indents.length - 1]) throw new PySyntaxError("unindent does not match any outer indentation level", line, "IndentationError");
      }
      atStart = false;
    }
    const c = s[i];
    if (c === "\n") {
      if (depth > 0) { i++; line++; continue; }
      push("nl", null, i, i + 1); i++; line++; atStart = true; continue;
    }
    if (c === " " || c === "\t") { i++; continue; }
    if (c === "#") { while (i < s.length && s[i] !== "\n") i++; continue; }
    if (c === "\\" && s[i + 1] === "\n") { i += 2; line++; continue; }
    if (/[A-Za-z_"']/.test(c)) {
      const m = /^([rRbBfFuU]{0,2})('''|"""|'|")/.exec(s.slice(i, i + 5));
      if (m) {
        const q = m[2];
        let j = i + m[0].length, body = "";
        const startLine = line;
        for (;;) {
          if (j >= s.length) throw new PySyntaxError("unterminated string literal", startLine);
          if (s.startsWith(q, j)) { j += q.length; break; }
          if (s[j] === "\\") { body += s[j] + (s[j + 1] ?? ""); if (s[j + 1] === "\n") line++; j += 2; continue; }
          if (s[j] === "\n") { if (q.length === 1) throw new PySyntaxError("unterminated string literal", startLine); line++; }
          body += s[j++];
        }
        const raw = /r/i.test(m[1]);
        const isF = /f/i.test(m[1]);
        toks.push({ t: isF ? "fstr" : "str", v: isF || raw ? body : unescape(body), line: startLine, s: i, e: j, raw });
        i = j; continue;
      }
      const nm = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i, i + 80));
      if (nm) { push("name", nm[0], i, i + nm[0].length); i += nm[0].length; continue; }
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(s[i + 1] ?? ""))) {
      const m = /^(0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?)/.exec(s.slice(i, i + 60))!;
      const txt = m[0].replace(/_/g, "");
      const isFloat = !/^0[xXbBoO]/.test(txt) && /[.eE]/.test(txt);
      push("num", txt, i, i + m[0].length, { isFloat });
      i += m[0].length; continue;
    }
    const three = s.slice(i, i + 3), two = s.slice(i, i + 2);
    if (OPS3.includes(three)) { push("op", three, i, i + 3); i += 3; continue; }
    if (OPS2.includes(two)) { push("op", two, i, i + 2); i += 2; continue; }
    if ("+-*/%@&|^~<>=()[]{},:.;".includes(c)) {
      if ("([{".includes(c)) depth++;
      if (")]}".includes(c)) depth = Math.max(0, depth - 1);
      push("op", c, i, i + 1); i++; continue;
    }
    throw new PySyntaxError(`invalid character '${c}'`, line);
  }
  if (toks.length && toks[toks.length - 1].t !== "nl") push("nl", null, i, i);
  while (indents.length > 1) { indents.pop(); push("dedent", null, i, i); }
  push("eof", null, i, i);
  return toks;
}

class Parser {
  p = 0;
  constructor(public toks: Tok[], public src: string) {}
  get tok() { return this.toks[this.p]; }
  err(msg: string, tok: Tok = this.tok): never { throw new PySyntaxError(msg, tok.line); }
  isOp(v: string) { const t = this.tok; return t.t === "op" && t.v === v; }
  isKw(v: string) { const t = this.tok; return t.t === "name" && t.v === v; }
  acceptOp(v: string) { if (this.isOp(v)) { this.p++; return true; } return false; }
  acceptKw(v: string) { if (this.isKw(v)) { this.p++; return true; } return false; }
  expectOp(v: string) { if (!this.acceptOp(v)) this.err(`invalid syntax (expected '${v}')`); }
  expectKw(v: string) { if (!this.acceptKw(v)) this.err(`invalid syntax (expected '${v}')`); }
  expectName(): string {
    const t = this.tok;
    if (t.t !== "name" || KEYWORDS.has(t.v)) this.err("invalid syntax (expected a name)");
    this.p++; return t.v;
  }
  m<T extends N>(f: () => T): T {
    const a = this.p;
    const n = f();
    if (!n.text && this.p > a) n.text = this.src.slice(this.toks[a].s, this.toks[this.p - 1].e);
    return n;
  }

  module(): N {
    const body: N[] = [];
    while (this.tok.t !== "eof") {
      if (this.tok.t === "nl") { this.p++; continue; }
      body.push(...this.statement());
    }
    return { type: "Module", body, line: 1 };
  }

  statement(): N[] {
    const t = this.tok;
    if (t.t === "indent") throw new PySyntaxError("unexpected indent", t.line, "IndentationError");
    if (t.t === "name") {
      switch (t.v) {
        case "if": return [this.ifStmt()];
        case "while": return [this.whileStmt()];
        case "for": return [this.forStmt()];
        case "def": return [this.defStmt()];
        case "class": return [this.classStmt()];
        case "try": return [this.tryStmt()];
        case "with": this.err("'with' statements (and file access) are not supported in this sandbox");
        // fallthrough
        case "async": case "await": case "yield": this.err(`'${t.v}' is not supported yet by the CodeFlow Python engine`);
      }
    }
    return this.simpleLine();
  }

  simpleLine(): N[] {
    const out = [this.simple()];
    while (this.acceptOp(";")) { if (this.tok.t === "nl") break; out.push(this.simple()); }
    if (this.tok.t !== "nl" && this.tok.t !== "eof") this.err("invalid syntax");
    if (this.tok.t === "nl") this.p++;
    return out;
  }

  block(): N[] {
    this.expectOp(":");
    if (this.tok.t === "nl") {
      this.p++;
      if ((this.tok as Tok).t !== "indent") throw new PySyntaxError("expected an indented block", this.tok.line, "IndentationError");
      this.p++;
      const body: N[] = [];
      while ((this.tok as Tok).t !== "dedent" && (this.tok as Tok).t !== "eof") {
        if ((this.tok as Tok).t === "nl") { this.p++; continue; }
        body.push(...this.statement());
      }
      if ((this.tok as Tok).t === "dedent") this.p++;
      return body;
    }
    return this.simpleLine();
  }

  ifStmt(): N {
    const line = this.tok.line; this.p++;
    const test = this.test(); const body = this.block();
    let orelse: N[] = []; let elseLine = 0;
    if (this.isKw("elif")) orelse = [this.ifStmt()];
    else if (this.isKw("else")) { elseLine = this.tok.line; this.p++; orelse = this.block(); }
    return { type: "If", test, body, orelse, line, elseLine, hasElse: orelse.length > 0 };
  }
  whileStmt(): N {
    const line = this.tok.line; this.p++;
    const test = this.test(); const body = this.block();
    let orelse: N[] = [];
    if (this.acceptKw("else")) orelse = this.block();
    return { type: "While", test, body, orelse, line };
  }
  targetList(): N {
    const line = this.tok.line;
    const first = this.bitor();
    if (!this.isOp(",")) return first;
    const elts = [first];
    while (this.acceptOp(",")) { if (this.isKw("in") || this.isOp("=")) break; elts.push(this.bitor()); }
    return { type: "Tuple", elts, line };
  }
  forStmt(): N {
    const line = this.tok.line; this.p++;
    const target = this.targetList(); this.expectKw("in");
    const iter = this.testList(); const body = this.block();
    let orelse: N[] = [];
    if (this.acceptKw("else")) orelse = this.block();
    return { type: "For", target, iter, body, orelse, line };
  }
  params(end: string, annotations: boolean) {
    const out: { name: string; def: N | null; star: "" | "*" | "**" }[] = [];
    while (!this.isOp(end)) {
      let star: "" | "*" | "**" = "";
      if (this.acceptOp("**")) star = "**"; else if (this.acceptOp("*")) star = "*";
      if (star === "*" && (this.isOp(",") || this.isOp(end))) { if (!this.acceptOp(",")) break; continue; }
      const name = this.expectName();
      if (annotations && this.acceptOp(":")) this.test();
      let def: N | null = null;
      if (this.acceptOp("=")) def = this.test();
      out.push({ name, def, star });
      if (!this.acceptOp(",")) break;
    }
    return out;
  }
  defStmt(): N {
    const line = this.tok.line; this.p++;
    const name = this.expectName(); this.expectOp("(");
    const params = this.params(")", true); this.expectOp(")");
    if (this.acceptOp("->")) this.test();
    const body = this.block();
    return { type: "FunctionDef", name, params, body, line };
  }
  classStmt(): N {
    const line = this.tok.line; this.p++;
    const name = this.expectName(); const bases: N[] = [];
    if (this.acceptOp("(")) { while (!this.isOp(")")) { bases.push(this.test()); if (!this.acceptOp(",")) break; } this.expectOp(")"); }
    return { type: "ClassDef", name, bases, body: this.block(), line };
  }
  tryStmt(): N {
    const line = this.tok.line; this.p++;
    const body = this.block();
    const handlers: { etype: N | null; name: string | null; body: N[]; line: number }[] = [];
    while (this.isKw("except")) {
      const hl = this.tok.line; this.p++;
      let etype: N | null = null, name: string | null = null;
      if (!this.isOp(":")) { etype = this.test(); if (this.acceptKw("as")) name = this.expectName(); }
      handlers.push({ etype, name, body: this.block(), line: hl });
    }
    let orelse: N[] = [], finalbody: N[] = [];
    if (this.acceptKw("else")) orelse = this.block();
    if (this.acceptKw("finally")) finalbody = this.block();
    if (!handlers.length && !finalbody.length) this.err("expected 'except' or 'finally' block");
    return { type: "Try", body, handlers, orelse, finalbody, line };
  }

  atEnd() { const t = this.tok; return t.t === "nl" || t.t === "eof" || (t.t === "op" && t.v === ";"); }

  simple(): N {
    const t = this.tok; const line = t.line;
    if (t.t === "name") {
      switch (t.v) {
        case "pass": this.p++; return { type: "Pass", line };
        case "break": this.p++; return { type: "Break", line };
        case "continue": this.p++; return { type: "Continue", line };
        case "return": { this.p++; const value = this.atEnd() ? null : this.testList(); return { type: "Return", value, line }; }
        case "global": case "nonlocal": {
          this.p++; const names = [this.expectName()];
          while (this.acceptOp(",")) names.push(this.expectName());
          return { type: t.v === "global" ? "Global" : "Nonlocal", names, line };
        }
        case "import": {
          this.p++; const names: { name: string; alias: string | null }[] = [];
          do { let n = this.expectName(); while (this.acceptOp(".")) n += "." + this.expectName(); names.push({ name: n, alias: this.acceptKw("as") ? this.expectName() : null }); } while (this.acceptOp(","));
          return { type: "Import", names, line };
        }
        case "from": {
          this.p++; let mod = this.expectName(); while (this.acceptOp(".")) mod += "." + this.expectName();
          this.expectKw("import"); const names: { name: string; alias: string | null }[] = [];
          if (this.acceptOp("*")) names.push({ name: "*", alias: null });
          else do { names.push({ name: this.expectName(), alias: this.acceptKw("as") ? this.expectName() : null }); } while (this.acceptOp(","));
          return { type: "ImportFrom", module: mod, names, line };
        }
        case "raise": { this.p++; const exc = this.atEnd() ? null : this.test(); if (this.acceptKw("from")) this.test(); return { type: "Raise", exc, line }; }
        case "assert": { this.p++; const test = this.test(); const msg = this.acceptOp(",") ? this.test() : null; return { type: "Assert", test, msg, line }; }
        case "del": { this.p++; const targets = [this.postfix()]; while (this.acceptOp(",")) targets.push(this.postfix()); return { type: "Delete", targets, line }; }
      }
    }
    const first = this.testList();
    if (this.isOp(":")) { // annotated assignment
      this.p++; this.test();
      if (this.acceptOp("=")) { const value = this.testList(); return { type: "Assign", targets: [first], value, line }; }
      return { type: "Pass", line };
    }
    const t2 = this.tok;
    if (t2.t === "op" && AUG.has(t2.v)) {
      this.p++; const value = this.testList();
      return { type: "AugAssign", target: first, op: t2.v.slice(0, -1), value, line };
    }
    if (this.isOp("=")) {
      const targets = [first]; let value: N = first;
      while (this.acceptOp("=")) { value = this.testList(); if (this.isOp("=")) targets.push(value); }
      return { type: "Assign", targets, value, line };
    }
    return { type: "ExprStmt", value: first, line };
  }

  // ---------- expressions ----------
  endOfList() {
    const t = this.tok;
    if (t.t === "nl" || t.t === "eof") return true;
    if (t.t === "op" && [")", "]", "}", "=", ";", ":"].includes(t.v)) return true;
    return t.t === "name" && (t.v === "in" || t.v === "for");
  }
  testList(): N {
    return this.m(() => {
      const line = this.tok.line; const first = this.test();
      if (!this.isOp(",")) return first;
      const elts = [first];
      while (this.acceptOp(",")) { if (this.endOfList()) break; elts.push(this.test()); }
      return { type: "Tuple", elts, line };
    });
  }
  test(): N {
    return this.m(() => {
      if (this.isKw("lambda")) {
        const line = this.tok.line; this.p++;
        const params = this.params(":", false); this.expectOp(":");
        return { type: "Lambda", params, body: this.test(), line };
      }
      const line = this.tok.line;
      const body = this.orTest();
      if (this.isKw("if")) {
        this.p++; const cond = this.orTest(); this.expectKw("else");
        return { type: "IfExp", test: cond, body, orelse: this.test(), line };
      }
      return body;
    });
  }
  orTest(): N {
    return this.m(() => {
      const line = this.tok.line; const first = this.andTest();
      if (!this.isKw("or")) return first;
      const values = [first]; while (this.acceptKw("or")) values.push(this.andTest());
      return { type: "BoolOp", op: "or", values, line };
    });
  }
  andTest(): N {
    return this.m(() => {
      const line = this.tok.line; const first = this.notTest();
      if (!this.isKw("and")) return first;
      const values = [first]; while (this.acceptKw("and")) values.push(this.notTest());
      return { type: "BoolOp", op: "and", values, line };
    });
  }
  notTest(): N {
    return this.m(() => {
      const line = this.tok.line;
      if (this.acceptKw("not")) return { type: "UnaryOp", op: "not", operand: this.notTest(), line };
      return this.comparison();
    });
  }
  comparison(): N {
    return this.m(() => {
      const line = this.tok.line; const left = this.bitor();
      const ops: string[] = [], comps: N[] = [];
      for (;;) {
        const t = this.tok; let op: string | null = null;
        if (t.t === "op" && ["<", ">", "==", ">=", "<=", "!="].includes(t.v)) { op = t.v; this.p++; }
        else if (this.isKw("in")) { op = "in"; this.p++; }
        else if (this.isKw("not") && this.toks[this.p + 1].t === "name" && this.toks[this.p + 1].v === "in") { op = "not in"; this.p += 2; }
        else if (this.isKw("is")) { this.p++; op = this.acceptKw("not") ? "is not" : "is"; }
        else break;
        ops.push(op as string); comps.push(this.bitor());
      }
      return ops.length ? { type: "Compare", left, ops, comps, line } : left;
    });
  }
  bin(ops: string[], next: () => N): N {
    return this.m(() => {
      let left = next();
      while (this.tok.t === "op" && ops.includes(this.tok.v)) {
        const line = this.tok.line; const op = this.tok.v; this.p++;
        left = { type: "BinOp", op, left, right: next(), line };
      }
      return left;
    });
  }
  bitor(): N { return this.bin(["|"], () => this.bitxor()); }
  bitxor(): N { return this.bin(["^"], () => this.bitand()); }
  bitand(): N { return this.bin(["&"], () => this.shift()); }
  shift(): N { return this.bin(["<<", ">>"], () => this.arith()); }
  arith(): N { return this.bin(["+", "-"], () => this.term()); }
  term(): N { return this.bin(["*", "/", "//", "%", "@"], () => this.factor()); }
  factor(): N {
    return this.m(() => {
      const t = this.tok;
      if (t.t === "op" && (t.v === "-" || t.v === "+" || t.v === "~")) { this.p++; return { type: "UnaryOp", op: t.v, operand: this.factor(), line: t.line }; }
      return this.power();
    });
  }
  power(): N {
    return this.m(() => {
      const base = this.postfix();
      if (this.isOp("**")) { const line = this.tok.line; this.p++; return { type: "BinOp", op: "**", left: base, right: this.factor(), line }; }
      return base;
    });
  }
  postfix(): N {
    return this.m(() => {
      let n = this.atom();
      for (;;) {
        const line = this.tok.line;
        if (this.acceptOp("(")) n = this.callArgs(n, line);
        else if (this.acceptOp("[")) { n = { type: "Subscript", value: n, index: this.subscriptBody(), line }; this.expectOp("]"); }
        else if (this.acceptOp(".")) n = { type: "Attribute", value: n, attr: this.expectName(), line };
        else break;
      }
      return n;
    });
  }
  callArgs(func: N, line: number): N {
    const args: N[] = []; const kwargs: { name: string | null; value: N }[] = [];
    while (!this.isOp(")")) {
      if (this.acceptOp("**")) kwargs.push({ name: null, value: this.test() });
      else if (this.acceptOp("*")) args.push({ type: "Starred", value: this.test(), line });
      else if (this.tok.t === "name" && !KEYWORDS.has(this.tok.v) && this.toks[this.p + 1].t === "op" && this.toks[this.p + 1].v === "=") {
        const name = this.tok.v; this.p += 2; kwargs.push({ name, value: this.test() });
      } else {
        const e = this.test();
        if (this.isKw("for")) args.push({ type: "Comp", kind: "gen", elt: e, gens: this.compFor(), line });
        else args.push(e);
      }
      if (!this.acceptOp(",")) break;
    }
    this.expectOp(")");
    return { type: "Call", func, args, kwargs, line };
  }
  sliceItem(): N {
    const line = this.tok.line; let lower: N | null = null;
    if (!this.isOp(":")) { lower = this.test(); if (!this.isOp(":")) return lower; }
    this.p++;
    const upper = this.isOp(":") || this.isOp("]") ? null : this.test();
    let step: N | null = null;
    if (this.acceptOp(":")) step = this.isOp("]") ? null : this.test();
    return { type: "Slice", lower, upper, step, line };
  }
  subscriptBody(): N {
    const line = this.tok.line; const first = this.sliceItem();
    if (!this.isOp(",")) return first;
    const elts = [first]; while (this.acceptOp(",")) { if (this.isOp("]")) break; elts.push(this.sliceItem()); }
    return { type: "Tuple", elts, line };
  }
  compFor() {
    const gens: { target: N; iter: N; ifs: N[] }[] = [];
    while (this.acceptKw("for")) {
      const target = this.targetList(); this.expectKw("in");
      const iter = this.orTest(); const ifs: N[] = [];
      while (this.acceptKw("if")) ifs.push(this.orTest());
      gens.push({ target, iter, ifs });
    }
    return gens;
  }
  atom(): N {
    const t = this.tok; const line = t.line;
    switch (t.t) {
      case "num": {
        this.p++;
        if (t.isFloat) return { type: "Num", value: parseFloat(t.v), isFloat: true, line };
        const big = /^0[xXbBoO]/.test(t.v) ? BigInt(t.v) : BigInt(t.v);
        const value = big >= BigInt(Number.MIN_SAFE_INTEGER) && big <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(big) : big;
        return { type: "Num", value, isFloat: false, line };
      }
      case "str": case "fstr": {
        const parts: (string | { expr: N; conv: string; spec: string })[] = []; let isF = false;
        while (this.tok.t === "str" || this.tok.t === "fstr") {
          const k = this.tok; this.p++;
          if (k.t === "str") parts.push(k.v);
          else { isF = true; parts.push(...this.fstring(k.v, k.raw === true, k.line)); }
        }
        if (!isF) return { type: "Str", value: parts.join(""), line };
        return { type: "FStr", parts, line };
      }
      case "name": {
        if (t.v === "True" || t.v === "False") { this.p++; return { type: "Const", value: t.v === "True", line }; }
        if (t.v === "None") { this.p++; return { type: "Const", value: null, line }; }
        if (KEYWORDS.has(t.v)) this.err("invalid syntax");
        this.p++; return { type: "Name", id: t.v, line, text: t.v };
      }
      case "op": {
        if (t.v === "(") {
          this.p++;
          if (this.acceptOp(")")) return { type: "Tuple", elts: [], line };
          const first = this.test();
          if (this.isKw("for")) { const gens = this.compFor(); this.expectOp(")"); return { type: "Comp", kind: "gen", elt: first, gens, line }; }
          if (this.isOp(",")) {
            const elts = [first];
            while (this.acceptOp(",")) { if (this.isOp(")")) break; elts.push(this.test()); }
            this.expectOp(")"); return { type: "Tuple", elts, line };
          }
          this.expectOp(")"); return first;
        }
        if (t.v === "[") {
          this.p++;
          if (this.acceptOp("]")) return { type: "List", elts: [], line };
          const first = this.test();
          if (this.isKw("for")) { const gens = this.compFor(); this.expectOp("]"); return { type: "Comp", kind: "list", elt: first, gens, line }; }
          const elts = [first];
          while (this.acceptOp(",")) { if (this.isOp("]")) break; elts.push(this.test()); }
          this.expectOp("]"); return { type: "List", elts, line };
        }
        if (t.v === "{") {
          this.p++;
          if (this.acceptOp("}")) return { type: "Dict", keys: [], values: [], line };
          const first = this.test();
          if (this.acceptOp(":")) {
            const v = this.test();
            if (this.isKw("for")) { const gens = this.compFor(); this.expectOp("}"); return { type: "Comp", kind: "dict", elt: first, val: v, gens, line }; }
            const keys = [first], values = [v];
            while (this.acceptOp(",")) { if (this.isOp("}")) break; keys.push(this.test()); this.expectOp(":"); values.push(this.test()); }
            this.expectOp("}"); return { type: "Dict", keys, values, line };
          }
          if (this.isKw("for")) { const gens = this.compFor(); this.expectOp("}"); return { type: "Comp", kind: "set", elt: first, gens, line }; }
          const elts = [first];
          while (this.acceptOp(",")) { if (this.isOp("}")) break; elts.push(this.test()); }
          this.expectOp("}"); return { type: "Set", elts, line };
        }
      }
    }
    if (t.t === "nl" || t.t === "eof") this.err("invalid syntax (unexpected end of line)");
    return this.err("invalid syntax");
  }

  fstring(body: string, raw: boolean, line: number) {
    const parts: (string | { expr: N; conv: string; spec: string })[] = [];
    let lit = ""; let i = 0;
    const flush = () => { if (lit) { parts.push(raw ? lit : unescape(lit)); lit = ""; } };
    while (i < body.length) {
      const c = body[i];
      if (c === "{" && body[i + 1] === "{") { lit += "{"; i += 2; continue; }
      if (c === "}" && body[i + 1] === "}") { lit += "}"; i += 2; continue; }
      if (c === "}") throw new PySyntaxError("f-string: single '}' is not allowed", line);
      if (c === "{") {
        let j = i + 1, d = 0, q = "";
        let colon = -1, bang = -1;
        for (; j < body.length; j++) {
          const ch = body[j];
          if (q) { if (ch === q) q = ""; continue; }
          if (ch === "'" || ch === '"') { q = ch; continue; }
          if ("([{".includes(ch)) d++;
          else if (")]".includes(ch)) d--;
          else if (ch === "}") { if (d === 0) break; d--; }
          else if (d === 0 && ch === ":" && colon < 0) colon = j;
          else if (d === 0 && ch === "!" && body[j + 1] !== "=" && colon < 0 && bang < 0) bang = j;
        }
        if (j >= body.length) throw new PySyntaxError("f-string: expecting '}'", line);
        const end = colon >= 0 ? colon : j;
        const exprEnd = bang >= 0 ? bang : end;
        const exprSrc = body.slice(i + 1, exprEnd);
        const conv = bang >= 0 ? body.slice(bang + 1, end) : "";
        const spec = colon >= 0 ? body.slice(colon + 1, j) : "";
        const sub = new Parser(tokenize(exprSrc.trim()), exprSrc.trim());
        const expr = sub.testList();
        if (sub.tok.t !== "nl" && sub.tok.t !== "eof") throw new PySyntaxError("f-string: invalid syntax", line);
        flush(); parts.push({ expr, conv, spec });
        i = j + 1; continue;
      }
      lit += c; i++;
    }
    flush();
    return parts;
  }
}

const KEYWORDS = new Set(["if", "elif", "else", "while", "for", "in", "def", "return", "class", "pass", "break", "continue", "and", "or", "not", "is", "None", "True", "False", "lambda", "import", "from", "as", "try", "except", "finally", "raise", "global", "nonlocal", "assert", "del", "with", "yield", "async", "await"]);

export function parsePython(src: string): N {
  return new Parser(tokenize(src), src.replace(/\r\n?/g, "\n")).module();
}
