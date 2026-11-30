"use client";

import { useEffect, useRef, useState } from "react";
import { SummonEngine } from "@/lib/game/summon/engine";
import { SummonAudio } from "@/lib/game/summon/audio";
import { t, tj } from "@/lib/i18n";

// 뽑기 연출 — 실시간 3D 소환 시네마틱(엔진: lib/game/summon).
//  · 영화식 레터박스(카드 정렬 후 걷힘) · 건너뛰기(즉시 결과) · 결과 화면(소환 결과 + 지정 선택권 + 확인)
//  · 움직임 줄이기 설정이면 곧바로 결과 상태로 시작

type Char = { img: string; name: string; grade: string };
export type SummonResult = { id: string; isNew: boolean };

export default function SummonCinematic({ results, getChar, milestonesHit, onClose }:
  { results: SummonResult[]; getChar: (id: string) => Char; milestonesHit: number[]; onClose: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const engRef = useRef<SummonEngine | null>(null);
  const audioRef = useRef<SummonAudio | null>(null);
  const [phase, setPhase] = useState<"intro" | "reveal" | "done">("intro");

  useEffect(() => {
    const host = hostRef.current; if (!host) return;
    const cards = results.map((r) => { const c = getChar(r.id); return { img: c.img, name: t(c.name), grade: c.grade, isNew: r.isNew }; });
    const eng = new SummonEngine(host, cards, { onDone: () => setPhase("done") });
    engRef.current = eng;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) eng.skip();
    else { const a = new SummonAudio(); a.start(eng.plan, cards.length); audioRef.current = a; }
    if (process.env.NODE_ENV !== "production") (window as unknown as { __summon?: SummonEngine }).__summon = eng; // 검증용
    const iv = window.setInterval(() => { if (eng.time > eng.plan.emerge + 1.3) setPhase((p) => (p === "intro" ? "reveal" : p)); }, 100);
    return () => { window.clearInterval(iv); audioRef.current?.stop(); audioRef.current = null; eng.dispose(); engRef.current = null; };
    // 결과는 마운트 시점 기준 1회 연출
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const skip = () => { engRef.current?.skip(); audioRef.current?.stop(); audioRef.current = null; };
  const done = phase === "done";

  return (
    <div className="fixed inset-0 z-[70] select-none overflow-hidden bg-black">
      <div ref={hostRef} className="absolute inset-0" />
      {/* 레터박스 */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 bg-black transition-[height] duration-700 ease-out" style={{ height: phase === "intro" ? "9vh" : "0vh" }} />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 bg-black transition-[height] duration-700 ease-out" style={{ height: phase === "intro" ? "9vh" : "0vh" }} />

      {!done && (
        <button type="button" onClick={skip} data-sfx="none"
          className="absolute right-[3%] top-[calc(9vh+14px)] z-10 inline-flex items-center gap-2 rounded-md border border-white/25 bg-black/45 px-4 py-2 text-[13px] font-bold tracking-[0.2em] text-white/80 backdrop-blur-sm transition hover:border-white/50 hover:text-white">
          {t("건너뛰기")}
          <svg viewBox="0 0 20 12" className="h-3 w-5" aria-hidden><path d="M1 1l6 5-6 5zM9 1l6 5-6 5z" fill="currentColor" /><rect x="16" y="1" width="2" height="10" fill="currentColor" /></svg>
        </button>
      )}

      {done && (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-[4%] flex flex-col items-center smn-in">
            <span className="text-[11px] font-bold tracking-[0.6em] text-amber-100/55">SUMMON RESULT</span>
            <h2 className="bg-clip-text text-[clamp(22px,3.2vw,34px)] font-black tracking-[0.3em] text-transparent"
              style={{ backgroundImage: "linear-gradient(180deg,#fff6dc 10%,#f4d58a 55%,#b98632 100%)", filter: "drop-shadow(0 2px 2px rgba(0,0,0,0.9))" }}>{t("소환 결과")}</h2>
            <span className="mt-1 h-px w-48" style={{ background: "linear-gradient(90deg,transparent,rgba(244,213,138,0.7),transparent)" }} />
          </div>
          <div className="absolute inset-x-0 bottom-[4%] flex flex-col items-center gap-3 smn-in">
            {milestonesHit.length > 0 && (
              <div className="rounded-md border border-fuchsia-300/40 bg-fuchsia-950/60 px-5 py-1.5 text-[13px] font-black tracking-wider text-fuchsia-100 backdrop-blur-sm">
                {tj("누적 보상 · 지정 선택권 {n}", { n: <b className="text-fuchsia-300">+{milestonesHit.length}</b> })}
              </div>
            )}
            <button type="button" onClick={onClose} className="smn-ok">{t("확인")}</button>
          </div>
        </>
      )}
    </div>
  );
}
