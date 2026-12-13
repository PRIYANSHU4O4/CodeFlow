import Link from "next/link";
import { ALGORITHMS, ALGO_CATEGORIES } from "@/engine/algorithms";
import { LevelBadge } from "@/components/ui";
import { ExploredDot } from "@/features/dashboard/Widgets";

export const metadata = { title: "Algorithm Lab - CodeFlow" };

export default async function AlgorithmsPage({ searchParams }: { searchParams: Promise<{ cat?: string }> }) {
  const { cat } = await searchParams;
  const cats = ALGO_CATEGORIES.filter((c) => !cat || c === cat);
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Algorithm Lab</h1>
      <p className="mt-1 max-w-2xl text-sm text-muted">Every algorithm runs for real on your input, step by step. Edit the data, randomize it, scrub the timeline, and read why each step happens.</p>
      <div className="mt-4 flex flex-wrap gap-1.5">
        <Link href="/algorithms" className={`rounded-md border px-2.5 py-1 text-xs ${!cat ? "border-accent/60 bg-accent/15" : "border-line text-muted hover:text-fg"}`}>All</Link>
        {ALGO_CATEGORIES.map((c) => <Link key={c} href={`/algorithms?cat=${encodeURIComponent(c)}`} className={`rounded-md border px-2.5 py-1 text-xs ${cat === c ? "border-accent/60 bg-accent/15" : "border-line text-muted hover:text-fg"}`}>{c}</Link>)}
      </div>
      {cats.map((c) => (
        <section key={c} className="mt-8">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">{c}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {ALGORITHMS.filter((a) => a.category === c).map((a) => (
              <Link key={a.id} href={`/algorithms/${a.id}`} className="group rounded-lg border border-line bg-panel p-4 transition-colors hover:border-accent/50 hover:bg-raise">
                <div className="flex items-center justify-between"><LevelBadge level={a.level} /><span className="flex items-center gap-2 font-mono text-[11px] text-ok">{a.complexity.average}<ExploredDot id={`algo:${a.id}`} /></span></div>
                <div className="mt-2 font-medium group-hover:text-accent">{a.name}</div>
                <p className="mt-1 text-sm text-muted">{a.summary}</p>
              </Link>
            ))}
          </div>
        </section>
      ))}
      <section className="mt-10 rounded-lg border border-dashed border-line p-4 text-sm text-muted">
        <span className="font-medium text-fg">On the roadmap:</span> hash tables, heaps as a standalone structure, dynamic programming tables and backtracking. They are not implemented yet, so they are not listed above.
      </section>
    </div>
  );
}
