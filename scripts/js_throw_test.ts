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

function lastErrorFrames(res: ReturnType<typeof runJavaScript>): string[] {
  const snap = res.snapshots[res.snapshots.length - 1];
  assert.ok(snap, "Expected at least one snapshot");
  assert.equal(snap.event, "error");
  return snap.frames.map((f) => f.name);
}

test("01. Uncaught primitive throws inside a function preserve exact values and stack", () => {
  const cases: Array<[string, string]> = [
    ["'boom'", "Uncaught 'boom'"],
    ["42", "Uncaught 42"],
    ["true", "Uncaught true"],
    ["10n", "Uncaught 10n"],
    ["null", "Uncaught null"],
    ["undefined", "Uncaught undefined"],
  ];
  for (const [expr, expectedMsg] of cases) {
    const res = runJavaScript(`function f() { throw ${expr}; }\nf();\n`);
    assert.equal(res.ok, false);
    assert.equal(res.error?.type, "Error");
    assert.equal(res.error?.message, expectedMsg);
    assert.deepEqual(lastErrorFrames(res), ["<global>", "f"]);
  }
});

test("02. Caught primitive throws bind exact unwrapped value in try/catch", () => {
  const res = runJavaScript(`
function f(v) { throw v; }
for (const val of ["boom", 42, false, 10n, null, undefined]) {
  try {
    f(val);
  } catch (e) {
    console.log(typeof e, e);
  }
}
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(
    res.stdout,
    "string boom\nnumber 42\nboolean false\nbigint 10n\nobject null\nundefined undefined\n",
  );
});

test("03. Nested function calls preserve the innermost throw stack", () => {
  const res = runJavaScript(`
function c() { throw "inner"; }
function b() { c(); }
function a() { b(); }
a();
`);
  assert.equal(res.ok, false);
  assert.equal(res.error?.type, "Error");
  assert.equal(res.error?.message, "Uncaught 'inner'");
  assert.deepEqual(lastErrorFrames(res), ["<global>", "a", "b", "c"]);
});

test("04. Frozen objects throw without TypeError and remain frozen/unmutated", () => {
  const res = runJavaScript(`
function f() {
  const o = Object.freeze({ a: 1 });
  throw o;
}
f();
`);
  assert.equal(res.ok, false);
  assert.equal(res.error?.type, "Error");
  assert.equal(res.error?.message, "Uncaught { a: 1 }");
  assert.deepEqual(lastErrorFrames(res), ["<global>", "f"]);

  const caught = runJavaScript(`
function f() { throw Object.freeze({ a: 1 }); }
try { f(); } catch (e) { console.log(Object.isFrozen(e), Object.keys(e)); }
`);
  assert.equal(caught.ok, true);
  assert.equal(caught.stdout, "true [ 'a' ]\n");
});

test("05. Plain thrown objects never leak __state property", () => {
  const uncaught = runJavaScript(`function f() { throw { a: 1 }; }\nf();\n`);
  assert.equal(uncaught.ok, false);
  assert.equal(uncaught.error?.type, "Error");
  assert.equal(uncaught.error?.message, "Uncaught { a: 1 }");

  const caught = runJavaScript(`
function f() { throw { a: 1 }; }
try { f(); } catch (e) { console.log(Object.keys(e)); }
`);
  assert.equal(caught.ok, true);
  assert.equal(caught.stdout, "[ 'a' ]\n");
});

test("06. Rethrowing a caught primitive or Error captures the new throw location", () => {
  const rethrowPrim = runJavaScript(`
function inner() { throw "boom"; }
function outer() {
  try {
    inner();
  } catch (e) {
    throw e;
  }
}
outer();
`);
  assert.equal(rethrowPrim.ok, false);
  assert.equal(rethrowPrim.error?.message, "Uncaught 'boom'");
  assert.deepEqual(lastErrorFrames(rethrowPrim), ["<global>", "outer"]);

  const rethrowErr = runJavaScript(`
function inner() { throw new Error("oops"); }
function outer() {
  try {
    inner();
  } catch (e) {
    throw e;
  }
}
outer();
`);
  assert.equal(rethrowErr.ok, false);
  assert.equal(rethrowErr.error?.type, "Error");
  assert.equal(rethrowErr.error?.message, "oops");
  assert.deepEqual(lastErrorFrames(rethrowErr), ["<global>", "outer"]);
});

test("07. try/finally preserves outer pending exception across normal completion and inner catch", () => {
  const normalFinally = runJavaScript(`
function inner() { throw "outer-err"; }
function outer() {
  try {
    inner();
  } finally {
    console.log("fin");
  }
}
outer();
`);
  assert.equal(normalFinally.ok, false);
  assert.equal(normalFinally.stdout, "fin\n");
  assert.equal(normalFinally.error?.message, "Uncaught 'outer-err'");
  assert.deepEqual(lastErrorFrames(normalFinally), ["<global>", "outer", "inner"]);

  const innerCatchInFinally = runJavaScript(`
function inner() { throw "outer-err"; }
function cleanup() {
  try {
    throw "inner-caught";
  } catch (e) {
    console.log("cleaned", e);
  }
}
function outer() {
  try {
    inner();
  } finally {
    cleanup();
  }
}
outer();
`);
  assert.equal(innerCatchInFinally.ok, false);
  assert.equal(innerCatchInFinally.stdout, "cleaned inner-caught\n");
  assert.equal(innerCatchInFinally.error?.message, "Uncaught 'outer-err'");
  assert.deepEqual(lastErrorFrames(innerCatchInFinally), ["<global>", "outer", "inner"]);
});

test("08. Uncaught exception in finally replaces previous pending exception (including equal primitive)", () => {
  const res = runJavaScript(`
function inner() { throw "x"; }
function finThrow() { throw "x"; }
function outer() {
  try {
    inner();
  } finally {
    finThrow();
  }
}
outer();
`);
  assert.equal(res.ok, false);
  assert.equal(res.error?.message, "Uncaught 'x'");
  assert.deepEqual(lastErrorFrames(res), ["<global>", "outer", "finThrow"]);
});

test("09. Native array callback propagates JsThrow with callback and caller frames", () => {
  const res = runJavaScript(`
function outer() {
  [1, 2].map(() => { throw "cb-err"; });
}
outer();
`);
  assert.equal(res.ok, false);
  assert.equal(res.error?.type, "Error");
  assert.equal(res.error?.message, "Uncaught 'cb-err'");
  assert.deepEqual(lastErrorFrames(res), ["<global>", "outer", "(anonymous)"]);
});

test("10. LimitError inside try/finally remains unwrapped and marks trace as truncated", () => {
  const res = runJavaScript(`
function spin() {
  try {
    while (true) {}
  } finally {
    console.log("never");
  }
}
spin();
`);
  assert.equal(res.ok, false);
  assert.equal(res.stdout, "");
  assert.ok(res.truncated, "Expected truncated message for LimitError");
  assert.equal(res.error, undefined);
});

test("11. Top-level primitive and Error throws retain baseline behavior", () => {
  const str = runJavaScript(`throw "top";`);
  assert.equal(str.ok, false);
  assert.equal(str.error?.type, "Error");
  assert.equal(str.error?.message, "Uncaught 'top'");
  assert.deepEqual(lastErrorFrames(str), ["<global>"]);

  const nil = runJavaScript(`throw null;`);
  assert.equal(nil.ok, false);
  assert.equal(nil.error?.message, "Uncaught null");
  assert.deepEqual(lastErrorFrames(nil), ["<global>"]);

  const err = runJavaScript(`throw new Error("topErr");`);
  assert.equal(err.ok, false);
  assert.equal(err.error?.type, "Error");
  assert.equal(err.error?.message, "topErr");
  assert.deepEqual(lastErrorFrames(err), ["<global>"]);
});

test("12. Standard Error thrown inside function and swallowed operandsOf error behave cleanly", () => {
  const errInFn = runJavaScript(`
function fail() { throw new Error("boom"); }
fail();
`);
  assert.equal(errInFn.ok, false);
  assert.equal(errInFn.error?.type, "Error");
  assert.equal(errInFn.error?.message, "boom");
  assert.deepEqual(lastErrorFrames(errInFn), ["<global>", "fail"]);

  // operandsOf() evaluates short-circuited member reads and swallows ReferenceError; subsequent throw must remain clean
  const operandsAfter = runJavaScript(`
const ok = 1 || missingObj.prop;
function failAfter() { throw "after-operands"; }
failAfter();
`);
  assert.equal(operandsAfter.ok, false);
  assert.equal(operandsAfter.error?.type, "Error");
  assert.equal(operandsAfter.error?.message, "Uncaught 'after-operands'");
  assert.deepEqual(lastErrorFrames(operandsAfter), ["<global>", "failAfter"]);
});

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
