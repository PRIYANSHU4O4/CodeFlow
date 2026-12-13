import { PATHS } from "@/data/lessons";
import { PathDetail } from "@/features/dashboard/Widgets";

export const metadata = { title: "Learn - CodeFlow" };

export default function LearnPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Learning paths</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">Every lesson has a concept, a reason it exists, runnable code, a step-by-step breakdown, common mistakes, an exercise and a quick check. Follow a path in order or jump anywhere - nothing is locked.</p>
      </div>
      {PATHS.map((p) => <PathDetail key={p.id} path={p} />)}
    </div>
  );
}
