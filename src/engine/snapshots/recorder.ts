import type { EventType, Explain, FrameView, HeapView, Snapshot, VizMeta } from "../types";

export class LimitError extends Error {
  constructor(public kind: "steps" | "time" | "ops", message: string) { super(message); }
}

export interface CapturedState { frames: FrameView[]; heap: Record<number, HeapView>; depth: number }

/** Collects deterministic, self-contained snapshots. Each snapshot is a deep copy, so
 *  going backward is an exact restore – never an approximate "reverse animation". */
export class Recorder {
  snaps: Snapshot[] = [];
  stdout = "";
  private t0 = performance.now();
  private ops = 0;
  constructor(private capture: () => CapturedState, private maxSteps = 3000, private maxMs = 3500, private maxOps = 600000) {}

  tick() {
    if (++this.ops > this.maxOps) throw new LimitError("ops", "The program executed too many operations (possible infinite loop).");
    if ((this.ops & 1023) === 0 && performance.now() - this.t0 > this.maxMs) throw new LimitError("time", `Execution exceeded the ${Math.round(this.maxMs / 1000)}s time limit (possible infinite loop).`);
  }
  write(text: string) {
    this.stdout += text;
    if (this.stdout.length > 200000) throw new LimitError("ops", "Too much console output.");
  }
  emit(line: number, event: EventType, explain: Explain, viz: VizMeta = { kind: "none" }, extra: { variable?: string; value?: string; state?: CapturedState } = {}) {
    if (this.snaps.length >= this.maxSteps) throw new LimitError("steps", `The trace is limited to ${this.maxSteps} steps. Showing the first ${this.maxSteps}.`);
    const st = extra.state ?? this.capture();
    this.snaps.push({
      step: this.snaps.length + 1, line, event, variable: extra.variable, value: extra.value,
      frames: st.frames, heap: st.heap, depth: st.depth, stdout: this.stdout, explain, viz,
    });
  }
  elapsed() { return performance.now() - this.t0; }
}

export const FRIENDLY_HINTS: Record<string, string> = {
  SyntaxError: "Python could not understand this line. Check for a missing colon, bracket, or quote.",
  IndentationError: "Python uses indentation to group lines. Make sure the lines inside a block are indented by the same amount.",
  NameError: "A name was used before it was created. Check the spelling, or assign the variable before using it.",
  TypeError: "An operation was applied to values of the wrong type, e.g. adding a number to a string.",
  ZeroDivisionError: "You cannot divide by zero. Check the divisor before dividing.",
  IndexError: "You asked for a position that does not exist. Valid indexes go from 0 to length - 1.",
  KeyError: "That key is not in the dictionary. Use `key in d` or `d.get(key)` to check safely.",
  ValueError: "The value has the right type but an unacceptable content (e.g. int('abc')).",
  AttributeError: "That object has no such attribute or method. Check the name and the object's type.",
  RecursionError: "A function kept calling itself without stopping. Add a base case that ends the recursion.",
  ReferenceError: "A variable was used before it was declared. Declare it with let/const first.",
  RangeError: "A value was outside the allowed range - often runaway recursion.",
  LimitExceeded: "The program ran for too long or produced too many steps. Look for an infinite loop or reduce the input size.",
  Unsupported: "This feature is not supported by the CodeFlow engine yet. Try a simpler form.",
};
