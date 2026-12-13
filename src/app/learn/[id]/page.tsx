import { notFound } from "next/navigation";
import { LessonView } from "@/features/learning/LessonView";
import { LESSONS, getLesson } from "@/data/lessons";

export function generateStaticParams() {
  return LESSONS.map((l) => ({ id: l.id }));
}

export default async function LessonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const lesson = getLesson(id);
  if (!lesson) notFound();
  return <LessonView key={id} lesson={lesson} />;
}
