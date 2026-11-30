"use client";

// 출석·임무·소환 기록 공용 부품 — 룬 각인소(mmoUi)와 같은 "흑철 + 청동 금선 + 석판" 결.
// 원칙: 둥근 알약/동그라미 금지(각진 챔퍼), 네온 금지, 질감(노이즈)·베벨·각인으로 입체감.
import { useEffect, useState } from "react";
import { UI, TITLE_FONT } from "./mmoUi";
import { rewardEntries, REWARD_NAME, type Reward, type RewardKind } from "@/lib/game/quest";
import { t } from "@/lib/i18n";

export const NOISE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.5 0 0 0 0 0.45 0 0 0 0 0.38 0 0 0 0.1 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;
/** 모서리를 c(px) 깎은 팔각 */
export const chamfer = (c: number) => `polygon(${c}px 0, calc(100% - ${c}px) 0, 100% ${c}px, 100% calc(100% - ${c}px), calc(100% - ${c}px) 100%, ${c}px 100%, 0 calc(100% - ${c}px), 0 ${c}px)`;

/** 1초마다 갱신되는 현재 시각(카운트다운용) + ready(브라우저 마운트 후 true — 서버 렌더와 시각 표시가 어긋나지 않게) */
export function useNow(ms = 1000): { now: Date; ready: boolean } {
  const [st, setSt] = useState(() => ({ now: new Date(), ready: false }));
  useEffect(() => {
    const tick = () => setSt({ now: new Date(), ready: true });
    const first = window.setTimeout(tick, 0), id = window.setInterval(tick, ms);
    return () => { window.clearTimeout(first); window.clearInterval(id); };
  }, [ms]);
  return st;
}
/** 남은 시간 표시 — 마운트 전엔 자리표시 */
export const remainText = (ready: boolean, ms: number, fmt: (n: number) => string) => (ready ? fmt(ms) : "--:--:--");

// ── 재화 아이콘 — 상단 바와 같은 HUD 재화 아트에서 아이콘 부분만 잘라 사용(같은 재화로 바로 인식) ─────────
const CROP: Record<RewardKind, { src: string; size: string; pos: string; round?: boolean }> = {
  gold: { src: "/ui/hud-gold.webp", size: "469.57% 160.87%", pos: "13.29% 44.29%", round: true },
  tickets: { src: "/ui/hud-ticket.webp", size: "342% 135.7%", pos: "6.64% 33.75%" },
  shards: { src: "/ui/hud-shard.webp", size: "370.83% 160.42%", pos: "11.92% 44.83%" },
  selector: { src: "/ui/chip-star.webp", size: "231.36% 116.1%", pos: "14.19% 26.32%" },
};
export function RewardIcon({ kind, size = 28, dim = false }: { kind: RewardKind; size?: number; dim?: boolean }) {
  const c = CROP[kind];
  return <span aria-hidden className="inline-block shrink-0" style={{ width: size, height: size, backgroundImage: `url(${c.src})`, backgroundSize: c.size, backgroundPosition: c.pos, backgroundRepeat: "no-repeat", borderRadius: c.round ? "50%" : 0, filter: `drop-shadow(0 2px 2px rgba(0,0,0,0.8))${dim ? " grayscale(0.7) brightness(0.55)" : ""}` }} />;
}
/** 보상 목록(아이콘 + 수량) — 한 줄 */
export function RewardList({ reward, size = 22, dim = false, className = "" }: { reward: Reward; size?: number; dim?: boolean; className?: string }) {
  return (
    <span className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 ${className}`}>
      {rewardEntries(reward).map((e) => (
        <span key={e.kind} className="inline-flex items-center gap-1" title={t(REWARD_NAME[e.kind])}>
          <RewardIcon kind={e.kind} size={size} dim={dim} />
          <span className="text-[13px] font-bold tabular-nums" style={{ color: dim ? UI.faint : "#f1e3bf", textShadow: "0 1px 1px #000" }}>{e.amount.toLocaleString()}</span>
        </span>
      ))}
    </span>
  );
}

// ── 밀랍 인장(수령 완료 도장) — 불규칙한 가장자리 · 눌린 안쪽 고리 · 양각 문장 ─────────────────
/** 순수 해시 난수(0~1) — 렌더 중 상태 변경 없이 seed·k만으로 결정 */
const h01 = (seed: number, k: number) => { const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
function sealPath(seed: number, r: number, cx = 50, cy = 50): string {
  const pts: string[] = [], n = 26;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, rr = r * (0.9 + h01(seed, i) * 0.16) + (i % 5 === 0 ? r * 0.08 : 0);
    pts.push(`${(cx + Math.cos(a) * rr).toFixed(1)},${(cy + Math.sin(a) * rr).toFixed(1)}`);
  }
  return `M${pts.join(" L")} Z`;
}
/** 밀랍 인장 — 짙은 와인색 밀랍이 눌려 퍼진 불규칙 가장자리(흘러내린 자국) + 눌린 안쪽 면(빛 방향 기준
 *  좌상 밝은 테/우하 그림자 테) + 양각 8각 별 문장 + 밀랍 광택. 등급·글자 없이 '날인'만 표현 */
export function WaxSeal({ size = 54, seed = 7, className = "", style }: { size?: number; seed?: number; className?: string; style?: React.CSSProperties }) {
  const id = `ws${seed}`;
  // 흘러내린 밀랍 방울 — 좌표는 고정 자릿수 문자열(서버/브라우저 렌더 일치)
  const drips = Array.from({ length: 3 }, (_, i) => { const a = h01(seed, 100 + i) * Math.PI * 2, d = 40 + h01(seed, 200 + i) * 6; return { x: (50 + Math.cos(a) * d).toFixed(2), y: (50 + Math.sin(a) * d).toFixed(2), r: (3 + h01(seed, 300 + i) * 3.5).toFixed(2) }; });
  const star = (r1: number, r2: number) => Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? r2 : r1; return `${(50 + Math.cos(a) * r).toFixed(2)},${(50 + Math.sin(a) * r).toFixed(2)}`; }).join(" ");
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={className} style={style} aria-hidden>
      <defs>
        <radialGradient id={`${id}a`} cx="0.36" cy="0.3" r="0.8"><stop offset="0" stopColor="#9c2a22" /><stop offset="0.45" stopColor="#6a140f" /><stop offset="1" stopColor="#2c0402" /></radialGradient>
        <radialGradient id={`${id}b`} cx="0.62" cy="0.7" r="0.7"><stop offset="0" stopColor="#4e0a07" /><stop offset="1" stopColor="#7c1a13" /></radialGradient>
        <radialGradient id={`${id}g`} cx="0.5" cy="0.5" r="0.5"><stop offset="0" stopColor="#fff" stopOpacity="0.42" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
        <filter id={`${id}s`} x="-25%" y="-25%" width="150%" height="150%"><feDropShadow dx="0.6" dy="2.4" stdDeviation="1.5" floodColor="#000" floodOpacity="0.8" /></filter>
      </defs>
      <g filter={`url(#${id}s)`}>
        {drips.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={d.r} fill={`url(#${id}a)`} />)}
        <path d={sealPath(seed * 977 + 3, 42)} fill={`url(#${id}a)`} />
        {/* 눌린 안쪽 면 */}
        <circle cx="50" cy="50" r="30" fill={`url(#${id}b)`} />
        <path d="M23.5 44 A27 27 0 0 1 56 23.6" fill="none" stroke="#1e0201" strokeOpacity="0.75" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M76.5 56 A27 27 0 0 1 44 76.4" fill="none" stroke="#d2665a" strokeOpacity="0.45" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="50" cy="50" r="24" fill="none" stroke="#2a0302" strokeOpacity="0.55" strokeWidth="0.9" strokeDasharray="1.4 1.8" />
        {/* 양각 문장(8각 별) — 그림자 → 면 → 하이라이트 순으로 겹쳐 돋을새김 */}
        <polygon points={star(17, 7.5)} fill="#2a0302" fillOpacity="0.8" transform="translate(1 1.2)" />
        <polygon points={star(17, 7.5)} fill="#7a1912" />
        <polygon points={star(17, 7.5)} fill="none" stroke="#e07a6c" strokeOpacity="0.55" strokeWidth="0.8" transform="translate(-0.5 -0.6)" />
        <circle cx="50" cy="50" r="4.2" fill="#4e0a07" stroke="#e07a6c" strokeOpacity="0.4" strokeWidth="0.7" />
        {/* 밀랍 광택 */}
        <ellipse cx="35" cy="30" rx="13" ry="7" fill={`url(#${id}g)`} transform="rotate(-35 35 30)" />
      </g>
    </svg>
  );
}

// ── 쇠띠 두른 보상 궤짝(닫힘/열림) ─────────────────────────────────────────
export function IronChest({ open = false, size = 56, glow = false, tier = 0 }: { open?: boolean; size?: number; glow?: boolean; tier?: 0 | 1 | 2 }) {
  const wood = [["#6b4a2c", "#3b2614"], ["#5a3a22", "#2e1c0e"], ["#4a2c1a", "#22120a"]][tier];
  const metal = [["#9aa0a8", "#4a4e55"], ["#c9a35a", "#6a4a18"], ["#e8c36a", "#7a4e10"]][tier];
  const id = `ch${tier}${open ? "o" : "c"}`;
  return (
    <svg viewBox="0 0 64 56" width={size} height={(size * 56) / 64} aria-hidden style={{ filter: `drop-shadow(0 3px 3px rgba(0,0,0,0.8))${glow ? " drop-shadow(0 0 8px rgba(255,196,90,0.75))" : ""}` }}>
      <defs>
        <linearGradient id={`${id}w`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={wood[0]} /><stop offset="1" stopColor={wood[1]} /></linearGradient>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={metal[0]} /><stop offset="1" stopColor={metal[1]} /></linearGradient>
        <radialGradient id={`${id}l`} cx="0.5" cy="1" r="0.8"><stop offset="0" stopColor="#fff3c0" /><stop offset="0.4" stopColor="#ffc24a" stopOpacity="0.9" /><stop offset="1" stopColor="#ff9a1a" stopOpacity="0" /></radialGradient>
      </defs>
      {/* 몸통 */}
      <path d="M6 26 H58 V52 H6 Z" fill={`url(#${id}w)`} stroke="#1a0e05" strokeWidth="1.2" />
      {[14, 22, 30, 38, 46].map((x) => <path key={x} d={`M${x} 27 V51`} stroke="#000" strokeOpacity="0.28" strokeWidth="0.8" />)}
      <path d="M6 26 H58 V30 H6 Z" fill={`url(#${id}m)`} stroke="#1a0e05" strokeWidth="0.8" />
      <path d="M6 48 H58 V52 H6 Z" fill={`url(#${id}m)`} stroke="#1a0e05" strokeWidth="0.8" />
      <path d="M12 26 V52 M52 26 V52" stroke={`url(#${id}m)`} strokeWidth="4" />
      <path d="M12 26 V52 M52 26 V52" stroke="#1a0e05" strokeOpacity="0.6" strokeWidth="0.6" transform="translate(2 0)" />
      {[[12, 33], [12, 44], [52, 33], [52, 44]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.1" fill="#1a0e05" />)}
      {/* 자물쇠판 */}
      {!open && <><path d="M28 24 H36 V36 L32 39 L28 36 Z" fill={`url(#${id}m)`} stroke="#1a0e05" strokeWidth="1" /><path d="M32 29 V33" stroke="#1a0e05" strokeWidth="1.6" strokeLinecap="round" /></>}
      {/* 뚜껑 */}
      {open ? (
        <>
          <path d="M8 26 L56 26 L52 30 L12 30 Z" fill={`url(#${id}l)`} />
          <ellipse cx="32" cy="27" rx="22" ry="6" fill={`url(#${id}l)`} />
          <path d="M6 22 Q32 2 58 22 L58 14 Q32 -4 6 14 Z" fill={`url(#${id}w)`} stroke="#1a0e05" strokeWidth="1.2" transform="translate(0 -6) skewX(-4)" />
          <path d="M6 21 Q32 1 58 21" fill="none" stroke={`url(#${id}m)`} strokeWidth="3" transform="translate(0 -6) skewX(-4)" />
        </>
      ) : (
        <>
          <path d="M6 26 V18 Q32 4 58 18 V26 Z" fill={`url(#${id}w)`} stroke="#1a0e05" strokeWidth="1.2" />
          <path d="M6 18 Q32 4 58 18" fill="none" stroke={`url(#${id}m)`} strokeWidth="3" />
          <path d="M12 23 V14.5 M52 23 V14.5" stroke={`url(#${id}m)`} strokeWidth="4" />
          <path d="M14 16 Q32 8 50 16" fill="none" stroke="#fff" strokeOpacity="0.12" strokeWidth="1.5" />
        </>
      )}
    </svg>
  );
}

// ── 각인 아이콘(청동 선화) — 임무 종류 ─────────────────────────────────────
function Line({ className = "", color = UI.gold, children }: { className?: string; color?: string; children: React.ReactNode }) {
  return <svg viewBox="0 0 24 24" className={className} fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ filter: "drop-shadow(0 1px 0 rgba(0,0,0,0.9))" }}>{children}</svg>;
}
export type GlyphKind = "seal" | "swords" | "skull" | "crown" | "elite" | "summon" | "hourglass" | "tower" | "calendar" | "scroll" | "book";
export function Glyph({ kind, className = "h-6 w-6", color }: { kind: GlyphKind; className?: string; color?: string }) {
  switch (kind) {
    case "seal": return <Line className={className} color={color}><path d="M12 3.5l1.8 1.6 2.4-.4.6 2.3 2.2 1-.7 2.3 1.2 2.1-1.9 1.4.1 2.4-2.4.3-1.1 2.1-2.2-1-2.2 1-1.1-2.1-2.4-.3.1-2.4-1.9-1.4 1.2-2.1-.7-2.3 2.2-1 .6-2.3 2.4.4z" /><circle cx="12" cy="11.5" r="3.6" /><path d="M9 18.8l-1.5 3 2-.4 1.2 1.4.9-3M15 18.8l1.5 3-2-.4-1.2 1.4-.9-3" /></Line>;
    case "swords": return <Line className={className} color={color}><path d="M4 4l10 10M4 4h3l9.5 9.5M4 4v3l9.5 9.5M20 4L10 14M20 4h-3l-2.5 2.5M20 4v3l-2.5 2.5" /><path d="M13 15.5l2.5 2.5M11 15.5L8.5 18M16.5 19.5l1.5 1.5M7.5 19.5L6 21" /></Line>;
    case "skull": return <Line className={className} color={color}><path d="M12 3c-4.7 0-8 3.2-8 7.5 0 2.6 1.2 4.4 2.8 5.4V19a1.4 1.4 0 0 0 1.4 1.4h7.6a1.4 1.4 0 0 0 1.4-1.4v-3.1c1.6-1 2.8-2.8 2.8-5.4C20 6.2 16.7 3 12 3z" /><path d="M8 10.2h2.6l-.6 2.4H8.6zM16 10.2h-2.6l.6 2.4h1.4z" /><path d="M10 20.4v-2M14 20.4v-2M11.2 15.2h1.6" /></Line>;
    case "crown": return <Line className={className} color={color}><path d="M3.5 17.5L2.5 7.5l5 4 4.5-6.5 4.5 6.5 5-4-1 10z" /><path d="M3.5 20.5h17M8 15h8" /></Line>;
    case "elite": return <Line className={className} color={color}><path d="M6 10c0-3.6 2.7-6 6-6s6 2.4 6 6v5.5l-2.2 2.5H8.2L6 15.5z" /><path d="M6 9C3.5 8 2.5 5.5 3 3c1.2 2 2.4 2.6 3.6 3M18 9c2.5-1 3.5-3.5 3-6-1.2 2-2.4 2.6-3.6 3" /><path d="M8.5 11.5h7M12 11.5V18" /></Line>;
    case "summon": return <Line className={className} color={color}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="6.6" strokeDasharray="1.6 1.8" /><path d="M12 5.5l1.6 4.9h5.1l-4.1 3 1.6 4.9-4.2-3-4.2 3 1.6-4.9-4.1-3h5.1z" /></Line>;
    case "hourglass": return <Line className={className} color={color}><path d="M6 3h12M6 21h12M7.5 3c0 4.5 4.5 6 4.5 9s-4.5 4.5-4.5 9M16.5 3c0 4.5-4.5 6-4.5 9s4.5 4.5 4.5 9" /><path d="M9.5 18.5h5" /></Line>;
    case "tower": return <Line className={className} color={color}><path d="M7 21V9.5L5.5 8V4h2.2v2h1.8V4h2.2v2h1.8V4h2.2v2h1.8V4h2.2v4L17 9.5V21z" /><path d="M10.5 21v-4a1.5 1.5 0 0 1 3 0v4M10 12.5h4" /></Line>;
    case "calendar": return <Line className={className} color={color}><path d="M3.5 6h17v14.5h-17z" /><path d="M3.5 10h17M8 3.5v4M16 3.5v4" /><path d="M7 13.2h2M11 13.2h2M15 13.2h2M7 16.8h2M11 16.8h2" /><circle cx="16" cy="16.8" r="2" /></Line>;
    case "scroll": return <Line className={className} color={color}><path d="M6 4h11a2.5 2.5 0 0 1 0 5H8.5v9.5a2.5 2.5 0 0 1-5 0V16h2.5" /><path d="M8.5 9v9.5a2.5 2.5 0 0 0 2.5 2.5h8V6.5" /><path d="M11.5 12h5M11.5 15h5" /></Line>;
    case "book": return <Line className={className} color={color}><path d="M12 6.5C10 5 6.5 4.5 3.5 5v13c3-.5 6.5 0 8.5 1.5 2-1.5 5.5-2 8.5-1.5V5c-3-.5-6.5 0-8.5 1.5z" /><path d="M12 6.5v13" /></Line>;
  }
}

// ── 진행 홈(각인된 골에 녹은 금이 차오름) ─────────────────────────────────────
export function Groove({ value, max, h = 8, color = "#d9a948", className = "" }: { value: number; max: number; h?: number; color?: string; className?: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <span className={`relative block overflow-hidden ${className}`} style={{ height: h, clipPath: chamfer(Math.min(3, h / 2)), background: "linear-gradient(180deg,#050403,#16130f)", boxShadow: "inset 0 1px 2px rgba(0,0,0,0.95), inset 0 -1px 0 rgba(255,225,170,0.08)" }}>
      <span className="absolute inset-y-0 left-0 transition-[width] duration-700 ease-out" style={{ width: `${pct}%`, background: `linear-gradient(180deg, ${color} 0%, ${color} 45%, rgba(0,0,0,0.35) 100%), linear-gradient(90deg, transparent, rgba(255,240,200,0.35))`, backgroundBlendMode: "normal, overlay", boxShadow: `0 0 6px ${color}` }} />
      <span className="absolute inset-x-0 top-0 h-px bg-white/15" />
    </span>
  );
}

// ── 알림 보석(마름모) ─────────────────────────────────────────────────────
export function AlertGem({ count, className = "" }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span className={`pointer-events-none absolute grid h-[22px] w-[22px] place-items-center ${className}`} aria-label={t("받을 보상 {n}개", { n: count })}>
      <span className="qa-gem absolute inset-[2px] rotate-45" style={{ background: "linear-gradient(135deg,#ff8a7a 0%,#d8261c 45%,#6a0805 100%)", boxShadow: "0 0 0 1px #2a0302, inset 0 1px 1px rgba(255,220,210,0.7), 0 2px 4px rgba(0,0,0,0.8)" }} />
      <span className="relative text-[11px] font-black leading-none text-white" style={{ textShadow: "0 1px 1px #000" }}>{count > 9 ? "9+" : count}</span>
    </span>
  );
}

// ── 보상 획득 배너(화면 중앙) ───────────────────────────────────────────────
export function RewardBanner({ title, reward, onDone }: { title: string; reward: Reward; onDone: () => void }) {
  useEffect(() => { const id = window.setTimeout(onDone, 2200); return () => window.clearTimeout(id); }, [onDone]);
  const plate = "polygon(26px 0, calc(100% - 26px) 0, 100% 50%, calc(100% - 26px) 100%, 26px 100%, 0 50%)";
  return (
    <div className="pointer-events-none fixed inset-0 z-[80] flex items-center justify-center">
      <div className="qa-banner flex flex-col items-center">
        <div className="p-[2px]" style={{ clipPath: plate, background: "linear-gradient(180deg,#e9cf8f,#7a5a28 50%,#c9a45c)" }}>
          <div className="flex flex-col items-center px-14 py-3" style={{ clipPath: plate, backgroundColor: "#1a1510", backgroundImage: `${NOISE}, linear-gradient(180deg,#3a3127,#15110c)`, boxShadow: "inset 0 1px 0 rgba(255,236,190,0.2)" }}>
            <span className="text-[11px] font-bold tracking-[0.5em]" style={{ color: "#b89a66" }}>REWARD</span>
            <span className="text-xl tracking-[0.18em]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#f0d9a4", textShadow: "0 -1px 0 #000, 0 2px 4px rgba(0,0,0,0.8)" }}>{t(title)}</span>
            <RewardList reward={reward} size={30} className="mt-1.5 justify-center [&_span]:text-[16px]" />
          </div>
        </div>
      </div>
    </div>
  );
}
