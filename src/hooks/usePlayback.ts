"use client";
import { useCallback, useEffect, useState } from "react";

export const SPEEDS = [0.25, 0.5, 1, 1.5, 2] as const;

/** Playback over a list of deterministic snapshots. The index is the single source of truth, so
 *  stepping backward is an exact restore of an earlier snapshot. */
export function usePlayback(total: number, baseMs = 900) {
  const [index, setIndexRaw] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const last = Math.max(0, total - 1);
  const setIndex = useCallback((i: number) => setIndexRaw(Math.max(0, Math.min(i, last))), [last]);

  useEffect(() => {
    if (!playing) return;
    if (index >= last) { setPlaying(false); return; }
    const t = setTimeout(() => setIndexRaw((i) => Math.min(i + 1, last)), baseMs / speed);
    return () => clearTimeout(t);
  }, [playing, index, last, speed, baseMs]);

  return {
    index: Math.min(index, last), total, playing, speed, setSpeed, setIndex,
    next: () => { setPlaying(false); setIndex(index + 1); },
    prev: () => { setPlaying(false); setIndex(index - 1); },
    restart: () => { setPlaying(false); setIndexRaw(0); },
    play: () => { if (index >= last) setIndexRaw(0); setPlaying(true); },
    pause: () => setPlaying(false),
    atEnd: index >= last,
  };
}
export type Playback = ReturnType<typeof usePlayback>;
