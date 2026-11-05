"use client";

import { useEffect, useMemo, useRef, useState } from "react";

// 가챠 연출 — 사용자 제공 에셋 기반.
//  각 모드: 애니메이션 영상 재생 → 끝나면 카드 이미지에 뽑은 캐릭터(cemb) 공개.
//  캐릭터 카드 = /ui/cemb-N.webp (getChar().img). 등급 글로우 + NEW 배지.

const ONE_IMG = "/card-1.png";
const ONE_VIDEO = "/card-1-anim.mp4";
const TEN_IMG = "/card-10.png";
const TEN_VIDEO = "/card-10-anim.mp4";
// 카드 이미지 원본 비율(스테이지를 이미지에 맞춰 object-fill → 슬롯 정렬 정확)
const ONE_ASPECT = "1003 / 551";
const TEN_ASPECT = "730 / 407";

// 측정값(% 기준). 1장 흰 칸 / 10장 5×2 슬롯.
const ONE_SLOT = { left: 42.3, top: 29.8, width: 15.9, height: 41.0 };
const TEN_COLS = [28.8, 39.2, 50.1, 60.8, 71.7];
const TEN_ROWS = [37, 63.8];
const TEN_CARD_W = 9;   // 슬롯 카드 폭 %
const TEN_CARD_H = 25;  // 슬롯 카드 높이 %

const GLOW: Record<string, string> = {
  common: "rgba(203,214,226,0.0)",
  epic: "rgba(167,139,250,0.75)",
  legendary: "rgba(251,191,36,0.85)",
  mythic: "rgba(251,113,133,0.9)",
};
const glowOf = (g: string) => GLOW[g] ?? GLOW.common;

type Char = { img: string; name: string; grade: string };
export type RevealResult = { id: string; isNew: boolean };

export default function CardReveal({ results, getChar, milestonesHit, onClose, startShown = false }:
  { results: RevealResult[]; getChar: (id: string) => Char; milestonesHit: number[]; onClose: () => void; startShown?: boolean }) {
  const single = results.length === 1;
  const [shown, setShown] = useState(startShown); // 카드(캐릭터) 공개 시작
  const [done, setDone] = useState(false);      // 확인 버튼 노출
  const videoRef = useRef<HTMLVideoElement>(null);

  const slots = useMemo(() => {
    if (single) return [ONE_SLOT];
    return results.map((_, i) => {
      const cx = TEN_COLS[i % 5], cy = TEN_ROWS[Math.floor(i / 5)];
      return { left: cx - TEN_CARD_W / 2, top: cy - TEN_CARD_H / 2, width: TEN_CARD_W, height: TEN_CARD_H };
    });
  }, [single, results]);

  // 영상 자동재생(소리 가능, 막히면 음소거 폴백) → onEnded에서 공개
  useEffect(() => {
    if (startShown) return;        // 테스트: 바로 공개
    const v = videoRef.current;
    if (!v) return;
    v.play().catch(() => { v.muted = true; v.play().catch(() => setShown(true)); });
    const safety = window.setTimeout(() => setShown(true), 30000); // 종료 이벤트 누락 대비
    return () => clearTimeout(safety);
  }, [startShown]);

  // 공개가 시작되면 스태거 시간 후 확인 버튼
  useEffect(() => {
    if (!shown) return;
    const dur = (single ? 0.9 : results.length * 0.12 + 0.7) * 1000;
    const t = window.setTimeout(() => setDone(true), dur);
    return () => clearTimeout(t);
  }, [shown, single, results.length]);

  const endVideo = () => setShown(true);
  const skipVideo = () => {
    const v = videoRef.current;
    if (v) { try { v.pause(); } catch {} }
    setShown(true);
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex select-none items-center justify-center px-4"
      style={{ background: "radial-gradient(circle at 50% 46%, rgba(6,6,14,0.45), rgba(0,0,0,0.9) 85%)", backdropFilter: "blur(2px)" }}
      onClick={done ? onClose : undefined}
    >
      {/* 영상 건너뛰기 */}
      {!shown && (
        <button
          onClick={(e) => { e.stopPropagation(); skipVideo(); }}
          className="absolute right-[4%] top-[5%] z-[80] inline-flex items-center gap-1.5 rounded-full border border-white/40 bg-black/55 px-4 py-2 text-sm font-black text-white/90 backdrop-blur-sm transition hover:bg-black/80 hover:text-white active:scale-95"
        >
          건너뛰기 ⏭
        </button>
      )}
      <div className="relative w-full [container-type:size]" style={{ maxWidth: `min(94vw, calc(90dvh * ${single ? ONE_ASPECT : TEN_ASPECT}))`, aspectRatio: single ? ONE_ASPECT : TEN_ASPECT }}>
        {/* 애니메이션 영상 → 끝나면 카드 이미지 */}
        <video
          ref={videoRef}
          src={single ? ONE_VIDEO : TEN_VIDEO}
          autoPlay playsInline preload="auto"
          onEnded={endVideo}
          onError={endVideo}
          className={"absolute inset-0 h-full w-full object-contain transition-opacity duration-500 " + (shown ? "pointer-events-none opacity-0" : "opacity-100")}
        />

        {/* 카드 배경 이미지(공개 단계) — 스테이지와 동일 비율이라 object-fill로 정확히 채움 */}
        <img
          src={single ? ONE_IMG : TEN_IMG}
          alt="" aria-hidden draggable={false}
          className={"absolute inset-0 h-full w-full select-none object-fill transition-opacity duration-500 " + (shown ? "opacity-100" : "opacity-0")}
        />

        {/* 캐릭터 카드(슬롯에 배치) */}
        {shown && results.map((r, i) => {
          const ch = getChar(r.id);
          const s = slots[i];
          const glow = glowOf(ch.grade);
          return (
            <div
              key={i}
              className="absolute transition-all duration-500 ease-out"
              style={{
                left: `${s.left}%`, top: `${s.top}%`, width: `${s.width}%`, height: `${s.height}%`,
                transitionDelay: `${i * 0.12}s`,
                opacity: shown ? 1 : 0,
                transform: shown ? "scale(1)" : "scale(0.6)",
              }}
            >
              <img
                src={ch.img} alt={ch.name} draggable={false}
                className="absolute inset-0 h-full w-full object-contain"
                style={{ filter: `drop-shadow(0 0.4cqh 0.6cqh rgba(0,0,0,0.7)) drop-shadow(0 0 1.4cqh ${glow})` }}
              />
              {r.isNew && (
                <div className="absolute -right-1 -top-1 rounded-md bg-emerald-500 px-1.5 py-0.5 text-[1.3cqh] font-black text-emerald-950 shadow-md">NEW</div>
              )}
            </div>
          );
        })}
      </div>

      {/* 하단: 마일스톤 배지 + 확인 버튼 */}
      {done && (
        <div className="absolute bottom-[5%] left-1/2 flex -translate-x-1/2 flex-col items-center gap-3">
          {milestonesHit.length > 0 && (
            <div className="rounded-full bg-fuchsia-600/35 px-5 py-2 text-base font-black text-fuchsia-100 ring-1 ring-fuchsia-400/60 backdrop-blur-sm">⭐ 지정 선택권 +{milestonesHit.length}</div>
          )}
          <button
            onClick={onClose}
            className="rounded-xl border-2 border-amber-200/60 bg-gradient-to-b from-amber-400 to-orange-700 px-10 py-3 text-xl font-black text-white shadow-[0_4px_0_rgba(0,0,0,0.5),0_0_24px_rgba(255,170,60,0.6)] transition-all hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0.5"
          >
            확인
          </button>
        </div>
      )}
    </div>
  );
}
