/* Step generators: sorting, searching and array techniques. */
import type { AlgoStep, BarMark, BarsState } from "./types";

type Marks = Record<number, BarMark>;
const bars = (values: number[], marks: Marks = {}, extra: Partial<BarsState> = {}): BarsState => ({ kind: "bars", values: [...values], marks: { ...marks }, ...extra });
const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
const markAll = (idx: number[], m: BarMark, base: Marks = {}): Marks => { const r = { ...base }; idx.forEach((i) => (r[i] = m)); return r; };

class Rec {
  steps: AlgoStep[] = [];
  stats: Record<string, number | string> = {};
  constructor(init: Record<string, number | string>) { this.stats = { ...init }; }
  add(viz: BarsState, line: number, op: string, text: string) { this.steps.push({ viz, line, op, text, stats: { ...this.stats } }); }
  inc(k: string, by = 1) { this.stats[k] = (this.stats[k] as number) + by; }
}

export function bubbleSort(input: number[]): AlgoStep[] {
  const a = [...input], n = a.length; const r = new Rec({ comparisons: 0, swaps: 0 });
  const sorted: number[] = [];
  const sm = (m: Marks = {}): Marks => markAll(sorted, "sorted", m);
  r.add(bars(a), 0, "Start", `Bubble sort repeatedly compares neighbouring bars and swaps them if the left one is bigger. After each pass the largest remaining value "bubbles" to the right end.`);
  for (let i = 0; i < n - 1; i++) {
    let swapped = false;
    for (let j = 0; j < n - i - 1; j++) {
      r.inc("comparisons");
      const need = a[j] > a[j + 1];
      r.add(bars(a, sm({ [j]: "compare", [j + 1]: "compare" })), 2, `Compare a[${j}] and a[${j + 1}]`, `Compare ${a[j]} (index ${j}) with ${a[j + 1]} (index ${j + 1}). ${need ? `${a[j]} is bigger than ${a[j + 1]}, so they are in the wrong order and must be swapped.` : `${a[j]} is not bigger than ${a[j + 1]}, so they are already in the right order. No swap.`}`);
      if (need) {
        [a[j], a[j + 1]] = [a[j + 1], a[j]]; swapped = true; r.inc("swaps");
        r.add(bars(a, sm({ [j]: "swap", [j + 1]: "swap" })), 3, `Swap a[${j}] and a[${j + 1}]`, `The two values trade places. The array is now [${a.join(", ")}].`);
      }
    }
    sorted.push(n - i - 1);
    r.add(bars(a, sm()), 4, `Pass ${i + 1} complete`, `Pass ${i + 1} is done: ${a[n - i - 1]} has bubbled to index ${n - i - 1} and is now in its final position (green).${swapped ? "" : " No swaps happened in this pass, so the array is already sorted and we can stop early."}`);
    if (!swapped) { sorted.push(...range(0, n - i - 2)); break; }
  }
  if (!sorted.includes(0)) sorted.push(0);
  r.add(bars(a, markAll(range(0, n - 1), "sorted")), 5, "Done", `The array is sorted: [${a.join(", ")}]. It took ${r.stats.comparisons} comparisons and ${r.stats.swaps} swaps.`);
  return r.steps;
}

export function selectionSort(input: number[]): AlgoStep[] {
  const a = [...input], n = a.length; const r = new Rec({ comparisons: 0, swaps: 0 });
  const sorted: number[] = [];
  const sm = (m: Marks = {}) => markAll(sorted, "sorted", m);
  r.add(bars(a), 0, "Start", "Selection sort finds the smallest value in the unsorted part and moves it to the front, one position at a time.");
  for (let i = 0; i < n - 1; i++) {
    let min = i;
    r.add(bars(a, sm({ [i]: "min" })), 1, `Assume a[${i}] is the minimum`, `Start pass ${i + 1}. We assume the smallest value is ${a[i]} at index ${i}, then look through the rest for anything smaller.`);
    for (let j = i + 1; j < n; j++) {
      r.inc("comparisons");
      const smaller = a[j] < a[min];
      r.add(bars(a, sm({ [min]: "min", [j]: "compare" })), 3, `Compare a[${j}] with minimum`, `Compare ${a[j]} (index ${j}) with the current minimum ${a[min]} (index ${min}). ${smaller ? `${a[j]} is smaller, so it becomes the new minimum.` : "It is not smaller, so the minimum stays."}`);
      if (smaller) { min = j; r.add(bars(a, sm({ [min]: "min" })), 4, "New minimum", `New minimum: ${a[min]} at index ${min}.`); }
    }
    if (min !== i) {
      [a[i], a[min]] = [a[min], a[i]]; r.inc("swaps");
      r.add(bars(a, sm({ [i]: "swap", [min]: "swap" })), 5, `Swap a[${i}] and a[${min}]`, `Swap the minimum ${a[i]} into position ${i}. The array is now [${a.join(", ")}].`);
    } else r.add(bars(a, sm({ [i]: "swap" })), 5, "Already in place", `${a[i]} is already the smallest of the unsorted part, so no swap is needed.`);
    sorted.push(i);
    r.add(bars(a, sm()), 6, `Position ${i} fixed`, `Index ${i} now holds its final value ${a[i]} (green).`);
  }
  r.add(bars(a, markAll(range(0, n - 1), "sorted")), 7, "Done", `Sorted: [${a.join(", ")}] with ${r.stats.comparisons} comparisons and ${r.stats.swaps} swaps.`);
  return r.steps;
}

export function insertionSort(input: number[]): AlgoStep[] {
  const a = [...input], n = a.length; const r = new Rec({ comparisons: 0, swaps: 0 });
  r.add(bars(a, { 0: "sorted" }), 0, "Start", "Insertion sort grows a sorted section on the left. Each new value is slid left until it sits in the right place - like sorting playing cards in your hand.");
  for (let i = 1; i < n; i++) {
    let j = i;
    const sortedPart = (upto: number) => markAll(range(0, upto), "sorted");
    r.add(bars(a, { ...sortedPart(i - 1), [i]: "active" }), 1, `Pick a[${i}] = ${a[i]}`, `Take the next value ${a[i]} (index ${i}). The bars to its left are already sorted.`);
    while (j > 0) {
      r.inc("comparisons");
      const need = a[j - 1] > a[j];
      r.add(bars(a, { ...sortedPart(i), [j - 1]: "compare", [j]: "compare" }), 3, `Compare a[${j - 1}] and a[${j}]`, `Compare ${a[j - 1]} with ${a[j]}. ${need ? `${a[j - 1]} is bigger, so ${a[j]} must move left.` : `${a[j - 1]} is not bigger, so ${a[j]} is in the right place.`}`);
      if (!need) break;
      [a[j - 1], a[j]] = [a[j], a[j - 1]]; r.inc("swaps");
      r.add(bars(a, { ...sortedPart(i), [j - 1]: "swap", [j]: "swap" }), 4, `Shift left`, `Swap them: the array is now [${a.join(", ")}].`);
      j--;
    }
    r.add(bars(a, sortedPart(i)), 5, `Inserted at index ${j}`, `The value is now at index ${j}. The first ${i + 1} bars are sorted.`);
  }
  r.add(bars(a, markAll(range(0, n - 1), "sorted")), 6, "Done", `Sorted: [${a.join(", ")}] with ${r.stats.comparisons} comparisons and ${r.stats.swaps} swaps.`);
  return r.steps;
}

export function mergeSort(input: number[]): AlgoStep[] {
  const a = [...input], n = a.length; const r = new Rec({ comparisons: 0, writes: 0 });
  r.add(bars(a), 0, "Start", "Merge sort splits the array in halves until single elements remain, then merges the sorted halves back together in order.");
  const done: number[] = [];
  const sort = (lo: number, hi: number, depth: number) => {
    if (lo >= hi) return;
    const mid = Math.floor((lo + hi) / 2);
    r.add(bars(a, markAll(range(lo, hi), "range")), 1, `Split [${lo}..${hi}]`, `Split indexes ${lo}-${hi} into a left half (${lo}-${mid}) and a right half (${mid + 1}-${hi}).`);
    sort(lo, mid, depth + 1); sort(mid + 1, hi, depth + 1);
    const left = a.slice(lo, mid + 1), right = a.slice(mid + 1, hi + 1);
    let i = 0, j = 0, k = lo;
    const rows = (l: number[], rr: number[]) => [{ label: "left", items: l.slice(i) }, { label: "right", items: rr.slice(j) }, { label: "merged", items: a.slice(lo, k) }];
    r.add(bars(a, markAll(range(lo, hi), "range"), { rows: rows(left, right) }), 3, `Merge [${lo}..${mid}] and [${mid + 1}..${hi}]`, `Merge the two sorted halves [${left.join(", ")}] and [${right.join(", ")}]. Repeatedly take the smaller front value.`);
    while (i < left.length && j < right.length) {
      r.inc("comparisons");
      const takeLeft = left[i] <= right[j];
      r.add(bars(a, markAll(range(lo, hi), "range", { [k]: "compare" }), { rows: rows(left, right) }), 4, `Compare ${left[i]} and ${right[j]}`, `Compare the front of the left half (${left[i]}) with the front of the right half (${right[j]}). ${takeLeft ? left[i] : right[j]} is smaller (or equal), so it goes next into position ${k}.`);
      a[k++] = takeLeft ? left[i++] : right[j++]; r.inc("writes");
      r.add(bars(a, markAll(range(lo, hi), "range", { [k - 1]: "swap" }), { rows: rows(left, right) }), 5, `Write a[${k - 1}] = ${a[k - 1]}`, `${a[k - 1]} is written to index ${k - 1}.`);
    }
    while (i < left.length) { a[k++] = left[i++]; r.inc("writes"); r.add(bars(a, markAll(range(lo, hi), "range", { [k - 1]: "swap" }), { rows: rows(left, right) }), 6, "Copy leftovers", `The right half is empty, so the remaining left value ${a[k - 1]} is copied to index ${k - 1}.`); }
    while (j < right.length) { a[k++] = right[j++]; r.inc("writes"); r.add(bars(a, markAll(range(lo, hi), "range", { [k - 1]: "swap" }), { rows: rows(left, right) }), 6, "Copy leftovers", `The left half is empty, so the remaining right value ${a[k - 1]} is copied to index ${k - 1}.`); }
    if (lo === 0 && hi === n - 1) done.push(...range(0, n - 1));
    r.add(bars(a, markAll(range(lo, hi), done.length ? "sorted" : "active")), 7, `[${lo}..${hi}] merged`, `Indexes ${lo}-${hi} are now sorted: [${a.slice(lo, hi + 1).join(", ")}].`);
  };
  sort(0, n - 1, 0);
  r.add(bars(a, markAll(range(0, n - 1), "sorted")), 7, "Done", `Sorted: [${a.join(", ")}] with ${r.stats.comparisons} comparisons and ${r.stats.writes} writes.`);
  return r.steps;
}

export function quickSort(input: number[]): AlgoStep[] {
  const a = [...input], n = a.length; const r = new Rec({ comparisons: 0, swaps: 0 });
  const fixed: number[] = [];
  const fm = (m: Marks = {}) => markAll(fixed, "sorted", m);
  r.add(bars(a), 0, "Start", "Quick sort picks a pivot, moves smaller values to its left and bigger ones to its right, then repeats on each side.");
  const qs = (lo: number, hi: number) => {
    if (lo > hi) return;
    if (lo === hi) { fixed.push(lo); r.add(bars(a, fm()), 1, `Single element [${lo}]`, `Only one element (${a[lo]}) is left in this part, so it is in its final place.`); return; }
    const pivot = a[hi]; let i = lo - 1;
    r.add(bars(a, fm({ ...markAll(range(lo, hi - 1), "range"), [hi]: "pivot" })), 2, `Pivot = ${pivot}`, `Choose the last value ${pivot} (index ${hi}) as the pivot for indexes ${lo}-${hi}.`);
    for (let j = lo; j < hi; j++) {
      r.inc("comparisons");
      const less = a[j] < pivot;
      r.add(bars(a, fm({ ...markAll(range(lo, hi - 1), "range"), [hi]: "pivot", [j]: "compare" })), 4, `Compare a[${j}] with pivot`, `Is ${a[j]} smaller than the pivot ${pivot}? ${less ? "Yes - it belongs on the left side." : "No - it stays on the right side."}`);
      if (less) {
        i++;
        if (i !== j) { [a[i], a[j]] = [a[j], a[i]]; r.inc("swaps"); r.add(bars(a, fm({ ...markAll(range(lo, hi - 1), "range"), [hi]: "pivot", [i]: "swap", [j]: "swap" })), 5, `Swap a[${i}] and a[${j}]`, `Move ${a[i]} into the "smaller than pivot" zone by swapping indexes ${i} and ${j}.`); }
      }
    }
    if (i + 1 !== hi) { [a[i + 1], a[hi]] = [a[hi], a[i + 1]]; r.inc("swaps"); }
    fixed.push(i + 1);
    r.add(bars(a, fm({ [i + 1]: "pivot" })), 6, `Place pivot at ${i + 1}`, `Put the pivot ${pivot} between the smaller and larger values, at index ${i + 1}. It is now in its final position.`);
    qs(lo, i); qs(i + 2, hi);
  };
  qs(0, n - 1);
  r.add(bars(a, markAll(range(0, n - 1), "sorted")), 7, "Done", `Sorted: [${a.join(", ")}] with ${r.stats.comparisons} comparisons and ${r.stats.swaps} swaps.`);
  return r.steps;
}

export function heapSort(input: number[]): AlgoStep[] {
  const a = [...input], n = a.length; const r = new Rec({ comparisons: 0, swaps: 0 });
  const sorted: number[] = [];
  const sm = (m: Marks = {}) => markAll(sorted, "sorted", m);
  r.add(bars(a), 0, "Start", "Heap sort first arranges the array as a max-heap (every parent ≥ its children, so the biggest value is at index 0), then repeatedly moves the max to the end.");
  const sift = (size: number, root: number) => {
    for (;;) {
      let big = root; const l = 2 * root + 1, rr = 2 * root + 2;
      if (l < size) { r.inc("comparisons"); r.add(bars(a, sm({ [root]: "active", [l]: "compare" })), 3, `Compare parent ${root} and left child ${l}`, `Compare parent ${a[root]} with left child ${a[l]}. ${a[l] > a[big] ? "The child is bigger." : "The parent is at least as big."}`); if (a[l] > a[big]) big = l; }
      if (rr < size) { r.inc("comparisons"); r.add(bars(a, sm({ [big]: "active", [rr]: "compare" })), 3, `Compare with right child ${rr}`, `Compare ${a[big]} with right child ${a[rr]}. ${a[rr] > a[big] ? "The right child is bigger." : "No change."}`); if (a[rr] > a[big]) big = rr; }
      if (big === root) return;
      [a[root], a[big]] = [a[big], a[root]]; r.inc("swaps");
      r.add(bars(a, sm({ [root]: "swap", [big]: "swap" })), 4, `Swap ${root} and ${big}`, `Swap the parent with its bigger child so the bigger value moves up. The array is [${a.join(", ")}].`);
      root = big;
    }
  };
  for (let i = Math.floor(n / 2) - 1; i >= 0; i--) { r.add(bars(a, sm({ [i]: "active" })), 1, `Heapify index ${i}`, `Build the heap: make sure the subtree rooted at index ${i} (${a[i]}) is a valid max-heap.`); sift(n, i); }
  r.add(bars(a, sm({ 0: "pivot" })), 1, "Max-heap built", `The array is now a max-heap. The largest value ${a[0]} sits at index 0.`);
  for (let end = n - 1; end > 0; end--) {
    [a[0], a[end]] = [a[end], a[0]]; r.inc("swaps"); sorted.push(end);
    r.add(bars(a, sm({ 0: "swap" })), 6, `Move max to index ${end}`, `Swap the root (the maximum) with the last heap element. ${a[end]} is now in its final position at index ${end}.`);
    sift(end, 0);
  }
  r.add(bars(a, markAll(range(0, n - 1), "sorted")), 7, "Done", `Sorted: [${a.join(", ")}] with ${r.stats.comparisons} comparisons and ${r.stats.swaps} swaps.`);
  return r.steps;
}

export function linearSearch(input: number[], target: number): AlgoStep[] {
  const a = [...input]; const r = new Rec({ comparisons: 0 });
  r.add(bars(a), 0, "Start", `Linear search looks at every element from left to right until it finds ${target}.`);
  for (let i = 0; i < a.length; i++) {
    r.inc("comparisons");
    const hit = a[i] === target;
    r.add(bars(a, { ...markAll(range(0, i - 1), "dim"), [i]: hit ? "found" : "compare" }, { pointers: { i } }), 2, `Check a[${i}]`, `Is a[${i}] = ${a[i]} equal to ${target}? ${hit ? "Yes! The target is found." : "No, move to the next element."}`);
    if (hit) { r.add(bars(a, { [i]: "found" }, { pointers: { i } }), 3, "Found", `${target} was found at index ${i} after ${r.stats.comparisons} comparison${r.stats.comparisons === 1 ? "" : "s"}.`); return r.steps; }
  }
  r.add(bars(a, markAll(range(0, a.length - 1), "dim")), 4, "Not found", `Every element was checked and none equals ${target}. Result: not found (-1) after ${a.length} comparisons.`);
  return r.steps;
}

export function binarySearch(input: number[], target: number): AlgoStep[] {
  const a = [...input].sort((x, y) => x - y); const r = new Rec({ comparisons: 0 });
  let lo = 0, hi = a.length - 1;
  const view = (m: Marks, ptr: Record<string, number>) => bars(a, { ...markAll(range(0, lo - 1), "dim"), ...markAll(range(hi + 1, a.length - 1), "dim"), ...m }, { pointers: ptr });
  r.add(bars(a), 0, "Start", `Binary search needs a sorted array (yours was sorted first: [${a.join(", ")}]). It repeatedly checks the middle element and throws away the half that cannot contain ${target}.`);
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    r.add(view({ [mid]: "active" }, { lo, mid, hi }), 2, `mid = ${mid}`, `The search window is indexes ${lo}-${hi}. The middle index is ⌊(${lo}+${hi})/2⌋ = ${mid}, holding ${a[mid]}.`);
    r.inc("comparisons");
    if (a[mid] === target) { r.add(view({ [mid]: "found" }, { lo, mid, hi }), 3, "Found", `${a[mid]} equals the target ${target}. Found at index ${mid} after ${r.stats.comparisons} comparison${r.stats.comparisons === 1 ? "" : "s"}.`); return r.steps; }
    if (a[mid] < target) { r.add(view({ [mid]: "compare" }, { lo, mid, hi }), 4, "Go right", `${a[mid]} < ${target}, so the target must be to the right. Discard indexes ${lo}-${mid} and set lo = ${mid + 1}.`); lo = mid + 1; }
    else { r.add(view({ [mid]: "compare" }, { lo, mid, hi }), 5, "Go left", `${a[mid]} > ${target}, so the target must be to the left. Discard indexes ${mid}-${hi} and set hi = ${mid - 1}.`); hi = mid - 1; }
  }
  r.add(bars(a, markAll(range(0, a.length - 1), "dim")), 6, "Not found", `The window is empty (lo > hi), so ${target} is not in the array. Result: -1 after ${r.stats.comparisons} comparisons.`);
  return r.steps;
}

export function twoPointers(input: number[], target: number): AlgoStep[] {
  const a = [...input].sort((x, y) => x - y); const r = new Rec({ checks: 0 });
  let l = 0, h = a.length - 1;
  r.add(bars(a), 0, "Start", `Find two numbers in the sorted array [${a.join(", ")}] that add up to ${target}. One pointer starts at each end and they move toward each other.`);
  while (l < h) {
    const s = a[l] + a[h]; r.inc("checks");
    const m: Marks = { ...markAll(range(0, l - 1), "dim"), ...markAll(range(h + 1, a.length - 1), "dim"), [l]: "compare", [h]: "compare" };
    r.add(bars(a, m, { pointers: { L: l, R: h } }), 2, `sum = ${a[l]} + ${a[h]}`, `L points to ${a[l]} and R points to ${a[h]}. Their sum is ${s}.`);
    if (s === target) { r.add(bars(a, { [l]: "found", [h]: "found" }, { pointers: { L: l, R: h } }), 3, "Found pair", `${a[l]} + ${a[h]} = ${target}. The pair is at indexes ${l} and ${h}.`); return r.steps; }
    if (s < target) { r.add(bars(a, m, { pointers: { L: l, R: h } }), 4, "Move L right", `${s} is too small. Because the array is sorted, moving L right gives a bigger sum.`); l++; }
    else { r.add(bars(a, m, { pointers: { L: l, R: h } }), 5, "Move R left", `${s} is too big. Moving R left gives a smaller sum.`); h--; }
  }
  r.add(bars(a, markAll(range(0, a.length - 1), "dim")), 6, "No pair", `The pointers met without finding a pair that sums to ${target}.`);
  return r.steps;
}

export function slidingWindow(input: number[], k: number): AlgoStep[] {
  const a = [...input]; const n = a.length; const w = Math.max(1, Math.min(k, n)); const r = new Rec({ windowSum: 0, best: 0 });
  let sum = 0;
  for (let i = 0; i < w; i++) sum += a[i];
  r.stats.windowSum = sum; r.stats.best = sum; let bestAt = 0;
  r.add(bars(a, markAll(range(0, w - 1), "range"), { window: [0, w - 1] }), 1, "First window", `Compute the sum of the first window of size ${w}: ${a.slice(0, w).join(" + ")} = ${sum}.`);
  for (let i = w; i < n; i++) {
    const out = a[i - w], inn = a[i];
    r.add(bars(a, { ...markAll(range(i - w + 1, i - 1), "range"), [i - w]: "dim", [i]: "compare" }, { window: [i - w, i - 1] }), 3, "Slide", `Slide right: remove ${out} (leaving) and add ${inn} (entering). No need to re-add everything.`);
    sum = sum - out + inn; r.stats.windowSum = sum;
    const better = sum > (r.stats.best as number);
    if (better) { r.stats.best = sum; bestAt = i - w + 1; }
    r.add(bars(a, markAll(range(i - w + 1, i), better ? "found" : "range"), { window: [i - w + 1, i] }), 4, `Window sum = ${sum}`, `New sum = ${sum - inn + out} - ${out} + ${inn} = ${sum}. ${better ? "This is the best so far!" : `The best is still ${r.stats.best}.`}`);
  }
  r.add(bars(a, markAll(range(bestAt, bestAt + w - 1), "found"), { window: [bestAt, bestAt + w - 1] }), 5, "Done", `The maximum sum of any ${w} consecutive numbers is ${r.stats.best} (indexes ${bestAt}-${bestAt + w - 1}).`);
  return r.steps;
}

export function prefixSum(input: number[], q: number): AlgoStep[] {
  const a = [...input]; const n = a.length; const r = new Rec({ additions: 0 });
  const pre: (number | string)[] = Array(n + 1).fill("?"); pre[0] = 0;
  const rows = () => [{ label: "prefix", items: [...pre] }];
  r.add(bars(a, {}, { rows: rows() }), 0, "Start", "A prefix-sum array stores running totals so that the sum of any range can be answered with one subtraction.");
  for (let i = 0; i < n; i++) {
    pre[i + 1] = (pre[i] as number) + a[i]; r.inc("additions");
    r.add(bars(a, markAll(range(0, i), "range", { [i]: "active" }), { rows: rows() }), 2, `prefix[${i + 1}] = ${pre[i + 1]}`, `prefix[${i + 1}] = prefix[${i}] + a[${i}] = ${pre[i]} + ${a[i]} = ${pre[i + 1]}.`);
  }
  const l = Math.max(0, Math.min(q, n - 1));
  const total = (pre[n] as number) - (pre[l] as number);
  r.add(bars(a, markAll(range(l, n - 1), "found"), { rows: rows() }), 4, `Query sum(${l}..${n - 1})`, `Sum of indexes ${l} to ${n - 1} = prefix[${n}] - prefix[${l}] = ${pre[n]} - ${pre[l]} = ${total}. Only one subtraction, no matter how long the range is.`);
  return r.steps;
}

export function kadane(input: number[]): AlgoStep[] {
  const a = [...input]; const r = new Rec({ current: a[0] ?? 0, best: a[0] ?? 0 });
  let cur = a[0], best = a[0], s = 0, bs = 0, be = 0;
  r.add(bars(a, { 0: "active" }), 1, "Start", `Kadane's algorithm finds the maximum-sum contiguous subarray. Start with current = best = ${a[0]}.`);
  for (let i = 1; i < a.length; i++) {
    const extend = cur + a[i] > a[i];
    r.add(bars(a, { ...markAll(range(s, i - 1), "range"), [i]: "compare" }), 3, `Extend or restart at ${i}?`, `Look at ${a[i]}. Extending the current run gives ${cur} + ${a[i]} = ${cur + a[i]}; starting fresh gives ${a[i]}. ${extend ? "Extending is better." : "Starting fresh is better, so the old run is dropped."}`);
    if (!extend) s = i;
    cur = Math.max(a[i], cur + a[i]); r.stats.current = cur;
    if (cur > best) { best = cur; bs = s; be = i; r.stats.best = best; }
    r.add(bars(a, { ...markAll(range(bs, be), "found"), ...markAll(range(s, i), "range", {}), ...markAll(range(bs, be), "found") }), 4, `current = ${cur}`, `current = ${cur}. ${cur === best && be === i ? `That's a new best: ${best}.` : `The best so far is ${best} (indexes ${bs}-${be}).`}`);
  }
  r.add(bars(a, markAll(range(bs, be), "found")), 5, "Done", `Maximum subarray sum = ${best}, from index ${bs} to ${be}: [${a.slice(bs, be + 1).join(", ")}].`);
  return r.steps;
}
