import { LESSONS } from "@/data/lessons";
import { ALGORITHMS } from "@/engine/algorithms";
import { LANGUAGES } from "@/engine/languages";

export interface SearchItem { id: string; type: "Lesson" | "Algorithm" | "Language" | "Concept" | "Page"; title: string; subtitle: string; href: string; keywords: string }

const CONCEPTS: SearchItem[] = [
  { id: "c-callstack", type: "Concept", title: "What happens when a function is called?", subtitle: "Watch a stack frame being created and removed", href: "/learn/py-functions", keywords: "function call stack frame arguments parameters return what happens when a function is called" },
  { id: "c-memory", type: "Concept", title: "What is stored in memory when I create a list?", subtitle: "Variables, references and heap objects", href: "/learn/py-lists", keywords: "memory list heap reference array stored create" },
  { id: "c-recursion", type: "Concept", title: "How does recursion work?", subtitle: "The call tree and the base case", href: "/algorithms/factorial", keywords: "recursion recursive base case call tree" },
  { id: "c-binary", type: "Concept", title: "How does binary search work?", subtitle: "Halving a sorted array", href: "/algorithms/binary-search", keywords: "binary search sorted halve middle" },
  { id: "c-loop", type: "Concept", title: "How does a for loop work?", subtitle: "Iterations, the loop variable and range()", href: "/learn/py-loops", keywords: "loop for iteration range repeat" },
  { id: "c-heap", type: "Concept", title: "How does a heap work?", subtitle: "Heap sort builds a max-heap", href: "/algorithms/heap-sort", keywords: "heap priority max-heap binary heap" },
  { id: "c-hash", type: "Concept", title: "How does a dictionary / hash table work?", subtitle: "Key-value lookups in Python", href: "/learn/py-dictionaries", keywords: "hash table hashmap dictionary dict key value" },
  { id: "c-exceptions", type: "Concept", title: "How do I handle errors?", subtitle: "try / except step by step", href: "/learn/py-exceptions", keywords: "error exception try catch except handle" },
  { id: "c-dp", type: "Concept", title: "Why is naive Fibonacci slow?", subtitle: "Repeated subproblems in the call tree", href: "/algorithms/fibonacci", keywords: "dynamic programming memoization fibonacci slow repeated" },
];
const PAGES: SearchItem[] = [
  { id: "p-studio", type: "Page", title: "Code Studio", subtitle: "Write, run and step through your own code", href: "/studio", keywords: "editor ide playground run code studio" },
  { id: "p-algos", type: "Page", title: "Algorithm Lab", subtitle: "Sorting, searching, graphs and more", href: "/algorithms", keywords: "algorithms visualizer lab" },
  { id: "p-learn", type: "Page", title: "Learning paths", subtitle: "Structured lessons and progress", href: "/learn", keywords: "lessons paths curriculum learn" },
  { id: "p-dash", type: "Page", title: "Dashboard", subtitle: "Continue learning and track progress", href: "/dashboard", keywords: "dashboard progress streak" },
];

export const SEARCH_INDEX: SearchItem[] = [
  ...CONCEPTS,
  ...LESSONS.map((l): SearchItem => ({ id: l.id, type: "Lesson", title: l.title, subtitle: `${l.language === "python" ? "Python" : "JavaScript"} · ${l.summary}`, href: `/learn/${l.id}`, keywords: `${l.keywords.join(" ")} ${l.language} ${l.level}` })),
  ...ALGORITHMS.map((a): SearchItem => ({ id: a.id, type: "Algorithm", title: a.name, subtitle: `${a.category} · ${a.summary}`, href: `/algorithms/${a.id}`, keywords: `${a.category} ${a.keyIdea} ${a.id.replace(/-/g, " ")} ${a.complexity.worst}` })),
  ...LANGUAGES.map((l): SearchItem => ({ id: l.id, type: "Language", title: l.name, subtitle: l.status === "ready" ? "Open in Code Studio" : "Planned - not executable yet", href: l.status === "ready" ? `/studio?lang=${l.id}` : `/studio`, keywords: `${l.name} language programming` })),
  ...PAGES,
];

const STOP = new Set(["what", "is", "how", "does", "do", "the", "a", "an", "when", "i", "work", "works", "in", "of", "to", "my", "create", "are", "and", "it", "happens"]);
const tokens = (s: string) => s.toLowerCase().split(/[^a-z0-9+#]+/).filter((t) => t && !STOP.has(t));

export function search(query: string, limit = 8): SearchItem[] {
  const q = tokens(query);
  if (!q.length) return [];
  return SEARCH_INDEX.map((it) => {
    const title = it.title.toLowerCase(), kw = it.keywords.toLowerCase(), sub = it.subtitle.toLowerCase();
    let score = 0;
    for (const t of q) {
      if (title.includes(t)) score += title.startsWith(t) ? 6 : 4;
      if (kw.includes(t)) score += 2;
      if (sub.includes(t)) score += 1;
    }
    if (it.type === "Concept" && score > 0) score += 1;
    return { it, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.it);
}
