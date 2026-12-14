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

function assertTDZ(res: ReturnType<typeof runJavaScript>, name: string): void {
  assert.equal(res.ok, false, `Expected TDZ ReferenceError for '${name}', got ok=true stdout=${JSON.stringify(res.stdout)}`);
  assert.equal(res.error?.type, "ReferenceError", `Expected ReferenceError, got ${JSON.stringify(res.error)}`);
  assert.equal(
    res.error?.message,
    `Cannot access '${name}' before initialization`,
    `Unexpected message: ${res.error?.message}`,
  );
}

test("01. Basic let, const, and class TDZ before declaration", () => {
  assertTDZ(runJavaScript("console.log(a);\nlet a = 1;\n"), "a");
  assertTDZ(runJavaScript("console.log(b);\nconst b = 2;\n"), "b");
  assertTDZ(runJavaScript("const inst = new C();\nclass C {}\n"), "C");
  assertTDZ(runJavaScript("{\n  console.log(x);\n  let x = 3;\n}\n"), "x");
  assertTDZ(runJavaScript("function f() {\n  console.log(k);\n  const k = 4;\n}\nf();\n"), "k");
});

test("02. Shadowed outer bindings do not leak through inner uninitialized let/const/class", () => {
  assertTDZ(runJavaScript("let z = 10;\n{\n  console.log(z);\n  let z = 20;\n}\n"), "z");
  assertTDZ(runJavaScript("let c = 10;\n{\n  console.log(c);\n  const c = 20;\n}\n"), "c");
  assertTDZ(runJavaScript("let C = 1;\n{\n  console.log(C);\n  class C {}\n}\n"), "C");
  assertTDZ(runJavaScript("let v = 1;\nfunction f() {\n  console.log(v);\n  let v = 2;\n}\nf();\n"), "v");
});

test("03. typeof throws TDZ ReferenceError for TDZ bindings and returns undefined for undeclared names", () => {
  assertTDZ(runJavaScript("console.log(typeof u);\nlet u = 1;\n"), "u");
  assertTDZ(runJavaScript("let v = 1;\n{\n  console.log(typeof v);\n  const v = 2;\n}\n"), "v");
  assertTDZ(runJavaScript("{\n  console.log(typeof C);\n  class C {}\n}\n"), "C");

  const undecl = runJavaScript("console.log(typeof neverDeclared, typeof declaredLater);\nvar declaredLater = 1;\n");
  assert.equal(undecl.ok, true, `Unexpected error: ${JSON.stringify(undecl.error)}`);
  assert.equal(undecl.stdout, "undefined undefined\n");
});

test("04. Self-referential initializers and class extends TDZ", () => {
  assertTDZ(runJavaScript("let y = y + 1;\n"), "y");
  assertTDZ(runJavaScript("let y = 10;\n{\n  let y = y + 1;\n}\n"), "y");
  assertTDZ(runJavaScript("const c = c;\n"), "c");
  assertTDZ(runJavaScript("class A {}\n{\n  class A extends A {}\n}\n"), "A");
});

test("05. Destructuring defaults and computed property keys enforce TDZ left-to-right", () => {
  const validDestruct = runJavaScript(`
let a = 1, b = 2;
{
  const [a, b = a] = [10];
  console.log(a, b);
}
console.log(a, b);
`);
  assert.equal(validDestruct.ok, true, `Unexpected error: ${JSON.stringify(validDestruct.error)}`);
  assert.equal(validDestruct.stdout, "10 10\n1 2\n");

  assertTDZ(runJavaScript("let a = 1;\n{\n  const [b = a, a] = [undefined, 2];\n}\n"), "a");
  assertTDZ(runJavaScript("let b = 99;\n{\n  const { a = b, b } = { b: 2 };\n}\n"), "b");
  assertTDZ(runJavaScript("let x = 1;\n{\n  const { [x]: a, x } = { 1: 10, undefined: 20 };\n}\n"), "x");
});

test("06. Plain assignment evaluates RHS before TDZ PutValue error; compound/logical/update fail before RHS", () => {
  const plainOrder = runJavaScript(`
let x = 1;
let ran = false;
try {
  {
    x = (ran = true, 2);
    const x = 3;
  }
} catch (e) {
  console.log(e.name, e.message, ran);
}
console.log(x);
`);
  assert.equal(plainOrder.ok, true, `Unexpected error: ${JSON.stringify(plainOrder.error)}`);
  assert.equal(plainOrder.stdout, "ReferenceError Cannot access 'x' before initialization true\n1\n");

  const compoundAndLogicalOrder = runJavaScript(`
let x = 1;
let ranPlus = false, ranAnd = false, ranOr = false, ranNull = false;
try { { x += (ranPlus = true, 2); let x = 3; } } catch (e) { console.log(e.name, e.message, ranPlus); }
try { { x &&= (ranAnd = true, 2); let x = 3; } } catch (e) { console.log(e.name, e.message, ranAnd); }
try { { x ||= (ranOr = true, 2); let x = 3; } } catch (e) { console.log(e.name, e.message, ranOr); }
try { { x ??= (ranNull = true, 2); let x = 3; } } catch (e) { console.log(e.name, e.message, ranNull); }
console.log(x);
`);
  assert.equal(compoundAndLogicalOrder.ok, true, `Unexpected error: ${JSON.stringify(compoundAndLogicalOrder.error)}`);
  assert.equal(
    compoundAndLogicalOrder.stdout,
    [
      "ReferenceError Cannot access 'x' before initialization false",
      "ReferenceError Cannot access 'x' before initialization false",
      "ReferenceError Cannot access 'x' before initialization false",
      "ReferenceError Cannot access 'x' before initialization false",
      "1",
    ].join("\n") + "\n",
  );

  assertTDZ(runJavaScript("let x = 1;\n{\n  ++x;\n  let x = 3;\n}\n"), "x");
  assertTDZ(runJavaScript("let x = 1;\n{\n  x--;\n  const x = 3;\n}\n"), "x");
});

test("07. Function parameter default TDZ", () => {
  assertTDZ(runJavaScript("let b = 10;\nfunction f(a = b, b = 1) { return a + b; }\nf();\n"), "b");
  assertTDZ(runJavaScript("function f(a = a) { return a; }\nf();\n"), "a");

  const validParams = runJavaScript("function f(a = 2, b = a * 3) { return a + b; }\nconsole.log(f());\n");
  assert.equal(validParams.ok, true, `Unexpected error: ${JSON.stringify(validParams.error)}`);
  assert.equal(validParams.stdout, "8\n");
});

test("08. Nested closures throw TDZ before initialization and read inner value after initialization", () => {
  const res = runJavaScript(`
let t = 10;
{
  const f = () => t;
  try {
    console.log(f());
  } catch (e) {
    console.log(e.name, e.message);
  }
  let t = 20;
  console.log(f());
}
console.log(t);
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(res.stdout, "ReferenceError Cannot access 't' before initialization\n20\n10\n");
});

test("09. switch and catch lexical scope TDZ", () => {
  assertTDZ(runJavaScript("let x = 1;\nswitch (1) {\n  case x:\n    break;\n  case 2:\n    let x = 9;\n}\n"), "x");
  assertTDZ(runJavaScript("let x = 1;\nswitch (1) {\n  case 1:\n    console.log(x);\n    break;\n  case 2:\n    let x = 9;\n}\n"), "x");
  assertTDZ(runJavaScript("let x = 1;\ntry { throw 1; } catch (err) {\n  console.log(x);\n  let x = 2;\n}\n"), "x");
  assertTDZ(runJavaScript("let b = 5;\ntry { throw {}; } catch ({ a = b, b }) {\n  console.log(a, b);\n}\n"), "b");

  const switchValid = runJavaScript("switch (2) {\n  case 1:\n    let x = 1;\n    break;\n  case 2:\n    x = 5;\n    console.log(x);\n    break;\n}\n");
  // Declaring let x in case 1 and assigning x = 5 in case 2 hits TDZ in JS because let x was never executed!
  assertTDZ(switchValid, "x");
});

test("10. for(let i = i), for...of, for...in, and destructured loop target TDZ", () => {
  assertTDZ(runJavaScript("let i = 5;\nfor (let i = i; i < 6; i++) {\n  console.log(i);\n}\n"), "i");
  assertTDZ(runJavaScript("let x = [1, 2];\nfor (let x of x) {\n  console.log(x);\n}\n"), "x");
  assertTDZ(runJavaScript("let k = { a: 1 };\nfor (let k in k) {\n  console.log(k);\n}\n"), "k");
  assertTDZ(runJavaScript("let b = 9;\nfor (let [a = b, b] of [[undefined, 2]]) {\n  console.log(a, b);\n}\n"), "b");

  const validForOf = runJavaScript("const out = [];\nfor (let [a, b = a * 2] of [[3], [4, 10]]) out.push(a + ':' + b);\nconsole.log(out.join(','));\n");
  assert.equal(validForOf.ok, true, `Unexpected error: ${JSON.stringify(validForOf.error)}`);
  assert.equal(validForOf.stdout, "3:6,4:10\n");
});

test("11. var hoisting contrast and declared uninitialized let x;", () => {
  const res = runJavaScript(`
console.log(w);
var w = 7;
console.log(w);
let uninitLet;
console.log(typeof uninitLet, uninitLet);
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(res.stdout, "undefined\n7\nundefined undefined\n");
});

test("12. Explicit TDZ snapshot representation uses kind 'other' and text '<uninitialized>'", () => {
  const res = runJavaScript("const ready = 1;\nlet later = 2;\n");
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  const step1 = res.snapshots.find((s) => s.line === 1 && s.event === "variable_declaration");
  assert.ok(step1, "Expected step on line 1");
  const laterBefore = step1.frames[0]?.vars.find((v) => v.name === "later");
  assert.ok(laterBefore, "Expected uninitialized 'later' binding in step 1 frame vars");
  assert.equal(laterBefore.val.kind, "other");
  assert.equal(laterBefore.val.text, "<uninitialized>");

  const step2 = res.snapshots.find((s) => s.line === 2 && s.event === "variable_declaration");
  assert.ok(step2, "Expected step on line 2");
  const laterAfter = step2.frames[0]?.vars.find((v) => v.name === "later");
  assert.ok(laterAfter);
  assert.equal(laterAfter.val.kind, "int");
  assert.equal(laterAfter.val.text, "2");
});

test("13. BUG-13 per-iteration closure regression preserved alongside TDZ", () => {
  const res = runJavaScript(`
const fns = [];
for (let i = 0; i < 4; i++) {
  if (i === 1) continue;
  fns.push(() => i);
}
console.log(fns.map((f) => f()));

const mut = [];
for (let k = 0; k < 15; k++) {
  mut.push(() => k);
  k += 10;
}
console.log(mut.map((f) => f()));
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(res.stdout, "[ 0, 2, 3 ]\n[ 10, 21 ]\n");
});

test("14. Switch lexical shadowing preserves outer let in discriminant and block-scoped case tests", () => {
  const discAndBlock = runJavaScript(`
let x = 1;
switch (x) {
  case 1:
    let x = 2;
    console.log(x);
    break;
}
console.log(x);

switch (1) {
  case x:
    {
      let x = 3;
      console.log(x);
    }
    break;
}
console.log(x);
`);
  assert.equal(discAndBlock.ok, true, `Unexpected error: ${JSON.stringify(discAndBlock.error)}`);
  assert.equal(discAndBlock.stdout, "2\n1\n3\n1\n");
});

test("15. for...of / for...in assignment to a block-local TDZ variable throws ReferenceError", () => {
  const forOfAssign = runJavaScript(`
let x = 1;
try {
  {
    for (x of [10, 20]) {}
    let x = 2;
  }
} catch (e) {
  console.log(e.name, e.message);
}
console.log(x);
`);
  assert.equal(forOfAssign.ok, true, `Unexpected error: ${JSON.stringify(forOfAssign.error)}`);
  assert.equal(forOfAssign.stdout, "ReferenceError Cannot access 'x' before initialization\n1\n");

  const forInAssign = runJavaScript(`
let k = "outer";
try {
  {
    for (k in { a: 1 }) {}
    const k = "inner";
  }
} catch (e) {
  console.log(e.name, e.message);
}
console.log(k);
`);
  assert.equal(forInAssign.ok, true, `Unexpected error: ${JSON.stringify(forInAssign.error)}`);
  assert.equal(forInAssign.stdout, "ReferenceError Cannot access 'k' before initialization\nouter\n");
});

test("16. Snapshot shadowing shows <uninitialized> instead of outer value and evalClass cleans up scope on throw", () => {
  const shadowSnap = runJavaScript("let x = 10;\n{\n  const y = 1;\n  let x = 20;\n}\n");
  assert.equal(shadowSnap.ok, true, `Unexpected error: ${JSON.stringify(shadowSnap.error)}`);

  const innerBefore = shadowSnap.snapshots.find((s) => s.line === 3 && s.event === "variable_declaration");
  assert.ok(innerBefore, "Expected step on line 3");
  const xBefore = innerBefore.frames[0]?.vars.find((v) => v.name === "x");
  assert.ok(xBefore, "Expected shadowed 'x' entry in frame vars");
  assert.equal(xBefore.val.kind, "other");
  assert.equal(xBefore.val.text, "<uninitialized>");

  const innerAfter = shadowSnap.snapshots.find((s) => s.line === 4 && s.event === "variable_declaration");
  assert.ok(innerAfter, "Expected step on line 4");
  const xAfter = innerAfter.frames[0]?.vars.find((v) => v.name === "x");
  assert.equal(xAfter?.val.kind, "int");
  assert.equal(xAfter?.val.text, "20");

  const endSnap = shadowSnap.snapshots[shadowSnap.snapshots.length - 1];
  const xEnd = endSnap.frames[0]?.vars.find((v) => v.name === "x");
  assert.equal(xEnd?.val.text, "10");

  const classCleanup = runJavaScript(`
{
  try {
    const D = class LeakedInner { [tdz]() {} };
  } catch (e) {
    console.log(e.name, e.message);
  }
  const after = 1;
  let tdz = "m";
}
`);
  assert.equal(classCleanup.ok, true, `Unexpected error: ${JSON.stringify(classCleanup.error)}`);
  assert.equal(classCleanup.stdout, "ReferenceError Cannot access 'tdz' before initialization\n");
  const afterStep = classCleanup.snapshots.find((s) => s.line === 8 && s.event === "variable_declaration");
  assert.ok(afterStep, "Expected step for 'const after = 1'");
  assert.equal(afterStep.frames[0]?.vars.some((v) => v.name === "LeakedInner"), false);
});

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
