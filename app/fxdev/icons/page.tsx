// DEV 전용: 캐릭터 전용 특성 일러스트 전체 보기 (/fxdev/icons). 프로덕션 기능 아님.
import { notFound } from "next/navigation";
import { TRAITS } from "@/lib/game/traits";
import { TraitArt } from "../../_components/TraitIcons";

export default function TraitIconGallery() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <div className="min-h-screen bg-slate-950 p-6">
      <div className="grid grid-cols-6 gap-4">
        {TRAITS.map((t) => (
          <div key={t.id} className="flex flex-col items-center gap-1">
            <TraitArt id={t.id} className="h-36 w-36 rounded-2xl ring-2 ring-white/30" />
            <span className="text-center text-xs font-bold text-white">{t.title}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
