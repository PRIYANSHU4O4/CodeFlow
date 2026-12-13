import assert from "node:assert/strict";
import { analyzePythonScopes, runPython } from "../src/engine/languages/python/interpreter";
import { parsePython } from "../src/engine/languages/python/parser";

type CaseResult = {
  name: string;
  status: "PASS" | "FAIL" | "UNSUPPORTED";
  expectedPython: string;
  actual: string;
  detail?: string;
};

const results: CaseResult[] = [];

function recordCase(
  name: string,
  expectedPython: string,
  fn: () => string,
): void {
  try {
    const actual = fn();
    results.push({ name, status: "PASS", expectedPython, actual });
    console.log(`PASS: ${name}`);
  } catch (err: any) {
    const detail = err?.message ? String(err.message) : String(err);
    results.push({
      name,
      status: "FAIL",
      expectedPython,
      actual: detail,
      detail: err?.stack ?? detail,
    });
    console.error(`FAIL: ${name} -> ${detail}`);
  }
}

function expectStdout(code: string, expectedStdout: string): string {
  const res = runPython(code);
  assert.equal(
    res.ok,
    true,
    `Expected ok=true, got error=${JSON.stringify(res.error)} stdout=${JSON.stringify(res.stdout)}`,
  );
  assert.equal(
    res.stdout,
    expectedStdout,
    `Expected stdout=${JSON.stringify(expectedStdout)}, got ${JSON.stringify(res.stdout)}`,
  );
  return `ok=true, stdout=${JSON.stringify(res.stdout)}`;
}

function expectError(code: string, expectedType: string): string {
  const res = runPython(code);
  assert.equal(
    res.ok,
    false,
    `Expected error ${expectedType}, got ok=true stdout=${JSON.stringify(res.stdout)}`,
  );
  assert.ok(res.error, "Expected res.error to be defined");
  assert.equal(
    res.error.type,
    expectedType,
    `Expected error type ${expectedType}, got ${res.error.type} (${res.error.message})`,
  );
  return `ok=false, error=${res.error.type}: ${res.error.message}`;
}

// --- Comprehensions ---

recordCase(
  "01. First comprehension iterable evaluates in enclosing scope with shadowed target name",
  "stdout: '[10, 20, 30] [1, 2, 3] ([40, 50], [4, 5])\\n'",
  () =>
    expectStdout(
      `
x = [1, 2, 3]
res_mod = [x * 10 for x in x]
def f():
    x = [4, 5]
    return [x * 10 for x in x], x
print(res_mod, x, f())
`,
      "[10, 20, 30] [1, 2, 3] ([40, 50], [4, 5])\n",
    ),
);

recordCase(
  "02. Later generator iterable accesses earlier comprehension target without touching enclosing variable",
  "stdout: '[1, 2, 3] [99]\\n'",
  () =>
    expectStdout(
      `
row = [99]
rows = [[1, 2], [3]]
print([v for row in rows for v in row], row)
`,
      "[1, 2, 3] [99]\n",
    ),
);

recordCase(
  "03. Nested comprehensions access outer comprehension variables and keep distinct scope metadata",
  "stdout: '[[11, 21], [12, 22]]\\n[[1, 2], [3]]\\n' and distinct scopeMap locals for outer/inner Comp",
  () => {
    const out = expectStdout(
      `
print([[x + y for y in [10, 20]] for x in [1, 2]])
print([[y for y in row] for row in [[1, 2], [3]]])
`,
      "[[11, 21], [12, 22]]\n[[1, 2], [3]]\n",
    );
    const ast = parsePython("res = [[y for y in [x]] for x in [10, 20]]\n");
    const scopes = analyzePythonScopes(ast);
    const outerComp = ast.body[0].value;
    const innerComp = outerComp.elt;
    assert.deepEqual([...(scopes.get(outerComp)?.locals ?? [])], ["x"]);
    assert.deepEqual([...(scopes.get(innerComp)?.locals ?? [])], ["y"]);
    return out;
  },
);

recordCase(
  "04. Comprehension targets do not leak into surrounding function",
  "existing local preserved ('([1, 2], 100)\\n') and unshadowed target raises NameError after comp",
  () => {
    const out1 = expectStdout(
      `
def f1():
    y = 100
    res = [y for y in [1, 2]]
    return res, y
print(f1())
`,
      "([1, 2], 100)\n",
    );
    const out2 = expectError(
      `
def f2():
    res = [z for z in [1, 2]]
    return z
f2()
`,
      "NameError",
    );
    return `${out1}; ${out2}`;
  },
);

recordCase(
  "05. Comprehension with attribute or subscript target evaluates receiver and index correctly",
  "stdout: '[10, 20] 20 [30, 40] {\\'k\\': 40} ([55, 66], [66])\\n'",
  () =>
    expectStdout(
      `
class Box:
    pass
b = Box()
d = {}
r1 = [b.x for b.x in [10, 20]]
r2 = [d["k"] for d["k"] in [30, 40]]
def f():
    idx = 0
    arr = [0]
    r3 = [arr[idx] for arr[idx] in [55, 66]]
    return r3, arr
print(r1, b.x, r2, d, f())
`,
      "[10, 20] 20 [30, 40] {'k': 40} ([55, 66], [66])\n",
    ),
);

// --- Classes and closures ---

recordCase(
  "06. Class nested inside function uses nonlocal to update enclosing function variable",
  "stdout: '20\\n'",
  () =>
    expectStdout(
      `
def outer():
    x = 10
    class C:
        nonlocal x
        x = 20
    return x
print(outer())
`,
      "20\n",
    ),
);

recordCase(
  "07. Method in class nested inside function reads enclosing function variable",
  "stdout: \"('from-outer', 'from-class')\\n\"",
  () =>
    expectStdout(
      `
def outer():
    x = "from-outer"
    class C:
        x = "from-class"
        def get_x(self):
            return x
    return C().get_x(), C.x
print(outer())
`,
      "('from-outer', 'from-class')\n",
    ),
);

recordCase(
  "08. Method cannot resolve a name exclusively defined in its class namespace as a free variable",
  "raises NameError",
  () =>
    expectError(
      `
class C:
    only_in_class = 42
    def m(self):
        return only_in_class
C().m()
`,
      "NameError",
    ),
);

recordCase(
  "09. Class-body global declaration reads and writes module variable",
  "stdout: '10 99\\n'",
  () =>
    expectStdout(
      `
g = 10
class C:
    global g
    read_val = g
    g = 99
print(C.read_val, g)
`,
      "10 99\n",
    ),
);

recordCase(
  "10. Class-body nonlocal declaration updates correct enclosing function variable",
  "stdout: '51\\n'",
  () =>
    expectStdout(
      `
def top():
    val = 1
    def mid():
        other = 2
        class C:
            nonlocal val
            val = val + 50
        return other
    mid()
    return val
print(top())
`,
      "51\n",
    ),
);

recordCase(
  "11. Method default argument accesses class attribute defined earlier in class body during class execution",
  "stdout: '123\\n'",
  () =>
    expectStdout(
      `
class C:
    only_in_class = 123
    def m(self, a=only_in_class):
        return a
print(C().m())
`,
      "123\n",
    ),
);

const passCount = results.filter((r) => r.status === "PASS").length;
const failCount = results.filter((r) => r.status === "FAIL").length;
const unsupportedCount = results.filter((r) => r.status === "UNSUPPORTED").length;

console.log(
  `\nSummary: ${passCount} passed, ${failCount} failed, ${unsupportedCount} unsupported (total ${results.length})`,
);

if (failCount > 0) {
  console.log("\nFailure details:");
  for (const r of results) {
    if (r.status === "FAIL") {
      console.log(`- ${r.name}`);
      console.log(`  Expected: ${r.expectedPython}`);
      console.log(`  Actual:   ${r.actual}`);
    }
  }
  process.exit(1);
}
