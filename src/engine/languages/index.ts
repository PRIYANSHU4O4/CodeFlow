import type { LanguageAdapter, RunResult } from "../types";
import { runPython } from "./python/interpreter";
import { runJavaScript } from "./javascript/interpreter";

const unsupported = (name: string) => (): RunResult => ({
  ok: false, snapshots: [], stdout: "", durationMs: 0,
  error: { type: "Unsupported", message: `${name} execution is not available yet - no sandboxed runtime or visualization adapter has been implemented for it.`, line: 1, hint: "Switch to Python or JavaScript, which are fully supported." },
});

export const LANGUAGES: LanguageAdapter[] = [
  { id: "python", name: "Python", status: "ready", monacoId: "python", file: "main.py", notes: "CodeFlow tracing interpreter (Python subset: control flow, functions, classes, lists, dicts, sets, strings, exceptions, math/random).", run: runPython },
  { id: "javascript", name: "JavaScript", status: "ready", monacoId: "javascript", file: "main.js", notes: "CodeFlow tracing interpreter (ES2022 subset: let/const, functions, classes, arrays, objects, destructuring, Map/Set).", run: runJavaScript },
  { id: "typescript", name: "TypeScript", status: "planned", monacoId: "typescript", file: "main.ts", notes: "Planned: type-stripping adapter on top of the JavaScript engine.", run: unsupported("TypeScript") },
  { id: "java", name: "Java", status: "planned", monacoId: "java", file: "Main.java", notes: "Planned: needs a sandboxed JVM-subset adapter.", run: unsupported("Java") },
  { id: "c", name: "C", status: "planned", monacoId: "c", file: "main.c", notes: "Planned: needs a sandboxed C interpreter / WASM runtime.", run: unsupported("C") },
  { id: "cpp", name: "C++", status: "planned", monacoId: "cpp", file: "main.cpp", notes: "Planned: needs a sandboxed WASM runtime.", run: unsupported("C++") },
];

export const getLanguage = (id: string) => LANGUAGES.find((l) => l.id === id) ?? LANGUAGES[0];
export const READY_LANGUAGES = LANGUAGES.filter((l) => l.status === "ready");

/** Starter programs per language, used by the Code Studio. */
export const STARTERS: Record<string, { id: string; title: string; code: string }[]> = {
  python: [
    { id: "loop", title: "Loop", code: "for i in range(5):\n    print(i)\n" },
    { id: "bubble", title: "Bubble sort (code)", code: "numbers = [5, 3, 8, 1, 2]\nn = len(numbers)\nfor i in range(n - 1):\n    for j in range(n - i - 1):\n        if numbers[j] > numbers[j + 1]:\n            temp = numbers[j]\n            numbers[j] = numbers[j + 1]\n            numbers[j + 1] = temp\nprint(numbers)\n" },
  ],
  javascript: [
    { id: "loop", title: "Loop", code: "for (let i = 0; i < 5; i++) {\n  console.log(i);\n}\n" },
    { id: "array", title: "Array update", code: "const numbers = [10, 20, 30, 40];\nnumbers[1] = 99;\nnumbers.push(50);\nconsole.log(numbers);\n" },
  ],
};
