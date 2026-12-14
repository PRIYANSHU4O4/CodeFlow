import assert from "node:assert/strict";
import { runJavaScript } from "../src/engine/languages/javascript/interpreter";

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL: ${name}`);
    console.error(err);
  }
}

test("01. Identifier &&=, ||=, ??= short-circuit and assign across truthy/falsy/nullish values", () => {
  const res = runJavaScript(`
let count = 0;
let a = false; a &&= ++count;
let b = true;  b ||= ++count;
let c = 10;    c ??= ++count;
let d = null;  d ??= 25;
let z = 0;     z &&= ++count; z ??= ++count;
let e = "";    e &&= ++count; e ??= ++count;
let n = NaN;   n &&= ++count; n ??= ++count;
let nz = -0;   nz &&= ++count; nz ??= ++count;
let bn = 0n;   bn &&= ++count; bn ??= ++count;
console.log(a, count, b, c, d, z, e.length, Number.isNaN(n), 1 / nz === -Infinity, bn);

let x = true;  x &&= ++count;
let y = false; y ||= ++count;
let u = undefined; u ??= ++count;
console.log(x, y, u, count);
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(res.stdout, "false 0 true 10 25 0 0 true true 0n\n1 2 3 3\n");
});

test("02. Logical assignment expression return values for identifiers and members", () => {
  const res = runJavaScript(`
let a = 0, b = "hi", c = 0;
const o = { x: 1, y: "", z: undefined };
console.log(a &&= 5, b ||= "bye", c ??= 5);
console.log(o.x &&= 9, o.y ||= "ok", o.z ??= 7);
console.log(o.x, o.y, o.z);
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(res.stdout, "0 hi 0\n9 ok 7\n9 ok 7\n");
});

test("03. Member &&=, ||=, ??= short-circuit without evaluating RHS", () => {
  const res = runJavaScript(`
let count = 0;
const o = { a: false, b: true, c: 10, d: null, e: true, f: false };
o.a &&= ++count;
o.b ||= ++count;
o.c ??= ++count;
console.log(o.a, o.b, o.c, count);

o.d ??= ++count;
o.e &&= ++count;
o.f ||= ++count;
console.log(o.d, o.e, o.f, count);
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(res.stdout, "false true 10 0\n1 2 3 3\n");
});

test("04. Computed member expressions and LHS side effects evaluate exactly once", () => {
  const res = runJavaScript(`
const log = [];
let idx = 0;
const arr = [false, true, 0];
arr[idx++] &&= (log.push("rhs0"), 99);
arr[idx++] ||= (log.push("rhs1"), 99);
arr[idx++] ??= (log.push("rhs2"), 99);
console.log(idx, arr[0], arr[1], arr[2], log.length);

function getObj(tag, prop, val) {
  log.push("obj:" + tag);
  return { [prop]: val };
}
function getKey(k) {
  log.push("key:" + k);
  return k;
}
const r1 = getObj("a", "k", false).k &&= (log.push("rhsA"), 1);
const r2 = getObj("b", "p", 5)[getKey("p")] ||= (log.push("rhsB"), 2);
const r3 = getObj("c", "q", undefined)[getKey("q")] ??= (log.push("rhsC"), 3);
console.log(r1, r2, r3, log.join(","));
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(
    res.stdout,
    "3 false true 0 0\nfalse 5 3 obj:a,obj:b,key:p,obj:c,key:q,rhsC\n",
  );
});

test("05. const short-circuits cleanly while non-short-circuiting const assignment throws TypeError", () => {
  const shortOk = runJavaScript(`
const a = false; a &&= true;
const b = true;  b ||= false;
const c = 0;     c ??= 1;
console.log(a, b, c);
`);
  assert.equal(shortOk.ok, true, `Unexpected error: ${JSON.stringify(shortOk.error)}`);
  assert.equal(shortOk.stdout, "false true 0\n");

  for (const code of [
    "const a = true; a &&= false;",
    "const b = false; b ||= true;",
    "const c = null; c ??= 1;",
  ]) {
    const fail = runJavaScript(code);
    assert.equal(fail.ok, false);
    assert.equal(fail.error?.type, "TypeError");
    assert.match(fail.error?.message ?? "", /constant variable/);
  }
});

test("06. Undeclared identifiers throw ReferenceError before RHS; built-in globals resolve for logical/compound ops", () => {
  const undecl = runJavaScript(`
let count = 0;
for (const fn of [
  () => { missingAnd &&= ++count; },
  () => { missingOr ||= ++count; },
  () => { missingNull ??= ++count; },
]) {
  try { fn(); } catch (e) { console.log(e.name, count); }
}
try { missingPlain = ++count; } catch (e) { console.log(e.name, count); }
`);
  assert.equal(undecl.ok, true, `Unexpected error: ${JSON.stringify(undecl.error)}`);
  assert.equal(
    undecl.stdout,
    "ReferenceError 0\nReferenceError 0\nReferenceError 0\nReferenceError 1\n",
  );

  const globShort = runJavaScript(`
let count = 0;
Infinity ||= ++count;
NaN &&= ++count;
Math ??= ++count;
console.log(count);
`);
  assert.equal(globShort.ok, true, `Unexpected error: ${JSON.stringify(globShort.error)}`);
  assert.equal(globShort.stdout, "0\n");

  const globWrite = runJavaScript(`undefined ??= 1;`);
  assert.equal(globWrite.ok, false);
  assert.equal(globWrite.error?.type, "TypeError");
  assert.match(globWrite.error?.message ?? "", /built-in 'undefined'/);
});

test("07. Class getters/setters: getter runs once, setter skipped on short-circuit and invoked on assignment", () => {
  const res = runJavaScript(`
let gets = 0, sets = 0;
class Box {
  _x = 10;
  get x() { gets++; return this._x; }
  set x(v) { sets++; this._x = v; }
}
const b = new Box();
b.x ||= 99;
console.log(b._x, gets, sets);

b._x = 0;
b.x ||= 42;
console.log(b._x, gets, sets);

b.x &&= 77;
console.log(b._x, gets, sets);
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(res.stdout, "10 1 0\n42 2 1\n77 3 2\n");
});

test("08. Frozen objects allow short-circuiting logical assignment and throw on actual write", () => {
  const ok = runJavaScript(`
const f = Object.freeze({ a: false, b: true, c: 0 });
f.a &&= true;
f.b ||= false;
f.c ??= 1;
console.log(f.a, f.b, f.c);
`);
  assert.equal(ok.ok, true, `Unexpected error: ${JSON.stringify(ok.error)}`);
  assert.equal(ok.stdout, "false true 0\n");

  const fail = runJavaScript(`
const f = Object.freeze({ a: true });
f.a &&= false;
`);
  assert.equal(fail.ok, false);
  assert.equal(fail.error?.type, "TypeError");
});

test("09. RHS MemberExpression getter is not triggered by operandsOf when short-circuiting", () => {
  const res = runJavaScript(`
let rhsGets = 0, rhsCalls = 0;
class RhsBox {
  get v() { rhsGets++; return 99; }
  read() { rhsCalls++; return 88; }
}
const rb = new RhsBox();
let a = false;
const o = { b: true, c: 12 };
a &&= rb.v;
o.b ||= rb.v;
o.c ??= rb.v;
a &&= rb.read();
o.b ||= rb.read();
o.c ??= rb.read();
console.log(a, o.b, o.c, rhsGets, rhsCalls);

a = true;
a &&= rb.read();
console.log(a, rhsCalls);
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(res.stdout, "false true 12 0 0\n88 1\n");
});

test("10. Short-circuited assignments emit expression_evaluation without RHS in viz.reads", () => {
  const idRes = runJavaScript("let a = false, c = 0;\na &&= ++c;\n");
  assert.equal(idRes.ok, true);
  const idStep = idRes.snapshots.find((s) => s.line === 2 && s.event !== "program_end");
  assert.ok(idStep, "Expected trace snapshot on line 2");
  assert.equal(idStep.event, "expression_evaluation");
  assert.deepEqual(idStep.viz.reads, ["a"]);

  const memRes = runJavaScript("let c = 0;\nconst o = { x: true };\no.x ||= ++c;\n");
  assert.equal(memRes.ok, true);
  const memStep = memRes.snapshots.find((s) => s.line === 3 && s.event !== "program_end");
  assert.ok(memStep, "Expected trace snapshot on line 3");
  assert.equal(memStep.event, "expression_evaluation");
  assert.deepEqual(memStep.viz.reads, ["o.x"]);

  const assignRes = runJavaScript("let a = true, c = 0;\na &&= ++c;\n");
  assert.equal(assignRes.ok, true);
  const updStep = assignRes.snapshots.find((s) => s.line === 2 && s.event !== "program_end");
  assert.ok(updStep, "Expected update snapshot on line 2");
  assert.equal(updStep.event, "variable_update");
});

test("11. Existing compound assignment, destructuring, for-loop init/update, and primitive member short-circuit work", () => {
  const res = runJavaScript(`
let n = 10;
n += 5;
const obj = { count: 2 };
obj.count *= 3;
let p = 0, q = 0;
[p, q] = [7, 8];
for (p ||= 99; p < 8; p += 1) { q ??= 100; }
const s = "abc";
const ch = (s[0] ||= "z");
console.log(n, obj.count, p, q, ch);
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(res.stdout, "15 6 8 8 a\n");
});

test("12. Non-short-circuited logical assignment evaluates RHS getter exactly once", () => {
  const andRes = runJavaScript(`
let count = 0;

class Box {
  get value() {
    count++;
    return 42;
  }
}

const box = new Box();
let target = true;

target &&= box.value;

console.log(target, count);
`);
  assert.equal(andRes.ok, true, `Unexpected error: ${JSON.stringify(andRes.error)}`);
  assert.equal(andRes.stdout, "42 1\n");

  const orRes = runJavaScript(`
let count = 0;
class Box {
  get value() {
    count++;
    return 42;
  }
}
const box = new Box();
let target = false;
target ||= box.value;
console.log(target, count);
`);
  assert.equal(orRes.ok, true, `Unexpected error: ${JSON.stringify(orRes.error)}`);
  assert.equal(orRes.stdout, "42 1\n");

  const nullishRes = runJavaScript(`
let count = 0;
class Box {
  get value() {
    count++;
    return 42;
  }
}
const box = new Box();
let target = null;
target ??= box.value;
console.log(target, count);
`);
  assert.equal(nullishRes.ok, true, `Unexpected error: ${JSON.stringify(nullishRes.error)}`);
  assert.equal(nullishRes.stdout, "42 1\n");
});

test("13. Nested RHS getter expressions, member targets, computed updates, and other operandsOf callers execute getter once", () => {
  const nestedId = runJavaScript(`
let count = 0;
class Box {
  get value() {
    count++;
    return 42;
  }
}
const box = new Box();
let a = true, b = false, c = undefined;
a &&= 1 + box.value;
b ||= 1 + box.value;
c ??= 1 + box.value;
console.log(a, b, c, count);
`);
  assert.equal(nestedId.ok, true, `Unexpected error: ${JSON.stringify(nestedId.error)}`);
  assert.equal(nestedId.stdout, "43 43 43 3\n");

  const nestedMem = runJavaScript(`
let count = 0;
class Box {
  get value() {
    count++;
    return 10;
  }
}
const box = new Box();
const o = { a: true, b: false, c: null };
o.a &&= 2 * box.value;
o.b ||= 3 + box.value;
o.c ??= 4 + box.value;
console.log(o.a, o.b, o.c, count);
`);
  assert.equal(nestedMem.ok, true, `Unexpected error: ${JSON.stringify(nestedMem.error)}`);
  assert.equal(nestedMem.stdout, "20 13 14 3\n");

  const idxUpdate = runJavaScript(`
let i = 0;
const arr = [10, 20, 30];
let target = true;
target &&= arr[i++];
console.log(target, i);
`);
  assert.equal(idxUpdate.ok, true, `Unexpected error: ${JSON.stringify(idxUpdate.error)}`);
  assert.equal(idxUpdate.stdout, "10 1\n");

  const otherCallers = runJavaScript(`
let count = 0;
class Box {
  get value() {
    count++;
    return 5;
  }
}
const box = new Box();
const x = box.value;
let ok = false;
if (box.value > 0) ok = true;
function f() { return box.value; }
const r = f();
console.log(x, ok, r, count);
`);
  assert.equal(otherCallers.ok, true, `Unexpected error: ${JSON.stringify(otherCallers.error)}`);
  assert.equal(otherCallers.stdout, "5 true 5 3\n");
});

test("14. Trace operands and viz.reads remain meaningful without invoking getters", () => {
  const getterAssign = runJavaScript(`
let count = 0;
class Box { get value() { count++; return 42; } }
const box = new Box();
let target = true;
target &&= box.value;
`);
  assert.equal(getterAssign.ok, true);
  const s1 = getterAssign.snapshots.find((s) => s.line === 6 && s.event === "variable_update");
  assert.ok(s1, "Expected variable_update on line 6");
  assert.deepEqual(s1.viz.reads, ["target", "box"]);

  const nestedGetter = runJavaScript(`
let count = 0;
class Box { get value() { count++; return 42; } }
const box = new Box();
let target = true;
target &&= 1 + box.value;
`);
  assert.equal(nestedGetter.ok, true);
  const s2 = nestedGetter.snapshots.find((s) => s.line === 6 && s.event === "variable_update");
  assert.ok(s2, "Expected variable_update on line 6");
  assert.deepEqual(s2.viz.reads, ["target", "box"]);

  const dataAssign = runJavaScript(`
const data = { value: 42 };
let target = true;
target &&= data.value;
`);
  assert.equal(dataAssign.ok, true);
  const s3 = dataAssign.snapshots.find((s) => s.line === 4 && s.event === "variable_update");
  assert.ok(s3, "Expected variable_update on line 4");
  assert.deepEqual(s3.viz.reads, ["target", "data.value"]);
});

test("15. Computed member logical assignment reports LHS property read and evaluates index once", () => {
  const simpleComp = runJavaScript(`
let i = 0, rhs = 0;
const arr = [false];
arr[i] &&= ++rhs;
console.log(arr[0], rhs);
`);
  assert.equal(simpleComp.ok, true, `Unexpected error: ${JSON.stringify(simpleComp.error)}`);
  assert.equal(simpleComp.stdout, "false 0\n");
  const simpleStep = simpleComp.snapshots.find((s) => s.line === 4 && s.event === "expression_evaluation");
  assert.ok(simpleStep, "Expected expression_evaluation on line 4");
  assert.deepEqual(simpleStep.viz.reads, ["arr[i]"]);

  const sideEffectIdx = runJavaScript(`
let idxCalls = 0, rhs = 0;
function getIdx() { idxCalls++; return 0; }
const arr = [false];
arr[getIdx()] &&= ++rhs;
console.log(arr[0], idxCalls, rhs);
`);
  assert.equal(sideEffectIdx.ok, true, `Unexpected error: ${JSON.stringify(sideEffectIdx.error)}`);
  assert.equal(sideEffectIdx.stdout, "false 1 0\n");
  const idxStep = sideEffectIdx.snapshots.find((s) => s.line === 5 && s.event === "expression_evaluation");
  assert.ok(idxStep, "Expected expression_evaluation on line 5");
  assert.deepEqual(idxStep.viz.reads, ["arr[getIdx()]"]);
});

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
