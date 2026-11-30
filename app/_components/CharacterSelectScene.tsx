"use client";

import CharacterPreview from "./CharacterPreview";
import { FrameButton, PlateButton, TopResources } from "./hudFrames";
import { t, getLang } from "@/lib/i18n";
import {
  CHARACTERS, getCharacter, charEmblem, GRADE_META, CHAR_MAX_LEVEL, upgradeCopyCost, upgradeGoldCost,
} from "@/lib/game/content3d";
import type { CharacterData } from "@/lib/game/content3d";
import type { SaveData } from "@/lib/game/save3d";

// 캐릭터 선택 풀스크린 씬(70.png) — 던전 배경 + "캐릭터 선택" 타이틀 + 장식 엠블럼 그리드 +
// 우측 영웅 정보 패널(HeroPanel — CSS/벡터 MMORPG 패널, 실시간 3D 프리뷰 `key`로 선택 시 즉시 교체).
type GradeUI = { label: string; ring: string; text: string; plate: string; glow: string };

export type CharacterSelectSceneProps = {
  save: SaveData;
  user: { displayName: string; isAdmin: boolean } | null;
  shards?: number; // 룬 조각(상단 바 표시용)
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
  const { save, user, shards = 0, preview, grade, onPreview, onSelect, onUpgrade, onClaim, onBack, onLogout } = props;
  // 타이틀·로그아웃·뒤로 그림에 한국어 글자가 그려져 있음 → 다른 언어는 HTML 글자로
  const ko = getLang() === "ko";
  const pc = getCharacter(preview);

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
          <img src="/ui/logo-pandus.webp" alt={t("팬더스")} draggable={false} className="absolute left-[2.5%] top-[2.5%] select-none" style={{ width: "15cqw", height: "auto", filter: "drop-shadow(0 0.3cqw 0.6cqw rgba(0,0,0,0.7))" }} />

          {/* 상단바 */}
          {/* 재화 3 + 이름 + 로그아웃 = 5개가 한 줄에 들어가도록 축소(줄바꿈 금지) */}
          <div className="pointer-events-auto absolute z-20 flex flex-nowrap items-center justify-end" style={{ right: "calc((100cqw - 100vw) / 2 + 1.2cqw)", top: "calc((56.25cqw - 100dvh) / 2 + 1cqw)", gap: "0.5cqw" }}>
            <TopResources gold={save.gold} tickets={save.tickets} shards={shards} name={user ? (user.isAdmin ? t("관리자") : user.displayName) : null} size="3.4cqw" fontSize="0.95cqw" nameFont="0.9cqw" />
            {ko
              ? <FrameButton src="/ui/btn-logout.webp" size="2.7cqw" onClick={onLogout} title={t("로그아웃")} glow="rgba(255,120,40,0.6)" />
              : <PlateButton icon={null} label={t("로그아웃")} size="2.7cqw" onClick={onLogout} />}
          </div>

          {/* 타이틀(이미지) */}
          {ko ? (
            <img src="/ui/title-charselect.webp" alt={t("캐릭터 선택")} draggable={false} className="absolute left-1/2 top-[2.5%] -translate-x-1/2 select-none" style={{ width: "25cqw", height: "auto", filter: "drop-shadow(0 0.3cqw 0.6cqw rgba(0,0,0,0.7))" }} />
          ) : (
            <h1 className="pointer-events-none absolute left-1/2 top-[3.5%] -translate-x-1/2 whitespace-nowrap bg-clip-text font-black text-transparent" style={{ fontSize: "2.6cqw", lineHeight: 1.1, backgroundImage: "linear-gradient(180deg,#fff6d0 10%,#e0b25a 55%,#8a5a14 100%)", filter: "drop-shadow(0 0.3cqw 0.6cqw rgba(0,0,0,0.7))" }}>{t("캐릭터 선택")}</h1>
          )}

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
            {ko
              ? <FrameButton src="/ui/btn-back.webp" size="4.2cqw" onClick={onBack} title={t("뒤로")} glow="rgba(255,120,40,0.6)" />
              : <PlateButton icon={<span aria-hidden>←</span>} label={t("뒤로")} size="4.2cqw" onClick={onBack} />}
          </div>

          {/* ══ 우측 영웅 정보 패널 ══ */}
          <HeroPanel pc={pc} save={save} gradeLabel={grade[pc.grade].label} onSelect={onSelect} onUpgrade={onUpgrade} onClaim={onClaim} />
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
        @keyframes heroAura { 0%,100% { opacity:.7; } 50% { opacity:1; } }
        .heroAura { animation: heroAura 3.6s ease-in-out infinite; }
        @keyframes heroDot { 0%,100% { opacity:1; transform: scale(1);} 50% { opacity:.45; transform: scale(.7);} }
        .heroDot { animation: heroDot 1.4s ease-in-out infinite; }
        @keyframes heroRing { 0%,100% { opacity:.65; transform: scale(.96);} 50% { opacity:1; transform: scale(1.03);} }
        .heroRing { animation: heroRing 2.8s ease-in-out infinite; }
        @keyframes heroFill { from { transform: scaleX(0);} to { transform: scaleX(1);} }
        .heroFill { transform-origin: left; animation: heroFill .5s cubic-bezier(.2,.8,.2,1) both; }
        @keyframes heroSheen { 0% { left:-45%; } 55%,100% { left:130%; } }
        .heroSheen { width: 32%; left:-45%; background: linear-gradient(105deg, transparent, rgba(255,255,255,0.38), transparent); transform: skewX(-20deg); animation: heroSheen 3.2s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .csArt,.csFlick,.csFlick2,.emblemFx,.heroAura,.heroDot,.heroRing,.heroFill,.heroSheen { animation: none; } }
      `}</style>
    </div>
  );
}

// ═════════════════ 우측 영웅 정보 패널 (MMORPG 스타일, 전부 CSS/벡터) ═════════════════
// 모서리를 깎은(chamfer) 다크 글래스 패널 + 등급색 엣지 라이트. 이미지 프레임 에셋을 쓰지 않는다.
const cut = (c: string) => `polygon(${c} 0, calc(100% - ${c}) 0, 100% ${c}, 100% calc(100% - ${c}), calc(100% - ${c}) 100%, ${c} 100%, 0 calc(100% - ${c}), 0 ${c})`;
const rgba = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

type HeroPanelProps = {
  pc: CharacterData; save: SaveData; gradeLabel: string;
  onSelect: (id: string) => void; onUpgrade: (id: string) => void; onClaim: (id: string) => void;
};

function HeroPanel({ pc, save, gradeLabel, onSelect, onUpgrade, onClaim }: HeroPanelProps) {
  const meta = GRADE_META[pc.grade];
  const c = meta.color, r = meta.ring;
  const owned = save.owned.includes(pc.id);
  const isSel = save.selected === pc.id;
  const copies = save.copies[pc.id] ?? 0;
  const need = meta.copiesToUnlock;
  const lv = save.charLevel[pc.id] ?? 1;
  const maxed = lv >= CHAR_MAX_LEVEL;
  const upCopies = upgradeCopyCost(pc.grade, lv);
  const upGold = upgradeGoldCost(pc.grade, lv);
  const canUpgrade = owned && !maxed && copies >= upCopies && save.gold >= upGold;
  // "보유"는 사전에 "You have"(수량 앞)로 있어 상태 표시엔 "보유 중"(Owned)을 쓴다
  const status = !owned ? { t: t("미보유"), col: "#94a3b8" } : isSel ? { t: t("사용 중"), col: "#4ade80" } : { t: t("보유 중"), col: "#7dd3fc" };

  return (
    <div className="pointer-events-auto absolute" style={{ right: "calc((100cqw - 100vw) / 2 + 2.2cqw)", top: "6.4cqw", width: "30.5cqw", height: "47.6cqw" }}>
      {/* 등급색 앰비언트 */}
      <div aria-hidden className="heroAura pointer-events-none absolute" style={{ inset: "-2cqw", background: `radial-gradient(60% 50% at 50% 32%, ${rgba(r, 0.38)}, transparent 72%)`, filter: "blur(1.4cqw)" }} />
      {/* 엣지(등급색 그라데이션) → 다크 림 → 본체 */}
      <div className="absolute inset-0" style={{ clipPath: cut("1.5cqw"), padding: "0.16cqw", background: `linear-gradient(155deg, ${c} 0%, ${r} 18%, #26324a 42%, #131a2a 60%, ${r} 84%, ${c} 100%)`, filter: "drop-shadow(0 1cqw 2cqw rgba(0,0,0,0.7))" }}>
        <div className="h-full w-full" style={{ clipPath: cut("1.42cqw"), padding: "0.22cqw", background: "linear-gradient(180deg,#0a0f1c,#04060c)" }}>
          <div className="relative flex h-full w-full flex-col" style={{ clipPath: cut("1.3cqw"), padding: "1.05cqw 1.25cqw 1.15cqw", gap: "0.62cqw", background: "linear-gradient(180deg,#18223a 0%,#0d1424 46%,#070b15 100%)", boxShadow: `inset 0 0 0 0.07cqw ${rgba(c, 0.22)}` }}>
            {/* 상단 글로스 + 스캔 패턴 */}
            <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0" style={{ height: "9cqw", background: `linear-gradient(180deg, ${rgba(c, 0.14)}, transparent)` }} />
            <span aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.05]" style={{ backgroundImage: "repeating-linear-gradient(0deg,#fff 0,#fff 1px,transparent 1px,transparent 4px)" }} />

            {/* ── 헤더: 등급 리본 / 상태 ── */}
            <div className="relative flex items-center justify-between">
              <div className="flex items-center" style={{ gap: "0.55cqw" }}>
                <span className="font-black" style={{ padding: "0.22cqw 1.1cqw 0.22cqw 0.8cqw", fontSize: "0.95cqw", letterSpacing: "0.12em", color: "#14100a", background: `linear-gradient(180deg, #fff 0%, ${c} 30%, ${r} 100%)`, clipPath: "polygon(0 0, 100% 0, calc(100% - 0.6cqw) 100%, 0 100%)", textShadow: "0 0.06cqw 0 rgba(255,255,255,0.45)" }}>{gradeLabel}</span>
                <span className="font-bold uppercase" style={{ fontSize: "0.62cqw", letterSpacing: "0.32em", color: rgba(c, 0.7) }}>Hero Info</span>
              </div>
              <span className="flex items-center font-black" style={{ gap: "0.35cqw", padding: "0.2cqw 0.7cqw", fontSize: "0.82cqw", color: status.col, background: "rgba(3,6,12,0.7)", border: `0.07cqw solid ${rgba(status.col, 0.5)}`, borderRadius: "99cqw" }}>
                <span className={isSel ? "heroDot" : ""} style={{ width: "0.5cqw", height: "0.5cqw", borderRadius: "50%", background: status.col, boxShadow: `0 0 0.5cqw ${status.col}` }} />{status.t}
              </span>
            </div>

            {/* ── 3D 뷰포트 ── */}
            <div className="relative shrink-0 overflow-hidden" style={{ height: "16cqw", clipPath: cut("0.7cqw"), background: `radial-gradient(70% 62% at 50% 46%, ${rgba(r, 0.5)}, rgba(6,10,22,0.96) 78%)`, boxShadow: `inset 0 0 0 0.07cqw ${rgba(c, 0.3)}` }}>
              {/* 빛기둥 + 바닥 마법진 링 */}
              <span aria-hidden className="pointer-events-none absolute left-1/2 top-0 h-full -translate-x-1/2" style={{ width: "34%", background: `linear-gradient(180deg, ${rgba(c, 0.22)}, transparent 80%)`, filter: "blur(0.9cqw)" }} />
              <span aria-hidden className="heroRing pointer-events-none absolute left-1/2" style={{ bottom: "4%", width: "62%", height: "20%", marginLeft: "-31%", borderRadius: "50%", border: `0.1cqw solid ${rgba(c, 0.75)}`, boxShadow: `0 0 1cqw ${rgba(c, 0.6)}, inset 0 0 1cqw ${rgba(c, 0.45)}` }} />
              <span aria-hidden className="pointer-events-none absolute left-1/2" style={{ bottom: "8%", width: "40%", height: "12%", marginLeft: "-20%", borderRadius: "50%", border: `0.07cqw dashed ${rgba(c, 0.55)}` }} />
              <CharacterPreview key={pc.id} ability={pc.ability} color={pc.color} className={`absolute inset-0 h-full w-full ${owned ? "" : "opacity-60 grayscale"}`} />
              <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[30%]" style={{ background: "linear-gradient(180deg,transparent,rgba(4,7,14,0.85))" }} />
              {/* 모서리 브래킷 */}
              {(["left-0 top-0 border-l border-t", "right-0 top-0 border-r border-t", "left-0 bottom-0 border-l border-b", "right-0 bottom-0 border-r border-b"] as const).map((p) => (
                <span key={p} aria-hidden className={`pointer-events-none absolute ${p}`} style={{ width: "1.1cqw", height: "1.1cqw", margin: "0.45cqw", borderColor: rgba(c, 0.85) }} />
              ))}
              {/* 레벨 배지 */}
              <div className="absolute flex items-baseline font-black" style={{ left: "0.8cqw", top: "0.7cqw", gap: "0.2cqw", color: "#fff", textShadow: "0 0.1cqw 0.3cqw #000" }}>
                <span style={{ fontSize: "0.72cqw", letterSpacing: "0.1em", color: c }}>LV</span>
                <span style={{ fontSize: "1.7cqw", lineHeight: 1 }}>{owned ? lv : "–"}</span>
                <span style={{ fontSize: "0.72cqw", color: "rgba(255,255,255,0.5)" }}>/ {CHAR_MAX_LEVEL}</span>
              </div>
              {/* 레벨 핍 */}
              <div className="absolute inset-x-0 flex justify-center" style={{ bottom: "0.6cqw", gap: "0.24cqw" }}>
                {Array.from({ length: CHAR_MAX_LEVEL }, (_, i) => {
                  const on = owned && i < lv;
                  return <span key={i} style={{ width: "1.25cqw", height: "0.3cqw", transform: "skewX(-24deg)", background: on ? `linear-gradient(180deg,#fff,${c})` : "rgba(255,255,255,0.12)", boxShadow: on ? `0 0 0.45cqw ${rgba(c, 0.9)}` : "none" }} />;
                })}
              </div>
              {!owned && <div className="absolute inset-0 flex items-center justify-center font-black" style={{ fontSize: "1.1cqw", letterSpacing: "0.3em", color: "rgba(226,232,240,0.9)", textShadow: "0 0.1cqw 0.4cqw #000" }}><LockIcon size="1.3cqw" />&nbsp;LOCKED</div>}
            </div>

            {/* ── 이름 ── */}
            <div className="relative text-center">
              <div className="bg-clip-text font-black text-transparent" style={{ fontSize: "1.85cqw", lineHeight: 1.12, letterSpacing: "0.04em", backgroundImage: `linear-gradient(180deg,#ffffff 20%, ${c} 100%)`, filter: `drop-shadow(0 0.12cqw 0.1cqw rgba(0,0,0,0.9)) drop-shadow(0 0 0.7cqw ${rgba(r, 0.6)})` }}>{pc.name}</div>
              <div className="flex items-center justify-center" style={{ gap: "0.6cqw", marginTop: "0.15cqw" }}>
                <span style={{ height: "0.06cqw", width: "4.2cqw", background: `linear-gradient(90deg,transparent,${rgba(c, 0.7)})` }} />
                <span style={{ width: "0.42cqw", height: "0.42cqw", transform: "rotate(45deg)", background: c, boxShadow: `0 0 0.5cqw ${c}` }} />
                <span style={{ height: "0.06cqw", width: "4.2cqw", background: `linear-gradient(90deg,${rgba(c, 0.7)},transparent)` }} />
              </div>
            </div>

            {/* ── 스탯 ── */}
            <div className="relative flex flex-col" style={{ gap: "0.36cqw" }}>
              <HeroStat icon="hp" label={t("체력")} value={pc.stats.maxHp} pct={pc.stats.maxHp / 180} color="#fb4f6e" />
              <HeroStat icon="spd" label={t("이동")} value={pc.stats.moveSpeed} pct={pc.stats.moveSpeed / 12} color="#34d399" />
              <HeroStat icon="atk" label={t("공격")} value={`x${pc.stats.damageMult}`} pct={pc.stats.damageMult / 1.5} color="#fbbf24" />
              <HeroStat icon="rate" label={t("연사")} value={`x${pc.stats.fireRateMult}`} pct={pc.stats.fireRateMult / 1.5} color="#38bdf8" />
            </div>

            {/* ── 고유 능력 ── */}
            <div className="relative flex items-center" style={{ gap: "0.75cqw", padding: "0.5cqw 0.75cqw", background: `linear-gradient(90deg, ${rgba(r, 0.22)}, rgba(4,8,16,0.55) 60%)`, borderLeft: `0.2cqw solid ${c}`, boxShadow: `inset 0 0 0 0.06cqw ${rgba(c, 0.18)}` }}>
              <span className="flex shrink-0 items-center justify-center" style={{ width: "2.3cqw", height: "2.3cqw", transform: "rotate(45deg)", background: `linear-gradient(135deg, ${c}, ${r})`, boxShadow: `0 0 0.8cqw ${rgba(c, 0.6)}, inset 0 0.1cqw 0.15cqw rgba(255,255,255,0.6)` }}>
                <svg viewBox="0 0 24 24" style={{ width: "1.3cqw", height: "1.3cqw", transform: "rotate(-45deg)" }} fill="#1a1206"><path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.600-2.400z" /></svg>
              </span>
              <div className="min-w-0">
                <div className="font-black" style={{ fontSize: "0.62cqw", letterSpacing: "0.28em", color: rgba(c, 0.85) }}>{t("고유 능력")}</div>
                <div className="truncate font-black text-white" style={{ fontSize: "1.02cqw", lineHeight: 1.2 }}>{pc.abilityName}</div>
                <div className="truncate text-slate-300/90" style={{ fontSize: "0.78cqw", lineHeight: 1.25 }}>{pc.desc}</div>
              </div>
            </div>

            {/* ── 성장 재료 / 해금 진행 ── */}
            {!owned ? (
              <HeroReq label={t("해금 진행 — 사본")} have={copies} need={need} color={c} wide />
            ) : maxed ? (
              <div className="relative text-center font-black" style={{ padding: "0.42cqw", fontSize: "0.86cqw", letterSpacing: "0.3em", color: "#ffe9a8", background: "linear-gradient(90deg,transparent,rgba(240,180,60,0.22),transparent)", borderTop: "0.06cqw solid rgba(255,214,130,0.45)", borderBottom: "0.06cqw solid rgba(255,214,130,0.45)", textShadow: "0 0 0.6cqw rgba(255,200,90,0.7)" }}>★ MAX LEVEL ★</div>
            ) : (
              <div className="relative grid grid-cols-2" style={{ gap: "0.6cqw" }}>
                <HeroReq label={t("강화 사본")} have={copies} need={upCopies} color="#a78bfa" />
                <HeroReq label={t("강화 골드")} have={save.gold} need={upGold} color="#fbbf24" />
              </div>
            )}

            {/* ── 액션 ── */}
            <div className="relative mt-auto flex flex-col" style={{ gap: "0.5cqw" }}>
              {owned ? (
                <>
                  <HeroBtn variant={isSel ? "active" : "gold"} disabled={isSel} onClick={() => onSelect(pc.id)}>{isSel ? t("✓ 출전 중인 영웅") : t("이 영웅 선택")}</HeroBtn>
                  <HeroBtn variant="steel" small disabled={maxed || !canUpgrade} onClick={() => onUpgrade(pc.id)}>{maxed ? t("최대 강화 완료") : t("강화  Lv.{lv} → {next}", { lv, next: lv + 1 })}</HeroBtn>
                </>
              ) : save.selectorTickets > 0 ? (
                <HeroBtn variant="gold" onClick={() => onClaim(pc.id)}>{t("지정 선택권으로 해금")}</HeroBtn>
              ) : (
                <HeroBtn variant="steel" disabled onClick={() => {}}>{t("뽑기로 사본 {n}개 모으면 해금", { n: need.toLocaleString() })}</HeroBtn>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const STAT_ICON: Record<string, React.ReactNode> = {
  hp: <path d="M12 20.500s-7.500-4.700-7.500-10.300A4.200 4.200 0 0 1 12 7.600a4.200 4.200 0 0 1 7.500 2.600c0 5.600-7.500 10.300-7.500 10.300z" fill="currentColor" />,
  spd: <path d="M4 6l6 6-6 6M12.500 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />,
  atk: <path d="M20 4L9.500 14.500M20 4v4.200M20 4h-4.200M6.500 11.500l6 6M8.500 15.500L4 20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />,
  rate: <path d="M13.500 2L5 13.500h5.500L9.500 22 19 10h-6z" fill="currentColor" />,
};

// 스탯 행 — 아이콘 젬 + 라벨 + 10칸 세그먼트 게이지 + 수치
function HeroStat({ icon, label, value, pct, color }: { icon: string; label: string; value: number | string; pct: number; color: string }) {
  const w = Math.max(6, Math.min(100, pct * 100));
  return (
    <div className="flex items-center" style={{ gap: "0.6cqw" }}>
      <span className="flex shrink-0 items-center justify-center" style={{ width: "1.5cqw", height: "1.5cqw", color, background: "linear-gradient(180deg,#1b2540,#080c18)", border: `0.07cqw solid ${rgba(color, 0.6)}`, borderRadius: "0.3cqw", boxShadow: `0 0 0.5cqw ${rgba(color, 0.35)}` }}>
        <svg viewBox="0 0 24 24" style={{ width: "1cqw", height: "1cqw" }} aria-hidden>{STAT_ICON[icon]}</svg>
      </span>
      <span className="shrink-0 font-bold text-slate-200" style={{ width: "2.6cqw", fontSize: "0.9cqw" }}>{label}</span>
      <div className="relative flex-1 overflow-hidden" style={{ height: "0.78cqw", background: "#04070e", boxShadow: "inset 0 0.1cqw 0.25cqw rgba(0,0,0,0.9), 0 0 0 0.06cqw rgba(148,163,184,0.25)", transform: "skewX(-18deg)" }}>
        <div className="heroFill h-full" style={{ width: `${w}%`, background: `linear-gradient(180deg, #fff 0%, ${color} 34%, ${rgba(color, 0.7)} 100%)`, boxShadow: `0 0 0.7cqw ${rgba(color, 0.8)}` }} />
        <span aria-hidden className="pointer-events-none absolute inset-0" style={{ backgroundImage: "repeating-linear-gradient(90deg, transparent 0, transparent calc(10% - 0.12cqw), #04070e calc(10% - 0.12cqw), #04070e 10%)" }} />
      </div>
      <span className="shrink-0 text-right font-black tabular-nums text-white" style={{ width: "3cqw", fontSize: "0.98cqw", textShadow: "0 0.08cqw 0.2cqw #000" }}>{value}</span>
    </div>
  );
}

// 재료 요구량 셀 — 보유/필요 + 진행 바(부족하면 수치가 붉게)
function HeroReq({ label, have, need, color, wide }: { label: string; have: number; need: number; color: string; wide?: boolean }) {
  const ok = have >= need;
  const pct = need > 0 ? Math.min(100, (have / need) * 100) : 100;
  // 억·만 단위는 한국어 전용 — 다른 언어는 K/M 축약
  const fmt = (n: number) => getLang() === "ko"
    ? (n >= 1e8 ? `${(Math.floor(n / 1e7) / 10).toFixed(1)}억` : n >= 1e4 ? `${(n / 1e4).toFixed(n >= 1e5 ? 0 : 1)}만` : n.toLocaleString())
    : (n >= 1e6 ? `${(Math.floor(n / 1e5) / 10).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : n.toLocaleString());
  return (
    <div className="relative" style={{ padding: "0.38cqw 0.6cqw 0.45cqw", background: "rgba(3,6,13,0.6)", boxShadow: "inset 0 0 0 0.06cqw rgba(148,163,184,0.2)" }}>
      <div className="flex items-baseline justify-between">
        <span className="font-bold text-slate-400" style={{ fontSize: "0.68cqw", letterSpacing: "0.08em" }}>{label}</span>
        <span className="font-black tabular-nums" style={{ fontSize: wide ? "0.9cqw" : "0.82cqw", color: ok ? "#e2e8f0" : "#fb7185" }}>{fmt(have)}<span className="text-slate-500"> / {fmt(need)}</span></span>
      </div>
      <div className="overflow-hidden" style={{ marginTop: "0.24cqw", height: "0.26cqw", background: "#0b1120" }}>
        <div className="h-full" style={{ width: `${pct}%`, background: ok ? color : "#fb7185", boxShadow: `0 0 0.4cqw ${ok ? color : "#fb7185"}` }} />
      </div>
    </div>
  );
}

const BTN_SKIN = {
  gold: { edge: "linear-gradient(180deg,#fff6cf,#b5781a)", face: "linear-gradient(180deg,#fff0b8 0%,#f7c545 36%,#e09a1c 70%,#a8650c 100%)", color: "#3a2204", shadow: "0 0.06cqw 0 rgba(255,244,200,0.7)", glow: "rgba(247,197,69,0.55)" },
  steel: { edge: "linear-gradient(180deg,#8fa6d6,#27344f)", face: "linear-gradient(180deg,#2e3f63 0%,#1a2540 52%,#0d1424 100%)", color: "#dbe7ff", shadow: "0 0.1cqw 0.2cqw rgba(0,0,0,0.9)", glow: "rgba(120,160,255,0.35)" },
  active: { edge: "linear-gradient(180deg,#6ee7b7,#0f5c46)", face: "linear-gradient(180deg,#145244 0%,#0c342c 55%,#071d19 100%)", color: "#8dffd6", shadow: "0 0 0.5cqw rgba(52,211,153,0.8)", glow: "rgba(52,211,153,0.45)" },
} as const;

// 깎은 모서리 버튼 — 금(주요)/강철(보조)/활성(선택됨). 이미지 배너 대신 CSS 베벨.
function HeroBtn({ variant, children, disabled, onClick, small }: { variant: keyof typeof BTN_SKIN; children: React.ReactNode; disabled?: boolean; onClick: () => void; small?: boolean }) {
  const k = BTN_SKIN[variant];
  const dim = disabled && variant !== "active";
  return (
    <button onClick={onClick} disabled={disabled}
      className={`heroBtn group relative block w-full transition-all duration-150 enabled:hover:-translate-y-[0.08cqw] enabled:hover:brightness-110 enabled:active:translate-y-[0.08cqw] disabled:cursor-not-allowed ${dim ? "opacity-55 saturate-50" : ""}`}
      style={{ filter: `drop-shadow(0 0.3cqw 0.5cqw rgba(0,0,0,0.6)) drop-shadow(0 0 0.6cqw ${dim ? "transparent" : k.glow})` }}>
      <span className="block" style={{ clipPath: cut("0.6cqw"), padding: "0.1cqw", background: k.edge }}>
        <span className="relative flex items-center justify-center overflow-hidden font-black" style={{ clipPath: cut("0.54cqw"), height: small ? "2.5cqw" : "3.1cqw", fontSize: small ? "0.98cqw" : "1.2cqw", letterSpacing: "0.08em", color: k.color, background: k.face, textShadow: k.shadow, boxShadow: "inset 0 0.12cqw 0 rgba(255,255,255,0.4), inset 0 -0.25cqw 0 rgba(0,0,0,0.28)" }}>
          {!disabled && <span aria-hidden className="heroSheen pointer-events-none absolute inset-y-0" />}
          <span className="relative whitespace-pre">{children}</span>
        </span>
      </span>
    </button>
  );
}

function LockIcon({ size }: { size: string }) {
  return (
    <svg viewBox="0 0 24 24" style={{ width: size, height: size }} aria-hidden fill="currentColor">
      <path d="M7 10V8a5 5 0 0 1 10 0v2h1.500A1.500 1.500 0 0 1 20 11.500v8a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 19.500v-8A1.500 1.500 0 0 1 5.500 10zm2.200 0h5.600V8a2.800 2.800 0 0 0-5.600 0z" />
    </svg>
  );
}
