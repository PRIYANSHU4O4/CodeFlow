import Link from "next/link";
import type { ReactNode } from "react";

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");

const LEVEL_STYLE: Record<string, string> = {
  Beginner: "text-ok border-ok/30 bg-ok/10",
  Intermediate: "text-warn border-warn/30 bg-warn/10",
  Advanced: "text-err border-err/30 bg-err/10",
};
export function LevelBadge({ level }: { level: string }) {
  return <span className={cx("inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide", LEVEL_STYLE[level] ?? "text-muted border-line")}>{level}</span>;
}
export function Badge({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "accent" | "ok" | "warn" }) {
  const t = { muted: "text-muted border-line bg-bg2", accent: "text-accent border-accent/30 bg-accent/10", ok: "text-ok border-ok/30 bg-ok/10", warn: "text-warn border-warn/30 bg-warn/10" }[tone];
  return <span className={cx("inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium", t)}>{children}</span>;
}
export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-lg border border-line bg-panel", className)}>{children}</div>;
}
export function PanelHeader({ title, right, icon }: { title: string; right?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-line px-3">
      <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{icon}{title}</h3>
      {right}
    </div>
  );
}
export function ProgressBar({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cx("h-1.5 w-full overflow-hidden rounded-full bg-line", className)} role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-accent transition-all duration-500" style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }} />
    </div>
  );
}
export function ButtonLink({ href, children, variant = "primary", className }: { href: string; children: ReactNode; variant?: "primary" | "ghost"; className?: string }) {
  return (
    <Link href={href} className={cx("inline-flex h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium transition-colors", variant === "primary" ? "bg-accent text-[#0b0d12] hover:bg-[#a094ff]" : "border border-line bg-panel text-fg hover:border-accent/50 hover:bg-raise", className)}>
      {children}
    </Link>
  );
}
export function SectionTitle({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {sub && <p className="mt-0.5 text-sm text-muted">{sub}</p>}
      </div>
      {right}
    </div>
  );
}
export const LANG_COLOR: Record<string, string> = { python: "#5eb3ff", javascript: "#f4d35e", typescript: "#5e8bff", java: "#f4905e", c: "#8aa0b8", cpp: "#b58cff" };
export function LangDot({ id }: { id: string }) {
  return <span className="inline-block size-2 rounded-full" style={{ background: LANG_COLOR[id] ?? "#94a3b8" }} aria-hidden />;
}
