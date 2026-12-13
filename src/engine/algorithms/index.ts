import type { AlgoDef, AlgoInput } from "./types";
import { binarySearch, bubbleSort, heapSort, insertionSort, kadane, linearSearch, mergeSort, prefixSum, quickSort, selectionSort, slidingWindow, twoPointers } from "./arrays";
import { aStar, bfs, bstOps, DEFAULT_GRAPH, dfs, dijkstra, factorialTree, fibonacciTree, linkedListOps, queueOps, stackOps } from "./structures";

export * from "./types";
export { DEFAULT_GRAPH, parseGraph } from "./structures";

const arr = (values: number[], param = 0): AlgoInput => ({ values, param, text: "", start: "A", goal: "F" });
const SORT_IN = [5, 3, 8, 1, 2];
const sortComplexity = (best: string, average: string, worst: string, space: string) => ({ best, average, worst, space });

export const ALGORITHMS: AlgoDef[] = [
  {
    id: "bubble-sort", name: "Bubble Sort", category: "Sorting", level: "Beginner", input: "array", defaults: arr(SORT_IN),
    summary: "Swap neighbouring bars until the biggest values bubble to the end.",
    keyIdea: "Compare neighbours, swap if out of order; after pass k the k largest values are in place.",
    pseudo: ["for i from 0 to n-2:", "  for j from 0 to n-i-2:", "    if a[j] > a[j+1]:", "      swap a[j], a[j+1]", "  (a[n-i-1] is now final; stop early if no swap)", "done"],
    complexity: sortComplexity("O(n)", "O(n²)", "O(n²)", "O(1)"),
    generate: (i) => bubbleSort(i.values),
    python: "numbers = [5, 3, 8, 1, 2]\nn = len(numbers)\nfor i in range(n - 1):\n    for j in range(n - i - 1):\n        if numbers[j] > numbers[j + 1]:\n            temp = numbers[j]\n            numbers[j] = numbers[j + 1]\n            numbers[j + 1] = temp\nprint(numbers)\n",
  },
  {
    id: "selection-sort", name: "Selection Sort", category: "Sorting", level: "Beginner", input: "array", defaults: arr(SORT_IN),
    summary: "Repeatedly select the smallest remaining value and place it at the front.",
    keyIdea: "Scan the unsorted part for the minimum, swap it into position i.",
    pseudo: ["for i from 0 to n-2:", "  min = i", "  for j from i+1 to n-1:", "    if a[j] < a[min]:", "      min = j", "  swap a[i], a[min]", "  a[i] is final", "done"],
    complexity: sortComplexity("O(n²)", "O(n²)", "O(n²)", "O(1)"),
    generate: (i) => selectionSort(i.values),
    python: "numbers = [5, 3, 8, 1, 2]\nn = len(numbers)\nfor i in range(n - 1):\n    smallest = i\n    for j in range(i + 1, n):\n        if numbers[j] < numbers[smallest]:\n            smallest = j\n    temp = numbers[i]\n    numbers[i] = numbers[smallest]\n    numbers[smallest] = temp\nprint(numbers)\n",
  },
  {
    id: "insertion-sort", name: "Insertion Sort", category: "Sorting", level: "Beginner", input: "array", defaults: arr(SORT_IN),
    summary: "Grow a sorted prefix by sliding each new value into place.",
    keyIdea: "Take the next value and shift it left past every bigger value.",
    pseudo: ["a[0] is a sorted prefix", "for i from 1 to n-1:", "  j = i", "  while j > 0 and a[j-1] > a[j]:", "    swap a[j-1], a[j]; j = j - 1", "  a[0..i] is sorted", "done"],
    complexity: sortComplexity("O(n)", "O(n²)", "O(n²)", "O(1)"),
    generate: (i) => insertionSort(i.values),
    python: "numbers = [5, 3, 8, 1, 2]\nfor i in range(1, len(numbers)):\n    key = numbers[i]\n    j = i - 1\n    while j >= 0 and numbers[j] > key:\n        numbers[j + 1] = numbers[j]\n        j = j - 1\n    numbers[j + 1] = key\nprint(numbers)\n",
  },
  {
    id: "merge-sort", name: "Merge Sort", category: "Sorting", level: "Intermediate", input: "array", defaults: arr([6, 2, 9, 4, 1, 7]),
    summary: "Divide the array in halves, sort each half, then merge them.",
    keyIdea: "Merging two sorted lists is easy: always take the smaller front element.",
    pseudo: ["mergeSort(lo, hi):", "  split into [lo..mid] and [mid+1..hi]; sort both", "  (recursion until size 1)", "  merge the two sorted halves:", "    compare front of left and right", "    write the smaller one", "    copy any leftovers", "done"],
    complexity: sortComplexity("O(n log n)", "O(n log n)", "O(n log n)", "O(n)"),
    generate: (i) => mergeSort(i.values),
  },
  {
    id: "quick-sort", name: "Quick Sort", category: "Sorting", level: "Intermediate", input: "array", defaults: arr([7, 2, 9, 4, 1, 6, 3]),
    summary: "Partition around a pivot, then sort each side recursively.",
    keyIdea: "After partitioning, the pivot is already in its final position.",
    pseudo: ["quickSort(lo, hi):", "  if lo >= hi: return", "  pivot = a[hi]; i = lo - 1", "  for j from lo to hi-1:", "    if a[j] < pivot: i++, swap a[i], a[j]", "    (smaller values collect on the left)", "  swap a[i+1], a[hi]  → pivot is final", "  quickSort(left); quickSort(right)"],
    complexity: sortComplexity("O(n log n)", "O(n log n)", "O(n²)", "O(log n)"),
    generate: (i) => quickSort(i.values),
  },
  {
    id: "heap-sort", name: "Heap Sort", category: "Sorting", level: "Advanced", input: "array", defaults: arr([4, 10, 3, 5, 1, 8]),
    summary: "Build a max-heap, then repeatedly move the maximum to the end.",
    keyIdea: "In a max-heap the biggest value is always at index 0.",
    pseudo: ["build a max-heap from the array", "for i from n/2-1 down to 0: siftDown(i)", "while heap size > 1:", "  compare parent with children", "  swap parent with bigger child", "  (repeat until heap property holds)", "  swap a[0] with last heap element; shrink heap", "done"],
    complexity: sortComplexity("O(n log n)", "O(n log n)", "O(n log n)", "O(1)"),
    generate: (i) => heapSort(i.values),
  },
  {
    id: "linear-search", name: "Linear Search", category: "Searching", level: "Beginner", input: "array-param", paramLabel: "Target", defaults: arr([7, 3, 9, 4, 1, 8], 4),
    summary: "Check every element in order until the target is found.",
    keyIdea: "Works on any list, sorted or not, but may inspect every element.",
    pseudo: ["for i from 0 to n-1:", "  (look at a[i])", "  if a[i] == target:", "    return i", "return -1"],
    complexity: { best: "O(1)", average: "O(n)", worst: "O(n)", space: "O(1)" },
    generate: (i) => linearSearch(i.values, i.param),
    python: "numbers = [7, 3, 9, 4, 1, 8]\ntarget = 4\nfound = -1\nfor i in range(len(numbers)):\n    if numbers[i] == target:\n        found = i\n        break\nprint('index:', found)\n",
  },
  {
    id: "binary-search", name: "Binary Search", category: "Searching", level: "Beginner", input: "array-param", paramLabel: "Target", defaults: arr([1, 3, 4, 7, 8, 9, 12], 8),
    summary: "Halve the search window every step on a sorted array.",
    keyIdea: "Because the array is sorted, comparing with the middle tells you which half to discard.",
    pseudo: ["lo = 0, hi = n-1", "while lo <= hi:", "  mid = (lo + hi) / 2", "  if a[mid] == target: return mid", "  if a[mid] < target: lo = mid + 1", "  else: hi = mid - 1", "return -1"],
    complexity: { best: "O(1)", average: "O(log n)", worst: "O(log n)", space: "O(1)" },
    generate: (i) => binarySearch(i.values, i.param),
    python: "numbers = [1, 3, 4, 7, 8, 9, 12]\ntarget = 8\nlow = 0\nhigh = len(numbers) - 1\nanswer = -1\nwhile low <= high:\n    mid = (low + high) // 2\n    if numbers[mid] == target:\n        answer = mid\n        break\n    elif numbers[mid] < target:\n        low = mid + 1\n    else:\n        high = mid - 1\nprint('found at index', answer)\n",
  },
  {
    id: "factorial", name: "Factorial (Recursion)", category: "Recursion", level: "Beginner", input: "number", paramLabel: "n (0-9)", defaults: { ...arr([], 4) },
    summary: "A function that calls itself with a smaller n until it reaches the base case.",
    keyIdea: "Every recursive function needs a base case and a step that moves toward it.",
    pseudo: ["fact(n):", "  if n <= 1: return 1        ← base case", "  return n * fact(n - 1)     ← recursive case", "  (each call waits for the smaller call to return)"],
    complexity: { best: "O(n)", average: "O(n)", worst: "O(n)", space: "O(n)" },
    generate: (i) => factorialTree(i.param),
    python: "def fact(n):\n    if n <= 1:\n        return 1\n    return n * fact(n - 1)\n\nprint(fact(4))\n",
  },
  {
    id: "fibonacci", name: "Fibonacci (Recursion)", category: "Recursion", level: "Intermediate", input: "number", paramLabel: "n (0-7)", defaults: { ...arr([], 5) },
    summary: "Watch the call tree grow - and see how much work is repeated.",
    keyIdea: "fib(n) = fib(n-1) + fib(n-2). The same subproblems are solved many times.",
    pseudo: ["fib(n):", "  if n < 2: return n        ← base case", "  return fib(n-1) + fib(n-2)", ""],
    complexity: { best: "O(2ⁿ)", average: "O(2ⁿ)", worst: "O(2ⁿ)", space: "O(n)" },
    generate: (i) => fibonacciTree(i.param),
    python: "def fib(n):\n    if n < 2:\n        return n\n    return fib(n - 1) + fib(n - 2)\n\nprint(fib(4))\n",
  },
  {
    id: "bfs", name: "Breadth-First Search", category: "Graphs", level: "Intermediate", input: "graph", defaults: { values: [], param: 0, text: DEFAULT_GRAPH, start: "A", goal: "F" },
    summary: "Explore a graph level by level using a queue.",
    keyIdea: "A queue guarantees nodes are visited in order of their distance (in edges) from the start.",
    pseudo: ["queue = [start]; mark start visited", "while queue is not empty:", "  (look at each neighbour)", "  u = dequeue()", "  for each neighbour v of u:", "    if v not visited: mark visited, enqueue(v)", "    else: skip", "  u is finished", "  (goal reached → stop)", "done"],
    complexity: { best: "O(V + E)", average: "O(V + E)", worst: "O(V + E)", space: "O(V)" },
    generate: (i) => bfs(i.text, i.start, i.goal),
  },
  {
    id: "dfs", name: "Depth-First Search", category: "Graphs", level: "Intermediate", input: "graph", defaults: { values: [], param: 0, text: DEFAULT_GRAPH, start: "A", goal: "F" },
    summary: "Dive as deep as possible, then backtrack, using the call stack.",
    keyIdea: "Recursion (or an explicit stack) remembers where to backtrack to.",
    pseudo: ["dfs(u):", "  mark u visited", "  for each neighbour v of u:", "    if v not visited: dfs(v)", "    (backtrack to u)", "  u is finished"],
    complexity: { best: "O(V + E)", average: "O(V + E)", worst: "O(V + E)", space: "O(V)" },
    generate: (i) => dfs(i.text, i.start, i.goal),
  },
  {
    id: "dijkstra", name: "Dijkstra's Algorithm", category: "Graphs", level: "Advanced", input: "graph", defaults: { values: [], param: 0, text: DEFAULT_GRAPH, start: "A", goal: "F" },
    summary: "Find cheapest paths in a weighted graph with a priority queue.",
    keyIdea: "The unsettled node with the smallest distance can never be improved, so settle it and relax its edges.",
    pseudo: ["dist[start] = 0; others = ∞", "pq = [start]", "while pq is not empty:", "  u = node in pq with smallest dist", "  (mark u settled)", "  for each edge (u, v, w):", "    if dist[u] + w < dist[v]: update dist[v]", "  u is done", "  (goal reached → stop)", "done"],
    complexity: { best: "O((V + E) log V)", average: "O((V + E) log V)", worst: "O((V + E) log V)", space: "O(V)" },
    generate: (i) => dijkstra(i.text, i.start, i.goal),
  },
  {
    id: "a-star", name: "A* Search", category: "Graphs", level: "Advanced", input: "graph", defaults: { values: [], param: 0, text: DEFAULT_GRAPH, start: "A", goal: "F" },
    summary: "Dijkstra guided by a heuristic estimate of the distance to the goal.",
    keyIdea: "Prioritise by f = g + h so the search heads toward the goal instead of in all directions.",
    pseudo: ["open = [start]; g[start] = 0", "f(n) = g(n) + h(n)", "while open is not empty:", "  u = node in open with lowest f", "  (move u to closed)", "  if u == goal: return path", "  for each neighbour v of u:", "    if g[u] + w < g[v]: update g[v], parent, f[v]", "", "no path"],
    complexity: { best: "O(E)", average: "depends on h", worst: "O(b^d)", space: "O(V)" },
    generate: (i) => aStar(i.text, i.start, i.goal),
  },
  {
    id: "two-pointers", name: "Two Pointers", category: "Array Techniques", level: "Beginner", input: "array-param", paramLabel: "Target sum", defaults: arr([1, 2, 4, 6, 8, 11, 13], 14),
    summary: "Find a pair with a given sum by moving pointers from both ends.",
    keyIdea: "On a sorted array, moving L right increases the sum and moving R left decreases it.",
    pseudo: ["L = 0, R = n-1", "while L < R:", "  sum = a[L] + a[R]", "  if sum == target: return (L, R)", "  if sum < target: L++", "  else: R--", "return none"],
    complexity: { best: "O(1)", average: "O(n)", worst: "O(n)", space: "O(1)" },
    generate: (i) => twoPointers(i.values, i.param),
    python: "numbers = [1, 2, 4, 6, 8, 11, 13]\ntarget = 14\nleft = 0\nright = len(numbers) - 1\nwhile left < right:\n    total = numbers[left] + numbers[right]\n    if total == target:\n        print('pair:', numbers[left], numbers[right])\n        break\n    elif total < target:\n        left += 1\n    else:\n        right -= 1\n",
  },
  {
    id: "sliding-window", name: "Sliding Window", category: "Array Techniques", level: "Beginner", input: "array-param", paramLabel: "Window size k", defaults: arr([2, 1, 5, 1, 3, 2, 9, 1], 3),
    summary: "Maximum sum of k consecutive numbers, updating the sum as the window slides.",
    keyIdea: "Reuse the previous sum: subtract the value leaving, add the value entering.",
    pseudo: ["sum = a[0] + ... + a[k-1]; best = sum", "for i from k to n-1:", "  (slide the window one step right)", "  sum = sum - a[i-k] + a[i]", "  best = max(best, sum)", "return best"],
    complexity: { best: "O(n)", average: "O(n)", worst: "O(n)", space: "O(1)" },
    generate: (i) => slidingWindow(i.values, i.param),
  },
  {
    id: "prefix-sum", name: "Prefix Sum", category: "Array Techniques", level: "Beginner", input: "array-param", paramLabel: "Query from index", defaults: arr([3, 1, 4, 1, 5, 9, 2, 6], 2),
    summary: "Precompute running totals so any range sum takes one subtraction.",
    keyIdea: "sum(l..r) = prefix[r+1] - prefix[l].",
    pseudo: ["prefix[0] = 0", "for i from 0 to n-1:", "  prefix[i+1] = prefix[i] + a[i]", "(build complete)", "query: sum(l..r) = prefix[r+1] - prefix[l]"],
    complexity: { best: "O(n) build, O(1) query", average: "O(n) build, O(1) query", worst: "O(n) build, O(1) query", space: "O(n)" },
    generate: (i) => prefixSum(i.values, i.param),
  },
  {
    id: "kadane", name: "Kadane's Algorithm", category: "Array Techniques", level: "Intermediate", input: "array", defaults: arr([-2, 1, -3, 4, -1, 2, 1, -5, 4]),
    summary: "Maximum-sum contiguous subarray in a single pass.",
    keyIdea: "At each element either extend the current run or start a new one - whichever is larger.",
    pseudo: ["current = best = a[0]", "for i from 1 to n-1:", "  (decide: extend or restart?)", "  current = max(a[i], current + a[i])", "  best = max(best, current)", "return best"],
    complexity: { best: "O(n)", average: "O(n)", worst: "O(n)", space: "O(1)" },
    generate: (i) => kadane(i.values),
    python: "numbers = [-2, 1, -3, 4, -1, 2, 1, -5, 4]\ncurrent = numbers[0]\nbest = numbers[0]\nfor i in range(1, len(numbers)):\n    current = max(numbers[i], current + numbers[i])\n    best = max(best, current)\nprint('best sum:', best)\n",
  },
  {
    id: "stack", name: "Stack (LIFO)", category: "Data Structures", level: "Beginner", input: "ops", defaults: { values: [], param: 0, text: "push 4, push 7, push 2, peek, pop, pop, push 9", start: "", goal: "" },
    summary: "Last in, first out: push and pop at the top.",
    keyIdea: "Function calls use a stack: the most recent call finishes first.",
    pseudo: ["stack = []", "push(x): append x to the top", "pop(): remove and return the top item", "peek(): look at the top item"],
    complexity: { best: "O(1)", average: "O(1)", worst: "O(1)", space: "O(n)" },
    generate: (i) => stackOps(i.text),
  },
  {
    id: "queue", name: "Queue (FIFO)", category: "Data Structures", level: "Beginner", input: "ops", defaults: { values: [], param: 0, text: "enqueue 4, enqueue 7, enqueue 2, front, dequeue, dequeue, enqueue 9", start: "", goal: "" },
    summary: "First in, first out: join at the back, leave from the front.",
    keyIdea: "Queues keep fairness - BFS uses one to visit nodes in order.",
    pseudo: ["queue = []", "enqueue(x): add x at the back", "dequeue(): remove the front item", "front(): look at the front item"],
    complexity: { best: "O(1)", average: "O(1)", worst: "O(1)", space: "O(n)" },
    generate: (i) => queueOps(i.text),
  },
  {
    id: "linked-list", name: "Linked List", category: "Data Structures", level: "Intermediate", input: "ops", defaults: { values: [], param: 0, text: "append 3, append 5, prepend 1, find 5, delete 3, append 8", start: "", goal: "" },
    summary: "Nodes connected by pointers: cheap inserts at the head, slow search.",
    keyIdea: "To reach the k-th node you must follow k pointers from the head.",
    pseudo: ["node = (value, next)", "append(x): walk to the tail, link a new node", "prepend(x): new node points at head; head = new node", "delete(x): find x, re-link previous.next", "find(x): follow next pointers until x"],
    complexity: { best: "O(1) insert at head", average: "O(n) search", worst: "O(n)", space: "O(n)" },
    generate: (i) => linkedListOps(i.text),
  },
  {
    id: "bst", name: "Binary Search Tree", category: "Data Structures", level: "Intermediate", input: "array-bst", paramLabel: "Search for", defaults: arr([8, 3, 10, 1, 6, 14, 4], 6),
    summary: "Insert values and search by going left (smaller) or right (larger).",
    keyIdea: "Every comparison discards an entire subtree - fast when the tree is balanced.",
    pseudo: ["insert(x): start at the root", "  compare x with the current node", "  go left if smaller, right if larger", "  empty spot → place the new node", "search(x): same walk from the root", "  stop when equal (found)", "  empty spot → not found"],
    complexity: { best: "O(log n)", average: "O(log n)", worst: "O(n)", space: "O(n)" },
    generate: (i) => bstOps(i.values, i.param),
  },
];

export const ALGO_CATEGORIES = ["Sorting", "Searching", "Recursion", "Graphs", "Array Techniques", "Data Structures"] as const;
export const getAlgo = (id: string) => ALGORITHMS.find((a) => a.id === id);

export function parseNumberList(text: string, max = 24): number[] {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  if (!parts.length) throw new Error("Enter at least one number, for example: 5, 3, 8, 1, 2");
  const nums = parts.map((p) => Number(p));
  const bad = parts.find((_, i) => !Number.isFinite(nums[i]));
  if (bad !== undefined) throw new Error(`"${bad}" is not a number. Use comma-separated numbers like 5, 3, 8.`);
  if (nums.length > max) throw new Error(`Please use ${max} numbers or fewer so the visualization stays readable.`);
  return nums;
}
