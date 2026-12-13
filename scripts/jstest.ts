import { runJavaScript } from "../src/engine/languages/javascript/interpreter";
const tests: Record<string,string> = {
a: "let x = 10;\nlet y = 20;\nconst z = x + y;\nconsole.log(z);\n",
b: "for (let i = 0; i < 3; i++) {\n  console.log(i);\n}\n",
c: "function add(a, b) {\n  return a + b;\n}\nconst r = add(5, 3);\nconsole.log('r', r);\nconst arr = [3,1,2];\narr.push(9);\narr[0] = 7;\nconsole.log(arr, arr.map(v => v * 2));\n",
d: "class A { constructor(v){ this.v = v; } get2(){ return this.v*2; } }\nclass B extends A { constructor(v){ super(v); this.w=1; } get2(){ return super.get2()+1; } }\nconst b = new B(4);\nconsole.log(b.get2(), b);\ntry { null.x } catch (e) { console.log(e.message) }\nconst o = {a:1, b:[1,2]};\nfor (const k of Object.keys(o)) console.log(k);\nconsole.log([].constructor);\n",
e: "console.log(x);\n",
f: "let a = ;\n",
g: "while(true){}\n",
h: "const {p, q=5} = {p: 1}; let [m, ...n] = [1,2,3]; console.log(p,q,m,n, `t${p+q}`);\nlet s = 0; let i = 0; do { s += i; i++ } while (i < 4); console.log(s);\nswitch (s) { case 6: console.log('six'); break; default: console.log('no'); }\n",
};
for (const [k, code] of Object.entries(tests)) {
  const r = runJavaScript(code);
  console.log("==", k, "ok:", r.ok, "steps:", r.snapshots.length, "err:", JSON.stringify(r.error), r.truncated ?? "");
  console.log(JSON.stringify(r.stdout));
  if (k==='a'||k==='b') for (const s of r.snapshots) console.log(s.step, s.line, s.event, "|", s.explain.beginner);
}
