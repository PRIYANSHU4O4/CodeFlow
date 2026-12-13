"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Clock, Lightbulb, XCircle } from "lucide-react";
import { LESSONS, type Lesson } from "@/data/lessons";
import { Workspace, type LoadRequest } from "@/features/studio/Workspace";
import { LevelBadge, Panel, cx } from "@/components/ui";
import { useProgress } from "@/store/progress";
import type { RunResult } from "@/engine/types";

const norm = (s: string) => s.split("\n").map((l) => l.trimEnd()).join("\n").trim();

export interface ExerciseRunRecord {
  result: RunResult;
  code: string;
  language: string;
}

export interface ExerciseCheckInput {
  mode: "example" | "exercise";
  currentCode: string;
  lastRun: ExerciseRunRecord | null;
  lessonLanguage: string;
  expectedOutput: string;
}

export function evaluateExerciseCheck({
  mode,
  currentCode,
  lastRun,
  lessonLanguage,
  expectedOutput,
}: ExerciseCheckInput): { ok: boolean; msg: string } {
  if (mode !== "exercise") {
    return { ok: false, msg: "Load the exercise starter first, write your solution in the editor, then press Run." };
  }
  if (!lastRun) {
    return { ok: false, msg: "Press Run in the editor first - your answer is checked against the output of your last run." };
  }
  if (lastRun.code !== currentCode) {
    return { ok: false, msg: "Your code changed since the last run. Press Run to execute your latest code, then click Check my answer." };
  }
  if (lastRun.language !== lessonLanguage) {
    const expectedLang = lessonLanguage === "python" ? "Python" : "JavaScript";
    return {
      ok: false,
      msg: `This run used ${lastRun.language}, but this lesson requires ${expectedLang}. Run the exercise using the lesson's required language.`,
    };
  }
  if (lastRun.result.truncated) {
    return { ok: false, msg: `Your program hit the execution limit before finishing (${lastRun.result.truncated}). Fix any infinite loop and run again.` };
  }
  if (lastRun.result.error) {
    return { ok: false, msg: `Your code stopped with ${lastRun.result.error.type}: ${lastRun.result.error.message}. Fix it and run again.` };
  }
  if (norm(lastRun.result.stdout) === norm(expectedOutput)) {
    return { ok: true, msg: "Correct! Your output matches the expected output." };
  }
  return {
    ok: false,
    msg: `Not quite. Expected output:\n${expectedOutput}\n\nYour output:\n${lastRun.result.stdout || "(nothing printed)"}`,
  };
}

function H({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{children}</h2>;
}

export function LessonView({ lesson }: { lesson: Lesson }) {
  const visit = useProgress((s) => s.visit);
  const completed = useProgress((s) => s.completedLessons.includes(lesson.id));
  const exerciseDone = useProgress((s) => s.exercisesDone.includes(lesson.id));
  const quizDone = useProgress((s) => s.quizDone.includes(lesson.id));
  const { completeLesson, completeExercise, completeQuiz } = useProgress.getState();
  const [load, setLoad] = useState<LoadRequest | null>(null);
  const [mode, setMode] = useState<"example" | "exercise">("example");
  const loadSeqRef = useRef(0);
  const currentCodeRef = useRef(lesson.code);
  const lastRun = useRef<ExerciseRunRecord | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [hint, setHint] = useState(false);
  const [solution, setSolution] = useState(false);
  const [answer, setAnswer] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => { visit({ type: "lesson", id: lesson.id, title: lesson.title, href: `/learn/${lesson.id}` }); }, [lesson.id, lesson.title, visit]);

  const same = LESSONS.filter((l) => l.language === lesson.language);
  const idx = same.findIndex((l) => l.id === lesson.id);
  const prev = same[idx - 1], next = same[idx + 1];

  const loadExample = () => {
    loadSeqRef.current += 1;
    currentCodeRef.current = lesson.code;
    lastRun.current = null;
    setMode("example");
    setFeedback(null);
    setLoad({ code: lesson.code, original: lesson.code, language: lesson.language, key: loadSeqRef.current });
  };
  const loadExercise = () => {
    loadSeqRef.current += 1;
    currentCodeRef.current = lesson.exercise.starter;
    lastRun.current = null;
    setMode("exercise");
    setFeedback(null);
    setLoad({ code: lesson.exercise.starter, original: lesson.exercise.starter, language: lesson.language, key: loadSeqRef.current });
  };
  const handleCodeChange = useCallback((nextCode: string) => {
    currentCodeRef.current = nextCode;
    setFeedback(null);
  }, []);
  const handleWorkspaceReset = useCallback(() => {
    lastRun.current = null;
    setFeedback(null);
  }, []);
  const handleResult = useCallback((r: ExerciseRunRecord) => {
    currentCodeRef.current = r.code;
    lastRun.current = r;
  }, []);
  const check = () => {
    const res = evaluateExerciseCheck({
      mode,
      currentCode: currentCodeRef.current,
      lastRun: lastRun.current,
      lessonLanguage: lesson.language,
      expectedOutput: lesson.exercise.expected,
    });
    if (res.ok) completeExercise(lesson.id);
    setFeedback(res);
  };
  const submitQuiz = () => { if (answer === null) return; setSubmitted(true); if (answer === lesson.quiz.answer) completeQuiz(lesson.id); };

  return (
    <div className="mx-auto grid max-w-[1500px] gap-4 p-4 xl:grid-cols-[minmax(380px,460px)_minmax(0,1fr)]">
      <article className="min-w-0 space-y-5">
        <div>
          <Link href="/learn" className="text-xs text-muted hover:text-accent">← Learning paths</Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{lesson.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
            <LevelBadge level={lesson.level} /><span className="capitalize">{lesson.language}</span><span className="flex items-center gap-1"><Clock className="size-3" />{lesson.minutes} min</span>
            {completed && <span className="flex items-center gap-1 text-ok"><CheckCircle2 className="size-3.5" />Completed</span>}
          </div>
        </div>
        <section><H>Concept</H><p className="text-[15px] leading-relaxed">{lesson.intro}</p></section>
        <section><H>Why it exists</H><p className="text-[15px] leading-relaxed text-muted">{lesson.why}</p></section>
        <section>
          <H>Step-by-step breakdown</H>
          <ol className="space-y-2">{lesson.steps.map((s, i) => <li key={i} className="flex gap-3 text-sm leading-relaxed"><span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-accent/20 text-[11px] font-semibold text-accent">{i + 1}</span>{s}</li>)}</ol>
          <button onClick={loadExample} className="mt-3 rounded-md border border-line bg-panel px-3 py-1.5 text-xs hover:border-accent/60">Reload the example code in the editor</button>
          <p className="mt-2 text-xs text-dim">Edit the code any way you like and press Run - the visualization follows your changes.</p>
        </section>
        <section>
          <H>Common mistakes</H>
          <ul className="space-y-1.5">{lesson.mistakes.map((m, i) => <li key={i} className="flex gap-2 text-sm text-muted"><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" />{m}</li>)}</ul>
        </section>
        <Panel className="p-4">
          <H>Practice exercise {exerciseDone && <span className="ml-1 text-ok">· solved ✓</span>}</H>
          <p className="text-sm leading-relaxed">{lesson.exercise.prompt}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={loadExercise} className="rounded-md border border-line bg-bg2 px-3 py-1.5 text-xs hover:border-accent/60">Load exercise starter</button>
            <button onClick={check} className="rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-[#0b0d12] hover:bg-[#a094ff]">Check my answer</button>
            <button onClick={() => setHint((h) => !h)} className="flex items-center gap-1 rounded-md border border-line px-3 py-1.5 text-xs text-muted hover:text-fg"><Lightbulb className="size-3" />Hint</button>
            <button onClick={() => setSolution((h) => !h)} className="rounded-md border border-line px-3 py-1.5 text-xs text-muted hover:text-fg">Solution</button>
          </div>
          {hint && <p className="mt-2 rounded-md bg-warn/10 p-2 text-xs text-warn">{lesson.exercise.hint}</p>}
          {solution && <pre className="mt-2 overflow-auto rounded-md bg-bg p-2 font-mono text-xs">{lesson.exercise.solution}</pre>}
          {feedback && <div role="status" className={cx("mt-2 flex gap-2 whitespace-pre-wrap rounded-md border p-2.5 text-sm", feedback.ok ? "border-ok/40 bg-ok/10 text-ok" : "border-err/40 bg-err/10 text-err")}>{feedback.ok ? <CheckCircle2 className="size-4 shrink-0" /> : <XCircle className="size-4 shrink-0" />}<span>{feedback.msg}</span></div>}
        </Panel>
        <Panel className="p-4">
          <H>Knowledge check {quizDone && <span className="ml-1 text-ok">· passed ✓</span>}</H>
          <p className="text-sm font-medium">{lesson.quiz.q}</p>
          <div className="mt-2 space-y-1.5" role="radiogroup" aria-label="Answer options">
            {lesson.quiz.options.map((o, i) => (
              <button key={i} role="radio" aria-checked={answer === i} onClick={() => { setAnswer(i); setSubmitted(false); }}
                className={cx("flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm", answer === i ? "border-accent bg-accent/10" : "border-line hover:border-accent/40", submitted && i === lesson.quiz.answer && "border-ok bg-ok/10")}>
                <span className={cx("size-3.5 rounded-full border", answer === i ? "border-accent bg-accent" : "border-dim")} />{o}
              </button>
            ))}
          </div>
          <button onClick={submitQuiz} disabled={answer === null} className="mt-3 rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-[#0b0d12] disabled:opacity-40">Submit answer</button>
          {submitted && <p className={cx("mt-2 text-sm", answer === lesson.quiz.answer ? "text-ok" : "text-err")}>{answer === lesson.quiz.answer ? "Correct! " : "Not quite. "}<span className="text-muted">{lesson.quiz.explain}</span></p>}
        </Panel>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          {prev ? <Link href={`/learn/${prev.id}`} className="flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" />{prev.title}</Link> : <span />}
          <button onClick={() => completeLesson(lesson.id)} className={cx("rounded-md px-4 py-2 text-sm font-semibold", completed ? "border border-ok/40 bg-ok/10 text-ok" : "bg-ok text-[#0b0d12] hover:brightness-110")}>{completed ? "Lesson completed ✓" : "Mark lesson complete"}</button>
          {next ? <Link href={`/learn/${next.id}`} className="flex items-center gap-1 text-sm text-muted hover:text-fg">{next.title}<ArrowRight className="size-4" /></Link> : <span />}
        </div>
      </article>
      <div className="min-w-0 xl:sticky xl:top-16 xl:self-start">
        <div className="overflow-hidden rounded-lg border border-line">
          <Workspace key={lesson.id} variant="lesson" initialLanguage={lesson.language} initialCode={lesson.code} originalCode={lesson.code} loadRequest={load} onResult={handleResult} onCodeChange={handleCodeChange} onReset={handleWorkspaceReset} />
        </div>
      </div>
    </div>
  );
}
