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
export function FrameButton({ src, size, w, onClick, disabled, children, title, glow, glowAnim = true, className = "" }:
  { src: string; size?: string; w?: string; onClick?: () => void; disabled?: boolean; children?: React.ReactNode; title?: string; glow?: string; glowAnim?: boolean; className?: string }) {
  const style: React.CSSProperties = w ? { width: w } : { height: size };
  const imgClass = w ? "relative z-[1] block h-auto w-full select-none" : "relative z-[1] block h-full w-auto select-none";
  return (
    <button onClick={onClick} disabled={disabled} aria-label={title}
      className={`group relative inline-block shrink-0 transition-all duration-150 hover:-translate-y-[2%] hover:brightness-110 active:translate-y-[1%] active:brightness-95 disabled:cursor-not-allowed disabled:opacity-45 disabled:grayscale ${className}`}
      style={style}>
      {glow && <Glow color={glow} anim={glowAnim} />}
      <img src={src} alt="" draggable={false} className={imgClass} style={imgGlow(glow)} />
      {children}
    </button>
  );
}
