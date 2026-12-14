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

test("01. Classic for (let i = 0; i < 3; i++) closure capture produces [0, 1, 2]", () => {
  const res = runJavaScript(`
const fns = [];
for (let i = 0; i < 3; i++) {
  fns.push(() => i);
}
console.log(fns[0](), fns[1](), fns[2]());

const inlineFns = [];
for (let j = 0; j < 3; j++) inlineFns.push(() => j);
console.log(inlineFns[0](), inlineFns[1](), inlineFns[2]());
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(res.stdout, "0 1 2\n0 1 2\n");
});

test("02. continue inside for (let ...) preserves per-iteration closure bindings", () => {
  const res = runJavaScript(`
const fns = [];
for (let i = 0; i < 4; i++) {
  if (i === 1) continue;
  fns.push(() => i);
  if (i === 2) continue;
}
console.log(fns.map((f) => f()));
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(res.stdout, "[ 0, 2, 3 ]\n");
});

test("03. Multiple let loop bindings retain independent per-iteration values", () => {
  const res = runJavaScript(`
const fns = [];
for (let a = 0, b = 10; a < 3; a++, b += 5) {
  fns.push(() => a + ":" + b);
}
console.log(fns.map((f) => f()).join(","));
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(res.stdout, "0:10,1:15,2:20\n");
});

test("04. Body mutations are visible to that iteration's closures without affecting other iterations", () => {
  const res = runJavaScript(`
const fns = [];
for (let i = 0; i < 15; i++) {
  fns.push(() => i);
  i += 10;
}
console.log(fns.map((f) => f()));

const getters = [], incrs = [];
for (let k = 0; k < 3; k++) {
  getters.push(() => k);
  incrs.push(() => ++k);
}
incrs[0]();
console.log(getters[0](), getters[1](), getters[2]());
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(res.stdout, "[ 10, 21 ]\n1 1 2\n");
});

test("05. for (var ...) retains shared function-scoped binding across iterations", () => {
  const res = runJavaScript(`
const fns = [];
for (var i = 0; i < 3; i++) {
  fns.push(() => i);
}
console.log(fns[0](), fns[1](), fns[2](), i);
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(res.stdout, "3 3 3 3\n");
});

test("06. const and destructured loop declarations preserve semantics and per-iteration closures", () => {
  const destruct = runJavaScript(`
const fns = [];
for (let [a, b] = [0, 100]; a < 3; [a, b] = [a + 1, b + 10]) {
  fns.push(() => [a, b]);
}
console.log(fns.map((f) => f().join(":")).join(","));

const constBreak = [];
for (const c = 7; constBreak.length < 1; ) {
  constBreak.push(() => c);
  break;
}
console.log(constBreak[0]());

const forOfFns = [];
for (const [idx, val] of [[0, "x"], [1, "y"]]) {
  forOfFns.push(() => idx + val);
}
console.log(forOfFns.map((f) => f()).join(","));
`);
  assert.equal(destruct.ok, true, `Unexpected error: ${JSON.stringify(destruct.error)}`);
  assert.equal(destruct.stdout, "0:100,1:110,2:120\n7\n0x,1y\n");

  const constReassign = runJavaScript(`for (const i = 0; i < 2; i++) {}`);
  assert.equal(constReassign.ok, false);
  assert.equal(constReassign.error?.type, "TypeError");
  assert.match(constReassign.error?.message ?? "", /constant variable/);
});

test("07. Nested closures and nested for (let ...) loops retain correct bindings", () => {
  const res = runJavaScript(`
const outerFns = [];
for (let i = 0; i < 2; i++) {
  const makeReader = () => {
    const step = i * 10;
    return () => i + ":" + step;
  };
  outerFns.push(makeReader());
}
console.log(outerFns.map((f) => f()).join(","));

const grid = [];
for (let r = 0; r < 2; r++) {
  for (let c = 0; c < 2; c++) {
    grid.push(() => r + "," + c);
  }
}
console.log(grid.map((f) => f()).join(";"));
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(res.stdout, "0:0,1:10\n0,0;0,1;1,0;1,1\n");
});

test("08. Closures in init/test/update and early return/break match ECMA-262 per-iteration timing", () => {
  const res = runJavaScript(`
let initFn;
const testFns = [], updFns = [];
for (let i = 0, _ = (initFn = () => i); testFns.push(() => i), i < 2; updFns.push(() => i), i++) {}
console.log(initFn(), testFns.map((f) => f()).join(","), updFns.map((f) => f()).join(","));

function findClosure() {
  const out = [];
  for (let i = 0; i < 5; i++) {
    out.push(() => i);
    if (i === 1) return out;
  }
  return out;
}
console.log(findClosure().map((f) => f()).join(","));
`);
  assert.equal(res.ok, true, `Unexpected error: ${JSON.stringify(res.error)}`);
  assert.equal(res.stdout, "0 0,1,2 1,2\n0,1\n");
});

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
