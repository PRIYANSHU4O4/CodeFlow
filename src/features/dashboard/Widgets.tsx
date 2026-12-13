"use client";
import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";
import { LESSONS, PATHS, getLesson, type LearningPath } from "@/data/lessons";
import { getAlgo } from "@/engine/algorithms";
import { LevelBadge, ProgressBar } from "@/components/ui";
import { useProgress } from "@/store/progress";

export function ExploredDot({ id }: { id: string }) {
  const done = useProgress((s) => s.explored.includes(id));
  return done ? <span title="Explored" className="inline-block size-2 rounded-full bg-ok" /> : null;
}

export function usePathProgress(path: LearningPath) {
  const completed = useProgress((s) => s.completedLessons);
  const explored = useProgress((s) => s.explored);
  const done = path.items.filter((i) => (i.type === "lesson" ? completed.includes(i.id) : explored.includes(`algo:${i.id}`)));
  const next = path.items.find((i) => !done.includes(i));
  return { done: done.length, total: path.items.length, ratio: path.items.length ? done.length / path.items.length : 0, next, doneIds: done.map((d) => d.id) };
}
export const itemHref = (i: { type: string; id: string }) => (i.type === "lesson" ? `/learn/${i.id}` : `/algorithms/${i.id}`);
export const itemTitle = (i: { type: string; id: string }) => (i.type === "lesson" ? getLesson(i.id)?.title : getAlgo(i.id)?.name) ?? i.id;

export function PathCard({ path }: { path: LearningPath }) {
  const p = usePathProgress(path);
  return (
    <Link href={`/learn#${path.id}`} className="group block rounded-lg border border-line bg-panel p-4 transition-colors hover:border-accent/50 hover:bg-raise">
      <div className="flex items-center justify-between"><LevelBadge level={path.level} /><span className="text-xs text-muted">{p.done}/{p.total}</span></div>
      <div className="mt-2 font-medium group-hover:text-accent">{path.title}</div>
      <p className="mt-1 line-clamp-2 text-sm text-muted">{path.description}</p>
      <ProgressBar value={p.ratio} className="mt-3" />
    </Link>
  );
}

export function PathDetail({ path }: { path: LearningPath }) {
  const p = usePathProgress(path);
  return (
    <section id={path.id} className="scroll-mt-20 rounded-lg border border-line bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
        <div>
          <div className="flex items-center gap-2"><h2 className="text-lg font-semibold">{path.title}</h2><LevelBadge level={path.level} /></div>
          <p className="mt-1 text-sm text-muted">{path.description}</p>
        </div>
        <div className="w-44"><div className="mb-1 text-right text-xs text-muted">{p.done} of {p.total} complete</div><ProgressBar value={p.ratio} /></div>
      </div>
      <ol className="grid gap-px bg-line sm:grid-cols-2">
        {path.items.map((it, i) => {
          const done = p.doneIds.includes(it.id);
          return (
            <li key={it.type + it.id} className="bg-panel">
              <Link href={itemHref(it)} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-raise">
                {done ? <CheckCircle2 className="size-4 text-ok" /> : <Circle className="size-4 text-dim" />}
                <span className="w-5 text-xs text-dim">{i + 1}</span>
                <span className="flex-1">{itemTitle(it)}</span>
                <span className="text-[10px] uppercase text-dim">{it.type === "lesson" ? "lesson" : "visualizer"}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function useRecommended(language: string, limit = 4) {
  const completed = useProgress((s) => s.completedLessons);
  const difficulty = useProgress((s) => s.difficulty);
  const order = { Beginner: 0, Intermediate: 1, Advanced: 2 } as const;
  return LESSONS.filter((l) => !completed.includes(l.id) && (difficulty === "all" || l.level === difficulty))
    .sort((a, b) => Number(b.language === language) - Number(a.language === language) || order[a.level] - order[b.level]).slice(0, limit);
}
export { PATHS };
