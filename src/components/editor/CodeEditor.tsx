"use client";
import { useMemo, useRef, type KeyboardEvent } from "react";
import { cx } from "@/components/ui";

const KW: Record<string, string[]> = {
  python: "False None True and as assert break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield".split(" "),
  javascript: "async await break case catch class const continue debugger default delete do else export extends finally for function if import in instanceof let new of return static super switch this throw try typeof var void while yield true false null undefined".split(" "),
};
const BUILTIN: Record<string, string[]> = {
  python: "print len range int float str bool list dict set tuple sum min max abs sorted reversed enumerate zip round type isinstance any all map filter input".split(" "),
  javascript: "console Math JSON Array Object Number String Boolean Map Set Error parseInt parseFloat".split(" "),
};

type Tok = { text: string; cls?: string };
function tokenizeLines(code: string, lang: string): Tok[][] {
  const kw = new Set(KW[lang] ?? []), bi = new Set(BUILTIN[lang] ?? []);
  const comment = lang === "python" ? "#[^\\n]*" : "\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/";
  const str = lang === "python" ? `[rRfFbB]{0,2}(?:"""[\\s\\S]*?"""|'''[\\s\\S]*?'''|"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*')` : "`(?:\\\\.|[^`\\\\])*`|\"(?:\\\\.|[^\"\\\\\\n])*\"|'(?:\\\\.|[^'\\\\\\n])*'";
  const re = new RegExp(`(${comment})|(${str})|(\\b\\d[\\d_]*\\.?\\d*(?:[eE][+-]?\\d+)?\\b)|([A-Za-z_$][\\w$]*)`, "g");
  const lines: Tok[][] = [[]];
  const push = (text: string, cls?: string) => {
    const parts = text.split("\n");
    parts.forEach((p, i) => { if (i > 0) lines.push([]); if (p) lines[lines.length - 1].push({ text: p, cls }); });
  };
  let last = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    if (m.index > last) push(code.slice(last, m.index));
    if (m[1]) push(m[1], "tok-com");
    else if (m[2]) push(m[2], "tok-str");
    else if (m[3]) push(m[3], "tok-num");
    else {
      const w = m[4]; const next = code[m.index + w.length];
      push(w, kw.has(w) ? "tok-kw" : bi.has(w) ? "tok-bi" : next === "(" ? "tok-fn" : undefined);
    }
    last = m.index + m[0].length;
  }
  if (last < code.length) push(code.slice(last));
  return lines;
}

interface Props {
  value: string;
  onChange: (v: string) => void;
  language: string;
  activeLine?: number;
  errorLine?: number;
  onRun?: () => void;
  readOnly?: boolean;
  minHeight?: number;
}

export function CodeEditor({ value, onChange, language, activeLine, errorLine, onRun, readOnly, minHeight = 0 }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const lines = useMemo(() => tokenizeLines(value, language), [value, language]);
  const indent = language === "python" ? "    " : "  ";

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); onRun?.(); return; }
    const { selectionStart: s, selectionEnd: en } = ta;
    const set = (text: string, caret: number) => { onChange(text); requestAnimationFrame(() => { ta.selectionStart = ta.selectionEnd = caret; }); };
    if (e.key === "Tab") {
      e.preventDefault();
      if (e.shiftKey) {
        const ls = value.lastIndexOf("\n", s - 1) + 1;
        if (value.startsWith(indent, ls)) set(value.slice(0, ls) + value.slice(ls + indent.length), Math.max(ls, s - indent.length));
        return;
      }
      set(value.slice(0, s) + indent + value.slice(en), s + indent.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const ls = value.lastIndexOf("\n", s - 1) + 1;
      const cur = value.slice(ls, s);
      const base = /^\s*/.exec(cur)![0];
      const opens = language === "python" ? /:\s*$/.test(cur) : /[{[(]\s*$/.test(cur);
      const ins = "\n" + base + (opens ? indent : "");
      set(value.slice(0, s) + ins + value.slice(en), s + ins.length);
    }
  };

  const gutterW = Math.max(2, String(lines.length).length) * 9 + 22;
  return (
    <div className="relative h-full overflow-auto bg-bg code-font" style={{ minHeight }} onClick={() => ref.current?.focus()}>
      <div className="grid min-h-full" style={{ gridTemplateColumns: `${gutterW}px 1fr` }}>
        <div className="sticky left-0 z-10 select-none border-r border-line bg-bg py-3 text-right text-dim" aria-hidden>
          {lines.map((_, i) => (
            <div key={i} className={cx("pr-3", i + 1 === activeLine && "text-accent", i + 1 === errorLine && "text-err")}>{i + 1}</div>
          ))}
        </div>
        <div className="grid py-3">
          <pre aria-hidden className="pointer-events-none m-0 px-3 [grid-area:1/1] whitespace-pre">
            {lines.map((toks, i) => (
              <div key={i} className={cx("min-w-full", i + 1 === activeLine && "line-active", i + 1 === errorLine && "line-error")} style={{ minHeight: 21 }}>
                {toks.length ? toks.map((t, j) => <span key={j} className={t.cls}>{t.text}</span>) : " "}
              </div>
            ))}
          </pre>
          <textarea
            ref={ref} value={value} readOnly={readOnly} spellCheck={false} autoCapitalize="off" autoCorrect="off" wrap="off"
            aria-label="Code editor" onChange={(e) => onChange(e.target.value)} onKeyDown={onKey}
            className="m-0 h-full w-full resize-none overflow-hidden whitespace-pre bg-transparent px-3 text-transparent caret-white outline-none [grid-area:1/1] selection:bg-accent/30"
            style={{ font: "inherit", lineHeight: "inherit", tabSize: 4 }}
          />
        </div>
      </div>
    </div>
  );
}
