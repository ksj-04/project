"use client";

import { useEffect, useRef, useState } from "react";

// 캡처 이미지(검정 배경 투명화한 public/ui/*.webp)를 프레임으로 쓰고,
// 숫자·이름·라벨만 빈 패널 위에 얹는 공용 HUD 프레임 컴포넌트.
//  · 크기는 height(size) 또는 width(w)를 CSS 단위 문자열로 받아(px / cqw 등) 어디서든 재사용.
//  · panel = 글자를 얹을 영역(%): left/right/top/bottom 여백.
//  · glow = 프레임 색에 맞춘 임팩트(뒤쪽 블러 광채 + 이미지 외곽 drop-shadow). glowAnim으로 맥동.

export type Panel = { left?: number; right?: number; top?: number; bottom?: number };

export function useCountUp(value: number, ms = 550) {
  const [display, setDisplay] = useState(value);
  const dispRef = useRef(value);
  dispRef.current = display;
  const rafRef = useRef(0);
  useEffect(() => {
    const from = dispRef.current;
    if (from === value) return;
    const start = performance.now();
    cancelAnimationFrame(rafRef.current);
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const e = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(from + (value - from) * e));
      if (t < 1) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [value, ms]);
  return display;
}

function panelStyle(p: Panel): React.CSSProperties {
  return { left: `${p.left ?? 0}%`, right: `${p.right ?? 0}%`, top: `${p.top ?? 0}%`, bottom: `${p.bottom ?? 0}%` };
}

// 프레임 색에 맞춘 뒤쪽 광채 레이어.
function Glow({ color, anim }: { color: string; anim?: boolean }) {
  return (
    <span aria-hidden
      className={`pointer-events-none absolute left-1/2 top-1/2 z-0 -translate-x-1/2 -translate-y-1/2 rounded-[50%] blur-lg ${anim ? "hudGlow" : ""}`}
      style={{ width: "102%", height: "150%", background: `radial-gradient(ellipse at center, ${color}, transparent 66%)` }} />
  );
}
// 이미지 외곽을 색으로 감싸는 drop-shadow(형태 추종).
function imgGlow(color?: string): React.CSSProperties {
  return color ? { filter: `drop-shadow(0 0 0.14em ${color}) drop-shadow(0 0 0.3em ${color})` } : {};
}

// 숫자 칩(왼쪽 메달리온 + 오른쪽 패널에 숫자). 카운트업.
// maxChars: 패널에 꽉 차는 글자 수. 숫자가 더 길면 폰트를 비례 축소해 넘침 방지.
export function FrameStat({ src, value, size, panel, color = "#fff", fontSize, maxChars, glow, glowAnim = true }:
  { src: string; value: number; size: string; panel: Panel; color?: string; fontSize: string; maxChars?: number; glow?: string; glowAnim?: boolean }) {
  const v = useCountUp(value);
  const s = v.toLocaleString();
  const scale = maxChars && s.length > maxChars ? maxChars / s.length : 1;
  const fs = scale < 1 ? `calc(${fontSize} * ${scale})` : fontSize;
  return (
    <span className="relative inline-block shrink-0" style={{ height: size }}>
      {glow && <Glow color={glow} anim={glowAnim} />}
      <img src={src} alt="" draggable={false} className="relative z-[1] block h-full w-auto select-none" style={imgGlow(glow)} />
      <span className="absolute z-[2] flex items-center justify-center font-black tabular-nums leading-none"
        style={{ ...panelStyle(panel), color, fontSize: fs, textShadow: "0 0.07em 0.14em rgba(0,0,0,0.95)" }}>
        {s}
      </span>
    </span>
  );
}

// 텍스트 플레이트(유저이름 등). 넘치면 말줄임.
export function FramePlate({ src, text, size, panel, color = "#fff", fontSize, glow, glowAnim = true }:
  { src: string; text: string; size: string; panel: Panel; color?: string; fontSize: string; glow?: string; glowAnim?: boolean }) {
  return (
    <span className="relative inline-block shrink-0" style={{ height: size }}>
      {glow && <Glow color={glow} anim={glowAnim} />}
      <img src={src} alt="" draggable={false} className="relative z-[1] block h-full w-auto select-none" style={imgGlow(glow)} />
      <span className="absolute z-[2] flex items-center justify-center overflow-hidden whitespace-nowrap font-black leading-none"
        style={{ ...panelStyle(panel), color, fontSize, textShadow: "0 0.07em 0.14em rgba(0,0,0,0.95)" }}>
        <span className="overflow-hidden text-ellipsis">{text}</span>
      </span>
    </span>
  );
}

// 글자 박힌 정적 배지(관리자 등).
export function FrameBadge({ src, size, alt = "", glow, glowAnim = true }:
  { src: string; size: string; alt?: string; glow?: string; glowAnim?: boolean }) {
  return (
    <span className="relative inline-block shrink-0" style={{ height: size }}>
      {glow && <Glow color={glow} anim={glowAnim} />}
      <img src={src} alt={alt} draggable={false} className="relative z-[1] block h-full w-auto select-none" style={imgGlow(glow)} />
    </span>
  );
}

// 이미지 버튼. 글자 박힌 버튼은 children 없이, 아니면 children으로 라벨 오버레이.
// size(height) 또는 w(width) 중 하나 지정.
export function FrameButton({ src, size, w, onClick, disabled, children, title, glow, glowAnim = true, className = "", sfx }:
  { src: string; size?: string; w?: string; onClick?: () => void; disabled?: boolean; children?: React.ReactNode; title?: string; glow?: string; glowAnim?: boolean; className?: string; sfx?: string }) {
  const style: React.CSSProperties = w ? { width: w } : { height: size };
  const imgClass = w ? "relative z-[1] block h-auto w-full select-none" : "relative z-[1] block h-full w-auto select-none";
  return (
    <button onClick={onClick} disabled={disabled} aria-label={title} data-sfx={sfx}
      className={`group relative inline-block shrink-0 transition-all duration-150 hover:-translate-y-[2%] hover:brightness-110 active:translate-y-[1%] active:brightness-95 disabled:cursor-not-allowed disabled:opacity-45 disabled:grayscale ${className}`}
      style={style}>
      {glow && <Glow color={glow} anim={glowAnim} />}
      <img src={src} alt="" draggable={false} className={imgClass} style={imgGlow(glow)} />
      {children}
    </button>
  );
}

// 상단 바 소형 명판 버튼(가이드·복구 코드·사운드) — 유저 이름 명판(plate-user.webp)과 같은 석판 프레임에
// 청동 선화 아이콘 + 양피지색 글자를 얹는다. 옆의 재화 칩/이름 명판과 한 세트로 보이도록 크기·광채를 맞춤.
export function PlateButton({ icon, label, onClick, title, size = "46px", dim = false, sfx }:
  { icon: React.ReactNode; label: string; onClick: () => void; title?: string; size?: string; dim?: boolean; sfx?: string }) {
  return (
    <FrameButton src="/ui/plate-user.webp" size={size} onClick={onClick} title={title ?? label} sfx={sfx} glow={dim ? undefined : "rgba(210,180,120,0.4)"}>
        <span className="pointer-events-none absolute z-[2] flex items-center justify-center gap-[3px] whitespace-nowrap font-black leading-none"
          style={{ left: "10%", right: "9%", top: "24%", bottom: "24%", color: dim ? "#9a948a" : "#ece6d4", fontSize: "12.5px", textShadow: "0 0.07em 0.14em rgba(0,0,0,0.95)" }}>
          {icon}<span>{label}</span>
        </span>
    </FrameButton>
  );
}

// 명판 버튼용 청동 선화 아이콘
export function PlateIcon({ kind, off = false }: { kind: "guide" | "key" | "sound"; off?: boolean }) {
  const c = off ? "#8a8478" : "#d6b77a";
  return (
    <svg viewBox="0 0 24 24" className="h-[14px] w-[14px] shrink-0" fill="none" stroke={c} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden style={{ filter: "drop-shadow(0 1px 1px #000)" }}>
      {kind === "guide" && <><path d="M12 6.5C10 5 6.5 4.5 3.5 5v13c3-.5 6.5 0 8.5 1.5 2-1.5 5.5-2 8.5-1.5V5c-3-.5-6.5 0-8.5 1.5z" /><path d="M12 6.5v13" /></>}
      {kind === "key" && <><circle cx="8" cy="15" r="4" /><path d="M10.8 12.2 20 3M16 7l3 3M18 5l2 2" /></>}
      {kind === "sound" && <><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />{off ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <><path d="M15.5 9a4 4 0 0 1 0 6" /><path d="M18 6.5a7.5 7.5 0 0 1 0 11" /></>}</>}
    </svg>
  );
}

// ───────── 상단 바 재화·이름 프레임(발광 프레임 아트: 골드·뽑기권·룬 조각·유저 이름) ─────────
// 이미지는 검은 배경을 빛 번짐까지 투명화해 잘라낸 것(public/ui/hud-*.webp).
// panel = 이미지 안 숫자 칸(어두운 판) 위치(%) — 원본에서 측정한 값에 좌우 여유를 조금 더 둔 것.
const HUD_FRAMES = {
  gold:   { src: "/ui/hud-gold.webp",   panel: { left: 33, right: 14, top: 30, bottom: 30 }, color: "#ffe6a6" },
  ticket: { src: "/ui/hud-ticket.webp", panel: { left: 37, right: 11, top: 31, bottom: 30 }, color: "#d4efff" },
  shard:  { src: "/ui/hud-shard.webp",  panel: { left: 35, right: 17, top: 32, bottom: 30 }, color: "#efd6ff" },
  name:   { src: "/ui/hud-name.webp",   panel: { left: 32, right: 14, top: 33, bottom: 27 }, color: "#ffe2c4" },
} as const;

/** 우측 상단 재화 묶음 — size = 프레임 높이(CSS 단위), fontSize = 숫자 크기. 프레임 자체가 빛나므로 추가 광채 없음 */
export function TopResources({ gold, tickets, shards, name, size = "60px", fontSize = "16px", nameFont = "15px" }:
  { gold: number; tickets: number; shards: number; name?: string | null; size?: string; fontSize?: string; nameFont?: string }) {
  // 발광 여백이 커서 그대로 붙이면 간격이 벌어져 보임 → 살짝 겹쳐 배치
  const overlap = { marginLeft: `calc(${size} * -0.12)` };
  return (
    <span className="flex items-center" style={{ marginLeft: `calc(${size} * 0.12)` }}>
      <span style={overlap}><FrameStat src={HUD_FRAMES.gold.src} value={gold} size={size} panel={HUD_FRAMES.gold.panel} fontSize={fontSize} color={HUD_FRAMES.gold.color} maxChars={7} /></span>
      <span style={overlap}><FrameStat src={HUD_FRAMES.ticket.src} value={tickets} size={size} panel={HUD_FRAMES.ticket.panel} fontSize={fontSize} color={HUD_FRAMES.ticket.color} maxChars={5} /></span>
      <span style={overlap}><FrameStat src={HUD_FRAMES.shard.src} value={shards} size={size} panel={HUD_FRAMES.shard.panel} fontSize={fontSize} color={HUD_FRAMES.shard.color} maxChars={5} /></span>
      {name && <span style={overlap}><FramePlate src={HUD_FRAMES.name.src} text={name} size={size} panel={HUD_FRAMES.name.panel} fontSize={nameFont} color={HUD_FRAMES.name.color} /></span>}
    </span>
  );
}
