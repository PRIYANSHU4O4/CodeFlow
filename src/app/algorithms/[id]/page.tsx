import { notFound } from "next/navigation";
import { AlgorithmLab } from "@/features/algorithms/AlgorithmLab";
import { ALGORITHMS, getAlgo } from "@/engine/algorithms";

export function generateStaticParams() {
  return ALGORITHMS.map((a) => ({ id: a.id }));
}

export default async function AlgorithmPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!getAlgo(id)) notFound();
  return <AlgorithmLab key={id} id={id} />;
}
