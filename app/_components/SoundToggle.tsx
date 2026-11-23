"use client";

import { useSyncExternalStore } from "react";
import { menuAudio } from "@/lib/game/menuAudio";

const sub = (cb: () => void) => menuAudio.subscribe(cb);
const get = () => menuAudio.muted;
const getServer = () => false;

// 사운드 켜기/끄기(음악 + 메뉴 효과음 + 게임 효과음) — 상단 바의 소형 명판 버튼
export default function SoundToggle({ className = "" }: { className?: string }) {
  const muted = useSyncExternalStore(sub, get, getServer);
  return (
    <button onClick={() => menuAudio.toggleMute()} data-sfx="none" aria-label={muted ? "사운드 켜기" : "사운드 끄기"} title={muted ? "사운드 켜기" : "사운드 끄기"}
      className={`group flex h-[38px] items-center gap-1.5 rounded-lg px-2.5 transition hover:-translate-y-[1px] active:translate-y-0 ${className}`}
      style={{ background: "linear-gradient(180deg,#1c263c,#0b111d)", border: `1px solid ${muted ? "rgba(148,163,184,0.45)" : "rgba(134,239,172,0.55)"}`, boxShadow: "inset 0 1px 0 rgba(220,255,230,0.14), 0 3px 8px rgba(0,0,0,0.55)" }}>
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke={muted ? "#94a3b8" : "#86efac"} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
        <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
        {muted ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <><path d="M15.5 9a4 4 0 0 1 0 6" /><path d="M18 6.5a7.5 7.5 0 0 1 0 11" /></>}
      </svg>
      <span className={`text-[13px] font-bold tracking-wider [text-shadow:_0_1px_2px_#000] ${muted ? "text-slate-400" : "text-emerald-100 group-hover:text-white"}`}>{muted ? "음소거" : "사운드"}</span>
    </button>
  );
}
