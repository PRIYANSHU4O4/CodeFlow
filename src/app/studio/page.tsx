import { Workspace } from "@/features/studio/Workspace";
import { STARTERS, getLanguage } from "@/engine/languages";
import { StudioVisit } from "@/features/studio/StudioVisit";
import { getAlgo } from "@/engine/algorithms";

export const metadata = { title: "Code Studio - CodeFlow" };

export default async function StudioPage({ searchParams }: { searchParams: Promise<{ lang?: string; algo?: string }> }) {
  const sp = await searchParams;
  const lang = getLanguage(sp.lang ?? "python");
  const algo = sp.algo ? getAlgo(sp.algo) : undefined;
  const id = algo?.python ? "python" : lang.status === "ready" ? lang.id : "python";
  const code = algo?.python ?? STARTERS[id][0].code;
  return (
    <>
      <StudioVisit />
      <Workspace key={`${id}-${algo?.id ?? ""}`} initialLanguage={id} initialCode={code} />
    </>
  );
}
