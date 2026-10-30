"use client";

import CharacterPreview from "./CharacterPreview";
import { FrameStat, FramePlate, FrameButton, FrameBadge } from "./hudFrames";
import {
  CHARACTERS, getCharacter, GRADE_META, CHAR_MAX_LEVEL, upgradeCopyCost, upgradeGoldCost,
} from "@/lib/game/content3d";
import type { SaveData } from "@/lib/game/save3d";

// 캐릭터 선택 풀스크린 씬(70.png) — 던전 배경 + "캐릭터 선택" 타이틀 + 장식 엠블럼 그리드 +
// 우측 상세 패널(실시간 3D 프리뷰 `key={preview}`로 선택 시 즉시 교체).
const EMOJI = "'Segoe UI Emoji','Noto Color Emoji','Apple Color Emoji',sans-serif";
type GradeUI = { label: string; ring: string; text: string; plate: string; glow: string };

export type CharacterSelectSceneProps = {
  save: SaveData;
  user: { displayName: string; isAdmin: boolean } | null;
  preview: string;
  grade: Record<string, GradeUI>;
  onPreview: (id: string) => void;
  onSelect: (id: string) => void;
  onUpgrade: (id: string) => void;
  onClaim: (id: string) => void;
  onBack: () => void;
  onLogout: () => void;
};

export default function CharacterSelectScene(props: CharacterSelectSceneProps) {
  const { save, user, preview, grade, onPreview, onSelect, onUpgrade, onClaim, onBack, onLogout } = props;
  const pc = getCharacter(preview);
  const g = grade[pc.grade];
  const owned = save.owned.includes(pc.id);
  const isSel = save.selected === pc.id;
  const copies = save.copies[pc.id] ?? 0;
  const need = GRADE_META[pc.grade].copiesToUnlock;
  const lv = save.charLevel[pc.id] ?? 1;
  const maxed = lv >= CHAR_MAX_LEVEL;
  const upCopies = upgradeCopyCost(pc.grade, lv);
  const upGold = upgradeGoldCost(pc.grade, lv);
  const canUpgrade = owned && !maxed && copies >= upCopies && save.gold >= upGold;
  const copyPct = Math.min(100, owned ? (upCopies ? (copies / upCopies) * 100 : 100) : (copies / need) * 100);

  return (
    <div className="fixed inset-0 z-40 select-none overflow-hidden bg-black">
      {/* ══ 배경(cover 16:9) ══ */}
      <div className="absolute inset-0 flex items-center justify-center overflow-hidden">
        <div className="relative aspect-[16/9] shrink-0" style={{ width: "max(100vw, calc(100dvh * 16 / 9))" }}>
          <div className="csArt absolute inset-0 bg-cover bg-center" style={{ backgroundImage: "url(/gacha-bg.webp)" }} />
          <div className="csFlick absolute bottom-[20%] left-[6%] h-[20%] w-[12%] rounded-full bg-[radial-gradient(circle,rgba(255,150,40,0.5),transparent_70%)] blur-xl" />
          <div className="csFlick2 absolute bottom-[22%] right-[5%] h-[20%] w-[13%] rounded-full bg-[radial-gradient(circle,rgba(255,130,30,0.45),transparent_70%)] blur-xl" />
          <div className="csFlick absolute left-[3%] top-[34%] h-[28%] w-[8%] rounded-full bg-[radial-gradient(circle,rgba(255,120,30,0.45),transparent_70%)] blur-xl" />
          <div className="csFlick2 absolute right-[3%] top-[34%] h-[28%] w-[8%] rounded-full bg-[radial-gradient(circle,rgba(255,110,25,0.45),transparent_70%)] blur-xl" />
          {/* 스크림 */}
          <div className="absolute inset-x-0 top-0 h-[20%] bg-gradient-to-b from-black/70 to-transparent" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,transparent_55%,rgba(0,0,0,0.5)_100%)]" />
          <div className="absolute inset-0 bg-black/25" />
        </div>
      </div>

      {/* ══ HUD(contain 16:9) ══ */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="relative aspect-[16/9] [container-type:size]" style={{ width: "min(100vw, calc(100dvh * 16 / 9))" }}>

          {/* 로고 */}
          <img src="/ui/logo-pandus.webp" alt="팬더스" draggable={false} className="absolute left-[2.5%] top-[2.5%] select-none" style={{ width: "15cqw", height: "auto", filter: "drop-shadow(0 0.3cqw 0.6cqw rgba(0,0,0,0.7))" }} />

          {/* 상단바 */}
          <div className="pointer-events-auto absolute right-[1.5%] top-[1.5%] flex flex-wrap items-center justify-end" style={{ gap: "0.8cqw", maxWidth: "46cqw" }}>
            <FrameStat src="/ui/chip-gold.webp" value={save.gold} size="3.6cqw" panel={{ left: 43, right: 4, top: 24, bottom: 24 }} fontSize="1.25cqw" color="#ffe8ad" maxChars={6} glow="rgba(255,196,80,0.55)" />
            <FrameStat src="/ui/chip-ticket.webp" value={save.tickets} size="3.6cqw" panel={{ left: 46, right: 6, top: 26, bottom: 26 }} fontSize="1.25cqw" color="#d6efff" maxChars={4} glow="rgba(90,190,255,0.55)" />
            {save.selectorTickets > 0 && <FrameStat src="/ui/chip-star.webp" value={save.selectorTickets} size="3.6cqw" panel={{ left: 46, right: 6, top: 26, bottom: 26 }} fontSize="1.25cqw" color="#f1d4ff" maxChars={4} glow="rgba(200,110,255,0.55)" />}
            {user?.isAdmin
              ? <FrameBadge src="/ui/badge-admin.webp" size="3.6cqw" alt="관리자" glow="rgba(255,80,66,0.6)" />
              : user && <FramePlate src="/ui/plate-user.webp" text={user.displayName} size="3.6cqw" panel={{ left: 14, right: 12, top: 28, bottom: 28 }} fontSize="1.12cqw" color="#ece6d4" glow="rgba(210,180,120,0.4)" />}
            <FrameButton src="/ui/btn-logout.webp" size="3.6cqw" onClick={onLogout} title="로그아웃" glow="rgba(255,120,40,0.6)" />
          </div>

          {/* 타이틀 */}
          <div className="absolute left-1/2 top-[3%] -translate-x-1/2"><TitleBanner /></div>

          {/* 캐릭터 그리드 */}
          <div className="pointer-events-auto absolute left-[3%] top-[20%]" style={{ width: "60cqw" }}>
            <div className="grid grid-cols-6" style={{ gap: "1.1cqw" }}>
              {CHARACTERS.map((c) => {
                const u = save.owned.includes(c.id);
                const sel = preview === c.id;
                const cg = grade[c.grade];
                return (
                  <button key={c.id} onClick={() => onPreview(c.id)} className="group relative flex flex-col items-center" style={{ gap: "0.5cqw" }}>
                    {/* 엠블럼 */}
                    <span className="relative block aspect-square w-full rounded-[1.4cqw] transition-all group-hover:-translate-y-[0.3cqw]"
                      style={{ padding: "0.5cqw", background: sel ? "linear-gradient(160deg,#ffe9a8,#b07a22)" : "linear-gradient(160deg,#5c6474,#23272f)", boxShadow: sel ? "0 0 1.6cqw rgba(255,190,80,0.85), 0 0.3cqw 0.6cqw rgba(0,0,0,0.6)" : "0 0.3cqw 0.6cqw rgba(0,0,0,0.6)" }}>
                      <span className={`relative flex h-full w-full items-center justify-center rounded-[1cqw] ring-1 ${cg.ring}`}
                        style={{ backgroundImage: `radial-gradient(circle at 36% 26%, rgba(255,255,255,0.45), rgba(255,255,255,0) 55%), ${cg.plate}`, boxShadow: "inset 0 0.2cqw 0.3cqw rgba(255,255,255,0.35), inset 0 -0.3cqw 0.6cqw rgba(0,0,0,0.5)" }}>
                        <span className={!u ? "opacity-70 grayscale" : ""} style={{ fontFamily: EMOJI, fontSize: "3.6cqw", filter: "drop-shadow(0 0.15cqw 0.2cqw rgba(0,0,0,0.5))" }}>{c.icon}</span>
                        {!u && <span className="absolute" style={{ fontSize: "1.8cqw", right: "0.3cqw", bottom: "0.2cqw" }}>🔒</span>}
                        {save.selected === c.id && <span className="absolute left-[0.3cqw] top-[0.1cqw] rounded-full bg-emerald-500 font-black text-black" style={{ fontSize: "0.9cqw", padding: "0 0.4cqw" }}>✓</span>}
                      </span>
                    </span>
                    <span className="whitespace-nowrap font-black leading-none" style={{ fontSize: "1cqw", color: sel ? "#fcd34d" : "#e2e8f0", textShadow: "0 0.08cqw 0.2cqw rgba(0,0,0,0.95)" }}>{c.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 뒤로 */}
          <div className="pointer-events-auto absolute bottom-[3%] left-[31%] -translate-x-1/2">
            <FrameButton src="/ui/btn-back.webp" size="4.2cqw" onClick={onBack} title="뒤로" glow="rgba(255,120,40,0.6)" />
          </div>

          {/* ══ 우측 상세 패널 ══ */}
          <div className="pointer-events-auto absolute right-[2%] top-[11.5%] flex flex-col rounded-[1.6cqw]" style={{ width: "30cqw", padding: "1cqw", gap: "0.55cqw", background: "linear-gradient(180deg,rgba(26,20,34,0.94),rgba(9,7,15,0.96))", border: "0.18cqw solid rgba(212,175,95,0.5)", boxShadow: "0 0.6cqw 1.6cqw rgba(0,0,0,0.7), inset 0 0.12cqw 0.3cqw rgba(255,220,150,0.22)" }}>
            {/* 헤더 */}
            <div className="flex items-center justify-between">
              <span className={`rounded-[0.5cqw] font-black ring-1 ${g.text} ${g.ring}`} style={{ fontSize: "1.1cqw", padding: "0.2cqw 0.7cqw" }}>{g.label}</span>
              {owned
                ? <span className="font-black text-emerald-300" style={{ fontSize: "1.1cqw" }}>Lv.{lv}/{CHAR_MAX_LEVEL}{isSel ? " · 사용 중" : ""}</span>
                : <span className="font-black text-slate-400" style={{ fontSize: "1.1cqw" }}>미보유</span>}
            </div>
            {/* 프리뷰(룬 단상) */}
            <div className={`relative overflow-hidden rounded-[1.2cqw] ring-1 ring-white/15 ${g.glow}`} style={{ height: "13cqw", background: "radial-gradient(circle at 50% 28%, rgba(60,70,100,0.5), rgba(5,7,15,0.92))" }}>
              <CharacterPreview key={pc.id} ability={pc.ability} color={pc.color} className="absolute inset-0 h-full w-full" />
              {/* 룬 단상 글로우 */}
              <div className="pointer-events-none absolute bottom-[6%] left-1/2 h-[14%] w-[62%] -translate-x-1/2 rounded-[50%]" style={{ background: "radial-gradient(ellipse,rgba(120,180,255,0.5),transparent 65%)", filter: "blur(0.4cqw)" }} />
              <span className={`absolute right-[0.6cqw] top-[0.6cqw] rounded-[0.5cqw] font-black ring-1 ${g.text} ${g.ring}`} style={{ fontSize: "0.95cqw", padding: "0.1cqw 0.5cqw", background: "rgba(0,0,0,0.5)" }}>{g.label}</span>
            </div>
            {/* 이름 */}
            <div className="text-center">
              <div className="font-black text-white" style={{ fontSize: "1.7cqw", textShadow: "0 0.1cqw 0.3cqw rgba(0,0,0,0.9)" }}>{pc.name}</div>
              <div className="text-amber-200/80" style={{ fontSize: "1cqw" }}>{pc.desc}</div>
            </div>
            {/* 스탯 */}
            <div className="flex flex-col" style={{ gap: "0.45cqw" }}>
              <Stat icon="❤️" label="체력" value={pc.stats.maxHp} pct={pc.stats.maxHp / 180} color="#f43f5e" />
              <Stat icon="👟" label="이동" value={pc.stats.moveSpeed} pct={pc.stats.moveSpeed / 12} color="#10b981" />
              <Stat icon="⚔️" label="공격" value={`x${pc.stats.damageMult}`} pct={pc.stats.damageMult / 1.5} color="#f59e0b" />
              <Stat icon="⚡" label="연사" value={`x${pc.stats.fireRateMult}`} pct={pc.stats.fireRateMult / 1.5} color="#38bdf8" />
            </div>
            {/* 고유 능력 */}
            <div className="rounded-[0.8cqw] ring-1 ring-white/10" style={{ background: "rgba(0,0,0,0.4)", padding: "0.7cqw 0.9cqw" }}>
              <div className="font-black uppercase tracking-widest text-fuchsia-300" style={{ fontSize: "0.85cqw" }}>고유 능력</div>
              <div className="font-black text-white" style={{ fontSize: "1.2cqw" }}>{pc.abilityName}</div>
              <div className="leading-tight text-slate-300" style={{ fontSize: "0.95cqw", marginTop: "0.2cqw" }}>{pc.desc}</div>
            </div>
            {/* 사본 진행도 */}
            <div>
              <div className="mb-[0.3cqw] flex justify-between font-bold text-slate-300" style={{ fontSize: "0.9cqw" }}><span>🧩 사본</span><span>{copies}{owned ? "" : ` / ${need}`}</span></div>
              <div className="overflow-hidden rounded-full border border-black/50 bg-black/55" style={{ height: "1cqw" }}>
                <div className="h-full bg-gradient-to-r from-fuchsia-400 to-violet-500" style={{ width: `${copyPct}%` }} />
              </div>
            </div>
            {/* 액션 */}
            {owned ? (
              <div className="flex flex-col" style={{ gap: "0.6cqw" }}>
                <PanelBtn tone={isSel ? "sel" : "green"} disabled={isSel} onClick={() => onSelect(pc.id)}>{isSel ? "선택됨 ✓" : "이 영웅 선택"}</PanelBtn>
                <PanelBtn tone="gold" disabled={!canUpgrade} onClick={() => onUpgrade(pc.id)}>{maxed ? "최대 강화 ★" : `강화 (🧩${upCopies} · 🪙${upGold.toLocaleString()})`}</PanelBtn>
              </div>
            ) : save.selectorTickets > 0 ? (
              <PanelBtn tone="fuchsia" onClick={() => onClaim(pc.id)}>⭐ 지정 선택권으로 해금</PanelBtn>
            ) : (
              <div className="rounded-[0.9cqw] border border-black/50 bg-slate-800/80 text-center font-black text-slate-300" style={{ fontSize: "1cqw", padding: "0.8cqw" }}>🔒 뽑기로 사본 {need}개 모으면 해금</div>
            )}
          </div>
        </div>
      </div>

      <style>{`
        @keyframes csBreath { 0%,100% { transform: scale(1.02);} 50% { transform: scale(1.05);} }
        .csArt { animation: csBreath 28s ease-in-out infinite; transform-origin: 50% 46%; }
        @keyframes csFlk { 0%,100% { opacity:.5; } 45% { opacity:.8; } 65% { opacity:.4; } }
        .csFlick  { animation: csFlk 3.1s ease-in-out infinite; }
        .csFlick2 { animation: csFlk 2.5s ease-in-out infinite .5s; }
        @media (prefers-reduced-motion: reduce) { .csArt,.csFlick,.csFlick2 { animation: none; } }
      `}</style>
    </div>
  );
}

function Stat({ icon, label, value, pct, color }: { icon: string; label: string; value: number | string; pct: number; color: string }) {
  const w = Math.max(6, Math.min(100, pct * 100));
  return (
    <div className="flex items-center" style={{ gap: "0.5cqw" }}>
      <span className="shrink-0 font-bold text-slate-200" style={{ width: "5.2cqw", fontSize: "0.95cqw" }}>{icon}{label}</span>
      <div className="h-[0.9cqw] flex-1 overflow-hidden rounded-full border border-black/50 bg-black/55">
        <div className="h-full rounded-full" style={{ width: `${w}%`, background: color, boxShadow: `0 0 0.5cqw ${color}99` }} />
      </div>
      <span className="shrink-0 text-right font-black text-white" style={{ width: "3.4cqw", fontSize: "0.95cqw" }}>{value}</span>
    </div>
  );
}

const PANEL_TONES: Record<string, string> = {
  green: "linear-gradient(180deg,#34d399,#15803d)", sel: "linear-gradient(180deg,#1f6b4a,#0f3d2a)",
  gold: "linear-gradient(180deg,#fbbf24,#b45309)", fuchsia: "linear-gradient(180deg,#e879f9,#a21caf)",
};
function PanelBtn({ tone, disabled, onClick, children }: { tone: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className="w-full rounded-[0.9cqw] border-2 border-black/50 font-black text-white transition-all hover:brightness-110 active:translate-y-[0.1cqw] disabled:cursor-not-allowed disabled:opacity-70"
      style={{ fontSize: "1.25cqw", padding: "0.7cqw", background: PANEL_TONES[tone] ?? PANEL_TONES.green, boxShadow: "0 0.3cqw 0 rgba(0,0,0,0.5)", textShadow: "0 0.1cqw 0.2cqw rgba(0,0,0,0.6)" }}>
      {children}
    </button>
  );
}

// "캐릭터 선택" 장식 타이틀(금색 텍스트 + 금속 배너 프레임)
function TitleBanner() {
  return (
    <div className="relative flex items-center justify-center" style={{ width: "40cqw", height: "9cqw" }}>
      <svg viewBox="0 0 600 130" className="absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid meet" aria-hidden>
        <defs>
          <linearGradient id="csM" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4b4357" /><stop offset="48%" stopColor="#241f2e" /><stop offset="100%" stopColor="#14111a" /></linearGradient>
          <linearGradient id="csG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffe9a8" /><stop offset="100%" stopColor="#9c6a1e" /></linearGradient>
        </defs>
        <path d="M110,22 L74,2 L92,24 L66,22 L120,40 Z" fill="url(#csM)" stroke="#7a6038" strokeWidth="2" strokeLinejoin="round" />
        <path d="M490,22 L526,2 L508,24 L534,22 L480,40 Z" fill="url(#csM)" stroke="#7a6038" strokeWidth="2" strokeLinejoin="round" />
        <path d="M40,65 L112,24 L250,24 Q300,13 350,24 L488,24 L560,65 L488,106 L350,106 Q300,117 250,106 L112,106 Z" fill="url(#csM)" stroke="#8a6a3a" strokeWidth="3.5" strokeLinejoin="round" />
        <path d="M62,65 L120,34 L252,34 Q300,25 348,34 L480,34 L538,65 L480,96 L348,96 Q300,105 252,96 L120,96 Z" fill="none" stroke="url(#csG)" strokeWidth="2" strokeLinejoin="round" opacity="0.9" />
        <path d="M300,6 L312,20 L300,34 L288,20 Z" fill="#c4a6ff" stroke="#5a3a08" strokeWidth="1.2" strokeLinejoin="round" />
        <circle cx="66" cy="65" r="4" fill="url(#csG)" stroke="#5a3a08" strokeWidth="1" />
        <circle cx="534" cy="65" r="4" fill="url(#csG)" stroke="#5a3a08" strokeWidth="1" />
      </svg>
      <span className="relative bg-gradient-to-b from-[#fff3c0] via-[#ffd24d] to-[#a9640f] bg-clip-text font-black text-transparent"
        style={{ fontSize: "3.6cqw", letterSpacing: "0.08em", WebkitTextStroke: "0.12cqw rgba(45,22,0,0.75)", filter: "drop-shadow(0 0 0.9cqw rgba(190,120,255,0.55)) drop-shadow(0 0.2cqw 0.4cqw rgba(0,0,0,0.9))" }}>
        캐릭터 선택
      </span>
    </div>
  );
}
