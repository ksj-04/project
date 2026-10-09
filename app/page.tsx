"use client";

import { useEffect, useState } from "react";
import Game3D from "./_components/Game3D";
import MenuBackground from "./_components/MenuBackground";
import { CHARACTERS, META_UPGRADES, STAGES, getCharacter, metaCost, buildEngineOptions, type Grade, type StageData } from "@/lib/game/content3d";
import { loadSave, unlockCharacter, selectCharacter, buyMeta, resetMeta, setSensitivity, clearStage, type SaveData } from "@/lib/game/save3d";

type Screen = "menu" | "select" | "stages" | "shop" | "game";

const GRADE: Record<Grade, { label: string; ring: string; text: string; plate: string }> = {
  common: { label: "일반", ring: "ring-slate-500", text: "text-slate-300", plate: "linear-gradient(160deg,#8794a6,#2b3444)" },
  rare: { label: "희귀", ring: "ring-sky-400", text: "text-sky-300", plate: "linear-gradient(160deg,#56c7f8,#0b4f86)" },
  legendary: { label: "전설", ring: "ring-amber-400", text: "text-amber-300", plate: "linear-gradient(160deg,#ffd964,#a65a0b)" },
};
const EMBOSS = "inset 0 3px 5px rgba(255,255,255,0.5), inset 0 -7px 12px rgba(0,0,0,0.5), 0 8px 14px rgba(0,0,0,0.55)";

export default function Home() {
  const [save, setSave] = useState<SaveData>({ silver: 0, unlocked: [CHARACTERS[0].id], selected: CHARACTERS[0].id, meta: {}, sensitivity: 1, clearedStages: [] });
  const [screen, setScreen] = useState<Screen>("menu");
  const [runKey, setRunKey] = useState(0);
  const [stage, setStage] = useState<StageData>(STAGES[0]);
  const [preview, setPreview] = useState<string>(CHARACTERS[0].id);

  useEffect(() => { setSave(loadSave()); }, []);
  useEffect(() => { if (screen === "select") setPreview(save.selected); }, [screen, save.selected]);

  if (screen === "game") {
    const char = getCharacter(save.selected);
    const opts = { ...buildEngineOptions(char, save.meta), sensitivity: save.sensitivity, startTheme: stage.theme, startChapter: stage.startChapter };
    return (
      <Game3D
        key={runKey}
        opts={opts}
        sensitivity={save.sensitivity}
        onSensitivity={(v) => setSave(setSensitivity(v))}
        onStageClear={() => setSave(clearStage(stage.id))}
        onExit={() => { setSave(loadSave()); setScreen("menu"); }}
      />
    );
  }

  return (
    <main className="relative flex min-h-[100dvh] w-full flex-col items-center overflow-y-auto bg-gradient-to-b from-[#0b1020] to-[#05070f] px-4 py-8 text-white">
      {screen === "menu" && (
        <>
          <MenuBackground />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/35 via-black/55 to-black/85" />
        </>
      )}
      <div className="pointer-events-none absolute inset-0 opacity-40 [background:radial-gradient(circle_at_50%_25%,rgba(56,189,248,0.22),transparent_60%)]" />

      {/* 상단 바 */}
      <div className="relative z-10 flex w-full max-w-5xl items-center justify-between">
        <h1 className={`text-2xl font-black sm:text-3xl ${screen === "menu" ? "invisible" : ""}`}><span className="text-sky-400">서바이벌</span> 게임</h1>
        <span className="rounded-full border-2 border-black/50 bg-amber-500/20 px-4 py-2 text-lg font-black text-amber-300 ring-1 ring-amber-500/40">💠 실버 {save.silver}</span>
      </div>

      {/* 메인 메뉴 */}
      {screen === "menu" && (
        <div className="relative z-10 mt-6 flex w-full max-w-md flex-col items-center">
          {/* 타이틀 */}
          <div className="mb-6 mt-4 select-none text-center">
            <h1
              className="text-6xl font-black leading-none tracking-tight sm:text-7xl"
              style={{ backgroundImage: "linear-gradient(180deg,#ffe25a 0%,#ff8c1a 45%,#ff3b1a 78%,#c81414 100%)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", WebkitTextStroke: "3px #2a0a00", filter: "drop-shadow(0 3px 0 rgba(0,0,0,0.6)) drop-shadow(0 0 18px rgba(255,120,20,0.55))" }}
            >
              서바이벌 게임
            </h1>
            <div className="mt-2 text-sm font-black tracking-[0.35em] text-amber-200/90 [text-shadow:_0_2px_4px_rgba(0,0,0,0.8)]">ROGUELIKE SURVIVAL</div>
          </div>

          {/* 선택된 캐릭터 / 스테이지 */}
          <div className="mb-5 flex items-center gap-3 rounded-2xl border-2 border-black/60 bg-slate-900/70 px-4 py-2 shadow-[0_3px_0_rgba(0,0,0,0.5)]">
            <span className="text-3xl" style={{ fontFamily: "'Segoe UI Emoji','Noto Color Emoji','Apple Color Emoji',sans-serif" }}>{getCharacter(save.selected).icon}</span>
            <div className="text-left">
              <div className="text-sm font-black text-white">{getCharacter(save.selected).name}</div>
              <div className="text-xs font-bold text-emerald-300">{stage.icon} {stage.name}</div>
            </div>
          </div>

          <div className="flex w-full flex-col gap-2.5">
            <MenuRow onClick={() => { setRunKey((n) => n + 1); setScreen("game"); }} tone="from-amber-400 to-amber-600" text="text-black" label="GAME START" sub="게임 시작" />
            <MenuRow onClick={() => setScreen("select")} tone="from-emerald-500 to-emerald-700" label="SELECT HERO" sub="캐릭터 선택" />
            <MenuRow onClick={() => setScreen("stages")} tone="from-sky-500 to-sky-700" label="STAGES" sub="스테이지 선택" />
            <MenuRow onClick={() => setScreen("shop")} tone="from-violet-500 to-violet-700" label="UPGRADES" sub="메타 성장 상점" />
            <MenuRow onClick={() => { try { window.close(); } catch { /* ignore */ } }} tone="from-rose-600 to-rose-800" label="EXIT" sub="게임 종료" />
          </div>
          <p className="mt-5 text-center text-[11px] font-bold text-slate-500">v1.0 · WASD 이동 · Space 점프 · 마우스 시점 · ESC 메뉴</p>
        </div>
      )}

      {/* 캐릭터 선택 */}
      {screen === "select" && (() => {
        const pc = getCharacter(preview);
        const owned = save.unlocked.includes(pc.id);
        const isSel = save.selected === pc.id;
        const g = GRADE[pc.grade];
        return (
          <div className="relative z-10 mt-6 w-full max-w-5xl">
            <h2 className="mb-4 text-center text-3xl font-black tracking-wide">캐릭터 선택</h2>
            <div className="grid gap-4 lg:grid-cols-[1fr_330px]">
              {/* 그리드 */}
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                {CHARACTERS.map((c, i) => {
                  const u = save.unlocked.includes(c.id);
                  const sel = preview === c.id;
                  const cg = GRADE[c.grade];
                  return (
                    <button key={c.id} onClick={() => setPreview(c.id)}
                      className={`relative flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-2 bg-slate-900/80 p-1 ring-2 transition-all hover:-translate-y-0.5 ${sel ? "border-emerald-300 ring-emerald-400" : `border-black/50 ${cg.ring}`}`}>
                      <span className="absolute left-1 top-1 z-10 rounded bg-black/70 px-1 text-[9px] font-black text-white">{i + 1}</span>
                      {save.selected === c.id && <span className="absolute right-1 top-1 z-10 text-[10px]">✅</span>}
                      <span className={`flex h-11 w-11 items-center justify-center rounded-xl text-2xl sm:h-12 sm:w-12 sm:text-3xl ${!u ? "opacity-60 grayscale" : ""}`}
                        style={{ backgroundImage: `radial-gradient(circle at 34% 26%, rgba(255,255,255,0.5), rgba(255,255,255,0) 55%), ${cg.plate}`, boxShadow: "inset 0 2px 3px rgba(255,255,255,0.4), inset 0 -4px 7px rgba(0,0,0,0.45), 0 4px 7px rgba(0,0,0,0.5)" }}>
                        <span className="drop-shadow-[0_2px_2px_rgba(0,0,0,0.5)]" style={{ fontFamily: "'Segoe UI Emoji','Noto Color Emoji','Apple Color Emoji',sans-serif" }}>{c.icon}</span>
                      </span>
                      <span className="text-center text-[10px] font-black leading-tight text-white">{c.name}</span>
                      {!u && <span className="absolute bottom-1 right-1 text-xs">🔒</span>}
                    </button>
                  );
                })}
              </div>
              {/* 상세 패널 */}
              <div className="rounded-2xl border-2 border-black/60 bg-slate-900/85 p-4 shadow-[0_4px_0_rgba(0,0,0,0.5)]">
                <div className="flex items-center justify-between">
                  <span className={`rounded-md px-2 py-0.5 text-[10px] font-black ${g.text} ring-1 ${g.ring}`}>{g.label}</span>
                  {isSel && <span className="text-xs font-black text-emerald-300">사용 중</span>}
                </div>
                <div className="mt-2 flex flex-col items-center">
                  <div className="flex h-28 w-28 items-center justify-center rounded-3xl ring-2 ring-white/15"
                    style={{ backgroundImage: `radial-gradient(circle at 34% 26%, rgba(255,255,255,0.55), rgba(255,255,255,0) 55%), ${g.plate}`, boxShadow: EMBOSS }}>
                    <span className="text-7xl drop-shadow-[0_4px_4px_rgba(0,0,0,0.55)]" style={{ fontFamily: "'Segoe UI Emoji','Noto Color Emoji','Apple Color Emoji',sans-serif" }}>{pc.icon}</span>
                  </div>
                  <div className="mt-3 text-xl font-black text-white">{pc.name}</div>
                  <div className="text-center text-[11px] text-slate-400">{pc.desc}</div>
                </div>
                <div className="mt-3 flex flex-col gap-1.5">
                  <StatBar icon="❤️" label="체력" value={pc.stats.maxHp} pct={pc.stats.maxHp / 180} color="bg-rose-500" />
                  <StatBar icon="👟" label="이동" value={pc.stats.moveSpeed} pct={pc.stats.moveSpeed / 12} color="bg-emerald-500" />
                  <StatBar icon="⚔️" label="공격" value={`x${pc.stats.damageMult}`} pct={pc.stats.damageMult / 1.5} color="bg-amber-500" />
                  <StatBar icon="⚡" label="연사" value={`x${pc.stats.fireRateMult}`} pct={pc.stats.fireRateMult / 1.5} color="bg-sky-500" />
                </div>
                <div className="mt-3 rounded-xl bg-black/40 p-3 ring-1 ring-white/10">
                  <div className="text-[10px] font-black uppercase tracking-widest text-fuchsia-300">고유 능력</div>
                  <div className="text-sm font-black text-white">{pc.abilityName}</div>
                  <div className="mt-1 text-[11px] leading-4 text-slate-300">{pc.ability}</div>
                </div>
                {owned ? (
                  <button onClick={() => setSave(selectCharacter(pc.id))} disabled={isSel}
                    className={`mt-3 w-full rounded-xl border-2 border-black/50 py-3 text-base font-black ${isSel ? "bg-emerald-700 text-white" : "bg-emerald-500 text-black hover:bg-emerald-400"}`}>
                    {isSel ? "선택됨 ✓" : "이 영웅 선택"}
                  </button>
                ) : (
                  <button onClick={() => setSave(unlockCharacter(pc.id))} disabled={save.silver < pc.unlockCost}
                    className={`mt-3 w-full rounded-xl border-2 border-black/50 py-3 text-base font-black ${save.silver >= pc.unlockCost ? "bg-amber-500 text-black hover:bg-amber-400" : "bg-slate-700 text-slate-400"}`}>
                    🔒 해금 (실버 {pc.unlockCost})
                  </button>
                )}
              </div>
            </div>
            <div className="mt-6 flex justify-center"><BigBtn onClick={() => setScreen("menu")} className="from-slate-600 to-slate-500">← 뒤로</BigBtn></div>
          </div>
        );
      })()}

      {/* 스테이지 선택 */}
      {screen === "stages" && (
        <div className="relative z-10 mt-8 w-full max-w-4xl">
          <h2 className="mb-1 text-center text-2xl font-black">스테이지 선택</h2>
          <p className="mb-4 text-center text-xs text-slate-400">맵마다 지형·난이도가 다릅니다. 뒤쪽 스테이지일수록 몹·보스가 강해집니다.</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {STAGES.map((s, i) => {
              const selected = stage.id === s.id;
              const unlocked = i === 0 || save.clearedStages.includes(STAGES[i - 1].id);
              const cleared = save.clearedStages.includes(s.id);
              return (
                <button key={s.id} disabled={!unlocked} onClick={() => { if (unlocked) setStage(s); }}
                  className={`relative flex flex-col items-center gap-2 rounded-2xl bg-slate-900/80 p-4 text-center ring-2 transition-all ${!unlocked ? "cursor-not-allowed opacity-60 ring-white/5" : selected ? "ring-emerald-400 hover:-translate-y-0.5" : "ring-white/10 hover:-translate-y-0.5"}`}>
                  <span className={`text-5xl ${!unlocked ? "grayscale" : ""}`}>{s.icon}</span>
                  <span className="text-sm font-black text-white">{s.name}</span>
                  <span className="text-[11px] leading-4 text-slate-400">{s.desc}</span>
                  <span className="mt-1 flex gap-0.5 text-xs">{"🔥".repeat(s.difficulty)}<span className="text-slate-600">{"·".repeat(4 - s.difficulty)}</span></span>
                  {cleared && <span className="absolute left-2 top-2 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-black text-black">클리어 ★</span>}
                  {selected && unlocked && <span className="absolute right-2 top-2 rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-black text-white">선택됨 ✓</span>}
                  {!unlocked && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-2xl bg-black/60">
                      <span className="text-3xl">🔒</span>
                      <span className="px-2 text-[10px] font-bold text-slate-300">이전 스테이지를<br />클리어하세요</span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
          <div className="mt-6 flex justify-center gap-3">
            <BigBtn onClick={() => { setRunKey((n) => n + 1); setScreen("game"); }} className="from-fuchsia-500 to-sky-500">이 스테이지로 시작 ▶</BigBtn>
            <BigBtn onClick={() => setScreen("menu")} className="from-slate-600 to-slate-500">← 뒤로</BigBtn>
          </div>
        </div>
      )}

      {/* 메타 성장 상점 */}
      {screen === "shop" && (
        <div className="relative z-10 mt-8 w-full max-w-2xl">
          <h2 className="mb-1 text-center text-2xl font-black">메타 성장 상점</h2>
          <p className="mb-4 text-center text-xs text-slate-400">실버로 영구 강화. 초기화 시 사용한 실버 100% 환불.</p>
          <div className="flex flex-col gap-2">
            {META_UPGRADES.map((u) => {
              const level = save.meta[u.id] ?? 0;
              const maxed = level >= u.max;
              const cost = metaCost(u, level);
              const afford = save.silver >= cost;
              return (
                <div key={u.id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-900/80 p-3 ring-1 ring-white/10">
                  <div className="flex items-center gap-3">
                    <span className="text-2xl">{u.icon}</span>
                    <div>
                      <div className="text-sm font-black text-white">{u.name} <span className="text-slate-400">Lv.{level}/{u.max}</span></div>
                      <div className="text-xs text-slate-400">{u.desc}</div>
                    </div>
                  </div>
                  <button onClick={() => setSave(buyMeta(u.id))} disabled={maxed || !afford}
                    className={`shrink-0 rounded-lg px-3 py-2 text-xs font-black ${maxed ? "bg-slate-700 text-slate-400" : afford ? "bg-amber-500 text-black hover:bg-amber-400" : "bg-slate-700 text-slate-400"}`}>
                    {maxed ? "MAX" : `🪙 ${cost}`}
                  </button>
                </div>
              );
            })}
          </div>
          <div className="mt-6 flex justify-center gap-3">
            <BigBtn onClick={() => { if (confirm("메타 강화를 전부 초기화하고 실버를 환불할까요?")) setSave(resetMeta()); }} className="from-rose-600 to-rose-500">초기화 ↺</BigBtn>
            <BigBtn onClick={() => setScreen("menu")} className="from-slate-600 to-slate-500">← 뒤로</BigBtn>
          </div>
        </div>
      )}
    </main>
  );
}

function BigBtn({ children, onClick, className = "" }: { children: React.ReactNode; onClick: () => void; className?: string }) {
  return <button onClick={onClick} className={`w-64 rounded-full bg-gradient-to-r px-8 py-3.5 text-lg font-black text-white shadow-lg transition-all hover:brightness-110 active:scale-95 ${className}`}>{children}</button>;
}
function MenuRow({ label, sub, onClick, tone, text = "text-white" }: { label: string; sub?: string; onClick: () => void; tone: string; text?: string }) {
  return (
    <button onClick={onClick}
      className={`flex w-full items-baseline justify-center gap-2 rounded-xl border-2 border-black/60 bg-gradient-to-b ${tone} px-6 py-3 ${text} shadow-[0_4px_0_rgba(0,0,0,0.5)] transition-all hover:brightness-110 active:translate-y-0.5 active:shadow-[0_2px_0_rgba(0,0,0,0.5)] [text-shadow:_0_1px_1px_rgba(0,0,0,0.5)]`}>
      <span className="text-xl font-black tracking-wide">{label}</span>
      {sub && <span className="text-xs font-bold opacity-80">{sub}</span>}
    </button>
  );
}
function StatBar({ icon, label, value, pct, color }: { icon: string; label: string; value: number | string; pct: number; color: string }) {
  const w = Math.max(6, Math.min(100, pct * 100));
  return (
    <div className="flex items-center gap-2">
      <span className="w-12 shrink-0 text-[11px] font-bold text-slate-300">{icon}{label}</span>
      <div className="h-3 flex-1 overflow-hidden rounded-full border border-black/50 bg-black/50">
        <div className={`h-full ${color}`} style={{ width: `${w}%` }} />
      </div>
      <span className="w-10 shrink-0 text-right text-[11px] font-black text-white">{value}</span>
    </div>
  );
}
