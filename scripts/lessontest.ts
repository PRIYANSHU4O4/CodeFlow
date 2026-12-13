import { LESSONS } from "../src/data/lessons";
import { getLanguage } from "../src/engine/languages";
for (const l of LESSONS) {
  const lang = getLanguage(l.language);
  const r = lang.run(l.code); const s = lang.run(l.exercise.solution);
  const okSol = s.stdout.trim() === l.exercise.expected.trim();
  console.log(l.id, "code:", r.ok ? "ok" : "FAIL " + JSON.stringify(r.error), "steps", r.snapshots.length, "| solution:", okSol ? "ok" : `FAIL got ${JSON.stringify(s.stdout)} ${JSON.stringify(s.error)}`);
}
