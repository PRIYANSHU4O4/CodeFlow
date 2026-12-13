"use client";
import { useEffect } from "react";
import { useProgress } from "@/store/progress";

export function StudioVisit() {
  useEffect(() => {
    const t = setTimeout(() => useProgress.getState().visit({ type: "studio", id: "studio", title: "Code Studio", href: "/studio" }), 300);
    return () => clearTimeout(t);
  }, []);
  return null;
}
