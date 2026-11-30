"use client";

// 주간 시즌 UI — 오래 생존하기 화면 우측 상단 "주간 도전" 카드 · 상세 창 · 지난주 정산 창 · 인게임 시련 표식.
// 톤: mmoUi(녹슨 철 + 청동 + 석판)와 같은 결. 재질(철 베젤·법랑·양각·밀랍)로 입체감을 내고,
// 네온 글로우·파티클·회전 없이 배경 일러스트의 아주 느린 줌과 금속 위 빛 반사 한 줄만 움직인다.
import { useEffect, useId, useMemo, useState } from "react";
import { UI, TITLE_FONT, Slot, EmblemArt } from "./mmoUi";
import { NOISE, chamfer, useNow, remainText, RewardList, IronChest, WaxSeal } from "./questUi";
import { charEmblem, getCharacter, type Grade } from "@/lib/game/content3d";
import { msToNextWeek, fmtRemain, type Reward } from "@/lib/game/quest";
import { leaderboard, type RankRecord } from "@/lib/game/progress3d";
import {
  BRACKETS, BOARD_NAME, CHALLENGE_LEVEL, bracketOf, challengeFor,
  type ChallengeMod, type ModGlyph, type ModKind, type Standing, type WeeklyBoard, type WeeklyChallenge, type WeeklyStatus,
} from "@/lib/game/weekly";
import { t } from "@/lib/i18n";

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const GRADE_LINE: Record<Grade, string> = { common: "#b9c0c8", epic: "#b79be0", legendary: "#e0b862", mythic: "#e07a78" };
const KIND_TONE: Record<ModKind, { label: string; text: string; tag: string; tagBorder: string }> = {
  curse: { label: t("저주"), text: "#e3a48e", tag: "linear-gradient(180deg,#5a1a12,#2a0806)", tagBorder: "#8a3a28" },
  bless: { label: t("축복"), text: "#a9cfb4", tag: "linear-gradient(180deg,#1d4238,#0a1c17)", tagBorder: "#3f7a66" },
};
const hasReward = (r: Reward) => Object.values(r).some((v) => (v ?? 0) > 0);

// ═══════════════════════════ 각인 문양(24×24 선화, 한 획 경로) ═══════════════════════════
const GLYPH: Record<ModGlyph, string> = {
  horde: "M6 21V8M12 21V5M18 21V8M4.6 9.4L6 5.8l1.4 3.6M10.6 6.4L12 2.8l1.4 3.6M16.6 9.4L18 5.8l1.4 3.6M12 5.6h5.2l-1.5 1.9 1.5 1.9H12M4 16.5h4M10 16.5h4M16 16.5h4",
  iron: "M12 3l7 2.6v5.4c0 4.7-3 8.1-7 9.9-4-1.8-7-5.2-7-9.9V5.6zM12 3v17.9M5 11h14M8.6 7.7h.01M15.4 7.7h.01M8.6 14.5h.01M15.4 14.5h.01",
  frenzy: "M6.5 3.5c2.2 5 2.2 11.5-.8 17M12 3c2.2 5.4 2.2 12-.8 18M17.5 3.5c2.2 5 2.2 11.5-.8 17",
  brutal: "M12 2.5l2.2 9.5H9.8zM7.5 12h9M12 12v6M12 20.3h.01M18 14.5c1 1.6 1.6 2.6 1.6 3.4a1.6 1.6 0 0 1-3.2 0c0-.8.6-1.8 1.6-3.4z",
  famine: "M6.5 4h11c0 5.2-2.3 8.4-5.5 8.4S6.5 9.2 6.5 4zM12 12.4v6M8.5 20.5h7M10.6 4.4l1.6 2.6-1.2 1.6 1.6 2.2",
  elite: "M6 10c0-3.6 2.7-6 6-6s6 2.4 6 6v5.5l-2.2 2.5H8.2L6 15.5zM6 9C3.5 8 2.5 5.5 3 3c1.2 2 2.4 2.6 3.6 3M18 9c2.5-1 3.5-3.5 3-6-1.2 2-2.4 2.6-3.6 3M8.5 11.5h7M12 11.5V18",
  tyrant: "M3.5 8.5l4 3.4L12 5l4.5 6.9 4-3.4-1.6 9H5.1zM5 20.5h14M12 13.2h.01M8.2 14.6h.01M15.8 14.6h.01",
  frail: "M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20zM12 7.2l-1.6 3.4 2.5 1.7-1.7 3.6",
  sage: "M12 9C10 7.5 6.5 7 3.5 7.5v12c3-.5 6.5 0 8.5 1.5 2-1.5 5.5-2 8.5-1.5v-12C17.5 7 14 7.5 12 9zM12 9v12M12 1.8l.9 1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z",
  gale: "M3 8.5h10.5a3 3 0 1 0-3-3M3 12.5h15a3 3 0 1 1-3 3M3 16.5h6.5",
  lure: "M5.5 4.5v7.5a6.5 6.5 0 0 0 13 0V4.5h-3.6V12a2.9 2.9 0 0 1-5.8 0V4.5zM5.5 8h3.6M14.9 8h3.6M3.4 20.6l1.6-1.6M20.6 20.6L19 19M12 22.4v-2",
  wrath: "M12 21.5c-4 0-6.6-2.8-6.6-6.3 0-3.7 3-5.4 3.5-9 2.2 1.4 3.2 3.5 3.1 5.6 1.1-1 1.7-2.5 1.7-4 2.6 2 4.9 4.7 4.9 7.5 0 3.4-2.6 6.2-6.6 6.2zM12 21.5c-1.7 0-2.8-1.2-2.8-2.7 0-1.8 1.6-2.6 2.1-4.3 1.6 1 2.7 2.5 2.7 4.1 0 1.6-.9 2.9-2 2.9z",
  haste: "M14 2.5L6.5 13h5.2l-1.4 8.5 8-11h-5.3zM2.5 9h3M1.5 13h3M2.5 17h3",
  vigor: "M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20zM12 10.2v5.6M9.2 13h5.6",
};

/**
 * 시련 메달리온 — 쇠 베젤(16개 리벳) + 움푹 들어간 법랑 면(저주=검붉은, 축복=녹청) + 금 상감 문양.
 * 문양은 그림자 → 금 → 하이라이트 3겹으로 겹쳐 양각처럼 보이게 한다.
 */
export function ModMedallion({ glyph, kind, size = 52, dim = false }: { glyph: ModGlyph; kind: ModKind; size?: number; dim?: boolean }) {
  const id = `md${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const enamel = kind === "curse" ? ["#8a231a", "#4a0c08", "#160302"] : ["#2f6a5a", "#123a31", "#04110d"];
  const studs = Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2; return { x: (32 + Math.cos(a) * 27.6).toFixed(2), y: (32 + Math.sin(a) * 27.6).toFixed(2) }; });
  const gT = "translate(13.4 13.4) scale(1.55)";
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden style={{ filter: `drop-shadow(0 3px 3px rgba(0,0,0,0.85))${dim ? " grayscale(0.8) brightness(0.55)" : ""}` }}>
      <defs>
        <linearGradient id={`${id}r`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d9bd85" /><stop offset="0.35" stopColor="#8a6a3a" /><stop offset="0.55" stopColor="#3e2c14" /><stop offset="1" stopColor="#a8854c" /></linearGradient>
        <linearGradient id={`${id}i`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5a554c" /><stop offset="1" stopColor="#1c1a17" /></linearGradient>
        <radialGradient id={`${id}e`} cx="0.42" cy="0.36" r="0.75"><stop offset="0" stopColor={enamel[0]} /><stop offset="0.55" stopColor={enamel[1]} /><stop offset="1" stopColor={enamel[2]} /></radialGradient>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fbe7b4" /><stop offset="0.5" stopColor="#d6aa5c" /><stop offset="1" stopColor="#8a5f22" /></linearGradient>
        <radialGradient id={`${id}s`} cx="0.35" cy="0.3" r="0.6"><stop offset="0" stopColor="#fff" stopOpacity="0.28" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
        <filter id={`${id}t`}><feTurbulence type="fractalNoise" baseFrequency="1.6" numOctaves="2" seed="4" /><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.22 0" /><feComposite in2="SourceGraphic" operator="in" /></filter>
      </defs>
      {/* 바깥 청동 테 */}
      <circle cx="32" cy="32" r="31" fill={`url(#${id}r)`} stroke="#140d05" strokeWidth="1" />
      {/* 쇠 링 + 리벳 */}
      <circle cx="32" cy="32" r="29.2" fill={`url(#${id}i)`} />
      {studs.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r="0.95" fill="#c9a86a" stroke="#1a1208" strokeWidth="0.4" />)}
      {/* 안쪽 청동 턱 */}
      <circle cx="32" cy="32" r="25.4" fill="none" stroke={`url(#${id}r)`} strokeWidth="1.6" />
      {/* 움푹 들어간 법랑 면 */}
      <circle cx="32" cy="32" r="24.2" fill={`url(#${id}e)`} />
      <circle cx="32" cy="32" r="24.2" fill="#000" filter={`url(#${id}t)`} />
      <path d="M11.4 26 A21.6 21.6 0 0 1 38 10.6" fill="none" stroke="#000" strokeOpacity="0.6" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M52.6 38 A21.6 21.6 0 0 1 26 53.4" fill="none" stroke="#fff" strokeOpacity="0.1" strokeWidth="1.6" strokeLinecap="round" />
      {/* 금 상감 문양 — 그림자 · 금 · 하이라이트 */}
      <g transform={gT} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d={GLYPH[glyph]} stroke="#000" strokeOpacity="0.75" strokeWidth="2.6" transform="translate(0.45 0.6)" />
        <path d={GLYPH[glyph]} stroke={`url(#${id}g)`} strokeWidth="1.7" />
        <path d={GLYPH[glyph]} stroke="#fff6dc" strokeOpacity="0.45" strokeWidth="0.45" transform="translate(-0.25 -0.3)" />
      </g>
      {/* 법랑 광택 */}
      <ellipse cx="25" cy="21" rx="13" ry="7.5" fill={`url(#${id}s)`} transform="rotate(-30 25 21)" />
    </svg>
  );
}

// ═══════════════════════════ 장식 틀 ═══════════════════════════
/** 모서리 금속 장식 — 이중 꺾쇠 + 덩굴 한 획 + 마름모 징. 4귀퉁이에 회전 배치 */
function Corner({ className, style }: { className: string; style?: React.CSSProperties }) {
  const id = `cn${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <svg viewBox="0 0 44 44" className={`pointer-events-none absolute h-11 w-11 ${className}`} style={style} aria-hidden>
      <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f0d79c" /><stop offset="0.5" stopColor="#9c7840" /><stop offset="1" stopColor="#4a3416" /></linearGradient></defs>
      <path d="M2 42V10Q2 2 10 2H42" fill="none" stroke="#000" strokeOpacity="0.7" strokeWidth="3.6" />
      <path d="M2 42V10Q2 2 10 2H42" fill="none" stroke={`url(#${id})`} strokeWidth="2" />
      <path d="M6.5 32V12.5Q6.5 6.5 12.5 6.5H32" fill="none" stroke={`url(#${id})`} strokeWidth="0.9" strokeOpacity="0.8" />
      <path d="M6.5 24c4.5-.6 7.2-3.4 7.4-8.2 0 0 .2-1.8 1.8-1.8 4.8-.2 7.6-2.9 8.3-7.5" fill="none" stroke={`url(#${id})`} strokeWidth="1.1" strokeLinecap="round" />
      <path d="M10.5 3.6L14.4 7.5 10.5 11.4 6.6 7.5Z" fill={`url(#${id})`} stroke="#1a1006" strokeWidth="0.8" />
      <circle cx="10.5" cy="7.5" r="1.4" fill="#5a120c" stroke="#e0b878" strokeWidth="0.4" />
    </svg>
  );
}

/** 주간 도전 전용 장식 창 — 청동 베벨 이중 테 + 4귀 장식 + 돌 질감 */
function OrnateFrame({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`relative ${className}`}>
      <div className="relative rounded-[3px] p-[2px]" style={{ background: "linear-gradient(180deg,#b38c52 0%,#4a3418 30%,#2a1d0e 60%,#8a6a3a 100%)", boxShadow: "0 0 0 1px #000, 0 18px 40px rgba(0,0,0,0.7)" }}>
        <div className="relative rounded-[2px] p-px" style={{ background: "#0a0806" }}>
          <div className="relative overflow-hidden rounded-[2px]" style={{ backgroundColor: "rgba(16,13,10,0.96)", backgroundImage: `${NOISE}, radial-gradient(120% 60% at 50% 0%, rgba(90,66,34,0.18), transparent 60%)`, boxShadow: "inset 0 0 0 1px rgba(214,183,122,0.14), inset 0 1px 0 rgba(255,230,180,0.08)" }}>
            {children}
          </div>
        </div>
      </div>
      <Corner className="-left-1.5 -top-1.5" />
      <Corner className="-right-1.5 -top-1.5" style={{ transform: "scaleX(-1)" }} />
      <Corner className="-bottom-1.5 -left-1.5" style={{ transform: "scaleY(-1)" }} />
      <Corner className="-bottom-1.5 -right-1.5" style={{ transform: "scale(-1,-1)" }} />
    </div>
  );
}

/** 가운데 마름모가 있는 가는 구분선 */
function Divider({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center gap-2 ${className}`} aria-hidden>
      <span className="h-px flex-1" style={{ background: "linear-gradient(90deg,transparent,rgba(214,183,122,0.45))" }} />
      <span className="h-[7px] w-[7px] rotate-45 border" style={{ borderColor: "#c9a45c", background: "#2a1d0e" }} />
      <span className="h-px flex-1" style={{ background: "linear-gradient(270deg,transparent,rgba(214,183,122,0.45))" }} />
    </div>
  );
}

/** 1~3위 메달 주화(월계수 양각) / 그 아래는 숫자 */
export function RankCoin({ rank, size = 26 }: { rank: number; size?: number }) {
  const id = `rc${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const metal = rank === 1 ? ["#fff1c2", "#e0b85a", "#7a5418"] : rank === 2 ? ["#f4f6fa", "#b9c0c8", "#5a606a"] : rank === 3 ? ["#f6d2b0", "#c08a5a", "#5e3618"] : null;
  if (!metal) return <span className="inline-block text-center text-[13px] font-bold tabular-nums" style={{ width: size, color: UI.dim }}>{rank}</span>;
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden style={{ filter: "drop-shadow(0 2px 2px rgba(0,0,0,0.85))" }}>
      <defs>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stopColor={metal[0]} /><stop offset="0.5" stopColor={metal[1]} /><stop offset="1" stopColor={metal[2]} /></linearGradient>
        <linearGradient id={`${id}d`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={metal[2]} /><stop offset="1" stopColor={metal[1]} /></linearGradient>
      </defs>
      <circle cx="16" cy="16" r="15" fill={`url(#${id}m)`} stroke="#0e0904" strokeWidth="1" />
      <circle cx="16" cy="16" r="11.6" fill={`url(#${id}d)`} stroke="#000" strokeOpacity="0.45" strokeWidth="0.8" />
      {/* 월계수 */}
      <g fill="none" stroke={metal[0]} strokeOpacity="0.85" strokeWidth="0.9" strokeLinecap="round">
        <path d="M9.4 22.6C6.8 20.4 6.2 15.6 8.4 11.8" /><path d="M22.6 22.6c2.6-2.2 3.2-7 1-10.8" />
        {[[7.6, 19.6, -50], [7.3, 16.4, -20], [8.1, 13.4, 10], [24.4, 19.6, 50], [24.7, 16.4, 20], [23.9, 13.4, -10]].map(([x, y, r], i) => <ellipse key={i} cx={x} cy={y} rx="1.5" ry="0.7" transform={`rotate(${r} ${x} ${y})`} />)}
      </g>
      <text x="16" y="20.6" textAnchor="middle" fontSize="12" fontWeight="800" fill="#1a1206" style={{ fontFamily: TITLE_FONT }}>{rank}</text>
      <ellipse cx="11.5" cy="9" rx="6" ry="2.6" fill="#fff" opacity="0.25" transform="rotate(-25 11.5 9)" />
    </svg>
  );
}

/** 무게감 있는 입장 버튼 — 청동 베벨 + 검붉은 강철판 + 각인 글씨 */
const BTN_ICON = {
  swords: <><path d="M4 4l10 10M4 4h3l9.5 9.5M4 4v3l9.5 9.5M20 4L10 14M20 4h-3l-2.5 2.5M20 4v3l-2.5 2.5" /><path d="M13 15.5l2.5 2.5M11 15.5L8.5 18M16.5 19.5l1.5 1.5M7.5 19.5L6 21" /></>,
  chest: <><path d="M3.5 10.5h17v9h-17z" /><path d="M3.5 10.5V8a3.5 3.5 0 0 1 3.5-3.5h10A3.5 3.5 0 0 1 20.5 8v2.5" /><path d="M3.5 13.5h17M10.5 12h3v3.5h-3z" /></>,
};
function TrialButton({ onClick, children, disabled, icon = "swords" }: { onClick: () => void; children: React.ReactNode; disabled?: boolean; icon?: keyof typeof BTN_ICON }) {
  return (
    <button onClick={onClick} disabled={disabled} data-sfx="uiStart"
      className="group relative w-full transition active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50 disabled:grayscale">
      <span className="block p-[2px]" style={{ clipPath: chamfer(9), background: "linear-gradient(180deg,#f0d79c 0%,#9c7840 35%,#3e2a10 60%,#c9a45c 100%)" }}>
        <span className="relative flex items-center justify-center gap-2.5 overflow-hidden py-3"
          style={{ clipPath: chamfer(8), backgroundColor: "#3a0f08", backgroundImage: `${NOISE}, linear-gradient(180deg,#8a2e1a 0%,#5e1a0e 45%,#3a0c06 55%,#5a1a0e 100%)`, boxShadow: "inset 0 1px 0 rgba(255,210,170,0.35), inset 0 -3px 6px rgba(0,0,0,0.5)" }}>
          <span aria-hidden className="wk-sheen pointer-events-none absolute inset-y-0 -left-1/3 w-1/4 skew-x-[-20deg]" style={{ background: "linear-gradient(90deg,transparent,rgba(255,236,200,0.22),transparent)" }} />
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="#f0d79c" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ filter: "drop-shadow(0 1px 0 #000)" }}>{BTN_ICON[icon]}</svg>
          <span className="text-[17px] tracking-[0.2em] transition group-hover:brightness-125" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#f7e3b8", textShadow: "0 -1px 0 rgba(0,0,0,0.9), 0 2px 3px rgba(0,0,0,0.8)" }}>{children}</span>
        </span>
      </span>
    </button>
  );
}

/** 작은 철판 버튼(상세 보기 등) */
function PlateBtn({ onClick, children, title }: { onClick: () => void; children: React.ReactNode; title?: string }) {
  return (
    <button onClick={onClick} title={title} data-sfx="uiConfirm"
      className="relative shrink-0 transition hover:brightness-125 active:translate-y-px">
      <span className="block p-px" style={{ clipPath: chamfer(6), background: "linear-gradient(180deg,#a8854c,#3e2c14 60%,#8a6a3a)" }}>
        <span className="flex h-full items-center justify-center gap-1.5 px-3 py-2.5 text-[13px] font-bold"
          style={{ clipPath: chamfer(5), backgroundImage: `${NOISE}, linear-gradient(180deg,#3e3a33,#1e1c18)`, color: "#e2d6b8", fontFamily: TITLE_FONT, textShadow: "0 1px 0 #000" }}>{children}</span>
      </span>
    </button>
  );
}

/** 지정 영웅 초상 — 팔각 쇠틀 + 등급색 안쪽 선 */
function HeroCrest({ heroId, size = 66 }: { heroId: string; size?: number }) {
  const c = getCharacter(heroId);
  return (
    <span className="relative block shrink-0" style={{ width: size, height: size }}>
      <span className="absolute inset-0" style={{ clipPath: chamfer(Math.round(size * 0.2)), background: "linear-gradient(180deg,#e9cf8f,#7a5a28 45%,#2a1d0e 60%,#b38c52)" }} />
      <span className="absolute inset-[3px]" style={{ clipPath: chamfer(Math.round(size * 0.18)), background: "#0a0806" }} />
      <span className="absolute inset-[5px] overflow-hidden" style={{ clipPath: chamfer(Math.round(size * 0.16)) }}>
        <EmblemArt src={charEmblem(heroId)} className="h-full w-full" />
        <span className="absolute inset-0" style={{ boxShadow: `inset 0 0 0 1px ${GRADE_LINE[c.grade]}55, inset 0 -10px 14px rgba(0,0,0,0.55)` }} />
      </span>
    </span>
  );
}

/** 남은 시간 — 움푹 파인 철 홈 */
function Countdown({ className = "" }: { className?: string }) {
  const { now, ready } = useNow();
  return (
    <div className={`flex items-center gap-2 px-3 py-1.5 ${className}`} style={{ background: "linear-gradient(180deg,#070605,#14110d)", boxShadow: "inset 0 1px 3px rgba(0,0,0,0.95), inset 0 -1px 0 rgba(255,225,170,0.07)" }}>
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke={UI.gold} strokeWidth="1.6" strokeLinecap="round" aria-hidden><path d="M6 3h12M6 21h12M7.5 3c0 4.5 4.5 6 4.5 9s-4.5 4.5-4.5 9M16.5 3c0 4.5-4.5 6-4.5 9s4.5 4.5 4.5 9" /><path d="M9.5 18.5h5" /></svg>
      <span className="text-[11px] font-bold" style={{ color: UI.dim }}>{t("시련 종료까지")}</span>
      <span className="ml-auto text-[13px] font-bold tabular-nums tracking-wide" style={{ color: "#f1ddb0", textShadow: "0 1px 0 #000" }}>{remainText(ready, msToNextWeek(now), fmtRemain)}</span>
    </div>
  );
}

// ═══════════════════════════ 배너(일러스트 + 영웅 + 시련 이름) ═══════════════════════════
function TrialBanner({ ch, height = 168, big = false }: { ch: WeeklyChallenge; height?: number; big?: boolean }) {
  const c = getCharacter(ch.heroId);
  return (
    <div className="wk-banner relative overflow-hidden" style={{ height }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={ch.art.src} alt="" draggable={false} className="wk-ken absolute inset-0 h-full w-full select-none object-cover" style={{ objectPosition: ch.art.pos, filter: "saturate(0.82) contrast(1.06) brightness(0.86)" }} />
      {/* 가독성용 그늘 — 아래쪽과 왼쪽을 눌러 글자·초상이 그림 위에서 묻히지 않게 */}
      <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(8,6,4,0.35) 0%, rgba(8,6,4,0) 30%, rgba(8,6,4,0.55) 62%, rgba(8,6,4,0.96) 100%)" }} />
      <div className="absolute inset-0" style={{ background: "radial-gradient(130% 90% at 50% 40%, transparent 55%, rgba(0,0,0,0.7) 100%)" }} />
      <div className="absolute inset-x-0 top-0 h-px" style={{ background: "linear-gradient(90deg,transparent,rgba(240,215,156,0.5),transparent)" }} />
      {/* 회차 표식 — 노치 철판 */}
      <div className="absolute left-0 top-3 flex items-center pl-3 pr-4 py-1" style={{ clipPath: "polygon(0 0, 100% 0, calc(100% - 8px) 50%, 100% 100%, 0 100%)", background: "linear-gradient(180deg,rgba(58,15,8,0.95),rgba(30,8,4,0.95))", boxShadow: "inset 0 1px 0 rgba(255,200,160,0.2)" }}>
        <span className="text-[11px] font-bold tracking-[0.18em]" style={{ color: "#f0cfa0", fontFamily: TITLE_FONT }}>{t("제 {n}회 시련", { n: ch.no })}</span>
      </div>
      <div className="absolute right-3 top-3 text-[11px] font-bold tracking-wider" style={{ color: "#d8c8a4", textShadow: "0 1px 2px #000" }}>{ch.label}</div>

      <div className="absolute inset-x-3 bottom-3 flex items-end gap-3">
        <div className="flex flex-col items-center">
          <HeroCrest heroId={ch.heroId} size={big ? 84 : 66} />
          <span className="-mt-2 relative px-2 py-px text-[10px] font-bold tracking-[0.12em]" style={{ clipPath: chamfer(3), background: "linear-gradient(180deg,#5a4426,#2a1d0e)", color: "#f0d79c", boxShadow: "inset 0 1px 0 rgba(255,230,180,0.25)" }}>{t("지정 영웅")}</span>
        </div>
        <div className="min-w-0 flex-1 pb-0.5">
          <h3 className={`${big ? "text-[30px]" : "text-[23px]"} leading-tight tracking-[0.06em]`} style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#f3dfb2", textShadow: "0 -1px 0 rgba(0,0,0,0.9), 0 1px 0 rgba(255,236,200,0.15), 0 3px 8px rgba(0,0,0,0.95)" }}>{ch.title}</h3>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px]">
            <span className="truncate font-bold" style={{ color: GRADE_LINE[c.grade], textShadow: "0 1px 2px #000" }}>{t(c.name)}</span>
            <span className="shrink-0" style={{ color: "#c9bb9a", textShadow: "0 1px 2px #000" }}>· {t("강화 Lv.{n}", { n: CHALLENGE_LEVEL })}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 시련 한 줄(메달리온 + 이름 + 효과) — 마우스를 올리면 설정 문구 */
function ModCell({ mod }: { mod: ChallengeMod }) {
  const tone = KIND_TONE[mod.kind];
  return (
    <div className="group relative flex min-w-0 flex-col items-center text-center">
      <span className="mb-1 px-1.5 py-px text-[9px] font-bold tracking-[0.25em]" style={{ clipPath: chamfer(2), background: tone.tag, color: tone.text, boxShadow: `inset 0 0 0 1px ${tone.tagBorder}` }}>{tone.label}</span>
      <ModMedallion glyph={mod.id} kind={mod.kind} size={50} />
      <span className="mt-1 text-[12px] font-bold leading-tight" style={{ color: UI.text, fontFamily: TITLE_FONT }}>{mod.name}</span>
      <span className="mt-0.5 text-[10.5px] leading-[13px]" style={{ color: tone.text }}>{mod.effect}</span>
      {/* 툴팁 */}
      <span className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1 w-44 -translate-x-1/2 px-3 py-2 text-left opacity-0 transition-opacity duration-150 group-hover:opacity-100"
        style={{ clipPath: chamfer(4), backgroundColor: "#15110c", backgroundImage: NOISE, boxShadow: "inset 0 0 0 1px #6a5230" }}>
        <span className="block text-[12px] font-bold" style={{ color: "#f0d79c", fontFamily: TITLE_FONT }}>{mod.name}</span>
        <span className="mt-0.5 block text-[11px]" style={{ color: tone.text }}>{mod.effect}</span>
        <span className="mt-1 block text-[11px] italic leading-4" style={{ color: UI.dim }}>“{mod.lore}”</span>
      </span>
    </div>
  );
}

// ═══════════════════════════ 오래 생존하기 우측 상단 카드 ═══════════════════════════
export function WeeklyChallengeCard({ ch, status, records, me, onEnter, onDetail, onSettle }: {
  ch: WeeklyChallenge; status: WeeklyStatus | null; records: RankRecord[]; me: string;
  onEnter: () => void; onDetail: () => void; onSettle: () => void;
}) {
  const rows = useMemo(() => leaderboard("challenge", records, { week: ch.week }), [records, ch.week]);
  const myIdx = rows.findIndex((r) => r.username === me);
  const mine = myIdx >= 0 ? { rank: myIdx + 1, best: rows[myIdx].time, total: rows.length } : status?.cur.challenge ?? null;
  const br = bracketOf("challenge", mine?.rank ?? null);
  const settle = status && !status.last.claimed && (status.last.challenge || status.last.score) && hasReward(status.last.reward);
  return (
    <OrnateFrame className="uiIn">
      {/* 머리판 */}
      <div className="flex h-10 items-center gap-2 border-b px-4" style={{ borderColor: "#3f3322", background: "linear-gradient(180deg,rgba(66,52,34,0.95),rgba(26,21,15,0.95))" }}>
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke={UI.gold} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3.5 17.5L2.5 7.5l5 4 4.5-6.5 4.5 6.5 5-4-1 10z" /><path d="M3.5 20.5h17" /></svg>
        <span className="text-[16px] tracking-[0.14em]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#e7cf9c", textShadow: "0 1px 0 #000" }}>{t("주간 도전")}</span>
        <span className="ml-auto text-[11px] font-bold" style={{ color: UI.dim }}>{t("오래 생존하기 전용")}</span>
      </div>

      {settle && (
        <button onClick={onSettle} className="flex w-full items-center gap-2 border-b px-3 py-2 text-left transition hover:brightness-125"
          style={{ borderColor: "#5f4b2e", background: "linear-gradient(90deg,rgba(122,90,40,0.45),rgba(40,30,16,0.2))" }}>
          <IronChest size={30} tier={1} />
          <span className="min-w-0 flex-1">
            <span className="block text-[12px] font-bold" style={{ color: "#f1ddb0", fontFamily: TITLE_FONT }}>{t("지난주 정산 보상 도착")}</span>
            <span className="block truncate text-[11px]" style={{ color: UI.dim }}>{t("순위에 따른 보상을 받으세요")}</span>
          </span>
          <span className="text-[12px] font-bold" style={{ color: UI.gold }}>{t("받기 ›")}</span>
        </button>
      )}

      <TrialBanner ch={ch} />
      <Countdown />

      {/* 이번 주 시련 효과 */}
      <div className="grid grid-cols-3 gap-1 px-3 pb-2 pt-3">
        {ch.mods.map((m) => <ModCell key={m.id} mod={m} />)}
      </div>
      <p className="px-4 pb-1 text-center text-[10.5px] leading-4" style={{ color: UI.faint }}>{t("개인 룬 미적용 · 영웅 강화 Lv.{n} 고정 · 모두 같은 조건", { n: CHALLENGE_LEVEL })}</p>

      <Divider className="mx-4 my-2" />

      {/* 나의 위치 */}
      <div className="mx-3 grid grid-cols-[1fr_auto] items-center gap-3 px-3 py-2.5" style={{ clipPath: chamfer(5), background: "linear-gradient(180deg,rgba(40,33,24,0.7),rgba(14,12,9,0.8))", boxShadow: "inset 0 0 0 1px rgba(214,183,122,0.16)" }}>
        {mine ? (
          <>
            <div className="min-w-0">
              <div className="text-[11px] font-bold" style={{ color: "#b89a66" }}>{t("나의 최고 기록")}</div>
              <div className="mt-0.5 text-[26px] font-bold tabular-nums leading-none" style={{ color: "#f3e6c6", textShadow: "0 2px 3px #000" }}>{fmtTime(mine.best)}</div>
              <div className="mt-1 whitespace-nowrap text-[12px] font-bold tabular-nums" style={{ color: UI.text }}>{t("{n}위", { n: mine.rank })}<span style={{ color: UI.dim }}> / {t("{n}명", { n: mine.total })}</span></div>
            </div>
            <div className="flex flex-col items-end gap-1 text-right">
              <div className="text-[10.5px] font-bold" style={{ color: UI.gold }}>{br ? t("{label} 보상", { label: br.label }) : t("예상 보상")}</div>
              {br && <RewardList reward={br.reward} size={16} className="max-w-[150px] justify-end [&_span]:!text-[11.5px]" />}
            </div>
          </>
        ) : (
          <div className="col-span-2 py-1 text-center">
            <div className="text-[13px] font-bold" style={{ color: UI.text, fontFamily: TITLE_FONT }}>{t("아직 이번 주 기록이 없습니다")}</div>
            <div className="mt-0.5 text-[11px]" style={{ color: UI.dim }}>{t("한 번만 도전해도 참가 보상을 받습니다")}</div>
          </div>
        )}
      </div>

      {/* 상위 3명 */}
      <div className="px-3 pt-2">
        {rows.length === 0 ? (
          <div className="py-2 text-center text-[11px]" style={{ color: UI.faint }}>{t("이번 주 첫 기록의 주인공이 되세요")}</div>
        ) : rows.slice(0, 3).map((r, i) => (
          <div key={r.username} className="flex items-center gap-2 border-b py-1.5 last:border-b-0" style={{ borderColor: "rgba(255,255,255,0.05)" }}>
            <RankCoin rank={i + 1} size={24} />
            <Slot size={26}><EmblemArt src={charEmblem(r.charId)} className="h-full w-full" /></Slot>
            <span className="min-w-0 flex-1 truncate text-[12.5px] font-bold" style={{ color: r.username === me ? "#f1ddb0" : UI.text }}>{r.displayName}{r.username === me && <span className="ml-1 text-[10px]" style={{ color: UI.gold }}>{t("나")}</span>}</span>
            <span className="text-[13px] font-bold tabular-nums" style={{ color: UI.text }}>{fmtTime(r.time)}</span>
          </div>
        ))}
      </div>

      <div className="flex gap-2 p-3 pt-2.5">
        <TrialButton onClick={onEnter}>{t("시련 입장")}</TrialButton>
        <PlateBtn onClick={onDetail} title={t("시련 상세 · 순위 · 보상")}>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="#d6b77a" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 4h11a2.5 2.5 0 0 1 0 5H8.5v9.5a2.5 2.5 0 0 1-5 0V16h2.5" /><path d="M8.5 9v9.5a2.5 2.5 0 0 0 2.5 2.5h8V6.5" /><path d="M11.5 12h5M11.5 15h5" /></svg>
          {t("상세")}
        </PlateBtn>
      </div>
      <WeeklyStyles />
    </OrnateFrame>
  );
}

// ═══════════════════════════ 창(모달) 공통 ═══════════════════════════
function Modal({ children, onClose, width = 1120, title, sub }: { children: React.ReactNode; onClose: () => void; width?: number; title: string; sub?: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto p-3 sm:items-center sm:p-6" style={{ background: "radial-gradient(80% 70% at 50% 40%, rgba(20,14,8,0.78), rgba(0,0,0,0.92))" }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="uiIn relative w-full" style={{ maxWidth: width }}>
        <OrnateFrame>
          <div className="relative flex h-12 items-center justify-center border-b px-12" style={{ borderColor: "#4a3a24", background: "linear-gradient(180deg,rgba(74,58,36,0.95),rgba(26,21,15,0.95))" }}>
            <div className="flex min-w-0 items-baseline gap-3">
              <span className="truncate text-[19px] tracking-[0.12em]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#ecd4a0", textShadow: "0 -1px 0 #000, 0 2px 4px rgba(0,0,0,0.8)" }}>{title}</span>
              {sub && <span className="hidden shrink-0 text-[12px] font-bold sm:inline" style={{ color: UI.dim }}>{sub}</span>}
            </div>
            <button onClick={onClose} aria-label={t("닫기")} data-sfx="uiBack" className="absolute right-3 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center transition hover:brightness-150"
              style={{ clipPath: chamfer(5), background: "linear-gradient(180deg,#3e3a33,#1a1814)", boxShadow: "inset 0 0 0 1px #6a5230" }}>
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="#d6b77a" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          {children}
        </OrnateFrame>
      </div>
      <WeeklyStyles />
    </div>
  );
}

/** 순위 구간 보상표 */
function BracketTable({ board, myRank }: { board: WeeklyBoard; myRank: number | null }) {
  const mineB = bracketOf(board, myRank);
  return (
    <div>
      {BRACKETS[board].map((b) => {
        const on = mineB === b;
        return (
          <div key={b.label} className="flex items-center gap-2 border-b px-2 py-1.5 last:border-b-0" style={{ borderColor: "rgba(255,255,255,0.05)", background: on ? "linear-gradient(90deg,rgba(214,183,122,0.16),transparent 80%)" : undefined, boxShadow: on ? "inset 2px 0 0 #d6b77a" : undefined }}>
            <span className="flex w-[82px] shrink-0 items-center gap-1.5">
              {b.from <= 3 ? <RankCoin rank={b.from} size={20} /> : <span className="inline-block h-5 w-5 shrink-0" />}
              <span className="whitespace-nowrap text-[12px] font-bold" style={{ color: on ? "#f1ddb0" : UI.text }}>{b.label}</span>
            </span>
            <RewardList reward={b.reward} size={17} className="[&_span]:!text-[12px]" />
            {on && <span className="ml-auto shrink-0 text-[10px] font-bold" style={{ color: UI.gold }}>{t("현재")}</span>}
          </div>
        );
      })}
    </div>
  );
}

function SectionHead({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center gap-2">
      <span aria-hidden className="h-[6px] w-[6px] rotate-45" style={{ background: UI.gold }} />
      <span className="text-[14px] tracking-[0.08em]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#dcc59a", textShadow: "0 1px 0 #000" }}>{children}</span>
      <span className="h-px flex-1" style={{ background: UI.line }} />
      {right}
    </div>
  );
}

// ═══════════════════════════ 주간 도전 상세 창 ═══════════════════════════
export function WeeklyChallengeModal({ ch, lastCh, status, records, me, onClose, onEnter, onSettle }: {
  ch: WeeklyChallenge; lastCh: WeeklyChallenge; status: WeeklyStatus | null; records: RankRecord[]; me: string;
  onClose: () => void; onEnter: () => void; onSettle: () => void;
}) {
  const [tab, setTab] = useState<"cur" | "last">("cur");
  const view = tab === "cur" ? ch : lastCh;
  const rows = useMemo(() => leaderboard("challenge", records, { week: view.week }), [records, view.week]);
  const myIdx = rows.findIndex((r) => r.username === me);
  const myRank = tab === "cur" ? (myIdx >= 0 ? myIdx + 1 : status?.cur.challenge?.rank ?? null) : status?.last.challenge?.rank ?? (myIdx >= 0 ? myIdx + 1 : null);
  const settle = status && !status.last.claimed && (status.last.challenge || status.last.score) && hasReward(status.last.reward);
  const rules: [string, string][] = [
    [t("지정 영웅 대여"), t("보유하지 않은 영웅이어도 이번 주에는 누구나 참가할 수 있습니다.")],
    [t("강화 Lv.{n} 고정 · 개인 룬 미적용", { n: CHALLENGE_LEVEL }), t("성장 차이 없이 모두가 같은 조건에서 겨룹니다.")],
    [t("오래 생존하기 규칙"), t("포탈 없는 무한 웨이브. 버틴 시간이 곧 순위입니다.")],
    [t("매주 월요일 0시 갱신"), t("한국 시각 기준. 순위 보상은 다음 주 첫 접속 때 정산됩니다.")],
  ];
  return (
    <Modal onClose={onClose} title={t("주간 도전 · {title}", { title: ch.title })} sub={t("{label} · 제 {n}회", { label: ch.label, n: ch.no })}>
      <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-[330px_minmax(0,1fr)_300px]">
        {/* 좌: 시련 정보 */}
        <div className="min-w-0">
          <div className="overflow-hidden" style={{ clipPath: chamfer(6), boxShadow: "inset 0 0 0 1px rgba(214,183,122,0.25)" }}><TrialBanner ch={ch} height={200} big /></div>
          <Countdown className="mt-px" />
          <div className="mt-4"><SectionHead>{t("시련 효과")}</SectionHead></div>
          <div className="space-y-2">
            {ch.mods.map((m) => {
              const tone = KIND_TONE[m.kind];
              return (
                <div key={m.id} className="flex items-center gap-3 px-2 py-1.5" style={{ clipPath: chamfer(4), background: "linear-gradient(90deg,rgba(40,33,24,0.65),rgba(14,12,9,0.3))" }}>
                  <ModMedallion glyph={m.id} kind={m.kind} size={46} />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5">
                      <span className="px-1 text-[9px] font-bold tracking-[0.2em]" style={{ clipPath: chamfer(2), background: tone.tag, color: tone.text, boxShadow: `inset 0 0 0 1px ${tone.tagBorder}` }}>{tone.label}</span>
                      <span className="text-[14px] font-bold" style={{ color: UI.text, fontFamily: TITLE_FONT }}>{m.name}</span>
                    </span>
                    <span className="block text-[12px] font-bold" style={{ color: tone.text }}>{m.effect}</span>
                    <span className="block text-[11px] italic" style={{ color: UI.dim }}>“{m.lore}”</span>
                  </span>
                </div>
              );
            })}
          </div>
          <div className="mt-4"><SectionHead>{t("참가 규칙")}</SectionHead></div>
          <ul className="space-y-1.5">
            {rules.map(([title, d]) => (
              <li key={title} className="flex gap-2 text-[12px] leading-[17px]">
                <span aria-hidden className="mt-[6px] h-[5px] w-[5px] shrink-0 rotate-45" style={{ background: "#8a6a3a" }} />
                <span><b style={{ color: UI.text }}>{title}</b><span className="block" style={{ color: UI.dim }}>{d}</span></span>
              </li>
            ))}
          </ul>
        </div>

        {/* 중: 순위 */}
        <div className="flex min-w-0 flex-col">
          <SectionHead right={
            <span className="flex gap-[3px]">
              {(["cur", "last"] as const).map((k) => (
                <button key={k} onClick={() => setTab(k)} className="px-2.5 py-1 text-[11px] font-bold transition"
                  style={tab === k ? { clipPath: chamfer(3), color: "#f1ddb0", background: "linear-gradient(180deg,#4a3c28,#221b12)", boxShadow: "inset 0 0 0 1px #8a6a3a" } : { clipPath: chamfer(3), color: UI.dim, background: "rgba(10,9,8,0.75)", boxShadow: "inset 0 0 0 1px #3a3022" }}>
                  {k === "cur" ? t("이번 주") : t("지난주")}
                </button>
              ))}
            </span>}>
            {t("시련 순위")}
          </SectionHead>
          {tab === "last" && <div className="mb-2 text-[11px]" style={{ color: UI.dim }}>{lastCh.label} · {lastCh.title} · {t("지정 영웅 {name}", { name: t(getCharacter(lastCh.heroId).name) })}</div>}
          <div className="flex min-h-[300px] flex-col" style={{ clipPath: chamfer(5), background: "rgba(8,7,6,0.7)", boxShadow: "inset 0 0 0 1px rgba(214,183,122,0.14)" }}>
            <div className="grid grid-cols-[3rem_1fr_4.2rem_4.4rem] gap-2 border-b px-3 py-2 text-[11px] font-bold" style={{ borderColor: "#3f3322", color: "#b89a66", background: "rgba(40,33,24,0.6)" }}>
              <span className="text-center">{t("순위")}</span><span>{t("모험가")}</span><span className="text-right">{t("웨이브")}</span><span className="text-right">{t("생존")}</span>
            </div>
            <div className="max-h-[min(560px,58vh)] flex-1 overflow-y-auto">
              {rows.length === 0 ? (
                <div className="py-16 text-center">
                  <div className="text-[14px] font-bold" style={{ color: UI.text, fontFamily: TITLE_FONT }}>{tab === "cur" ? t("아직 이번 주 도전자가 없습니다") : t("지난주 기록이 없습니다")}</div>
                  {tab === "cur" && <div className="mt-1 text-[12px]" style={{ color: UI.dim }}>{t("가장 먼저 시련에 이름을 새기세요.")}</div>}
                </div>
              ) : rows.slice(0, 50).map((r, i) => {
                const mine = r.username === me, br = bracketOf("challenge", i + 1);
                return (
                  <div key={r.username} className="grid grid-cols-[3rem_1fr_4.2rem_4.4rem] items-center gap-2 border-b px-3 py-1.5 text-[13px]"
                    style={{ borderColor: "rgba(255,255,255,0.04)", background: mine ? "linear-gradient(90deg,rgba(214,183,122,0.16),transparent 70%)" : i % 2 ? "rgba(255,255,255,0.015)" : undefined }}>
                    <span className="flex justify-center"><RankCoin rank={i + 1} size={24} /></span>
                    <span className="flex min-w-0 items-center gap-2">
                      <Slot size={28}><EmblemArt src={charEmblem(r.charId)} className="h-full w-full" /></Slot>
                      <span className="min-w-0">
                        <span className="block truncate font-bold" style={{ color: i < 3 ? "#f1ddb0" : UI.text }}>{r.displayName}{mine && <span className="ml-1 text-[10px]" style={{ color: UI.gold }}>{t("나")}</span>}</span>
                        <span className="block truncate text-[10.5px]" style={{ color: UI.faint }}>{br && <>{t("{label} 보상 구간", { label: br.label })} · </>}Lv.{r.level}</span>
                      </span>
                    </span>
                    <span className="text-right tabular-nums" style={{ color: UI.dim }}>{r.chapter}</span>
                    <span className="text-right font-bold tabular-nums" style={{ color: UI.text }}>{fmtTime(r.time)}</span>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-3 border-t px-3 py-2" style={{ borderColor: "#5f4b2e", background: "linear-gradient(180deg,rgba(52,43,31,0.85),rgba(24,20,15,0.9))" }}>
              <span className="text-[12px]" style={{ color: "#dcc59a", fontFamily: TITLE_FONT, fontWeight: 800 }}>{t("내 순위")}</span>
              {myIdx >= 0 ? (
                <>
                  <span className="text-[15px] font-bold tabular-nums" style={{ color: "#f1ddb0" }}>{t("{n}위", { n: myIdx + 1 })}</span>
                  <span className="text-[11px]" style={{ color: UI.dim }}>/ {t("{n}명", { n: rows.length })}</span>
                  <span className="ml-auto text-[14px] font-bold tabular-nums" style={{ color: UI.text }}>{fmtTime(rows[myIdx].time)}</span>
                </>
              ) : <span className="text-[12px]" style={{ color: UI.dim }}>{tab === "cur" ? t("아직 기록이 없습니다") : t("참가하지 않았습니다")}</span>}
            </div>
          </div>
        </div>

        {/* 우: 보상 */}
        <div className="min-w-0">
          <SectionHead>{t("순위 보상")}</SectionHead>
          <div style={{ clipPath: chamfer(5), background: "rgba(8,7,6,0.7)", boxShadow: "inset 0 0 0 1px rgba(214,183,122,0.14)" }}>
            <BracketTable board="challenge" myRank={tab === "cur" ? myRank : status?.last.challenge?.rank ?? null} />
          </div>
          <p className="mt-2 text-[11px] leading-4" style={{ color: UI.faint }}>{t("순위는 한 주 동안의 최고 생존 시간으로 정합니다. 같은 기록이면 먼저 달성한 모험가가 앞섭니다.")}</p>

          <div className="mt-4"><SectionHead>{t("지난주 정산")}</SectionHead></div>
          {status?.last && (status.last.challenge || status.last.score) ? (
            <div className="px-3 py-3" style={{ clipPath: chamfer(5), background: "linear-gradient(180deg,rgba(40,33,24,0.7),rgba(14,12,9,0.8))", boxShadow: "inset 0 0 0 1px rgba(214,183,122,0.16)" }}>
              <div className="flex items-center gap-3">
                <IronChest size={44} tier={status.last.claimed ? 0 : 2} open={status.last.claimed} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-bold" style={{ color: UI.text, fontFamily: TITLE_FONT }}>{status.last.claimed ? t("정산 완료") : t("받을 보상이 있습니다")}</span>
                  <RewardList reward={status.last.reward} size={16} dim={status.last.claimed} className="mt-0.5 [&_span]:!text-[11.5px]" />
                </span>
              </div>
              {settle && <button onClick={onSettle} className="mt-3 w-full py-2 text-[13px] font-bold transition hover:brightness-115" style={{ clipPath: chamfer(5), background: "linear-gradient(180deg,#8a6634,#4a3416)", color: "#f7e8c4", fontFamily: TITLE_FONT, boxShadow: "inset 0 1px 0 rgba(255,240,210,0.3)" }}>{t("정산 보상 받기")}</button>}
            </div>
          ) : <div className="py-3 text-center text-[12px]" style={{ color: UI.faint }}>{t("지난주 기록이 없습니다")}</div>}

          <div className="mt-4"><TrialButton onClick={onEnter}>{t("시련 입장")}</TrialButton></div>
        </div>
      </div>
    </Modal>
  );
}

// ═══════════════════════════ 지난주 정산 창 ═══════════════════════════
export function WeeklySettlement({ status, onClaim, onClose }: { status: WeeklyStatus; onClaim: () => Promise<boolean>; onClose: () => void }) {
  const [phase, setPhase] = useState<"ready" | "busy" | "done">(status.last.claimed ? "done" : "ready");
  const row = (board: WeeklyBoard, st: Standing | null) => {
    const b = bracketOf(board, st?.rank ?? null);
    return (
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3 border-b px-3 py-3 last:border-b-0" style={{ borderColor: "rgba(255,255,255,0.06)" }}>
        <span className="grid w-10 place-items-center">{st ? <RankCoin rank={st.rank} size={st.rank <= 3 ? 34 : 26} /> : <span style={{ color: UI.faint }}>-</span>}</span>
        <span className="min-w-0">
          <span className="block text-[14px] font-bold" style={{ color: UI.text, fontFamily: TITLE_FONT }}>{BOARD_NAME[board]}</span>
          <span className="block text-[11.5px]" style={{ color: UI.dim }}>
            {st ? t("{rank}위 / {total}명 · 최고 {best}", { rank: st.rank, total: st.total, best: board === "challenge" ? fmtTime(st.best) : t("{n}점", { n: st.best.toLocaleString() }) }) : t("참가하지 않음")}
          </span>
        </span>
        <span className="text-right">
          {b ? <><span className="block text-[10.5px] font-bold" style={{ color: UI.gold }}>{b.label}</span><RewardList reward={b.reward} size={16} className="justify-end [&_span]:!text-[11.5px]" /></> : <span className="text-[11px]" style={{ color: UI.faint }}>{t("보상 없음")}</span>}
        </span>
      </div>
    );
  };
  const claim = async () => { if (phase !== "ready") return; setPhase("busy"); setPhase((await onClaim()) ? "done" : "ready"); };
  const last = challengeFor(status.last.week);
  return (
    <Modal onClose={onClose} width={560} title={t("주간 정산")} sub={t("{label} 결과", { label: last.label })}>
      {/* 지난주 시련의 전장 그림 위에 놓인 궤짝 — 아래쪽만 촛불처럼 따뜻하게 밝힌다 */}
      <div className="relative h-[178px] overflow-hidden border-b" style={{ borderColor: "#3f3322" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={last.art.src} alt="" draggable={false} className="wk-ken absolute inset-0 h-full w-full select-none object-cover" style={{ objectPosition: last.art.pos, filter: "saturate(0.7) brightness(0.62)" }} />
        <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(10,8,6,0.55) 0%, rgba(10,8,6,0.15) 40%, rgba(16,13,10,0.98) 100%)" }} />
        <div className="absolute inset-x-0 bottom-0 h-24" style={{ background: "radial-gradient(50% 70% at 50% 100%, rgba(255,186,96,0.22), transparent 70%)" }} />
        <div className="absolute left-1/2 top-3 -translate-x-1/2 whitespace-nowrap text-[12px] font-bold tracking-[0.2em]" style={{ color: "#d8c8a4", fontFamily: TITLE_FONT, textShadow: "0 1px 3px #000" }}>{t("시련 · {title}", { title: last.title })}</div>
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2">
          <div className="relative">
            <IronChest size={104} tier={2} open={phase === "done"} glow={phase !== "ready"} />
            {phase === "done" && <WaxSeal size={48} seed={11} className="absolute -bottom-1 -right-8 rotate-[-12deg]" />}
          </div>
        </div>
      </div>
      <div className="p-5 pt-3">
        <p className="mb-3 text-center text-[13px]" style={{ color: UI.dim }}>{phase === "done" ? t("보상을 받았습니다. 이번 주에도 무운을 빕니다.") : t("한 주 동안의 활약이 집계되었습니다.")}</p>
        <div style={{ clipPath: chamfer(5), background: "rgba(8,7,6,0.75)", boxShadow: "inset 0 0 0 1px rgba(214,183,122,0.16)" }}>
          {row("challenge", status.last.challenge)}
          {row("score", status.last.score)}
        </div>
        <Divider className="my-4" />
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] font-bold" style={{ color: "#dcc59a", fontFamily: TITLE_FONT }}>{t("합계")}</span>
          <RewardList reward={status.last.reward} size={24} className="justify-end [&_span]:!text-[15px]" />
        </div>
        <div className="mt-5">
          {phase === "done"
            ? <button onClick={onClose} className="w-full py-3 text-[15px] font-bold tracking-[0.15em]" style={{ clipPath: chamfer(8), background: "linear-gradient(180deg,#45423d,#201f1c)", color: "#e2dccd", fontFamily: TITLE_FONT, boxShadow: "inset 0 0 0 1px #77705f" }}>{t("확인")}</button>
            : <TrialButton icon="chest" onClick={() => { void claim(); }} disabled={phase === "busy"}>{phase === "busy" ? t("정산 중…") : t("보상 받기")}</TrialButton>}
        </div>
      </div>
    </Modal>
  );
}

// ═══════════════════════════ 인게임 시련 표식(유닛 프레임 아래) ═══════════════════════════
export function TrialHud({ ch }: { ch: WeeklyChallenge }) {
  return (
    <div className="pointer-events-auto mt-1.5 flex items-center gap-1.5 px-1">
      <span className="shrink-0 px-1.5 py-0.5 text-[10px] font-bold tracking-[0.12em]" style={{ clipPath: chamfer(3), background: "linear-gradient(180deg,rgba(90,26,18,0.92),rgba(30,8,4,0.92))", color: "#f0cfa0", fontFamily: TITLE_FONT, boxShadow: "inset 0 0 0 1px #8a3a28" }}>{t("시련 · {title}", { title: ch.title })}</span>
      {ch.mods.map((m) => (
        <span key={m.id} className="group relative">
          <ModMedallion glyph={m.id} kind={m.kind} size={26} />
          <span className="pointer-events-none absolute left-1/2 top-full z-30 mt-1 w-40 -translate-x-1/2 px-2.5 py-1.5 opacity-0 transition-opacity group-hover:opacity-100"
            style={{ clipPath: chamfer(3), backgroundColor: "#15110c", boxShadow: "inset 0 0 0 1px #6a5230" }}>
            <span className="block text-[11px] font-bold" style={{ color: "#f0d79c" }}>{m.name}</span>
            <span className="block text-[10.5px]" style={{ color: KIND_TONE[m.kind].text }}>{m.effect}</span>
          </span>
        </span>
      ))}
    </div>
  );
}

/** 배경 일러스트의 아주 느린 줌 + 금속 위 빛 반사(시선 유도용 한 줄) — 움직임 최소화 설정이면 정지 */
function WeeklyStyles() {
  return (
    <style>{`
      @keyframes wkKen { from { transform: scale(1.02) translate(0,0); } to { transform: scale(1.09) translate(-1.2%, -0.8%); } }
      .wk-ken { animation: wkKen 28s ease-in-out infinite alternate; will-change: transform; }
      @keyframes wkSheen { 0%, 72% { transform: translateX(0) skewX(-20deg); opacity: 0; } 76% { opacity: 1; } 100% { transform: translateX(560%) skewX(-20deg); opacity: 0; } }
      .wk-sheen { animation: wkSheen 7s ease-in-out infinite; }
      @media (prefers-reduced-motion: reduce) { .wk-ken, .wk-sheen { animation: none; } }
    `}</style>
  );
}
