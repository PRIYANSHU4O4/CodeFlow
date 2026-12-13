import { runPython } from "../src/engine/languages/python/interpreter";
const tests: Record<string,string> = {
t1: "x = 10\ny = 20\nz = x + y\nprint(z)\n",
t2: "for i in range(3):\n    print(i)\n",
t3: 'x = 15\nif x > 10:\n    print("Greater")\nelse:\n    print("Smaller")\n',
t4: "def multiply(a, b):\n    return a * b\nresult = multiply(4, 5)\nprint(result)\n",
t5: "numbers = [5, 3, 8, 1]\nnumbers.append(7)\nnumbers[0] = 99\nprint(numbers, len(numbers))\nd = {'a': 1}\nd['b'] = 2\nprint(d, f'{3.14159:.2f} {numbers[1]!r}')\n",
t6: "def fact(n):\n    if n <= 1:\n        return 1\n    return n * fact(n - 1)\nprint(fact(5), fact(25))\nclass A:\n    def __init__(self, v):\n        self.v = v\n    def get(self):\n        return self.v\na = A(3)\nprint(a.get())\ntry:\n    1/0\nexcept ZeroDivisionError as e:\n    print('caught', e)\nprint([x*x for x in range(5) if x%2==0], sorted([3,1,2], reverse=True))\n",
t7: "x = 5\nprint(y)\n",
t8: "for i in range(3)\n    print(i)\n",
t9: "i = 0\nwhile True:\n    i += 1\n",
t10: "words = ['a','b']\nfor i, w in enumerate(words):\n    print(i, w)\nprint('-'.join(words), 7//2, 7/2, 2**100, -7%3)\n",
};
for (const [k, code] of Object.entries(tests)) {
  const r = runPython(code);
  console.log("==", k, "ok:", r.ok, "steps:", r.snapshots.length, "err:", JSON.stringify(r.error), r.truncated ?? "");
  console.log(JSON.stringify(r.stdout));
  if (k==='t1'||k==='t4') for (const s of r.snapshots) console.log(s.step, s.line, s.event, "|", s.explain.beginner, "|", s.frames.map(f=>f.name+":"+f.vars.map(v=>v.name+"="+v.val.text).join(",")).join(" ; "));
}
