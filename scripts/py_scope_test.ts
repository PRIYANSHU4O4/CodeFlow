import assert from "node:assert/strict";
import { analyzePythonScopes, runPython } from "../src/engine/languages/python/interpreter";
import { parsePython } from "../src/engine/languages/python/parser";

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

function runOk(code: string): string {
  const res = runPython(code);
  assert.equal(
    res.ok,
    true,
    `Expected ok=true, got error=${JSON.stringify(res.error)} stdout=${JSON.stringify(res.stdout)}`,
  );
  return res.stdout;
}

function runErr(code: string, expectedType: string, msgSubstr?: string): void {
  const res = runPython(code);
  assert.equal(res.ok, false, `Expected error ${expectedType}, but execution succeeded with stdout=${JSON.stringify(res.stdout)}`);
  assert.ok(res.error, "Expected res.error to be defined");
  assert.equal(
    res.error.type,
    expectedType,
    `Expected error type ${expectedType}, got ${res.error.type} (${res.error.message})`,
  );
  if (msgSubstr) {
    assert.ok(
      res.error.message.includes(msgSubstr),
      `Expected error message to include ${JSON.stringify(msgSubstr)}, got ${JSON.stringify(res.error.message)}`,
    );
  }
}

function runPreExecSyntaxErr(code: string, expectedLine?: number): void {
  const res = runPython(code);
  assert.equal(res.ok, false, `Expected pre-execution SyntaxError, got ok=true stdout=${JSON.stringify(res.stdout)}`);
  assert.equal(res.snapshots.length, 0, `Expected 0 snapshots (rejected before execution), got ${res.snapshots.length}`);
  assert.equal(res.stdout, "", `Expected no stdout before execution, got ${JSON.stringify(res.stdout)}`);
  assert.ok(res.error, "Expected res.error to be defined");
  assert.equal(res.error.type, "SyntaxError", `Expected SyntaxError, got ${res.error.type} (${res.error.message})`);
  if (expectedLine !== undefined) {
    assert.equal(res.error.line, expectedLine, `Expected error on line ${expectedLine}, got ${res.error.line}`);
  }
}

// --- Core 15-case scope regression matrix ---

test("01. Local assignment and ordinary global read", () => {
  const out = runOk(`
x = 10
def f():
    y = x + 5
    return y
def g():
    x = 99
    return x
print(f())
print(g())
print(x)
`);
  assert.equal(out, "15\n99\n10\n");
});

test("02. Global assignment and augmented assignment", () => {
  const out = runOk(`
count = 1
def inc():
    global count
    count += 4
def reset():
    global count
    count = 100
inc()
print(count)
reset()
print(count)
`);
  assert.equal(out, "5\n100\n");
});

test("03. Nested closure read across scopes", () => {
  const out = runOk(`
x = "global"
def outer():
    x = "outer"
    def inner():
        return x
    return inner()
print(outer())
print(x)
`);
  assert.equal(out, "outer\nglobal\n");
});

test("04. Nonlocal assignment", () => {
  const out = runOk(`
def outer():
    x = 10
    def inner():
        nonlocal x
        x = 20
        x += 5
    inner()
    return x
print(outer())
`);
  assert.equal(out, "25\n");
});

test("05. Nonlocal skipping intermediate function scope", () => {
  const out = runOk(`
def top():
    x = 1
    def mid():
        y = 2
        def bot():
            nonlocal x
            x = 99
        bot()
        return y
    mid()
    return x
print(top())
`);
  assert.equal(out, "99\n");
});

test("06. Late-binding closure in loop and post-definition assignment", () => {
  const out = runOk(`
def make():
    def inner():
        return x
    x = 42
    return inner
fn = make()
print(fn())

funcs = []
for i in range(3):
    def f():
        return i
    funcs.append(f)
print(funcs[0](), funcs[1](), funcs[2]())
`);
  assert.equal(out, "42\n2 2 2\n");
});

test("07. Class-scope skipping for method free-variable lookup", () => {
  const out = runOk(`
x = "global-x"
class Box:
    x = "class-x"
    def get_x(self):
        return x
print(Box().get_x())
print(Box.x)
`);
  assert.equal(out, "global-x\nclass-x\n");
});

test("08. Comprehension isolation at module and function scope", () => {
  const out = runOk(`
x = [1, 2, 3]
res_mod = [x for x in x]
print(res_mod)
print(x)

def f():
    x = [10, 20]
    res = [x * 2 for x in x]
    return res, x

r, after = f()
print(r)
print(after)
`);
  assert.equal(out, "[1, 2, 3]\n[1, 2, 3]\n[20, 40]\n[10, 20]\n");
});

test("09. Read before local assignment raises UnboundLocalError", () => {
  runErr(
    `
x = 10
def f():
    print(x)
    x = 20
f()
`,
    "UnboundLocalError",
  );
});

test("10. Augmented assignment before local initialization raises UnboundLocalError", () => {
  runErr(
    `
x = 10
def f():
    x += 1
f()
`,
    "UnboundLocalError",
  );
});

test("11. Unreachable local assignment and unreachable del mark name local", () => {
  runErr(
    `
x = 10
def f():
    if False:
        x = 5
    return x
f()
`,
    "UnboundLocalError",
  );
  runErr(
    `
x = 10
def g():
    if False:
        del x
    return x
g()
`,
    "UnboundLocalError",
  );
});

test("12. Conditional global applies function-wide and nested nonlocal assigned after def", () => {
  const out = runOk(`
x = 1
def f(flag):
    if False:
        global x
    if flag:
        x = 77
f(True)
print(x)

def outer():
    def inner():
        nonlocal val
        val = 88
    val = 10
    inner()
    return val
print(outer())
`);
  assert.equal(out, "77\n88\n");
});

test("13. Nonlocal validation rejects global-only, missing, and module-level bindings", () => {
  runErr(
    `
x = 10
def f():
    nonlocal x
`,
    "SyntaxError",
    "no binding for nonlocal 'x' found",
  );
  runErr(
    `
def outer():
    def inner():
        nonlocal missing
`,
    "SyntaxError",
    "no binding for nonlocal 'missing' found",
  );
  runErr(
    `
nonlocal z
`,
    "SyntaxError",
    "nonlocal declaration not allowed at module level",
  );
});

test("14. Parameter and global/nonlocal conflict errors", () => {
  runErr(
    `
def f(a):
    global a
`,
    "SyntaxError",
    "parameter and global",
  );
  runErr(
    `
def outer():
    a = 1
    def inner(a):
        nonlocal a
`,
    "SyntaxError",
    "parameter and nonlocal",
  );
  runErr(
    `
def outer():
    a = 1
    def inner():
        global a
        nonlocal a
`,
    "SyntaxError",
    "nonlocal and global",
  );
});

test("15. Global/nonlocal declaration-order errors including class bodies", () => {
  runErr(
    `
x = 1
def f():
    print(x)
    global x
`,
    "SyntaxError",
    "used prior to global declaration",
  );
  runErr(
    `
x = 1
def f():
    x = 2
    global x
`,
    "SyntaxError",
    "assigned to before global declaration",
  );
  runErr(
    `
def outer():
    x = 1
    def inner():
        y = x
        nonlocal x
`,
    "SyntaxError",
    "used prior to nonlocal declaration",
  );
  runErr(
    `
x = 1
class C:
    y = x
    global x
`,
    "SyntaxError",
    "used prior to global declaration",
  );
});

test("16. Global, nonlocal, and local deletion semantics", () => {
  const out = runOk(`
g = 50
def del_global():
    global g
    del g

del_global()

def outer():
    x = 10
    def rem():
        nonlocal x
        del x
    rem()
    return "deleted"

print(outer())

def local_del():
    a = 5
    del a
    a = 9
    return a

print(local_del())
`);
  assert.equal(out, "deleted\n9\n");

  runErr(
    `
g = 50
def del_global():
    global g
    del g
del_global()
print(g)
`,
    "NameError",
  );

  runErr(
    `
def outer():
    x = 10
    def rem():
        nonlocal x
        del x
    rem()
    return x
outer()
`,
    "UnboundLocalError",
  );
});

test("17. Lambda defaults and class bases evaluated in enclosing scope", () => {
  const out = runOk(`
x = 100
def make_fn():
    x = 7
    fn = lambda a, b=x: (a, b, x)
    return fn
f = make_fn()
print(f(3))

class Base:
    tag = "base-tag"

def build_class():
    class Base:
        tag = "local-base"
    class Sub(Base):
        pass
    return Sub.tag

print(build_class())
`);
  assert.equal(out, "(3, 7, 7)\nlocal-base\n");
});

// --- Additional 6 design-review cases ---

test("18. Three-level nested global without outer shadow", () => {
  const out = runOk(`
x = "module"
def outer():
    def middle():
        global x
        def inner():
            return x
        return inner()
    return middle()
print(outer())
`);
  assert.equal(out, "module\n");
});

test("19. Three-level nested global WITH outer lexical shadow must resolve to module", () => {
  const out = runOk(`
x = "module"
def outer():
    x = "outer"
    def middle():
        global x
        def inner():
            return x
        return inner()
    return middle()
print(outer())
`);
  assert.equal(out, "module\n");
});

test("20. Enclosing nonlocal declaration followed by inner free-variable read", () => {
  const out = runOk(`
def outer():
    x = "outer"
    def middle():
        nonlocal x
        def inner():
            return x
        return inner()
    return middle()
print(outer())
`);
  assert.equal(out, "outer\n");
});

test("21. Nonlocal blocked by intermediate global declaration", () => {
  runErr(
    `
x = 1
def outer():
    x = 2
    def middle():
        global x
        def inner():
            nonlocal x
            return x
        return inner()
    return middle()
`,
    "SyntaxError",
    "no binding for nonlocal 'x' found",
  );
});

test("22. Uninitialized enclosing local referenced by closure raises NameError", () => {
  runErr(
    `
def outer():
    def inner():
        return x
    res = inner()
    x = 10
    return res
outer()
`,
    "NameError",
    "free variable",
  );
});

test("23. Exhaustive traversal of all 21 expression AST node types and non-read fields", () => {
  // Verify every expression child read triggers declaration-order SyntaxError when used before global x.
  const readCases: Array<[string, string]> = [
    ["Name", "y = x"],
    ["FStr", 'y = f"{x}"'],
    ["IfExp-test", "y = 1 if x else 2"],
    ["IfExp-body", "y = x if True else 2"],
    ["IfExp-orelse", "y = 1 if False else x"],
    ["BoolOp", "y = True and x"],
    ["UnaryOp", "y = -x"],
    ["Compare-left", "y = x < 5"],
    ["Compare-comp", "y = 1 < x"],
    ["BinOp", "y = 1 + x"],
    ["Call-func", "y = x()"],
    ["Call-arg", "y = fn(x)"],
    ["Call-kwarg-value", "y = fn(k=x)"],
    ["Starred", "y = fn(*x)"],
    ["Subscript-value", "y = x[0]"],
    ["Subscript-slice", "y = arr[x]"],
    ["Slice-lower", "y = arr[x:2:1]"],
    ["Slice-upper", "y = arr[0:x:1]"],
    ["Slice-step", "y = arr[0:2:x]"],
    ["Attribute-value", "y = x.attr"],
    ["List", "y = [1, x]"],
    ["Tuple", "y = (1, x)"],
    ["Set", "y = {1, x}"],
    ["Dict-key", "y = {x: 1}"],
    ["Dict-val", 'y = {"k": x}'],
    ["Lambda-default", "y = lambda a=x: a"],
    ["Comp-first-iter", "y = [i for i in x]"],
    ["Lambda-body-inner", "y = lambda a: x\n    global x"],
  ];

  // For Lambda-body-inner we expect no error from outer global, wait - let's test the outer cases separately!
  for (const [label, stmt] of readCases) {
    if (label === "Lambda-body-inner") {
      // Lambda body has its own scope, so referencing x in lambda body must NOT trigger outer global error
      const okRes = runOk(`
x = 10
def f():
    y = lambda a: x
    global x
    return y(1)
print(f())
`);
      assert.equal(okRes, "10\n", `Lambda body should have its own scope`);
      continue;
    }

    const code = `
x = 1
def f():
    ${stmt}
    global x
`;
    runErr(code, "SyntaxError", "used prior to global declaration");
  }

  // Non-variable fields: Attribute.attr and Call.kwargs[].name must NOT count as variable reads of `x`.
  const nonReadOk = runOk(`
class Obj:
    x = 11
def accept(x=0):
    return x
o = Obj()
g_x = 99
def test():
    a = o.x
    b = accept(x=7)
    global g_x
    return a, b, g_x
print(test())

x = 42
def test_same_name_labels():
    a = o.x
    b = accept(x=5)
    global x
    return a, b, x
print(test_same_name_labels())
`);
  assert.equal(nonReadOk, "(11, 7, 99)\n(11, 5, 42)\n");

  // Num, Str, Const leaf nodes inside nested scopes analyze cleanly
  const leafOk = runOk(`
def leaves():
    return (123, "abc", True, False, None)
print(leaves())
`);
  assert.equal(leafOk, "(123, 'abc', True, False, None)\n");
});

test("24. Comprehension inner expressions analyze cleanly and isolate target", () => {
  const out = runOk(`
def f():
    matrix = [[1, 2], [3, 4]]
    flat = [cell for row in matrix for cell in row if cell > 1]
    kv = {k: k * 10 for k in [1, 2]}
    return flat, kv
print(f())
`);
  assert.equal(out, "([2, 3, 4], {1: 10, 2: 20})\n");
});

test("25. Unknown AST expression node is explicitly rejected by analyzePythonScopes", () => {
  const ast = parsePython("x = 1\n");
  ast.body.push({
    type: "ExprStmt",
    line: 2,
    value: { type: "UnknownExprNode", line: 2 },
  });
  assert.throws(() => analyzePythonScopes(ast), /UnknownExprNode.*line 2/);
});

test("26. Unknown AST statement node is explicitly rejected by analyzePythonScopes", () => {
  const ast = parsePython("x = 1\n");
  ast.body.push({
    type: "UnknownStmtNode",
    line: 3,
  });
  assert.throws(() => analyzePythonScopes(ast), /UnknownStmtNode.*line 3/);
});

// --- Target validation & alignment regression tests ---

test("27. Invalid assignment targets rejected before execution (dead code & uncalled functions)", () => {
  const cases = [
    'print("ran")\nif False:\n    1 = 2\n',
    'print("ran")\ndef f():\n    f() = 1\n',
    'print("ran")\ndef f():\n    a + b = 1\n',
    'print("ran")\ndef f():\n    "lit" = 1\n',
    'print("ran")\ndef f():\n    True = 1\n',
    'print("ran")\ndef f():\n    (a, (b, 1)) = (1, (2, 3))\n',
    'print("ran")\ndef f():\n    1: int = 2\n',
    'print("ran")\nif False:\n    [x for x in [1]] = 2\n',
  ];
  for (const code of cases) {
    runPreExecSyntaxErr(code, 3);
  }
});

test("28. Invalid augmented-assignment targets rejected before execution (including tuple/list)", () => {
  const cases = [
    'print("ran")\nif False:\n    (a, b) += 1\n',
    'print("ran")\ndef f():\n    [a, b] += 1\n',
    'print("ran")\ndef f():\n    1 += 2\n',
    'print("ran")\ndef f():\n    f() += 1\n',
    'print("ran")\nif False:\n    x + y += 1\n',
  ];
  for (const code of cases) {
    runPreExecSyntaxErr(code, 3);
  }
});

test("29. Invalid deletion targets rejected before execution in dead code & uncalled functions", () => {
  const cases = [
    'print("ran")\nif False:\n    del 1\n',
    'print("ran")\nif False:\n    del "abc"\n',
    'print("ran")\ndef f():\n    del True\n',
    'print("ran")\ndef f():\n    del f()\n',
    'print("ran")\nif False:\n    del (a + b)\n',
    'print("ran")\ndef f():\n    del a, (b, f())\n',
  ];
  for (const code of cases) {
    runPreExecSyntaxErr(code, 3);
  }
});

test("30. Invalid loop and comprehension targets rejected before execution even on empty iterables", () => {
  const cases = [
    'print("ran")\nfor 1 in []:\n    pass\n',
    'print("ran")\ndef f():\n    for f() in []:\n        pass\n',
    'print("ran")\nif False:\n    for (a, a + b) in []:\n        pass\n',
    'print("ran")\nxs = [0 for 1 in []]\n',
    'print("ran")\ndef f():\n    return [0 for f() in []]\n',
    'print("ran")\nif False:\n    r = {k: 1 for k + 1 in []}\n',
  ];
  for (const code of cases) {
    runPreExecSyntaxErr(code);
  }
});

test("31. Valid recursive tuple/list assignment and deletion", () => {
  const out = runOk(`
class Box:
    pass

def run_test():
    b = Box()
    b.attr = "v"
    arr = [10, 20]
    x, (y, [z, b.x]) = (1, (2, [3, 4]))
    del x, (y, [z, b.attr, arr[0]])
    return b.x, arr

print(run_test())
`);
  assert.equal(out, "(4, [20])\n");

  runErr(
    `
def check_deleted():
    x, [y] = (1, [2])
    del (x, [y])
    return y
check_deleted()
`,
    "UnboundLocalError",
  );
});

test("32. Valid attribute & subscript targets across assign, augassign, loops, comps, and del", () => {
  const out = runOk(`
class Holder:
    def __init__(self):
        self.val = 0
        self.items = []

h = Holder()
arr = [10, 20, 30]
d = {"k": 1}

h.val = 5
h.val += 3
arr[1] = 25
arr[1] += 5
d["k"] += 4

loop_vals = []
for h.val in [7, 8]:
    loop_vals.append(h.val)

for arr[0] in [100, 200]:
    pass

comp_attr = [h.val * 2 for h.val in [2, 3]]
comp_sub = [d["k"] + 1 for d["k"] in [10, 20]]

a = 99
del h.val
del arr[2]
del a, h.items

print(loop_vals, arr, d, comp_attr, comp_sub)
`);
  assert.equal(out, "[7, 8] [200, 30] {'k': 20} [4, 6] [11, 21]\n");

  // Deleting a missing attribute raises AttributeError
  runErr(
    `
class C:
    pass
c = C()
del c.missing
`,
    "AttributeError",
  );
});

test("33. Correct scope binding and read tracking for attribute/subscript targets", () => {
  const out = runOk(`
attr = "global-attr"
class Box:
    pass
obj = Box()

def f():
    obj.attr = 123
    global attr
    return attr, obj.attr

def g():
    del obj.attr
    global attr
    return attr

print(f())
print(g())

arr = [0]
def h():
    for obj.attr in [1, 2]:
        pass
    global attr
    return obj.attr, attr

print(h())
`);
  assert.equal(out, "('global-attr', 123)\nglobal-attr\n(2, 'global-attr')\n");

  // Receiver & index expressions in Attribute/Subscript targets ARE variable reads
  runErr(
    `
obj = 1
def bad_attr_read():
    obj.x = 1
    global obj
`,
    "SyntaxError",
    "used prior to global declaration",
  );

  runErr(
    `
idx = 0
arr = [1]
def bad_sub_read():
    arr[idx] = 2
    global idx
`,
    "SyntaxError",
    "used prior to global declaration",
  );

  runErr(
    `
obj = 1
def bad_del_attr_read():
    del obj.x
    global obj
`,
    "SyntaxError",
    "used prior to global declaration",
  );

  // Recursive del (a, obj.attr) binds a locally (UnboundLocalError in dead code) and triggers declaration order error
  runErr(
    `
a = 5
class C:
    x = 1
c = C()
def dead_del():
    if False:
        del (a, c.x)
    return a
dead_del()
`,
    "UnboundLocalError",
  );

  runErr(
    `
a = 5
class C:
    x = 1
c = C()
def order_del():
    del (a, c.x)
    global a
`,
    "SyntaxError",
    "assigned to before global declaration",
  );
});

// --- Augmented-assignment order, list identity & subscript deletion tests ---

test("34. List subscript deletion validates index types, bounds, and preserves dict deletion", () => {
  const out = runOk(`
lst = [10, 20, 30, 40]
del lst[1]
del lst[-1]
print(lst)

bad_types = []
for idx in ["abc", None, 1.5]:
    try:
        del lst[idx]
    except TypeError:
        bad_types.append("TypeError")

try:
    del lst[0:1]
except TypeError:
    bad_types.append("SliceTypeError")

print(bad_types)
print(lst)

oob = []
for idx in [99, -99]:
    try:
        del lst[idx]
    except IndexError:
        oob.append("IndexError")
print(oob)
print(lst)

d = {"a": 1, "b": 2}
del d["a"]
try:
    del d["missing"]
except KeyError:
    print("KeyError", d)
`);
  assert.equal(
    out,
    "[10, 30]\n['TypeError', 'TypeError', 'TypeError', 'SliceTypeError']\n[10, 30]\n['IndexError', 'IndexError']\n[10, 30]\nKeyError {'b': 2}\n",
  );
});

test("35. Augmented-assignment evaluation order, single evaluation, and failure safety", () => {
  const out = runOk(`
log = []

def side_effect():
    log.append("RHS_RAN")
    return 1

# Name target read failure prevents RHS execution
try:
    missing_var += side_effect()
except NameError:
    log.append("NameError")

def unbound_local():
    x += side_effect()
    x = 1

try:
    unbound_local()
except UnboundLocalError:
    log.append("UnboundLocalError")

class Box:
    def __init__(self):
        self.v = 10

b = Box()
def get_recv():
    log.append("recv")
    return b

def get_rhs_attr():
    log.append("rhs_attr")
    return 5

get_recv().v += get_rhs_attr()
log.append(b.v)

# Attribute read failure prevents RHS execution
class Empty:
    pass
e = Empty()
def get_empty():
    log.append("empty_recv")
    return e
try:
    get_empty().missing += side_effect()
except AttributeError:
    log.append("AttributeError")

# Subscript receiver and index each evaluate once and before RHS
arr = [100, 200]
def get_arr():
    log.append("arr")
    return arr
def get_idx():
    log.append("idx")
    return 1
def get_rhs_sub():
    log.append("rhs_sub")
    return 23

get_arr()[get_idx()] += get_rhs_sub()
log.append(arr[1])

# Subscript target read failures prevent RHS execution
try:
    arr[99] += side_effect()
except IndexError:
    log.append("IndexError")

d = {"k": 7}
try:
    d["missing"] += side_effect()
except KeyError:
    log.append("KeyError")

# RHS or op failure prevents final write and preserves original value
def boom():
    raise ValueError("fail")

val = 10
try:
    val += boom()
except ValueError:
    pass
try:
    b.v += boom()
except ValueError:
    pass
try:
    arr[0] += boom()
except ValueError:
    pass
try:
    arr[0] += "bad"
except TypeError:
    pass
try:
    d["k"] += boom()
except ValueError:
    pass

print(log)
print(val, b.v, arr, d)
`);
  assert.equal(
    out,
    "['NameError', 'UnboundLocalError', 'recv', 'rhs_attr', 15, 'empty_recv', 'AttributeError', 'arr', 'idx', 'rhs_sub', 223, 'IndexError', 'KeyError']\n10 15 [100, 223] {'k': 7}\n",
  );
});

test("36. List += and *= both mutate in place across Name, Attribute, and Subscript", () => {
  const out = runOk(`
class Holder:
    def __init__(self, lst):
        self.lst = lst

# 1. Name (+=)
a = [1]
alias_name = a
a += [2, 3]
print(a, alias_name, a is alias_name)

# 2. Attribute (+=)
h = Holder([10])
alias_attr = h.lst
h.lst += (20, 30)
print(h.lst, alias_attr, h.lst is alias_attr)

# 3. Subscript (+= list & dict)
outer = [[100]]
alias_list_sub = outer[0]
outer[0] += [200]
print(outer[0], alias_list_sub, outer[0] is alias_list_sub)

d = {"items": ["x"]}
alias_dict_sub = d["items"]
d["items"] += ["y"]
print(d["items"], alias_dict_sub, d["items"] is alias_dict_sub)

# 4. In-place *= across Name, Attribute, and Subscript
orig_n = [1, 2]
keep_n = orig_n
orig_n *= 2
print(orig_n, keep_n, orig_n is keep_n)

h2 = Holder([3, 4])
keep_a = h2.lst
h2.lst *= 2
print(h2.lst, keep_a, h2.lst is keep_a)

box2 = [[5, 6]]
keep_s = box2[0]
box2[0] *= 2
print(box2[0], keep_s, box2[0] is keep_s)

# 5. Ordinary binary * creates a new list and does not mutate aliases
bin_a = [7, 8]
bin_keep = bin_a
bin_a = bin_a * 2
print(bin_a, bin_keep, bin_a is bin_keep)
`);
  assert.equal(
    out,
    "[1, 2, 3] [1, 2, 3] True\n" +
      "[10, 20, 30] [10, 20, 30] True\n" +
      "[100, 200] [100, 200] True\n" +
      "['x', 'y'] ['x', 'y'] True\n" +
      "[1, 2, 1, 2] [1, 2, 1, 2] True\n" +
      "[3, 4, 3, 4] [3, 4, 3, 4] True\n" +
      "[5, 6, 5, 6] [5, 6, 5, 6] True\n" +
      "[7, 8, 7, 8] [7, 8] False\n",
  );
});

test("37. List *= edge cases: 1, 0, -1, True, False, huge multipliers, invalid types, and binary bool *", () => {
  const out = runOk(`
# a *= 1
x1 = [1, 2]
ref1 = x1
x1 *= 1
print(x1, ref1, x1 is ref1)

# a *= 0
x0 = [1, 2]
ref0 = x0
x0 *= 0
print(x0, ref0, x0 is ref0)

# a *= -1
xn = [1, 2]
refn = xn
xn *= -1
print(xn, refn, xn is refn)

# a *= True
xt = [3, 4]
reft = xt
xt *= True
print(xt, reft, xt is reft)

# a *= False
xf = [3, 4]
reff = xf
xf *= False
print(xf, reff, xf is reff)

# Empty list * huge integer and *= huge integer
e1 = []
ref_e1 = e1
e1 *= 10 ** 50
e2 = [] * (10 ** 50)
print(e1, ref_e1, e1 is ref_e1, e2)

# Non-empty list *= huge integer raises OverflowError without mutating list
big = [9, 8]
ref_big = big
try:
    big *= 10 ** 50
except OverflowError:
    print("OverflowError", big, big is ref_big)

# Negative huge integer clears in place
neg_big = [9, 8]
ref_nb = neg_big
neg_big *= -(10 ** 50)
print(neg_big, ref_nb, neg_big is ref_nb)

# Invalid multipliers raise TypeError without mutating list
bad = [5, 6]
ref_bad = bad
errs = []
for m in [1.5, "x", None, [1]]:
    try:
        bad *= m
    except TypeError:
        errs.append("TypeError")
print(errs, bad, bad is ref_bad)

# Ordinary sequence * bool and bool * sequence
print([1, 2] * True, True * [1, 2], [1, 2] * False, False * [1, 2])
print("ab" * True, False * "ab", (1, 2) * True, False * (1, 2))
`);
  assert.equal(
    out,
    "[1, 2] [1, 2] True\n" +
      "[] [] True\n" +
      "[] [] True\n" +
      "[3, 4] [3, 4] True\n" +
      "[] [] True\n" +
      "[] [] True []\n" +
      "OverflowError [9, 8] True\n" +
      "[] [] True\n" +
      "['TypeError', 'TypeError', 'TypeError', 'TypeError'] [5, 6] True\n" +
      "[1, 2] [1, 2] [] []\n" +
      "ab  (1, 2) ()\n",
  );
});

test("38. BigInt list indices and invalid index types preserve list integrity", () => {
  const out = runOk(`
lst = [10, 20, 30]

# Representable indices computed via BigInt arithmetic
i0 = 10 ** 25 - 10 ** 25
i_neg = -(10 ** 25) + 10 ** 25 - 1
print(lst[i0], lst[i_neg])
del lst[i_neg]
print(lst)

# Very large positive and negative BigInt indices raise IndexError, never TypeError or mutation
huge_pos = 10 ** 25
huge_neg = -(10 ** 25)
idx_errs = []

for bad_i in [huge_pos, huge_neg]:
    try:
        _ = lst[bad_i]
    except IndexError:
        idx_errs.append("get")
    try:
        lst[bad_i] = 99
    except IndexError:
        idx_errs.append("set")
    try:
        del lst[bad_i]
    except IndexError:
        idx_errs.append("del")

print(idx_errs, lst)

# Invalid index types still raise TypeError without mutating list
type_errs = []
for bad_t in ["0", None, 1.5]:
    try:
        _ = lst[bad_t]
    except TypeError:
        type_errs.append("get")
    try:
        del lst[bad_t]
    except TypeError:
        type_errs.append("del")

print(type_errs, lst)
`);
  assert.equal(
    out,
    "10 30\n" +
      "[10, 20]\n" +
      "['get', 'set', 'del', 'get', 'set', 'del'] [10, 20]\n" +
      "['get', 'del', 'get', 'del', 'get', 'del'] [10, 20]\n",
  );
});

// --- Import binding & scope tests ---

test("39. Simple, aliased, and ImportFrom bindings", () => {
  const out = runOk(`
import math
print(int(math.sqrt(9)))

import math as m
print(int(m.sqrt(16)))

from math import sqrt
print(int(sqrt(25)))

from math import sqrt as root
print(int(root(36)))
`);
  assert.equal(out, "3\n4\n5\n6\n");

  // `import math as m` binds `m`, not `math`
  runErr(
    `
import math as m
print(math)
`,
    "NameError",
    "math",
  );
});

test("40. Dotted import static classification with and without alias", () => {
  const astNoAlias = parsePython(`
def f():
    import package.module
`);
  const scopesNoAlias = analyzePythonScopes(astNoAlias);
  const fnNoAlias = astNoAlias.body[0];
  const fnNoAliasScope = scopesNoAlias.get(fnNoAlias);
  assert.ok(fnNoAliasScope);
  assert.equal(fnNoAliasScope.locals.has("package"), true);
  assert.equal(fnNoAliasScope.locals.has("package.module"), false);

  const astWithAlias = parsePython(`
def g():
    import package.module as alias
`);
  const scopesWithAlias = analyzePythonScopes(astWithAlias);
  const fnWithAlias = astWithAlias.body[0];
  const fnWithAliasScope = scopesWithAlias.get(fnWithAlias);
  assert.ok(fnWithAliasScope);
  assert.equal(fnWithAliasScope.locals.has("alias"), true);
  assert.equal(fnWithAliasScope.locals.has("package"), false);
  assert.equal(fnWithAliasScope.locals.has("package.module"), false);

  // Runtime scope effect: unaliased dotted import binds top-level name locally before execution
  runErr(
    `
package = "global-pkg"
def f():
    x = package
    import package.module
    return x
f()
`,
    "UnboundLocalError",
  );

  // Declaration-order error uses top-level package name for unaliased dotted import
  runErr(
    `
def f():
    import package.module
    global package
`,
    "SyntaxError",
    "assigned to before global declaration",
  );

  // Aliased dotted import binds only the alias locally; outer `package` stays visible
  const out = runOk(`
package = "global-pkg"
def g(flag):
    if flag:
        import package.module as alias
        return alias
    return package
print(g(False))
`);
  assert.equal(out, "global-pkg\n");

  runErr(
    `
def g():
    import package.module as alias
    global alias
`,
    "SyntaxError",
    "assigned to before global declaration",
  );
});

test("41. Function-local import marks binding local for entire function and works in closures", () => {
  runErr(
    `
math = "outer"
def f():
    v = math
    import math
    return v
f()
`,
    "UnboundLocalError",
  );

  runErr(
    `
def f():
    import math
    global math
`,
    "SyntaxError",
    "assigned to before global declaration",
  );

  const out = runOk(`
def outer():
    import math
    def inner():
        return int(math.sqrt(49))
    return inner()
print(outer())
`);
  assert.equal(out, "7\n");
});

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
