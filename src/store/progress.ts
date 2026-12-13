"use client";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ExplainLevel } from "@/engine/types";

export interface RecentItem { type: "lesson" | "algo" | "studio"; id: string; title: string; href: string; at: number }
type Difficulty = "all" | "Beginner" | "Intermediate" | "Advanced";

interface ProgressState {
  language: string;
  level: ExplainLevel;
  difficulty: Difficulty;
  completedLessons: string[];
  exercisesDone: string[];
  quizDone: string[];
  explored: string[];
  recent: RecentItem[];
  streak: number;
  lastActive: string;
  activeDays: string[];
  setLanguage: (l: string) => void;
  setLevel: (l: ExplainLevel) => void;
  setDifficulty: (d: Difficulty) => void;
  completeLesson: (id: string) => void;
  completeExercise: (id: string) => void;
  completeQuiz: (id: string) => void;
  explore: (key: string) => void;
  visit: (item: Omit<RecentItem, "at">) => void;
  touch: () => void;
  reset: () => void;
}

const day = (d = new Date()) => d.toISOString().slice(0, 10);
const add = (arr: string[], v: string) => (arr.includes(v) ? arr : [...arr, v]);

const initial = { language: "python", level: "beginner" as ExplainLevel, difficulty: "all" as Difficulty, completedLessons: [], exercisesDone: [], quizDone: [], explored: [], recent: [], streak: 0, lastActive: "", activeDays: [] };

export const useProgress = create<ProgressState>()(
  persist(
    (set, get) => ({
      ...initial,
      setLanguage: (language) => set({ language }),
      setLevel: (level) => set({ level }),
      setDifficulty: (difficulty) => set({ difficulty }),
      completeLesson: (id) => { get().touch(); set((s) => ({ completedLessons: add(s.completedLessons, id) })); },
      completeExercise: (id) => { get().touch(); set((s) => ({ exercisesDone: add(s.exercisesDone, id) })); },
      completeQuiz: (id) => { get().touch(); set((s) => ({ quizDone: add(s.quizDone, id) })); },
      explore: (key) => set((s) => ({ explored: add(s.explored, key) })),
      visit: (item) => {
        get().touch();
        set((s) => ({ recent: [{ ...item, at: Date.now() }, ...s.recent.filter((r) => !(r.type === item.type && r.id === item.id))].slice(0, 12), explored: add(s.explored, `${item.type}:${item.id}`) }));
      },
      touch: () => {
        const s = get(); const today = day();
        if (s.lastActive === today) return;
        const y = day(new Date(Date.now() - 86400000));
        set({ streak: s.lastActive === y ? s.streak + 1 : 1, lastActive: today, activeDays: add(s.activeDays, today).slice(-60) });
      },
      reset: () => set({ ...initial }),
    }),
    { name: "codeflow-progress-v1", skipHydration: true },
  ),
);
