import Link from "next/link";
import { ArrowRight, Boxes, Eye, GitBranch, Layers, MousePointerClick, PenLine, Play } from "lucide-react";
import { ButtonLink, LangDot, Badge, LevelBadge } from "@/components/ui";
import { LANGUAGES } from "@/engine/languages";
import { ALGORITHMS } from "@/engine/algorithms";
import { PATHS } from "@/data/lessons";
import { PathCard } from "@/features/dashboard/Widgets";
import { AlgoPreview, CodePreview } from "@/features/landing/Previews";

const STEPS = [
  { icon: PenLine, title: "Write", text: "Type or edit real code in a proper editor with syntax highlighting." },
  { icon: Play, title: "Execute", text: "A sandboxed engine runs it and records every event as a deterministic snapshot." },
  { icon: Eye, title: "Watch", text: "Variables, loops, branches, stack frames and memory animate from those exact events." },
  { icon: MousePointerClick, title: "Control", text: "Pause, step forward or back, scrub the timeline, and read why each step happened." },
];

export default function HomePage() {
  return (
    <div>
      <section className="mx-auto max-w-6xl px-4 pb-10 pt-14 sm:pt-20">
        <Badge tone="accent">Python & JavaScript run live in your browser</Badge>
        <h1 className="mt-4 max-w-3xl text-4xl font-semibold leading-[1.08] tracking-tight sm:text-6xl">Don&apos;t just learn code. <span className="text-accent">See how it works.</span></h1>
        <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted">Explore programming through interactive execution, real-time animations, and visual explanations. Understand every line, every variable, and every algorithm.</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <ButtonLink href="/dashboard">Start Learning <ArrowRight className="size-4" /></ButtonLink>
          <ButtonLink href="/algorithms" variant="ghost">Explore Visualizations</ButtonLink>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-16" aria-label="Interactive preview">
        <CodePreview />
        <p className="mt-3 text-center text-xs text-dim">This is the real engine: edit the code, press Run, then use the controls or timeline. No pre-recorded animation.</p>
      </section>

      <section className="mx-auto grid max-w-6xl items-center gap-8 px-4 pb-16 lg:grid-cols-2">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Algorithms you can step through</h2>
          <p className="mt-2 text-muted">Compare two bars, swap them, watch the array change. Every algorithm runs on your own input, and going back restores the exact earlier state.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {["bubble-sort", "merge-sort", "binary-search", "dijkstra", "fibonacci"].map((id) => <Link key={id} href={`/algorithms/${id}`} className="rounded-md border border-line bg-panel px-3 py-1.5 text-sm hover:border-accent/60">{ALGORITHMS.find((a) => a.id === id)!.name}</Link>)}
          </div>
          <Link href="/algorithms" className="mt-5 inline-flex items-center gap-1 text-sm text-accent hover:underline">Open the Algorithm Lab <ArrowRight className="size-4" /></Link>
        </div>
        <AlgoPreview />
      </section>

      <section className="border-y border-line bg-bg2/60">
        <div className="mx-auto max-w-6xl px-4 py-14">
          <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
          <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className="rounded-lg border border-line bg-panel p-4">
                <div className="flex items-center gap-2"><span className="grid size-8 place-items-center rounded-md bg-accent/15 text-accent"><s.icon className="size-4" /></span><span className="text-xs text-dim">0{i + 1}</span></div>
                <div className="mt-3 font-medium">{s.title}</div><p className="mt-1 text-sm text-muted">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14">
        <div className="mb-5 flex items-end justify-between"><div><h2 className="text-2xl font-semibold tracking-tight">Featured learning paths</h2><p className="mt-1 text-sm text-muted">Beginner to advanced. Take them in any order.</p></div><Link href="/learn" className="text-sm text-accent hover:underline">All paths</Link></div>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">{PATHS.slice(0, 3).map((p) => <PathCard key={p.id} path={p} />)}</div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-10 px-4 pb-16 lg:grid-cols-2">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Supported languages</h2>
          <p className="mt-1 text-sm text-muted">We only mark a language as runnable when its execution engine and visualization adapter really exist.</p>
          <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-panel">
            {LANGUAGES.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"><span className="flex items-center gap-2"><LangDot id={l.id} />{l.name}</span>{l.status === "ready" ? <Badge tone="ok">Runnable + visualized</Badge> : <Badge>Planned</Badge>}</li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Popular algorithms</h2>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {["bubble-sort", "quick-sort", "binary-search", "bfs", "dijkstra", "a-star", "kadane", "bst"].map((id) => { const a = ALGORITHMS.find((x) => x.id === id)!; return (
              <Link key={id} href={`/algorithms/${id}`} className="rounded-lg border border-line bg-panel p-3 hover:border-accent/60"><div className="flex items-center justify-between"><span className="text-sm font-medium">{a.name}</span><LevelBadge level={a.level} /></div><div className="mt-1 font-mono text-[11px] text-ok">{a.complexity.average}</div></Link>
            ); })}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-16">
        <div className="grid gap-4 rounded-xl border border-line bg-panel p-6 sm:grid-cols-3">
          {[{ i: Layers, t: "Call stack & frames", d: "Watch frames appear on calls and vanish on return." }, { i: Boxes, t: "Memory & references", d: "See variables point to lists, dicts and objects on the heap." }, { i: GitBranch, t: "Branches & loops", d: "Conditions pick a path; skipped branches are visibly dimmed." }].map((f) => (
            <div key={f.t}><f.i className="size-5 text-accent" /><div className="mt-2 font-medium">{f.t}</div><p className="mt-1 text-sm text-muted">{f.d}</p></div>
          ))}
        </div>
        <div className="mt-8 text-center"><ButtonLink href="/studio">Open the Code Studio <ArrowRight className="size-4" /></ButtonLink></div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-xs text-dim">
          <span>© CodeFlow - programming you can see, control and explore.</span>
          <nav className="flex gap-4" aria-label="Footer"><Link href="/dashboard" className="hover:text-fg">Dashboard</Link><Link href="/studio" className="hover:text-fg">Code Studio</Link><Link href="/algorithms" className="hover:text-fg">Algorithms</Link><Link href="/learn" className="hover:text-fg">Learn</Link></nav>
        </div>
      </footer>
    </div>
  );
}
