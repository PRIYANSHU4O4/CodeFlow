"use client";
import Link from "next/link";
import { ArrowRight, BookOpen, Flame, Target, Trophy, Zap } from "lucide-react";
import { ALGORITHMS } from "@/engine/algorithms";
import { LANGUAGES } from "@/engine/languages";
import { LESSONS, PATHS } from "@/data/lessons";
import { Badge, LangDot, LevelBadge, ProgressBar, SectionTitle } from "@/components/ui";
import { useProgress } from "@/store/progress";
import { PathCard, itemHref, itemTitle, useRecommended, usePathProgress } from "./Widgets";

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string | number }) {
  return <div className="flex items-center gap-3 rounded-lg border border-line bg-panel p-3"><span className="grid size-9 place-items-center rounded-md bg-accent/15 text-accent">{icon}</span><div><div className="text-xl font-semibold leading-none">{value}</div><div className="mt-1 text-xs text-muted">{label}</div></div></div>;
}
function PathRow({ path }: { path: (typeof PATHS)[number] }) {
  const p = usePathProgress(path);
  return <li className="py-2"><div className="mb-1 flex justify-between text-xs"><span>{path.title}</span><span className="text-muted">{Math.round(p.ratio * 100)}%</span></div><ProgressBar value={p.ratio} /></li>;
}

export function Dashboard() {
  const s = useProgress();
  const rec = useRecommended(s.language, 4);
  const lastLesson = s.recent[0];
  const nextPath = PATHS.map((p) => ({ p, next: p.items.find((i) => (i.type === "lesson" ? !s.completedLessons.includes(i.id) : !s.explored.includes(`algo:${i.id}`))) })).find((x) => x.next && x.p.language === s.language) ?? PATHS.map((p) => ({ p, next: p.items[0] }))[0];
  const levels = ["Beginner", "Intermediate", "Advanced"] as const;
  const shown = levels.filter((l) => s.difficulty === "all" || s.difficulty === l);
  const completedPct = LESSONS.length ? s.completedLessons.length / LESSONS.length : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1><p className="mt-1 text-sm text-muted">Pick up where you left off. Progress is saved in this browser.</p></div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1.5 text-muted">Language
            <select value={s.language} onChange={(e) => s.setLanguage(e.target.value)} className="h-8 rounded-md border border-line bg-panel px-2 text-fg" aria-label="Preferred language">{LANGUAGES.filter((l) => l.status === "ready").map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          </label>
          <label className="flex items-center gap-1.5 text-muted">Difficulty
            <select value={s.difficulty} onChange={(e) => s.setDifficulty(e.target.value as "all")} className="h-8 rounded-md border border-line bg-panel px-2 text-fg" aria-label="Difficulty preference"><option value="all">All levels</option>{levels.map((l) => <option key={l}>{l}</option>)}</select>
          </label>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={<Flame className="size-5" />} label="Day streak" value={s.streak} />
        <Stat icon={<Trophy className="size-5" />} label="Lessons completed" value={`${s.completedLessons.length}/${LESSONS.length}`} />
        <Stat icon={<Target className="size-5" />} label="Exercises solved" value={s.exercisesDone.length} />
        <Stat icon={<Zap className="size-5" />} label="Concepts explored" value={s.explored.length} />
      </div>

      <section>
        <SectionTitle title="Continue learning" />
        <div className="grid gap-3 md:grid-cols-2">
          <Link href={itemHref(nextPath.next!)} className="group rounded-lg border border-accent/40 bg-accent/10 p-4 hover:bg-accent/15">
            <div className="text-xs text-accent">Up next · {nextPath.p.title}</div>
            <div className="mt-1 flex items-center gap-2 text-lg font-medium">{itemTitle(nextPath.next!)}<ArrowRight className="size-4 transition-transform group-hover:translate-x-1" /></div>
            <p className="mt-1 text-sm text-muted">The next step on your path.</p>
          </Link>
          <Link href={lastLesson?.href ?? "/studio"} className="group rounded-lg border border-line bg-panel p-4 hover:border-accent/50">
            <div className="text-xs text-muted">{lastLesson ? "Pick up where you left off" : "Start experimenting"}</div>
            <div className="mt-1 flex items-center gap-2 text-lg font-medium">{lastLesson?.title ?? "Open the Code Studio"}<ArrowRight className="size-4 transition-transform group-hover:translate-x-1" /></div>
            <p className="mt-1 text-sm text-muted">{lastLesson ? "Your most recent topic." : "Write code, run it, and watch it execute."}</p>
          </Link>
        </div>
      </section>

      <section>
        <SectionTitle title="Programming languages" sub="Only languages with a working execution engine can run code." />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {LANGUAGES.map((l) => (
            <div key={l.id} className="rounded-lg border border-line bg-panel p-4">
              <div className="flex items-center justify-between"><span className="flex items-center gap-2 font-medium"><LangDot id={l.id} />{l.name}</span>{l.status === "ready" ? <Badge tone="ok">Runnable</Badge> : <Badge>Planned</Badge>}</div>
              <p className="mt-1.5 text-xs text-muted">{l.notes}</p>
              {l.status === "ready" ? <Link href={`/studio?lang=${l.id}`} onClick={() => s.setLanguage(l.id)} className="mt-3 inline-flex items-center gap-1 text-sm text-accent hover:underline">Open in Studio <ArrowRight className="size-3.5" /></Link> : <span className="mt-3 inline-block text-xs text-dim">Needs a sandboxed runtime + visualization adapter</span>}
            </div>
          ))}
        </div>
      </section>

      <section>
        <SectionTitle title="Learning paths" sub="Beginner → Intermediate → Advanced. Follow any order you like." />
        {shown.map((lv) => {
          const ps = PATHS.filter((p) => p.level === lv);
          if (!ps.length) return null;
          return <div key={lv} className="mb-5"><div className="mb-2"><LevelBadge level={lv} /></div><div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">{ps.map((p) => <PathCard key={p.id} path={p} />)}</div></div>;
        })}
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <section>
          <SectionTitle title="Popular algorithms" right={<Link href="/algorithms" className="text-sm text-accent hover:underline">All algorithms</Link>} />
          <div className="flex flex-wrap gap-2">
            {["bubble-sort", "binary-search", "merge-sort", "quick-sort", "bfs", "dijkstra", "fibonacci", "kadane"].map((id) => { const a = ALGORITHMS.find((x) => x.id === id)!; return <Link key={id} href={`/algorithms/${id}`} className="rounded-md border border-line bg-panel px-3 py-1.5 text-sm hover:border-accent/60">{a.name}</Link>; })}
          </div>
          <h3 className="mb-2 mt-6 text-sm font-semibold">Data structures</h3>
          <div className="grid grid-cols-2 gap-2">
            {ALGORITHMS.filter((a) => a.category === "Data Structures").map((a) => <Link key={a.id} href={`/algorithms/${a.id}`} className="rounded-md border border-line bg-panel p-3 text-sm hover:border-accent/60"><div className="font-medium">{a.name}</div><div className="mt-0.5 text-xs text-muted">{a.summary}</div></Link>)}
          </div>
        </section>
        <section>
          <SectionTitle title="Learning progress" />
          <div className="rounded-lg border border-line bg-panel p-4">
            <div className="mb-1 flex justify-between text-sm"><span>All lessons</span><span className="text-muted">{Math.round(completedPct * 100)}%</span></div>
            <ProgressBar value={completedPct} />
            <ul className="mt-3 divide-y divide-line">{PATHS.map((p) => <PathRow key={p.id} path={p} />)}</ul>
          </div>
        </section>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <section>
          <SectionTitle title="Recommended lessons" />
          <ul className="space-y-2">
            {rec.map((l) => <li key={l.id}><Link href={`/learn/${l.id}`} className="flex items-center gap-3 rounded-lg border border-line bg-panel p-3 hover:border-accent/50"><BookOpen className="size-4 text-accent" /><div className="min-w-0 flex-1"><div className="text-sm font-medium">{l.title}</div><div className="truncate text-xs text-muted">{l.summary}</div></div><LevelBadge level={l.level} /></Link></li>)}
            {!rec.length && <li className="rounded-lg border border-line bg-panel p-4 text-sm text-muted">You have completed every lesson for this difficulty. Try another level or explore the Algorithm Lab.</li>}
          </ul>
        </section>
        <section>
          <SectionTitle title="Recently explored" />
          <ul className="space-y-2">
            {s.recent.slice(0, 5).map((r) => <li key={r.type + r.id}><Link href={r.href} className="flex items-center justify-between rounded-lg border border-line bg-panel p-3 text-sm hover:border-accent/50"><span>{r.title}</span><span className="text-[10px] uppercase text-dim">{r.type}</span></Link></li>)}
            {!s.recent.length && <li className="rounded-lg border border-line bg-panel p-4 text-sm text-muted">Nothing yet. Open a lesson, an algorithm, or the Code Studio and it will show up here.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
