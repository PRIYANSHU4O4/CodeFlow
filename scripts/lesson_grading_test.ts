import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { LESSONS, getLesson } from "../src/data/lessons";
import { getLanguage } from "../src/engine/languages";
import { LessonView, evaluateExerciseCheck, type ExerciseRunRecord } from "../src/features/learning/LessonView";
import { Workspace } from "../src/features/studio/Workspace";

const pyVars = getLesson("py-variables")!;
const pyLang = getLanguage("python");
const jsLang = getLanguage("javascript");

// Scenario A: Incorrect -> correct without rerunning must reject stale output
{
  const wrongCode = "print(10)\n";
  const wrongRun: ExerciseRunRecord = { result: pyLang.run(wrongCode), code: wrongCode, language: "python" };
  const afterWrong = evaluateExerciseCheck({
    mode: "exercise",
    currentCode: wrongCode,
    lastRun: wrongRun,
    lessonLanguage: pyVars.language,
    expectedOutput: pyVars.exercise.expected,
  });
  assert.equal(afterWrong.ok, false);
  assert.match(afterWrong.msg, /Not quite/);

  // Student fixes code without pressing Run
  const editedCorrect = pyVars.exercise.solution;
  const staleCheck = evaluateExerciseCheck({
    mode: "exercise",
    currentCode: editedCorrect,
    lastRun: wrongRun,
    lessonLanguage: pyVars.language,
    expectedOutput: pyVars.exercise.expected,
  });
  assert.equal(staleCheck.ok, false);
  assert.match(staleCheck.msg, /changed since the last run/i);
  assert.match(staleCheck.msg, /Press Run/i);

  // Student presses Run on latest code, then checks
  const freshRun: ExerciseRunRecord = { result: pyLang.run(editedCorrect), code: editedCorrect, language: "python" };
  const freshCheck = evaluateExerciseCheck({
    mode: "exercise",
    currentCode: editedCorrect,
    lastRun: freshRun,
    lessonLanguage: pyVars.language,
    expectedOutput: pyVars.exercise.expected,
  });
  assert.equal(freshCheck.ok, true);
}

// Scenario B: Correct -> incorrect without rerunning must reject stale pass
{
  const okCode = pyVars.exercise.solution;
  const okRun: ExerciseRunRecord = { result: pyLang.run(okCode), code: okCode, language: "python" };
  const brokenCode = "print(0)\n";
  const res = evaluateExerciseCheck({
    mode: "exercise",
    currentCode: brokenCode,
    lastRun: okRun,
    lessonLanguage: pyVars.language,
    expectedOutput: pyVars.exercise.expected,
  });
  assert.equal(res.ok, false);
  assert.match(res.msg, /changed since the last run/i);
}

// Scenario C: Reset clears lastRun so Check cannot pass with previous result
{
  const res = evaluateExerciseCheck({
    mode: "exercise",
    currentCode: pyVars.exercise.starter,
    lastRun: null,
    lessonLanguage: pyVars.language,
    expectedOutput: pyVars.exercise.expected,
  });
  assert.equal(res.ok, false);
  assert.match(res.msg, /Press Run/i);
}

// Scenario E: Wrong language rejected even when stdout matches expected output
{
  const jsCode = "console.log(24);\n";
  const jsRun: ExerciseRunRecord = { result: jsLang.run(jsCode), code: jsCode, language: "javascript" };
  assert.equal(jsRun.result.stdout.trim(), pyVars.exercise.expected.trim());
  const res = evaluateExerciseCheck({
    mode: "exercise",
    currentCode: jsCode,
    lastRun: jsRun,
    lessonLanguage: pyVars.language,
    expectedOutput: pyVars.exercise.expected,
  });
  assert.equal(res.ok, false);
  assert.match(res.msg, /Python/i);
}

// Scenario F: Truncated execution (step limit) rejected even if stdout matches expected output
{
  const loopCode = "print(24)\nwhile True:\n    pass\n";
  const loopRun: ExerciseRunRecord = { result: pyLang.run(loopCode), code: loopCode, language: "python" };
  assert.equal(loopRun.result.error, undefined);
  assert.ok(loopRun.result.truncated);
  assert.equal(loopRun.result.stdout.trim(), pyVars.exercise.expected.trim());
  const res = evaluateExerciseCheck({
    mode: "exercise",
    currentCode: loopCode,
    lastRun: loopRun,
    lessonLanguage: pyVars.language,
    expectedOutput: pyVars.exercise.expected,
  });
  assert.equal(res.ok, false);
  assert.match(res.msg, /limit/i);
}

// Scenario G / Example mode: Cannot pass while still in example mode
{
  const sol = pyVars.exercise.solution;
  const run: ExerciseRunRecord = { result: pyLang.run(sol), code: sol, language: "python" };
  const res = evaluateExerciseCheck({
    mode: "example",
    currentCode: sol,
    lastRun: run,
    lessonLanguage: pyVars.language,
    expectedOutput: pyVars.exercise.expected,
  });
  assert.equal(res.ok, false);
}

// All 17 lessons: fresh solution passes, edited stale solution fails
for (const l of LESSONS) {
  const lang = getLanguage(l.language);
  const sol = l.exercise.solution;
  const run: ExerciseRunRecord = { result: lang.run(sol), code: sol, language: l.language };
  const pass = evaluateExerciseCheck({
    mode: "exercise",
    currentCode: sol,
    lastRun: run,
    lessonLanguage: l.language,
    expectedOutput: l.exercise.expected,
  });
  assert.equal(pass.ok, true, `Expected ${l.id} solution to pass`);

  const stale = evaluateExerciseCheck({
    mode: "exercise",
    currentCode: sol + "\n# edited",
    lastRun: run,
    lessonLanguage: l.language,
    expectedOutput: l.exercise.expected,
  });
  assert.equal(stale.ok, false, `Expected ${l.id} stale edit to fail`);
}

// Scenario D & Lesson Language Enforcement: Workspace SSR checks
{
  const lessonHtml = renderToString(
    React.createElement(Workspace, {
      variant: "lesson",
      initialLanguage: pyVars.language,
      initialCode: pyVars.code,
      originalCode: pyVars.code,
      loadRequest: {
        code: pyVars.exercise.starter,
        original: pyVars.exercise.starter,
        language: "javascript", // must remain constrained to lesson's initialLanguage
        key: 1,
      },
    }),
  );
  assert.ok(lessonHtml.includes("width = 4"), "Workspace should render exercise starter when loadRequest is provided");
  assert.ok(!lessonHtml.includes("z = x + y"), "Workspace should not keep lesson.code when loadRequest loads exercise starter");
  assert.ok(lessonHtml.includes("main.py"), "Lesson workspace must enforce lesson.language over loadRequest.language");
  assert.ok(!lessonHtml.includes('aria-label="Language"'), "Lesson workspace must not render language switcher select");

  const studioHtml = renderToString(
    React.createElement(Workspace, {
      variant: "studio",
      initialLanguage: "python",
      initialCode: "print(1)\n",
    }),
  );
  assert.ok(studioHtml.includes("JavaScript"), "Studio workspace must preserve language switching controls");

  const lvHtml = renderToString(React.createElement(LessonView, { lesson: pyVars }));
  assert.ok(lvHtml.includes("Check my answer"));
}

console.log(`lesson_grading_test: all assertions passed (${LESSONS.length} lessons + scenarios A-G).`);
