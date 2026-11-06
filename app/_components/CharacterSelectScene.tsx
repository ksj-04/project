"use client";

import CharacterPreview from "./CharacterPreview";
import { FrameStat, FramePlate, FrameButton, FrameBadge } from "./hudFrames";
import {
  CHARACTERS, getCharacter, charEmblem, GRADE_META, CHAR_MAX_LEVEL, upgradeCopyCost, upgradeGoldCost,
} from "@/lib/game/content3d";
import type { SaveData } from "@/lib/game/save3d";

// 캐릭터 선택 풀스크린 씬(70.png) — 던전 배경 + "캐릭터 선택" 타이틀 + 장식 엠블럼 그리드 +
// 우측 상세 패널(실시간 3D 프리뷰 `key={preview}`로 선택 시 즉시 교체).
type GradeUI = { label: string; ring: string; text: string; plate: string; glow: string };

// 등급별 배지 이미지(유저 제공 에셋)
const CP_GRADE: Record<string, string> = {
  common: "/ui/cp-grade-common.png",
  epic: "/ui/cp-grade-epic.png",
  legendary: "/ui/cp-grade-legend.png",
  mythic: "/ui/cp-grade-mythic.png",
};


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
          <div className="pointer-events-auto absolute z-20 flex flex-wrap items-center justify-end" style={{ right: "calc((100cqw - 100vw) / 2 + 1.2cqw)", top: "calc((56.25cqw - 100dvh) / 2 + 1cqw)", gap: "0.8cqw", maxWidth: "46cqw" }}>
            <FrameStat src="/ui/chip-gold.webp" value={save.gold} size="3.6cqw" panel={{ left: 43, right: 4, top: 24, bottom: 24 }} fontSize="1.25cqw" color="#ffe8ad" maxChars={6} glow="rgba(255,196,80,0.55)" />
            <FrameStat src="/ui/chip-ticket.webp" value={save.tickets} size="3.6cqw" panel={{ left: 46, right: 6, top: 26, bottom: 26 }} fontSize="1.25cqw" color="#d6efff" maxChars={4} glow="rgba(90,190,255,0.55)" />
            {save.selectorTickets > 0 && <FrameStat src="/ui/chip-star.webp" value={save.selectorTickets} size="3.6cqw" panel={{ left: 46, right: 6, top: 26, bottom: 26 }} fontSize="1.25cqw" color="#f1d4ff" maxChars={4} glow="rgba(200,110,255,0.55)" />}
            {user?.isAdmin
              ? <FrameBadge src="/ui/badge-admin.webp" size="3.6cqw" alt="관리자" glow="rgba(255,80,66,0.6)" />
              : user && <FramePlate src="/ui/plate-user.webp" text={user.displayName} size="3.6cqw" panel={{ left: 14, right: 12, top: 28, bottom: 28 }} fontSize="1.12cqw" color="#ece6d4" glow="rgba(210,180,120,0.4)" />}
            <FrameButton src="/ui/btn-logout.webp" size="3.6cqw" onClick={onLogout} title="로그아웃" glow="rgba(255,120,40,0.6)" />
          </div>

          {/* 타이틀(이미지) */}
          <img src="/ui/title-charselect.webp" alt="캐릭터 선택" draggable={false} className="absolute left-1/2 top-[2.5%] -translate-x-1/2 select-none" style={{ width: "34cqw", height: "auto", filter: "drop-shadow(0 0.3cqw 0.6cqw rgba(0,0,0,0.7))" }} />

          {/* 캐릭터 그리드 */}
          <div className="pointer-events-auto absolute left-[9%] top-[21%]" style={{ width: "50cqw" }}>
            <div className="grid grid-cols-5" style={{ gap: "1.4cqw 1.8cqw" }}>
              {CHARACTERS.map((c) => {
                const u = save.owned.includes(c.id);
                const sel = preview === c.id;
                return (
                  <button key={c.id} onClick={() => onPreview(c.id)} className={`group relative block outline-none ${sel ? "z-10" : "z-0"}`}>
                    {/* 엠블럼 카드+명판(이미지, 224x290) + 선택 시 불 프레임(돌 프레임에 정렬) */}
                    <span className="relative block w-full transition-transform duration-150 group-hover:-translate-y-[0.3cqw]">
                      <img src={charEmblem(c.id)} alt={c.name} draggable={false}
                        className={`relative block h-auto w-full select-none ${!u ? "opacity-55 grayscale" : ""}`}
                        style={{ filter: sel ? "brightness(1.08)" : "drop-shadow(0 0.3cqw 0.5cqw rgba(0,0,0,0.6))" }} />
                      {sel && <img key={c.id} src="/ui/emblem-fx.webp" alt="" aria-hidden draggable={false} className="emblemFx pointer-events-none absolute max-w-none select-none" style={{ left: "0%", top: "2%", width: "100%", height: "88%" }} />}
                      {!u && <span className="pointer-events-none absolute drop-shadow" style={{ right: "10%", top: "56%", fontSize: "1.7cqw" }}>🔒</span>}
                      {save.selected === c.id && <span className="pointer-events-none absolute rounded-full bg-emerald-500 font-black text-black" style={{ left: "8%", top: "11%", fontSize: "0.9cqw", padding: "0 0.4cqw" }}>✓</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 뒤로 */}
          <div className="pointer-events-auto absolute bottom-[4%] left-[34%] -translate-x-1/2">
            <FrameButton src="/ui/btn-back.webp" size="4.2cqw" onClick={onBack} title="뒤로" glow="rgba(255,120,40,0.6)" />
          </div>

          {/* ══ 우측 상세 패널 (아이스 프레임, 세로형) — 이미지 68 ══ */}
          <div className="pointer-events-auto absolute top-[6.5%]" style={{ right: "calc((100cqw - 100vw) / 2 + 0.3cqw)", width: "39cqw", aspectRatio: "521 / 669" }}>
            {/* 안쪽 배경 — 프레임 홀로우(L12.7 R86.8 T15.5 B87.1)에 맞춰 채움 */}
            <div className="absolute rounded-[1.6cqw]" style={{ left: "11.5%", right: "11.5%", top: "13.5%", bottom: "11%", background: "linear-gradient(180deg,#0e2250,#081632 55%,#040c1e)" }} />

            {/* 콘텐츠 — 홀로우 안쪽 */}
            <div className="absolute flex flex-col" style={{ left: "15.5%", right: "15.5%", top: "17.5%", bottom: "15%", gap: "0.25cqw" }}>
              {/* 헤더: 등급 배지 + Lv/사용중 */}
              <div className="flex items-center justify-between" style={{ height: "2.7cqw" }}>
                <img src={CP_GRADE[pc.grade]} alt={g.label} draggable={false} className="h-full w-auto select-none" style={{ filter: "drop-shadow(0 0.15cqw 0.3cqw rgba(0,0,0,0.6))" }} />
                <span className="font-black" style={{ fontSize: "1cqw", color: owned ? "#bfe0ff" : "#8aa0bd", textShadow: "0 0.1cqw 0.25cqw rgba(0,0,0,0.9)" }}>
                  {owned ? <>Lv.{lv}/{CHAR_MAX_LEVEL}<span className="text-sky-300/70"> · </span>{isSel ? <span className="text-emerald-300">사용 중</span> : "보유"}</> : "미보유"}
                </span>
              </div>
              {/* 프리뷰 (캐릭터 크게) */}
              <div className="relative overflow-hidden rounded-[1cqw] ring-1 ring-sky-300/25" style={{ height: "13cqw", background: "radial-gradient(circle at 50% 42%, rgba(40,90,170,0.55), rgba(6,16,40,0.95))" }}>
                <CharacterPreview key={pc.id} ability={pc.ability} color={pc.color} className="absolute inset-0 h-full w-full" />
                <div className="pointer-events-none absolute bottom-[5%] left-1/2 h-[12%] w-[66%] -translate-x-1/2 rounded-[50%]" style={{ background: "radial-gradient(ellipse,rgba(120,180,255,0.55),transparent 65%)", filter: "blur(0.4cqw)" }} />
              </div>
              {/* 이름 */}
              <div className="text-center">
                <div className="font-black text-white" style={{ fontSize: "1.6cqw", lineHeight: 1.1, textShadow: "0 0.1cqw 0.3cqw rgba(0,0,0,0.9)" }}>{pc.name}</div>
                <div className="text-sky-200/80" style={{ fontSize: "0.88cqw" }}>{pc.desc}</div>
              </div>
              {/* 스탯 */}
              <div className="flex flex-col" style={{ gap: "0.3cqw" }}>
                <Stat icon="❤️" label="체력" value={pc.stats.maxHp} pct={pc.stats.maxHp / 180} color="#f43f5e" />
                <Stat icon="👟" label="이동" value={pc.stats.moveSpeed} pct={pc.stats.moveSpeed / 12} color="#10b981" />
                <Stat icon="⚔️" label="공격" value={`x${pc.stats.damageMult}`} pct={pc.stats.damageMult / 1.5} color="#f59e0b" />
                <Stat icon="⚡" label="연사" value={`x${pc.stats.fireRateMult}`} pct={pc.stats.fireRateMult / 1.5} color="#38bdf8" />
              </div>
              {/* 고유 능력 */}
              <div className="rounded-[0.6cqw] ring-1 ring-sky-300/15" style={{ background: "rgba(4,12,30,0.6)", padding: "0.4cqw 0.7cqw" }}>
                <div className="font-black tracking-widest text-sky-300" style={{ fontSize: "0.72cqw" }}>고유 능력</div>
                <div className="font-black text-white" style={{ fontSize: "1cqw" }}>{pc.abilityName}</div>
                <div className="leading-tight text-slate-300" style={{ fontSize: "0.8cqw" }}>{pc.desc}</div>
              </div>
              {/* 자본(골드) */}
              <div>
                <div className="mb-[0.2cqw] flex justify-between font-bold" style={{ fontSize: "0.85cqw" }}><span className="text-amber-200">💰 자본</span><span className="text-amber-100">{save.gold.toLocaleString()}</span></div>
                <div className="overflow-hidden rounded-full border border-black/50 bg-black/55" style={{ height: "0.7cqw" }}>
                  <div className="h-full bg-gradient-to-r from-amber-300 to-amber-600" style={{ width: `${Math.min(100, Math.max(8, (save.gold / 50000) * 100))}%`, boxShadow: "0 0 0.6cqw rgba(255,190,80,0.7)" }} />
                </div>
              </div>
              {/* 액션 — 아이스 버튼 2개 */}
              <div className="mt-auto flex w-[72%] flex-col items-center self-center" style={{ gap: "0.3cqw" }}>
                {owned ? (
                  <>
                    <CpBtn src="/ui/cp-select.png" disabled={isSel} onClick={() => onSelect(pc.id)} overlay={isSel ? <>선택됨 <span className="text-sky-200">✓</span></> : "이 영웅 선택"} />
                    <CpBtn src="/ui/cp-upgrade.png" disabled={maxed || !canUpgrade} onClick={() => onUpgrade(pc.id)} overlay={maxed ? <>최대 강화 <span className="text-amber-200">★</span></> : `강화 (🧩${upCopies} · 🪙${upGold.toLocaleString()})`} small />
                  </>
                ) : save.selectorTickets > 0 ? (
                  <CpBtn src="/ui/cp-select.png" onClick={() => onClaim(pc.id)} overlay="⭐ 지정 선택권 해금" />
                ) : (
                  <div className="w-full rounded-[0.9cqw] border border-sky-300/20 bg-slate-900/70 text-center font-black text-slate-300" style={{ fontSize: "0.9cqw", padding: "0.6cqw" }}>🔒 뽑기로 사본 {need}개 모으면 해금</div>
                )}
              </div>
            </div>

            {/* 프레임 오버레이 */}
            <img src="/ui/cp-frame.png" alt="" aria-hidden draggable={false} className="pointer-events-none absolute inset-0 h-full w-full select-none" />
          </div>
        </div>
      </div>

      <style>{`
        @keyframes csBreath { 0%,100% { transform: scale(1.02);} 50% { transform: scale(1.05);} }
        .csArt { animation: csBreath 28s ease-in-out infinite; transform-origin: 50% 46%; }
        @keyframes csFlk { 0%,100% { opacity:.5; } 45% { opacity:.8; } 65% { opacity:.4; } }
        .csFlick  { animation: csFlk 3.1s ease-in-out infinite; }
        .csFlick2 { animation: csFlk 2.5s ease-in-out infinite .5s; }
        @keyframes emFxIn { 0% { opacity:0; transform: scale(.88); filter: brightness(2.2) drop-shadow(0 0 2cqw rgba(255,190,80,1)); } 60% { opacity:1; transform: scale(1.04); } 100% { opacity:1; transform: scale(1); } }
        @keyframes emFx { 0%,100% { opacity:.86; transform: scale(1);} 30% { opacity:1; transform: scale(1.012);} 55% { opacity:.92; transform: scale(.998);} 80% { opacity:1; transform: scale(1.018);} }
        .emblemFx { transform-origin: 50% 46%; animation: emFxIn .35s ease-out both, emFx 1.1s ease-in-out .35s infinite; filter: drop-shadow(0 0 0.8cqw rgba(255,140,40,0.7)); }
        @media (prefers-reduced-motion: reduce) { .csArt,.csFlick,.csFlick2,.emblemFx { animation: none; } }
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

// 선택/강화 버튼 — 아이스 배너(cp-select/cp-upgrade) + 동적 텍스트 오버레이
function CpBtn({ src, overlay, disabled, onClick, small }: { src: string; overlay: React.ReactNode; disabled?: boolean; onClick: () => void; small?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className="relative block w-full transition-all hover:brightness-110 active:translate-y-[0.1cqw] disabled:cursor-not-allowed disabled:brightness-[0.82] disabled:saturate-[0.9]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" draggable={false} className="block h-auto w-full select-none" />
      <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-center font-black text-white"
        style={{ fontSize: small ? "1.0cqw" : "1.2cqw", textShadow: "0 0.12cqw 0.3cqw rgba(0,0,0,0.95), 0 0 0.6cqw rgba(0,0,0,0.5)" }}>
        {overlay}
      </span>
    </button>
  );
}
