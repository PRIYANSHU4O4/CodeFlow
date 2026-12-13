"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { MotionConfig } from "framer-motion";
import { Flame, Search, Workflow } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useProgress } from "@/store/progress";
import { search, type SearchItem } from "@/features/search";
import { cx } from "@/components/ui";

const NAV = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/studio", label: "Code Studio" },
  { href: "/algorithms", label: "Algorithms" },
  { href: "/learn", label: "Learn" },
];

function SearchPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const results = useMemo(() => search(q), [q]);
  useEffect(() => { if (open) { setQ(""); setSel(0); setTimeout(() => inputRef.current?.focus(), 10); } }, [open]);
  const go = useCallback((it: SearchItem) => { onClose(); router.push(it.href); }, [onClose, router]);
  if (!open) return null;
  const suggestions = ["How does binary search work?", "What happens when a function is called?", "How does recursion work?", "What is stored in memory when I create a list?"];
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[12vh]" onMouseDown={onClose} role="dialog" aria-modal="true" aria-label="Search">
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-line bg-panel shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-line px-4">
          <Search className="size-4 text-muted" />
          <input
            ref={inputRef} value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, results.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
              else if (e.key === "Enter" && results[sel]) go(results[sel]);
              else if (e.key === "Escape") onClose();
            }}
            placeholder="Search languages, algorithms, concepts, or ask a question…"
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-dim" aria-label="Search query"
          />
          <kbd className="rounded border border-line px-1.5 text-[10px] text-dim">ESC</kbd>
        </div>
        <ul className="max-h-[50vh] overflow-auto p-1.5">
          {results.map((r, i) => (
            <li key={r.type + r.id}>
              <button onMouseEnter={() => setSel(i)} onClick={() => go(r)} className={cx("flex w-full items-center gap-3 rounded-md px-3 py-2 text-left", i === sel ? "bg-raise" : "")}>
                <span className="w-16 shrink-0 text-[10px] font-medium uppercase tracking-wide text-accent">{r.type}</span>
                <span className="min-w-0">
                  <span className="block truncate text-sm">{r.title}</span>
                  <span className="block truncate text-xs text-muted">{r.subtitle}</span>
                </span>
              </button>
            </li>
          ))}
          {!q && suggestions.map((s) => (
            <li key={s}><button onClick={() => setQ(s)} className="w-full rounded-md px-3 py-2 text-left text-sm text-muted hover:bg-raise hover:text-fg">Try: {s}</button></li>
          ))}
          {q && !results.length && <li className="px-3 py-6 text-center text-sm text-muted">No matches for “{q}”. Try “loop”, “sorting”, or “recursion”.</li>}
        </ul>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const streak = useProgress((s) => s.streak);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => { Promise.resolve(useProgress.persist.rehydrate()).then(() => { useProgress.getState().touch(); setHydrated(true); }); }, []);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  return (
    <MotionConfig reducedMotion="user">
      <div id="app-root" className="flex min-h-screen flex-col">
        <header className="sticky top-0 z-40 flex h-12 shrink-0 items-center gap-3 border-b border-line bg-bg/90 px-4 backdrop-blur">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight" aria-label="CodeFlow home">
            <span className="grid size-6 place-items-center rounded-md bg-accent text-[#0b0d12]"><Workflow className="size-4" /></span>
            <span>CodeFlow</span>
          </Link>
          <nav className="ml-2 flex items-center gap-0.5 overflow-x-auto" aria-label="Primary">
            {NAV.map((n) => {
              const active = pathname === n.href || (n.href !== "/" && pathname.startsWith(n.href));
              return <Link key={n.href} href={n.href} className={cx("whitespace-nowrap rounded-md px-2.5 py-1.5 text-[13px] transition-colors", active ? "bg-raise text-fg" : "text-muted hover:text-fg")}>{n.label}</Link>;
            })}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {hydrated && streak > 0 && <span className="hidden items-center gap-1 rounded-md border border-line px-2 py-1 text-xs text-warn sm:flex" title="Learning streak"><Flame className="size-3.5" />{streak}d</span>}
            <button onClick={() => setOpen(true)} className="flex h-8 items-center gap-2 rounded-md border border-line bg-panel px-2.5 text-xs text-muted hover:border-accent/50 hover:text-fg" aria-label="Open search">
              <Search className="size-3.5" /><span className="hidden sm:inline">Search</span><kbd className="hidden rounded border border-line px-1 text-[10px] sm:inline">⌘K</kbd>
            </button>
          </div>
        </header>
        <main className="min-h-0 flex-1">{children}</main>
        <SearchPalette open={open} onClose={() => setOpen(false)} />
      </div>
    </MotionConfig>
  );
}
