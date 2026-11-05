"use client";

import { useCallback } from "react";
import { FrameStat, FramePlate, FrameButton, FrameBadge } from "./hudFrames";

// ─────────────────────────────────────────────────────────────────────────────
// 뽑기(차원 소환) 풀스크린 씬 — 유저 제공 아트 기반.
//  · 배경: /ui/gacha-bg.jpg (던전) + 가독성 오버레이
//  · 중앙 패널: /ui/gacha-panel.png (영웅 단상 + 확률 + 4버튼) 위에 투명 클릭영역
//  · 보상바: /ui/gacha-rewards.png (누적 뽑기 보상 마일스톤)
//  · 상단바(재화·유저·로그아웃) + 하단 뒤로 + 안내문구
// ─────────────────────────────────────────────────────────────────────────────

export type GachaSceneProps = {
  gold: number;
  tickets: number;
  selectorTickets: number;
  pullTotal: number;
  costSingle: number;
  costTen: number;
  milestones: number[];
  odds: string;
  user: { displayName: string; isAdmin: boolean } | null;
  onPull: (count: number, payWith: "ticket" | "gold") => void;
  onBack: () => void;
  onLogout: () => void;
};

// ── WebAudio 효과음(에셋 없이 합성) ───────────────────────────────────────────
let actx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!actx) {
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      actx = new AC();
    } catch { return null; }
  }
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function playClick() {
  const ac = audio(); if (!ac) return;
  const t = ac.currentTime;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = "triangle";
  o.frequency.setValueAtTime(520, t);
  o.frequency.exponentialRampToValueAtTime(880, t + 0.08);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.16, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
  o.connect(g).connect(ac.destination);
  o.start(t); o.stop(t + 0.15);
}
function playSummon() {
  const ac = audio(); if (!ac) return;
  const t = ac.currentTime;
  const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
  o.type = "sawtooth";
  o.frequency.setValueAtTime(170, t);
  o.frequency.exponentialRampToValueAtTime(1400, t + 0.9);
  f.type = "lowpass";
  f.frequency.setValueAtTime(700, t);
  f.frequency.exponentialRampToValueAtTime(6500, t + 0.9);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.1, t + 0.22);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
  o.connect(f).connect(g).connect(ac.destination);
  o.start(t); o.stop(t + 1.05);
  [880, 1320, 1760].forEach((fr, i) => {
    const oo = ac.createOscillator(), gg = ac.createGain();
    oo.type = "sine"; oo.frequency.value = fr;
    const st = t + 0.82 + i * 0.045;
    gg.gain.setValueAtTime(0.0001, st);
    gg.gain.exponentialRampToValueAtTime(0.09, st + 0.02);
    gg.gain.exponentialRampToValueAtTime(0.0001, st + 0.5);
    oo.connect(gg).connect(ac.destination);
    oo.start(st); oo.stop(st + 0.55);
  });
}

// 패널(gacha-panel.png 885×443) 내 4개 버튼의 % 위치 (클릭영역)
const BTN = {
  w: "34.5%", h: "15.5%",
  row1: "56%", row2: "75.5%",
  colL: "14.3%", colR: "51%",
};

export default function GachaScene(props: GachaSceneProps) {
  const { gold, tickets, selectorTickets, pullTotal, costSingle, costTen, milestones, user, onPull, onBack, onLogout } = props;

  const handlePull = useCallback((count: number, payWith: "ticket" | "gold") => {
    playClick();
    playSummon();
    onPull(count, payWith);
  }, [onPull]);

  const canT1 = tickets >= 1, canT10 = tickets >= 10;
  const canG1 = gold >= costSingle, canG10 = gold >= costTen;

  const nextMilestone = milestones.find((m) => pullTotal < m);

  return (
    <div className="fixed inset-0 z-40 select-none overflow-hidden bg-black">
      {/* 배경 */}
      <div className="absolute inset-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/ui/gacha-bg.jpg" alt="" draggable={false} className="h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/25 to-black/75" />
      </div>

      {/* 상단바 */}
      <div className="absolute inset-x-0 top-0 z-30 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/ui/logo-pandus.webp" alt="팬더스" draggable={false} className="h-11 w-auto select-none sm:h-14" />
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <FrameStat src="/ui/chip-gold.webp"   value={gold}    size="44px" panel={{ left: 43, right: 4, top: 24, bottom: 24 }} fontSize="15px" color="#ffe8ad" maxChars={6} glow="rgba(255,196,80,0.55)" />
          <FrameStat src="/ui/chip-ticket.webp" value={tickets} size="44px" panel={{ left: 46, right: 6, top: 26, bottom: 26 }} fontSize="15px" color="#d6efff" maxChars={4} glow="rgba(90,190,255,0.55)" />
          {selectorTickets > 0 && <FrameStat src="/ui/chip-star.webp" value={selectorTickets} size="44px" panel={{ left: 46, right: 6, top: 26, bottom: 26 }} fontSize="15px" color="#f1d4ff" maxChars={4} glow="rgba(200,110,255,0.55)" />}
          {user?.isAdmin
            ? <FrameBadge src="/ui/badge-admin.webp" size="44px" alt="관리자" glow="rgba(255,80,66,0.6)" />
            : user && <FramePlate src="/ui/plate-user.webp" text={user.displayName} size="44px" panel={{ left: 14, right: 12, top: 28, bottom: 28 }} fontSize="14px" color="#ece6d4" glow="rgba(210,180,120,0.4)" />}
          <FrameButton src="/ui/btn-logout.webp" size="44px" onClick={onLogout} title="로그아웃" glow="rgba(255,120,40,0.6)" />
        </div>
      </div>

      {/* 중앙 컬럼 */}
      <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 overflow-y-auto px-4 pb-6 pt-20">
        {/* 소환 패널 + 버튼 클릭영역 */}
        <div className="relative w-[min(94vw,560px)] drop-shadow-[0_10px_30px_rgba(0,0,0,0.6)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/ui/gacha-panel.png" alt="차원 소환" draggable={false} className="w-full select-none" />
          <PullHotspot label="1회 뽑기권"  disabled={!canT1}  onClick={() => handlePull(1, "ticket")}  style={{ left: BTN.colL, top: BTN.row1, width: BTN.w, height: BTN.h }} />
          <PullHotspot label="10연 뽑기권" disabled={!canT10} onClick={() => handlePull(10, "ticket")} style={{ left: BTN.colR, top: BTN.row1, width: BTN.w, height: BTN.h }} />
          <PullHotspot label="1회 골드"    disabled={!canG1}  onClick={() => handlePull(1, "gold")}    style={{ left: BTN.colL, top: BTN.row2, width: BTN.w, height: BTN.h }} />
          <PullHotspot label="10연 골드"   disabled={!canG10} onClick={() => handlePull(10, "gold")}   style={{ left: BTN.colR, top: BTN.row2, width: BTN.w, height: BTN.h }} />
        </div>

        {/* 누적 뽑기 보상 바 */}
        <RewardBar pullTotal={pullTotal} milestones={milestones} />

        {/* 진행 상황 + 안내 */}
        <p className="text-center text-xs font-bold text-amber-100/90 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)] sm:text-sm">
          누적 뽑기 <span className="text-amber-300">{pullTotal.toLocaleString()}</span>회
          {nextMilestone != null
            ? <> · 다음 보상까지 <span className="text-amber-300">{(nextMilestone - pullTotal).toLocaleString()}</span>회</>
            : <> · <span className="text-emerald-300">전부 달성!</span></>}
        </p>
        <p className="max-w-xl text-center text-[11px] font-bold text-slate-300/80 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)] sm:text-xs">
          지정 선택권(★)은 캐릭터 선택 픽업에서 원하는 캐릭터를 즉시 획득하는 데 쓸 수 있습니다.
        </p>

        {/* 뒤로 */}
        <button onClick={onBack} aria-label="뒤로"
          className="mt-1 inline-flex items-center gap-2 rounded-full border border-stone-500/60 bg-gradient-to-b from-stone-600/90 to-stone-800/90 px-8 py-2.5 text-base font-black text-stone-100 shadow-[0_6px_18px_rgba(0,0,0,0.5)] backdrop-blur-sm transition-transform hover:scale-[1.03] active:scale-95">
          ← 뒤로
        </button>
      </div>
    </div>
  );
}

// ── 누적 뽑기 보상 바 ─────────────────────────────────────────────────────────
// 틀(rb-frame) 위에 전부달성(rb-full)을 진행도만큼 clip으로 드러내고,
// 각 노드에 색상 엠블럼(rb-emblem-i)을 올려 달성/미달성 상태 표시.
const RB_NODES = [35.4, 48.4, 61.5, 76.6, 86.5]; // 틀 기준 노드 중심 x(%)
const RB_TRACK_START = 21; // 타이틀 뱃지 이후, 실제 트랙이 시작하는 x(%) — 저횟수에서도 채움이 보이도록
const RB_CHEST = 95;
function rbFill(pullTotal: number, ms: number[]): number {
  if (!ms.length) return 0;
  if (pullTotal >= ms[ms.length - 1]) return 100;
  const pts = [{ at: RB_TRACK_START, v: 0 }, ...RB_NODES.map((at, i) => ({ at, v: ms[i] })), { at: RB_CHEST, v: ms[ms.length - 1] }];
  for (let i = 1; i < pts.length; i++) {
    if (pullTotal < pts[i].v) {
      const a = pts[i - 1], b = pts[i];
      const t = b.v === a.v ? 0 : (pullTotal - a.v) / (b.v - a.v);
      return a.at + t * (b.at - a.at);
    }
  }
  return 100;
}
function RewardBar({ pullTotal, milestones }: { pullTotal: number; milestones: number[] }) {
  const fill = rbFill(pullTotal, milestones);
  return (
    <div className="relative w-[min(96vw,680px)]">
      {/* 게이지 바 (틀 + 실시간 채움) */}
      <div className="relative drop-shadow-[0_6px_18px_rgba(0,0,0,0.55)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/ui/rb-frame.png" alt="누적 뽑기 보상 (지정 선물권)" draggable={false} className="block w-full select-none" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/ui/rb-full.png" alt="" aria-hidden draggable={false} className="pointer-events-none absolute inset-0 h-full w-full select-none"
          style={{ clipPath: `inset(0 ${100 - fill}% 0 0)`, transition: "clip-path 0.7s cubic-bezier(0.22,1,0.36,1)" }} />
      </div>
      {/* 노드 엠블럼 — 각 게이지 아래에 달성/미달성 표시 */}
      <div className="relative mt-0.5 h-[clamp(60px,10.5vw,82px)]">
        {RB_NODES.map((x, i) => {
          const done = pullTotal >= milestones[i];
          return (
            <div key={i} className="absolute top-0 -translate-x-1/2" style={{ left: `${x}%`, width: "10.5%" }}>
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/ui/rb-emblem-${i}.png`} alt={`${milestones[i]}회`} draggable={false}
                  className={`block w-full select-none transition ${done ? "drop-shadow-[0_0_9px_rgba(255,205,90,0.85)]" : "opacity-90 grayscale brightness-[0.72]"}`} />
                {done && (
                  <span className="absolute bottom-[1%] left-1/2 w-[76%] -translate-x-1/2 rounded-full border border-amber-200/80 bg-gradient-to-b from-amber-300 to-amber-600 text-center text-[1.5vw] font-black leading-tight text-amber-950 sm:text-[10px]"
                    style={{ textShadow: "0 1px 0 rgba(255,240,200,0.5)" }}>달성</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── 패널 위 투명 클릭영역(뽑기 버튼) — 호버 하이라이트 / 비활성 딤 ──────────────
function PullHotspot({ style, disabled, onClick, label }:
  { style: React.CSSProperties; disabled?: boolean; onClick: () => void; label: string }) {
  return (
    <button onClick={onClick} disabled={disabled} aria-label={label}
      className="group absolute rounded-[14px] transition-transform active:scale-95 disabled:cursor-not-allowed"
      style={style}>
      <span className="absolute inset-0 rounded-[14px] bg-white/0 transition group-hover:bg-white/15 group-active:bg-white/5" />
      {disabled && <span className="absolute inset-0 rounded-[14px] bg-black/55" />}
    </button>
  );
}
