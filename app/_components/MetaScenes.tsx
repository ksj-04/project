"use client";

// 메인 메뉴의 메타 화면(MMORPG 스타일): 룬 각인소 · 명예의 전당(랭킹) · 오래 생존하기(무한 던전)
import { useEffect, useId, useMemo, useState } from "react";
import {
  RUNES, RUNE_MAX, RUNE_BY_ID, BOARDS, HERO_RUNES, HERO_RUNE_MAX, HERO_RUNE_BY_CHAR, HERO_STAT, SURV_TIERS,
  runeCost, heroRuneCost, runeTotal, upgradeRune, upgradeHeroRune, leaderboard, boardValue, loadRanking, fetchRanking, runePower, tierOf, claimTier,
  type Progress, type RuneId, type Board, type RankRecord,
} from "@/lib/game/progress3d";

/** 전체 유저 랭킹(서버) — 캐시로 먼저 그리고, 서버 응답이 오면 갱신 */
function useRanking(): RankRecord[] {
  const [all, setAll] = useState<RankRecord[]>(() => loadRanking());
  useEffect(() => { let alive = true; void fetchRanking().then((r) => { if (alive) setAll([...r]); }); return () => { alive = false; }; }, []);
  return all;
}
import type { SaveData } from "@/lib/game/save3d";
import { CHARACTERS, charEmblem, type Grade } from "@/lib/game/content3d";
import {
  MmoBackdrop, MmoWindow, MmoButton, MmoTabs, MmoStyles, TitleBanner, SectionTitle, Sparks, ResChip, ShardIcon, CoinIcon, PowerIcon,
  EmblemArt, IconLock, IconSkull, IconBolt, IconHourglass, IconGem, IconTicket, IconMedal, IconSwords, IconCrown, IconTrophy, TITLE_FONT,
} from "./mmoUi";

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const fmtDate = (t: number) => { const d = new Date(t); return `${d.getMonth() + 1}.${String(d.getDate()).padStart(2, "0")}`; };
const GRADE_COL: Record<Grade, { c: string; name: string }> = {
  common: { c: "#b8c4d4", name: "일반" }, epic: { c: "#b48cff", name: "에픽" }, legendary: { c: "#ffc24a", name: "레전드" }, mythic: { c: "#ff5a6a", name: "신화" },
};
const charOf = (id: string) => CHARACTERS.find((c) => c.id === id);

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <MmoButton variant="steel" onClick={onBack} className="px-6 py-2.5 text-sm">
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 5l-7 7 7 7" /></svg>
      메인 메뉴
    </MmoButton>
  );
}
function PowerBadge({ value }: { value: number }) {
  return (
    <div className="relative rounded-xl p-[1.5px]" style={{ backgroundImage: "linear-gradient(180deg,#fff0bd,#8a5a14)" }}>
      <div className="flex items-center gap-2 rounded-[11px] px-3 py-1.5" style={{ background: "linear-gradient(180deg,#2a1a08,#0c0703)", boxShadow: "inset 0 1px 0 rgba(255,236,176,0.25)" }}>
        <PowerIcon className="h-6 w-6" />
        <div className="leading-none">
          <div className="text-[11px] font-bold text-amber-200/70">룬 전투력</div>
          <div className="mt-0.5 text-xl font-black tabular-nums text-amber-200" style={{ textShadow: "0 0 12px rgba(255,190,60,0.8), 0 2px 2px #000" }}>{value.toLocaleString()}</div>
        </div>
      </div>
    </div>
  );
}

// ═════════════════════════════════ 룬 각인소 ═════════════════════════════════
const COMMON_RARITY = (lv: number) => lv >= 10 ? { n: "전설", c: "#ffb02e" } : lv >= 7 ? { n: "영웅", c: "#c07bff" } : lv >= 4 ? { n: "희귀", c: "#4aa8ff" } : lv >= 1 ? { n: "고급", c: "#5ee36a" } : { n: "미각인", c: "#94a3b8" };
const HERO_RARITY = (lv: number) => lv >= 5 ? { n: "신화", c: "#ff4a5a" } : lv >= 3 ? { n: "전설", c: "#ffb02e" } : lv >= 1 ? { n: "영웅", c: "#c07bff" } : { n: "미각인", c: "#94a3b8" };

type Pick = { kind: "common"; id: RuneId } | { kind: "hero"; id: string };

export function RuneScene({ progress, save, onChange, onBack }: { progress: Progress; save: SaveData; onChange: (p: Progress, s: SaveData) => void; onBack: () => void }) {
  const [tab, setTab] = useState<"common" | "hero">("common");
  const [common, setCommon] = useState<RuneId>("might");
  const [hero, setHero] = useState<string>(save.selected);
  const [fx, setFx] = useState({ n: 0, err: "", ek: 0 });
  const pick: Pick = tab === "common" ? { kind: "common", id: common } : { kind: "hero", id: hero };

  const doUpgrade = () => {
    const out = pick.kind === "common" ? upgradeRune(pick.id) : upgradeHeroRune(pick.id);
    if (!out.ok) { setFx((f) => ({ ...f, err: out.reason, ek: f.ek + 1 })); return; }
    onChange(out.progress, out.save);
    setFx((f) => ({ ...f, n: f.n + 1, err: "" }));
  };

  return (
    <section className="relative z-10 flex w-full max-w-[1400px] flex-1 flex-col items-center pb-6">
      <MmoStyles />
      <MmoBackdrop img="/main-bg.jpg" tint="#ff3b4a" colors={["#ff6a5a", "#ffb060", "#c48bff"]} />
      <div className="relative z-10 flex w-full flex-col items-center gap-3">
        <TitleBanner title="룬 각인소" motto="고대의 룬을 새겨 잠든 힘을 깨워라" accent="#ff4a5a"
          crest={<svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden><text x="12" y="13" textAnchor="middle" dominantBaseline="central" fontSize="19" fontWeight="900" fill="#fff">ᛟ</text></svg>} />
        <div className="flex flex-wrap items-center justify-center gap-2">
          <PowerBadge value={runePower(progress)} />
          <ResChip icon={<ShardIcon className="h-5 w-5" />} value={progress.shards.toLocaleString()} label="룬 조각" color="#e6c8ff" />
          <ResChip icon={<CoinIcon className="h-5 w-5" />} value={save.gold.toLocaleString()} label="골드" color="#ffe08a" />
        </div>
        <MmoTabs value={tab} onChange={setTab} tabs={[
          { id: "common", label: "공용 룬", icon: <IconGem className="h-4 w-4" color="#ff5a6a" /> },
          { id: "hero", label: "영웅 전용 룬", icon: <IconCrown className="h-4 w-4" /> },
        ]} />
      </div>

      <div key={tab} className="mmoIn relative z-10 mt-5 grid w-full grid-cols-1 gap-5 lg:grid-cols-[280px_minmax(0,1fr)_360px]">
        {tab === "common" ? (
          <>
            <MmoWindow title="룬 목록" accent="#ff4a5a" className="order-2 lg:order-1">
              <div className="space-y-1.5">
                {RUNES.map((r) => {
                  const lv = progress.runes[r.id], on = r.id === common, rar = COMMON_RARITY(lv);
                  return (
                    <button key={r.id} onClick={() => setCommon(r.id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg border px-2 py-1.5 text-left transition ${on ? "border-amber-300/70 bg-amber-400/10" : "border-white/5 bg-black/30 hover:border-white/20 hover:bg-white/5"}`}
                      style={on ? { boxShadow: `inset 0 0 16px ${r.glow.replace("0.7", "0.25")}` } : undefined}>
                      <span className="w-10 shrink-0"><RuneGem color={r.color} glow={r.glow} glyph={r.glyph} level={lv} max={RUNE_MAX} small /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-black" style={{ color: lv ? rar.c : "#cbd5e1" }}>{r.name}</span>
                        <span className="mt-1 flex gap-[2px]">{Array.from({ length: RUNE_MAX }, (_, i) => <span key={i} className="h-1 flex-1 rounded-full" style={{ background: i < lv ? r.color : "rgba(255,255,255,0.1)" }} />)}</span>
                      </span>
                      <span className="text-xs font-black tabular-nums text-amber-100/80">{lv}/{RUNE_MAX}</span>
                    </button>
                  );
                })}
              </div>
              <SectionTitle>각인 효과 합계</SectionTitle>
              <div className="grid grid-cols-1 gap-1 text-xs font-bold">
                {RUNES.map((x) => (
                  <div key={x.id} className="flex justify-between rounded bg-black/25 px-2 py-1"><span className="text-slate-400">{x.stat}</span><span className="tabular-nums" style={{ color: progress.runes[x.id] ? "#7dffa0" : "#64748b" }}>{progress.runes[x.id] ? x.fmt(runeTotal(progress, x.id)) : "-"}</span></div>
                ))}
              </div>
            </MmoWindow>

            <div className="order-1 flex items-center justify-center lg:order-2">
              <CommonAltar progress={progress} sel={common} onSel={setCommon} fx={fx.n} />
            </div>
          </>
        ) : (
          <>
            <MmoWindow title="영웅 선택" accent="#c48bff" className="order-2 lg:order-1">
              <div className="grid grid-cols-5 gap-2 lg:grid-cols-1 lg:gap-1">
                {HERO_RUNES.map((h) => {
                  const c = charOf(h.charId); if (!c) return null;
                  const owned = save.owned.includes(h.charId), on = h.charId === hero, lv = progress.heroRunes[h.charId] ?? 0, g = GRADE_COL[c.grade];
                  return (
                    <button key={h.charId} onClick={() => setHero(h.charId)} title={c.name}
                      className={`group relative flex flex-col items-center rounded-lg border p-1 transition lg:flex-row lg:gap-2 lg:p-1.5 ${on ? "border-amber-300/80 bg-amber-400/10" : "border-white/5 bg-black/30 hover:border-white/25"}`}
                      style={on ? { boxShadow: `0 0 14px ${h.glow.replace(/0\.\d+\)/, "0.4)")}` } : undefined}>
                      <span className="relative block aspect-square w-full shrink-0 overflow-hidden rounded-md lg:w-10" style={{ border: `2px solid ${g.c}`, boxShadow: `inset 0 0 10px ${g.c}66` }}>
                        <EmblemArt src={charEmblem(h.charId)} dim={!owned} className="h-full w-full" />
                        {!owned && <span className="absolute inset-0 flex items-center justify-center"><IconLock className="h-5 w-5 drop-shadow-[0_1px_2px_#000]" /></span>}
                        {save.selected === h.charId && <span className="absolute bottom-0 left-0 right-0 bg-emerald-500/90 text-center text-[8px] font-black leading-[11px] text-white">출전</span>}
                      </span>
                      <span className="hidden min-w-0 flex-1 text-left lg:block">
                        <span className="block truncate text-[13px] font-black" style={{ color: owned ? g.c : "#64748b" }}>{c.name}</span>
                        <span className="block truncate text-[10px] font-bold" style={{ color: owned && lv ? h.color : "#64748b" }}>{h.glyph} {h.name}</span>
                      </span>
                      <span className="hidden shrink-0 gap-[3px] pr-1 lg:flex">{Array.from({ length: HERO_RUNE_MAX }, (_, i) => <span key={i} className="h-1.5 w-1.5 rotate-45" style={{ background: i < lv ? h.color : "rgba(255,255,255,0.12)", boxShadow: i < lv ? `0 0 4px ${h.color}` : undefined }} />)}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-3 text-[11px] font-bold leading-4 text-slate-400">영웅 전용 룬은 <b className="text-amber-200">해당 영웅으로 플레이할 때만</b> 적용됩니다. 보유한 영웅만 각인할 수 있습니다.</p>
            </MmoWindow>

            <div className="order-1 flex items-center justify-center lg:order-2">
              <HeroShowcase charId={hero} lv={progress.heroRunes[hero] ?? 0} owned={save.owned.includes(hero)} fx={fx.n} />
            </div>
          </>
        )}

        <div className="order-3">
          <RuneTooltip pick={pick} progress={progress} save={save} onUpgrade={doUpgrade} err={fx.err} errKey={fx.ek} />
        </div>
      </div>

      <div className="relative z-10 mt-6"><BackButton onBack={onBack} /></div>
    </section>
  );
}

/** 공용 룬 제단: 회전 마법진 + 에너지 라인 + 소켓 6개 + 각인 연출 */
function CommonAltar({ progress, sel, onSel, fx }: { progress: Progress; sel: RuneId; onSel: (id: RuneId) => void; fx: number }) {
  const r = RUNE_BY_ID[sel];
  const pos = RUNES.map((_, i) => { const a = -Math.PI / 2 + (i / RUNES.length) * Math.PI * 2; return [50 + Math.cos(a) * 37, 50 + Math.sin(a) * 37] as const; });
  return (
    <div className="relative aspect-square w-[min(92vw,600px)]">
      <AltarSvg color={r.color} />
      {/* 에너지 라인 */}
      <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
        {RUNES.map((x, i) => {
          const lv = progress.runes[x.id]; if (!lv) return null;
          return <line key={x.id} x1="50" y1="50" x2={pos[i][0]} y2={pos[i][1]} stroke={x.color} strokeWidth={x.id === sel ? 0.9 : 0.5} strokeDasharray="1.4 1.2" opacity={0.25 + (lv / RUNE_MAX) * 0.7} style={{ filter: `drop-shadow(0 0 1.5px ${x.color})` }}>
            <animate attributeName="stroke-dashoffset" from="0" to="-5.2" dur="1.2s" repeatCount="indefinite" />
          </line>;
        })}
      </svg>
      <Sparks colors={[r.color, "#ffffff", "#ffd27a"]} count={18} burst={fx} className="absolute inset-0 h-full w-full" />
      {RUNES.map((x, i) => {
        const on = x.id === sel;
        return (
          <button key={x.id} onClick={() => onSel(x.id)} aria-label={x.name}
            className={`absolute -translate-x-1/2 -translate-y-1/2 transition-transform duration-200 hover:scale-110 ${on ? "scale-110" : ""}`}
            style={{ left: `${pos[i][0]}%`, top: `${pos[i][1]}%`, width: "19%" }}>
            {on && <span className="mmoBreath pointer-events-none absolute left-1/2 top-1/2 h-[150%] w-[150%] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ background: `radial-gradient(circle, ${x.glow}, transparent 65%)` }} />}
            <RuneGem color={x.color} glow={x.glow} glyph={x.glyph} level={progress.runes[x.id]} max={RUNE_MAX} active={on} />
            <span className="absolute left-1/2 top-full mt-0.5 -translate-x-1/2 whitespace-nowrap text-[11px] font-black sm:text-[13px]" style={{ color: on ? x.color : "#d6dce6", textShadow: "0 1px 3px #000, 0 0 8px #000" }}>{x.name}</span>
          </button>
        );
      })}
      {/* 중앙 코어 */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 flex w-[26%] -translate-x-1/2 -translate-y-1/2 flex-col items-center">
        <span key={fx} className="runeCoreIn text-[min(12vw,64px)] font-black leading-none" style={{ color: "#fff", textShadow: `0 0 18px ${r.color}, 0 0 40px ${r.glow}` }}>{r.glyph}</span>
        <span className="mt-1 text-xs" style={{ color: r.color, fontFamily: TITLE_FONT, fontWeight: 800, textShadow: "0 1px 2px #000" }}>{r.name}</span>
      </div>
      <SuccessFx n={fx} color={r.color} />
      <style>{`@keyframes runeCoreIn { 0% { transform: scale(2.2); filter: brightness(3); opacity: 0; } 50% { opacity: 1; } 100% { transform: scale(1); filter: none; } } .runeCoreIn { animation: runeCoreIn .7s cubic-bezier(.2,.8,.2,1) both; }`}</style>
    </div>
  );
}

function SuccessFx({ n, color }: { n: number; color: string }) {
  if (n <= 0) return null;
  return (
    <div key={n} className="pointer-events-none absolute inset-0">
      {[0, 0.12, 0.24].map((d) => <span key={d} className="mmoRing absolute left-1/2 top-1/2 h-[70%] w-[70%] rounded-full" style={{ border: `3px solid ${color}`, boxShadow: `0 0 30px ${color}, inset 0 0 30px ${color}`, animationDelay: `${d}s` }} />)}
      <span className="mmoStamp absolute left-1/2 top-[22%] whitespace-nowrap rounded-lg border-2 px-5 py-1.5 text-2xl tracking-[0.06em] sm:text-3xl"
        style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#fff7d6", borderColor: "#ffd27a", background: "linear-gradient(180deg,rgba(80,40,0,0.85),rgba(20,10,0,0.85))", textShadow: `0 0 14px ${color}, 0 2px 2px #000`, boxShadow: `0 0 30px ${color}` }}>
        각인 성공
      </span>
    </div>
  );
}

function AltarSvg({ color }: { color: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const glyphs = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟᚠᚢᚦᚨᚱᚲ";
  const ring = (r: number, n: number, rot = 0) => Array.from({ length: n }, (_, i) => { const a = rot - Math.PI / 2 + (i / n) * Math.PI * 2; return `${100 + Math.cos(a) * r},${100 + Math.sin(a) * r}`; }).join(" ");
  return (
    <svg viewBox="0 0 200 200" className="absolute inset-0 h-full w-full" aria-hidden>
      <defs>
        <radialGradient id={`${id}c`}><stop offset="0" stopColor={color} stopOpacity="0.6" /><stop offset="0.35" stopColor={color} stopOpacity="0.16" /><stop offset="0.75" stopColor="#000" stopOpacity="0.25" /><stop offset="1" stopColor="#000" stopOpacity="0" /></radialGradient>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff3c8" /><stop offset="0.5" stopColor="#a87a2a" /><stop offset="1" stopColor="#f4d58a" /></linearGradient>
        <radialGradient id={`${id}k`} cx="0.45" cy="0.4"><stop offset="0" stopColor="#2a1f3a" /><stop offset="1" stopColor="#05030a" /></radialGradient>
      </defs>
      <circle cx="100" cy="100" r="99" fill={`url(#${id}c)`} />
      {/* 바닥 석판 */}
      <circle cx="100" cy="100" r="95" fill="none" stroke="#000" strokeWidth="5" opacity="0.6" />
      <circle cx="100" cy="100" r="95" fill="none" stroke={`url(#${id}g)`} strokeWidth="1.8" />
      <circle cx="100" cy="100" r="91.5" fill="none" stroke={`url(#${id}g)`} strokeWidth="0.5" opacity="0.7" />
      <g className="mmoSpin">
        {Array.from({ length: 96 }, (_, i) => { const a = (i / 96) * Math.PI * 2, r2 = i % 8 === 0 ? 84 : 87.5; return <line key={i} x1={100 + Math.cos(a) * 90} y1={100 + Math.sin(a) * 90} x2={100 + Math.cos(a) * r2} y2={100 + Math.sin(a) * r2} stroke="#d9b25e" strokeWidth={i % 8 === 0 ? 1 : 0.4} opacity="0.75" />; })}
        {glyphs.split("").map((g, i, arr) => { const a = (i / arr.length) * Math.PI * 2, x = 100 + Math.cos(a) * 78, y = 100 + Math.sin(a) * 78; return <text key={i} x={x} y={y} fontSize="7" fontWeight="900" fill={color} opacity="0.85" textAnchor="middle" dominantBaseline="central" transform={`rotate(${(a * 180) / Math.PI + 90} ${x} ${y})`} style={{ filter: `drop-shadow(0 0 2px ${color})` }}>{g}</text>; })}
        <circle cx="100" cy="100" r="71" fill="none" stroke="#d9b25e" strokeWidth="0.6" opacity="0.7" />
      </g>
      <g className="mmoSpinR">
        <polygon points={ring(70, 6)} fill="none" stroke={color} strokeWidth="0.9" opacity="0.7" />
        <polygon points={ring(70, 3)} fill="none" stroke="#d9b25e" strokeWidth="0.6" opacity="0.6" />
        <polygon points={ring(70, 3, Math.PI / 3)} fill="none" stroke="#d9b25e" strokeWidth="0.6" opacity="0.6" />
        <circle cx="100" cy="100" r="44" fill="none" stroke={color} strokeWidth="0.8" strokeDasharray="2 2.5" opacity="0.8" />
      </g>
      <g className="mmoSpinFast"><circle cx="100" cy="100" r="36" fill="none" stroke={color} strokeWidth="1.4" strokeDasharray="30 196" opacity="0.9" style={{ filter: `drop-shadow(0 0 3px ${color})` }} /></g>
      <circle cx="100" cy="100" r="31" fill={`url(#${id}k)`} stroke={`url(#${id}g)`} strokeWidth="2" />
      <circle className="mmoBreath" cx="100" cy="100" r="31" fill="none" stroke={color} strokeWidth="4" opacity="0.4" />
      <circle cx="100" cy="100" r="26" fill="none" stroke="#d9b25e" strokeWidth="0.5" opacity="0.6" />
    </svg>
  );
}

function RuneGem({ color, glow, glyph, level, max, active, small }: { color: string; glow: string; glyph: string; level: number; max: number; active?: boolean; small?: boolean }) {
  const id = `rg${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const hex = (r: number) => Array.from({ length: 6 }, (_, i) => { const a = -Math.PI / 2 + (i / 6) * Math.PI * 2; return `${50 + Math.cos(a) * r},${50 + Math.sin(a) * r}`; }).join(" ");
  const lit = level > 0;
  return (
    <svg viewBox="0 0 100 100" className="relative block h-auto w-full overflow-visible" style={{ filter: active ? `drop-shadow(0 0 14px ${glow})` : lit ? `drop-shadow(0 0 6px ${glow})` : "drop-shadow(0 3px 4px #000)" }} aria-hidden>
      <defs>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff3c8" /><stop offset="0.3" stopColor="#d9a84a" /><stop offset="0.55" stopColor="#4a300a" /><stop offset="0.8" stopColor="#b98a34" /><stop offset="1" stopColor="#f4d58a" /></linearGradient>
        <radialGradient id={`${id}g`} cx="0.42" cy="0.3"><stop offset="0" stopColor="#fff" stopOpacity={lit ? 0.9 : 0.2} /><stop offset="0.3" stopColor={lit ? color : "#3a3f4f"} /><stop offset="0.85" stopColor="#0a0612" /><stop offset="1" stopColor="#000" /></radialGradient>
      </defs>
      <polygon points={hex(49)} fill="#000" opacity="0.6" />
      <polygon points={hex(47)} fill={`url(#${id}f)`} stroke={active ? "#fff" : "#1a1006"} strokeWidth={active ? 2.2 : 1.2} />
      <polygon points={hex(40)} fill="#120a04" />
      <polygon points={hex(37)} fill={`url(#${id}g)`} />
      {/* 패싯 */}
      <polygon points={`50,13 ${50 + 37 * Math.cos(-Math.PI / 6)},${50 + 37 * Math.sin(-Math.PI / 6)} 50,50`} fill="#fff" opacity="0.12" />
      <polygon points={`50,87 ${50 + 37 * Math.cos((5 * Math.PI) / 6)},${50 + 37 * Math.sin((5 * Math.PI) / 6)} 50,50`} fill="#000" opacity="0.25" />
      {[0, 1, 2, 3, 4, 5].map((i) => { const a = -Math.PI / 2 + (i / 6) * Math.PI * 2; return <circle key={i} cx={50 + Math.cos(a) * 43.5} cy={50 + Math.sin(a) * 43.5} r="2" fill="#fff3c8" stroke="#3a2406" strokeWidth="0.6" />; })}
      <text x="50" y="51" fontSize="34" fontWeight="900" textAnchor="middle" dominantBaseline="central" fill={lit ? "#fff" : "#6b7280"} style={{ filter: lit ? `drop-shadow(0 0 4px ${color}) drop-shadow(0 0 8px ${color})` : undefined }}>{glyph}</text>
      {!small && <>
        <rect x="29" y="84" width="42" height="16" rx="8" fill="#0b0712" stroke={`url(#${id}f)`} strokeWidth="1.6" />
        <text x="50" y="92.5" fontSize="10" fontWeight="900" textAnchor="middle" dominantBaseline="central" fill={level >= max ? "#ffb02e" : lit ? "#ffe9b0" : "#94a3b8"}>{level >= max ? "MAX" : `Lv.${level}`}</text>
      </>}
    </svg>
  );
}

/** 영웅 전용 룬 쇼케이스 — 초상 + 각인 마법진 + 5단계 진행 경로 */
function HeroShowcase({ charId, lv, owned, fx }: { charId: string; lv: number; owned: boolean; fx: number }) {
  const h = HERO_RUNE_BY_CHAR[charId], c = charOf(charId); if (!h || !c) return null;
  const g = GRADE_COL[c.grade];
  return (
    <div className="relative flex w-full max-w-[600px] flex-col items-center">
      <div className="relative aspect-square w-[min(80vw,420px)]">
        <AltarSvg color={h.color} />
        <Sparks colors={[h.color, "#ffffff", "#ffd27a"]} count={22} burst={fx} className="absolute inset-0 h-full w-full" />
        {/* 초상 */}
        <div className="absolute left-1/2 top-1/2 w-[54%] -translate-x-1/2 -translate-y-1/2">
          <div className="mmoFloat relative aspect-square rounded-full p-[4px]" style={{ backgroundImage: `linear-gradient(150deg,#fff3c8,${g.c} 35%,#2a1a06 60%,#f4d58a)`, boxShadow: `0 0 40px ${h.glow}, 0 0 0 2px #000` }}>
            <div className="relative h-full w-full overflow-hidden rounded-full" style={{ background: `radial-gradient(circle at 50% 35%, ${h.color}55, #07050c 70%)`, boxShadow: "inset 0 0 0 3px #120802" }}>
              <EmblemArt src={charEmblem(charId)} dim={!owned} className="h-full w-full rounded-full" />
              <span className="pointer-events-none absolute inset-0 rounded-full" style={{ boxShadow: `inset 0 0 26px rgba(0,0,0,0.85), inset 0 0 0 2px ${h.color}66` }} />
            </div>
            {!owned && <div className="absolute inset-0 flex flex-col items-center justify-center rounded-full text-center"><IconLock className="h-14 w-14 drop-shadow-[0_3px_6px_#000]" /><span className="mt-1 text-xs font-black text-slate-200 [text-shadow:0_1px_2px_#000]">미보유 영웅</span></div>}
            {/* 룬 문양 메달 */}
            <div className="absolute -bottom-3 left-1/2 w-[34%] -translate-x-1/2"><RuneGem color={h.color} glow={h.glow} glyph={h.glyph} level={lv} max={HERO_RUNE_MAX} active small /></div>
          </div>
        </div>
        <SuccessFx n={fx} color={h.color} />
      </div>
      <div className="relative -mt-2 text-center">
        <div className="text-xs font-bold" style={{ color: g.c }}>{g.name} · {c.name}</div>
        <div className="text-3xl" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#fff", textShadow: `0 2px 0 #3a2206, 0 0 16px ${h.glow}, 0 3px 4px #000` }}>{h.name}</div>
        <div className="text-sm font-bold italic text-amber-200/70">「{h.title}」</div>
      </div>
      {/* 5단계 진행 경로 */}
      <div className="relative mt-4 flex w-full max-w-md items-center justify-between px-2">
        <div className="absolute left-6 right-6 top-1/2 h-[3px] -translate-y-1/2 rounded bg-white/10" />
        <div className="absolute left-6 top-1/2 h-[3px] -translate-y-1/2 rounded transition-all duration-500" style={{ width: `calc((100% - 3rem) * ${Math.max(0, lv - 1) / (HERO_RUNE_MAX - 1)})`, background: `linear-gradient(90deg,#fff,${h.color})`, boxShadow: `0 0 10px ${h.color}` }} />
        {Array.from({ length: HERO_RUNE_MAX }, (_, i) => {
          const on = i < lv, next = i === lv;
          return (
            <div key={i} className="relative flex flex-col items-center">
              <div className={`flex h-10 w-10 rotate-45 items-center justify-center rounded-md border-2 ${next ? "mmoBreath" : ""}`}
                style={{ borderColor: on ? "#fff3c8" : next ? h.color : "#3a3346", background: on ? `radial-gradient(circle,#fff,${h.color} 55%,#1a0a20)` : "linear-gradient(180deg,#1c1626,#0a0710)", boxShadow: on ? `0 0 16px ${h.glow}` : "inset 0 2px 6px #000" }}>
                <span className="-rotate-45 text-xs font-black" style={{ color: on ? "#1a0a20" : "#8a8199" }}>{["I", "II", "III", "IV", "V"][i]}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** MMORPG 아이템 툴팁 스타일 상세 창 */
function RuneTooltip({ pick, progress, save, onUpgrade, err, errKey }: { pick: Pick; progress: Progress; save: SaveData; onUpgrade: () => void; err: string; errKey: number }) {
  let name: string, color: string, glow: string, glyph: string, lv: number, max: number, type: string, lore: string, rar: { n: string; c: string };
  let lines: { label: string; cur: string; next: string }[];
  let cost: { shards: number; gold: number }, locked = false;
  if (pick.kind === "common") {
    const r = RUNE_BY_ID[pick.id]; lv = progress.runes[pick.id]; max = RUNE_MAX;
    name = r.name; color = r.color; glow = r.glow; glyph = r.glyph; type = "공용 룬 · 모든 영웅 적용"; lore = r.desc; rar = COMMON_RARITY(lv);
    lines = [{ label: r.stat, cur: lv ? r.fmt(lv * r.per) : "-", next: lv >= max ? "MAX" : r.fmt((lv + 1) * r.per) }];
    cost = runeCost(lv);
  } else {
    const h = HERO_RUNE_BY_CHAR[pick.id], c = charOf(pick.id)!; lv = progress.heroRunes[pick.id] ?? 0; max = HERO_RUNE_MAX;
    name = h.name; color = h.color; glow = h.glow; glyph = h.glyph; type = `영웅 전용 룬 · ${c.name}`; lore = h.lore; rar = HERO_RARITY(lv);
    lines = h.stats.map((s) => ({ label: HERO_STAT[s.k].label, cur: lv ? HERO_STAT[s.k].fmt(s.per * lv) : "-", next: lv >= max ? "MAX" : HERO_STAT[s.k].fmt(s.per * (lv + 1)) }));
    cost = heroRuneCost(lv); locked = !save.owned.includes(pick.id);
  }
  const maxed = lv >= max, okS = progress.shards >= cost.shards, okG = save.gold >= cost.gold;
  return (
    <MmoWindow title="룬 정보" accent={color} className="h-full">
      <div className="flex items-start gap-3">
        <div className="w-[76px] shrink-0"><RuneGem color={color} glow={glow} glyph={glyph} level={lv} max={max} active /></div>
        <div className="min-w-0 pt-1">
          <div className="truncate text-xl font-black" style={{ color: rar.c, textShadow: `0 0 10px ${rar.c}88` }}>{name}</div>
          <div className="text-[11px] font-bold text-slate-400">{type}</div>
          <div className="mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-black" style={{ color: rar.c, border: `1px solid ${rar.c}88`, background: `${rar.c}1a` }}>{rar.n} 등급 · 각인 {lv}/{max}</div>
        </div>
      </div>
      <div className="mt-3 flex gap-1">
        {Array.from({ length: max }, (_, i) => <span key={i} className="h-2 flex-1 rounded-sm" style={i < lv ? { background: `linear-gradient(180deg,#fff,${color})`, boxShadow: `0 0 6px ${glow}` } : { background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.08)" }} />)}
      </div>
      <SectionTitle accent={color}>각인 효과</SectionTitle>
      <div className="space-y-1.5">
        {lines.map((l) => (
          <div key={l.label} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-2 rounded-md border border-white/5 bg-black/35 px-2.5 py-2 text-sm">
            <span className="font-bold text-slate-300">{l.label}</span>
            <span className="font-black tabular-nums text-slate-100">{l.cur}</span>
            <span className="text-amber-300">▶</span>
            <span className="font-black tabular-nums" style={{ color: maxed ? "#94a3b8" : "#7dffa0", textShadow: maxed ? undefined : "0 0 8px rgba(125,255,160,0.5)" }}>{l.next}</span>
          </div>
        ))}
      </div>
      <p className="mt-3 border-l-2 pl-2 text-xs font-bold italic leading-5 text-amber-100/60" style={{ borderColor: `${color}88` }}>“{lore}”</p>
      <SectionTitle>각인 비용</SectionTitle>
      {maxed ? (
        <div className="rounded-lg border border-amber-300/40 bg-amber-500/10 py-2 text-center text-sm font-black text-amber-200">최대 각인 달성</div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <CostSlot icon={<ShardIcon className="h-7 w-7" />} have={progress.shards} need={cost.shards} label="룬 조각" />
          <CostSlot icon={<CoinIcon className="h-7 w-7" />} have={save.gold} need={cost.gold} label="골드" />
        </div>
      )}
      <MmoButton variant={pick.kind === "hero" ? "purple" : "red"} disabled={maxed || locked} pulse={!maxed && !locked && okS && okG} onClick={onUpgrade} className="mt-4 w-full py-3.5 text-lg">
        {locked ? <><IconLock className="h-5 w-5" />미보유 영웅</> : maxed ? "각인 완료" : "룬 각인"}
      </MmoButton>
      {err && <div key={errKey} className="mmoIn mt-2 text-center text-sm font-black text-rose-300">{err}</div>}
      {pick.kind === "common" && <p className="mt-3 text-[11px] font-bold leading-4 text-slate-500">룬 조각은 게임 종료 시 생존 시간·처치 수에 비례해 지급되며 <b className="text-emerald-300/80">오래 생존하기</b>에서 더 많이 얻습니다.</p>}
    </MmoWindow>
  );
}
function CostSlot({ icon, have, need, label }: { icon: React.ReactNode; have: number; need: number; label: string }) {
  const ok = have >= need;
  return (
    <div className="flex items-center gap-2 rounded-lg border p-1.5" style={{ borderColor: ok ? "rgba(217,178,94,0.4)" : "rgba(255,80,90,0.5)", background: "linear-gradient(180deg,#1a1408,#0a0805)" }}>
      <span className="flex h-10 w-10 items-center justify-center rounded-md border border-amber-200/30 bg-black/60">{icon}</span>
      <span className="leading-tight">
        <span className="block text-[10px] font-bold text-slate-400">{label}</span>
        <span className={`block text-sm font-black tabular-nums ${ok ? "text-amber-100" : "text-rose-400"}`}>{need.toLocaleString()}</span>
        <span className="block text-[9px] font-bold tabular-nums text-slate-500">보유 {have.toLocaleString()}</span>
      </span>
    </div>
  );
}

// ═════════════════════════════════ 명예의 전당 ═════════════════════════════════
const MEDAL = [
  { ring: "linear-gradient(150deg,#fff6c8,#e0a92a 40%,#6a3e06 65%,#ffe28a)", glow: "rgba(255,200,60,0.75)", text: "#ffe08a", stone: "linear-gradient(180deg,#6a4a14,#2a1a06 60%,#140c03)", label: "1", h: 120 },
  { ring: "linear-gradient(150deg,#ffffff,#b9c4d2 40%,#3a4556 65%,#e6eef8)", glow: "rgba(200,215,235,0.6)", text: "#e2e8f0", stone: "linear-gradient(180deg,#4a5466,#1e2430 60%,#0c1018)", label: "2", h: 86 },
  { ring: "linear-gradient(150deg,#ffd9b8,#c27a3a 40%,#4a2206 65%,#f0b88a)", glow: "rgba(230,140,70,0.6)", text: "#f7b98a", stone: "linear-gradient(180deg,#5a3418,#24140a 60%,#100804)", label: "3", h: 64 },
];
const BOARD_ICON: Record<Board, React.ReactNode> = { score: <IconSwords className="h-4 w-4" />, survival: <IconHourglass className="h-4 w-4" />, kills: <IconSkull className="h-4 w-4" /> };

export function RankingScene({ me, onBack }: { me: string; onBack: () => void }) {
  const [board, setBoard] = useState<Board>("score");
  const [cls, setCls] = useState<string>("all");
  const all = useRanking();
  const rows = useMemo(() => leaderboard(board, cls === "all" ? all : all.filter((r) => r.charId === cls)), [board, cls, all]);
  const unit = BOARDS.find((b) => b.id === board)!.unit;
  const fmt = (r: RankRecord) => board === "survival" ? fmtTime(r.time) : `${boardValue(board, r).toLocaleString()}${unit}`;
  const myIdx = rows.findIndex((r) => r.username === me);
  const top = rows.slice(0, 3), rest = rows.slice(3, 100);
  const pctile = myIdx >= 0 ? Math.max(1, Math.ceil(((myIdx + 1) / rows.length) * 100)) : null;

  return (
    <section className="relative z-10 flex w-full max-w-6xl flex-1 flex-col items-center pb-6">
      <MmoStyles />
      <MmoBackdrop img="/main-bg.jpg" tint="#ffb020" colors={["#ffd27a", "#fff1c0", "#ffaa3a"]} />
      <div className="relative z-10 flex w-full flex-col items-center gap-3">
        <TitleBanner title="명예의 전당" motto="가장 위대한 모험가들의 이름이 새겨진 곳" accent="#ffc24a" crest={<IconCrown className="h-full w-full" />} />
        <MmoTabs value={board} onChange={setBoard} tabs={BOARDS.map((b) => ({ id: b.id, label: b.label, icon: BOARD_ICON[b.id] }))} />
        {/* 클래스 필터 */}
        <div className="flex max-w-full gap-1.5 overflow-x-auto px-1 pb-1">
          <button onClick={() => setCls("all")} className={`shrink-0 rounded-full border px-3.5 py-1 text-xs font-black transition ${cls === "all" ? "border-amber-300 bg-amber-400/20 text-amber-100" : "border-white/15 bg-black/40 text-slate-300 hover:border-white/40"}`}>전체 클래스</button>
          {CHARACTERS.map((c) => (
            <button key={c.id} onClick={() => setCls(c.id)} title={c.name}
              className={`h-8 w-8 shrink-0 overflow-hidden rounded-full border-2 transition ${cls === c.id ? "scale-110 border-amber-300 shadow-[0_0_12px_rgba(255,200,80,0.8)]" : "border-white/20 opacity-70 hover:opacity-100"}`}>
              <EmblemArt src={charEmblem(c.id)} className="h-full w-full" />
            </button>
          ))}
        </div>
      </div>

      <div key={board + cls} className="mmoIn relative z-10 mt-4 flex w-full flex-col items-center">
        {rows.length === 0 ? (
          <MmoWindow title="기록 없음" className="w-full max-w-lg"><div className="py-10 text-center"><IconTrophy className="mx-auto h-16 w-16 drop-shadow-[0_0_14px_rgba(255,200,60,0.6)]" /><div className="mt-3 text-lg font-black text-amber-100">아직 등록된 기록이 없습니다</div><div className="mt-1 text-sm font-bold text-slate-400">{board === "survival" ? "오래 생존하기에 도전해 전당에 이름을 새기세요!" : "게임을 플레이하면 기록이 등록됩니다."}</div></div></MmoWindow>
        ) : (
          <>
            {/* 포디움 */}
            <div className="relative mb-2 flex w-full max-w-3xl items-end justify-center gap-2 sm:gap-6">
              {[1, 0, 2].map((i) => {
                const r = top[i]; if (!r) return <div key={i} className="flex-1" />;
                const m = MEDAL[i], c = charOf(r.charId);
                return (
                  <div key={i} className="relative flex flex-1 flex-col items-center">
                    <span className="mmoBeam pointer-events-none absolute bottom-0 left-1/2 h-[140%] w-[120%] -translate-x-1/2" style={{ background: `linear-gradient(0deg, ${m.glow.replace(/0\.\d+\)/, "0.45)")}, transparent 85%)`, clipPath: "polygon(30% 0, 70% 0, 100% 100%, 0 100%)" }} />
                    {i === 0 && <Crown className="mmoFloat relative z-10 -mb-2 h-12 w-16" />}
                    <div className="relative z-10">
                      <Laurel color={m.text} className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 ${i === 0 ? "h-[150%] w-[150%]" : "h-[145%] w-[145%]"}`} />
                      <div className="relative rounded-full p-[3px]" style={{ backgroundImage: m.ring, boxShadow: `0 0 26px ${m.glow}, 0 0 0 2px #000` }}>
                        <div className={`overflow-hidden rounded-full bg-[#0b0f1c] ${i === 0 ? "h-24 w-24 sm:h-28 sm:w-28" : "h-20 w-20 sm:h-24 sm:w-24"}`}>
                          <EmblemArt src={charEmblem(r.charId)} className="h-full w-full" />
                        </div>
                        <span className="absolute -bottom-2 left-1/2 flex h-7 w-7 -translate-x-1/2 items-center justify-center rounded-full text-sm font-black text-[#1a0f02]" style={{ backgroundImage: m.ring, boxShadow: "0 2px 4px #000" }}>{m.label}</span>
                      </div>
                    </div>
                    <div className="relative z-10 mt-3 max-w-full truncate text-base font-black sm:text-lg" style={{ color: m.text, textShadow: `0 0 10px ${m.glow}, 0 2px 2px #000` }}>{r.displayName}{r.username === me && <span className="ml-1 text-[10px] text-emerald-300">(나)</span>}</div>
                    <div className="relative z-10 text-[11px] font-bold" style={{ color: c ? GRADE_COL[c.grade].c : "#94a3b8" }}>{r.charName} · Lv.{r.level}</div>
                    {/* 석단 */}
                    <div className="relative z-10 mt-2 w-full rounded-t-lg border-x-2 border-t-2 text-center" style={{ height: m.h, borderColor: `${m.text}88`, background: m.stone, boxShadow: `inset 0 2px 0 rgba(255,255,255,0.2), inset 0 -20px 30px rgba(0,0,0,0.6), 0 0 24px ${m.glow.replace(/0\.\d+\)/, "0.25)")}` }}>
                      <div className="pt-2 text-xl font-black tabular-nums text-white sm:text-2xl" style={{ textShadow: `0 0 12px ${m.glow}, 0 2px 2px #000` }}>{fmt(r)}</div>
                      <div className="text-[11px] font-bold text-slate-300/75">{r.mode === "survival" ? `${r.chapter} 웨이브` : `${r.chapter} 챕터`}</div>
                    </div>
                  </div>
                );
              })}
            </div>

            {rest.length > 0 && (
              <MmoWindow title="순위표" className="w-full max-w-4xl" bodyClass="!px-2 sm:!px-4">
                <div className="grid grid-cols-[3.2rem_1fr_6.5rem_4.5rem] gap-2 border-b border-amber-200/20 px-2 pb-2 text-[11px] font-bold text-amber-200/65 sm:grid-cols-[3.5rem_1fr_9rem_6rem_5rem]">
                  <span className="text-center">순위</span><span>모험가</span><span className="text-right">{BOARDS.find((b) => b.id === board)!.label}</span><span className="text-right">진행</span><span className="hidden text-right sm:block">달성일</span>
                </div>
                <div className="max-h-[40vh] overflow-y-auto pr-1">
                  {rest.map((r, k) => <RankRow key={r.username} rank={k + 4} r={r} mine={r.username === me} value={fmt(r)} />)}
                </div>
              </MmoWindow>
            )}
          </>
        )}
      </div>

      {/* 내 순위 바 */}
      <div className="sticky bottom-3 z-20 mt-5 w-full max-w-4xl">
        <div className="rounded-xl p-[1.5px]" style={{ backgroundImage: "linear-gradient(90deg,#2ee86a,#fff0bd,#2ee86a)", boxShadow: "0 0 24px rgba(46,232,106,0.35), 0 10px 24px rgba(0,0,0,0.7)" }}>
          <div className="flex items-center gap-3 rounded-[11px] px-4 py-2.5" style={{ background: "linear-gradient(90deg,#062414,#0b1410 50%,#062414)" }}>
            <span className="text-sm text-emerald-100/85" style={{ fontFamily: TITLE_FONT, fontWeight: 800 }}>내 순위</span>
            {myIdx >= 0 ? (
              <>
                <span className="text-2xl font-black text-emerald-300" style={{ textShadow: "0 0 12px rgba(46,232,106,0.8)" }}>#{myIdx + 1}</span>
                <span className="h-9 w-9 shrink-0 overflow-hidden rounded-full border-2 border-emerald-300/70">
                  <EmblemArt src={charEmblem(rows[myIdx].charId)} className="h-full w-full" />
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-black text-emerald-50">{rows[myIdx].displayName}<span className="ml-2 text-xs text-emerald-200/60">{rows[myIdx].charName}</span></span>
                <span className="text-right"><span className="block text-lg font-black tabular-nums text-amber-200">{fmt(rows[myIdx])}</span><span className="block text-[10px] font-black text-emerald-300/80">상위 {pctile}%</span></span>
              </>
            ) : <span className="flex-1 text-sm font-bold text-emerald-100/70">이 부문에 등록된 내 기록이 없습니다</span>}
          </div>
        </div>
        <p className="mt-1.5 text-center text-[10px] font-bold text-slate-400 [text-shadow:0_1px_2px_#000]">점수 = 처치×10 + 챕터×1000 + 레벨×50 + 생존(초) · 이 기기에서 플레이한 계정들의 기록</p>
      </div>
      <div className="relative z-10 mt-4"><BackButton onBack={onBack} /></div>
    </section>
  );
}

function RankRow({ rank, r, mine, value }: { rank: number; r: RankRecord; mine: boolean; value: string }) {
  const c = charOf(r.charId), g = c ? GRADE_COL[c.grade].c : "#94a3b8";
  return (
    <div className={`grid grid-cols-[3.2rem_1fr_6.5rem_4.5rem] items-center gap-2 border-b border-white/5 px-2 py-2 text-sm transition hover:bg-white/[0.04] sm:grid-cols-[3.5rem_1fr_9rem_6rem_5rem] ${mine ? "rounded-lg bg-emerald-500/15 ring-1 ring-emerald-400/40" : ""}`}>
      <span className="flex justify-center">
        <span className="flex h-8 w-8 items-center justify-center text-sm font-black" style={rank <= 10 ? { color: "#1a1206", background: "linear-gradient(160deg,#eef2f8,#8a96a8)", clipPath: "polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%)" } : { color: "#cbd5e1" }}>{rank}</span>
      </span>
      <span className="flex min-w-0 items-center gap-2.5">
        <span className="h-9 w-9 shrink-0 overflow-hidden rounded-md bg-[#0b0f1c]" style={{ border: `2px solid ${g}`, boxShadow: `0 0 8px ${g}55` }}>
          <EmblemArt src={charEmblem(r.charId)} className="h-full w-full" />
        </span>
        <span className="min-w-0"><span className={`block truncate font-black ${mine ? "text-emerald-200" : "text-slate-100"}`}>{r.displayName}</span><span className="block truncate text-[10px] font-bold" style={{ color: g }}>{r.charName} · Lv.{r.level}</span></span>
      </span>
      <span className="text-right font-black tabular-nums text-amber-200">{value}</span>
      <span className="text-right text-xs font-black tabular-nums text-slate-300">{r.mode === "survival" ? `W${r.chapter}` : `CH${r.chapter}`}</span>
      <span className="hidden text-right text-xs font-bold tabular-nums text-slate-500 sm:block">{fmtDate(r.at)}</span>
    </div>
  );
}

function Crown({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 44" className={className} style={{ filter: "drop-shadow(0 0 10px rgba(255,200,60,0.9))" }} aria-hidden>
      <defs><linearGradient id="crnG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff6c8" /><stop offset="0.5" stopColor="#f2b63a" /><stop offset="1" stopColor="#8a5206" /></linearGradient></defs>
      <path d="M6 36 L3 10 L18 22 L32 4 L46 22 L61 10 L58 36 Z" fill="url(#crnG)" stroke="#4a2a04" strokeWidth="1.6" strokeLinejoin="round" />
      <rect x="6" y="35" width="52" height="6" rx="2" fill="url(#crnG)" stroke="#4a2a04" strokeWidth="1.4" />
      <circle cx="32" cy="24" r="4" fill="#ff3b5c" stroke="#fff" strokeWidth="1" /><circle cx="17" cy="28" r="2.6" fill="#4ad4ff" /><circle cx="47" cy="28" r="2.6" fill="#4ad4ff" />
      <circle cx="3" cy="10" r="2.6" fill="#fff6c8" /><circle cx="32" cy="4" r="2.8" fill="#fff6c8" /><circle cx="61" cy="10" r="2.6" fill="#fff6c8" />
    </svg>
  );
}
function Laurel({ color, className = "" }: { color: string; className?: string }) {
  const leaves = (side: 1 | -1) => Array.from({ length: 9 }, (_, i) => {
    const a = (Math.PI / 180) * (side === 1 ? 118 + i * 15 : 62 - i * 15), x = 50 + Math.cos(a) * 42, y = 50 + Math.sin(a) * 42;
    const rot = (a * 180) / Math.PI + (side === 1 ? 90 + 35 : -90 - 35) + 180;
    return <ellipse key={`${side}${i}`} cx={x} cy={y} rx="3" ry="7" fill={color} opacity={0.55 + i * 0.04} transform={`rotate(${rot} ${x} ${y})`} />;
  });
  return <svg viewBox="0 0 100 100" className={`pointer-events-none ${className}`} style={{ filter: `drop-shadow(0 0 4px ${color})` }} aria-hidden>{leaves(1)}{leaves(-1)}</svg>;
}

// ═════════════════════════════════ 오래 생존하기 ═════════════════════════════════
export function SurvivalScene({ me, progress, heroId, heroName, onStart, onBack, onProgress }: { me: string; progress: Progress; heroId: string; heroName: string; onStart: () => void; onBack: () => void; onProgress: (p: Progress) => void }) {
  const all = useRanking();
  const top = useMemo(() => leaderboard("survival", all).slice(0, 10), [all]);
  const recent = useMemo(() => all.filter((r) => r.username === me && r.mode === "survival").sort((a, b) => b.at - a.at).slice(0, 5), [all, me]);
  const ti = tierOf(progress.bestSurvival), tier = SURV_TIERS[ti], next = SURV_TIERS[ti + 1];
  const toNext = next ? Math.min(1, (progress.bestSurvival - tier.min) / (next.min - tier.min)) : 1;
  const c = charOf(heroId), hr = HERO_RUNE_BY_CHAR[heroId], hrLv = progress.heroRunes[heroId] ?? 0;
  const rules: [React.ReactNode, string, string][] = [
    [<IconHourglass key="h" className="h-6 w-6" />, "끝없는 웨이브", "포탈이 없습니다. 쓰러질 때까지 버티세요."],
    [<IconSkull key="s" className="h-6 w-6" />, "150초마다 보스 강림", "처치 시 다음 웨이브 · 적 강화 · 체력 25% 회복"],
    [<IconBolt key="b" className="h-6 w-6" />, "가속하는 침공", "시간이 흐를수록 적이 더 빠르게, 더 많이 몰려옵니다."],
    [<ShardIcon key="g" className="h-6 w-6" />, "룬 조각 대량 획득", "생존 시간·웨이브에 따라 일반 게임보다 많이 지급"],
  ];
  return (
    <section className="relative z-10 flex w-full max-w-[1400px] flex-1 flex-col items-center pb-6">
      <MmoStyles />
      <MmoBackdrop img="/ui/stage-select-bg.jpg" tint="#2ee86a" colors={["#5cf095", "#b6ffd0", "#ffe08a"]} />
      <div className="relative z-10"><TitleBanner title="오래 생존하기" motto="끝없는 어둠 속에서 마지막까지 살아남아라" accent="#2ee86a" crest={<IconHourglass className="h-full w-full" />} /></div>

      <div className="mmoIn relative z-10 mt-5 grid w-full grid-cols-1 gap-5 lg:grid-cols-[330px_minmax(0,1fr)_300px]">
        {/* 던전 정보 */}
        <MmoWindow title="던전 정보" accent="#2ee86a">
          <div className="relative mx-auto aspect-square w-48">
            <svg viewBox="0 0 200 200" className="absolute inset-0 h-full w-full" aria-hidden>
              <circle cx="100" cy="100" r="96" fill="url(#dgA)" />
              <defs><radialGradient id="dgA"><stop offset="0" stopColor="#2ee86a" stopOpacity="0.45" /><stop offset="1" stopColor="#2ee86a" stopOpacity="0" /></radialGradient></defs>
              <g className="mmoSpin"><circle cx="100" cy="100" r="88" fill="none" stroke="#d9b25e" strokeWidth="1" strokeDasharray="3 5" /><circle cx="100" cy="100" r="80" fill="none" stroke="#2ee86a" strokeWidth="0.8" opacity="0.7" /></g>
              <g className="mmoSpinR"><polygon points="100,26 164,137 36,137" fill="none" stroke="#2ee86a" strokeWidth="0.8" opacity="0.6" /><polygon points="100,174 36,63 164,63" fill="none" stroke="#2ee86a" strokeWidth="0.8" opacity="0.6" /></g>
            </svg>
            <Hourglass className="mmoFloat absolute inset-[18%]" />
          </div>
          <div className="text-center">
            <div className="text-xl font-black text-emerald-100" style={{ textShadow: "0 0 12px rgba(46,232,106,0.7)" }}>무한의 전장</div>
            <div className="mt-1 flex items-center justify-center gap-2 text-xs font-black">
              <span className="rounded border border-rose-400/50 bg-rose-500/15 px-2 py-0.5 text-rose-200">난이도 ∞</span>
              <span className="rounded border border-amber-300/40 bg-amber-500/10 px-2 py-0.5 text-amber-200">랜덤 지역</span>
              <span className="rounded border border-sky-300/40 bg-sky-500/10 px-2 py-0.5 text-sky-200">솔로</span>
            </div>
          </div>
          <SectionTitle accent="#2ee86a">던전 규칙</SectionTitle>
          <div className="space-y-1.5">
            {rules.map(([ic, t, d]) => (
              <div key={t} className="flex items-start gap-2.5 rounded-lg border border-emerald-300/10 bg-black/35 px-2.5 py-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-amber-200/30 text-base" style={{ background: "radial-gradient(circle,#24402c,#0a120c)" }}>{ic}</span>
                <span><span className="block text-[13px] font-black text-emerald-50">{t}</span><span className="block text-[11px] font-bold leading-4 text-slate-400">{d}</span></span>
              </div>
            ))}
          </div>
          <SectionTitle accent="#2ee86a">획득 가능 보상</SectionTitle>
          <div className="flex justify-center gap-2">
            <ItemSlot icon={<CoinIcon className="h-8 w-8" />} label="골드" color="#ffc24a" />
            <ItemSlot icon={<ShardIcon className="h-8 w-8" />} label="룬 조각" color="#c48bff" />
            <ItemSlot icon={<IconTicket className="h-8 w-8" />} label="뽑기권" color="#5ad7ff" />
            <ItemSlot icon={<IconMedal className="h-8 w-8" />} label="티어" color="#2ee86a" />
          </div>
        </MmoWindow>

        {/* 나의 기록 + 입장 */}
        <MmoWindow title="나의 기록" accent={tier.color}>
          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
            <div className="flex flex-col items-center">
              <TierCrest tier={ti} className="mmoFloat h-36 w-32" />
              <div className="-mt-1 text-lg font-black" style={{ color: tier.color, textShadow: `0 0 12px ${tier.glow}` }}>{tier.name}</div>
            </div>
            <div className="w-full flex-1 text-center sm:text-left">
              <div className="text-sm text-slate-300/85" style={{ fontFamily: TITLE_FONT, fontWeight: 800 }}>최고 생존 기록</div>
              <div className="text-6xl font-black tabular-nums leading-none" style={{ color: "#eafff0", textShadow: `0 0 22px ${tier.glow}, 0 3px 2px #000` }}>{fmtTime(progress.bestSurvival)}</div>
              <div className="mt-3">
                <div className="mb-1 flex justify-between text-[11px] font-black"><span style={{ color: tier.color }}>{tier.name}</span><span style={{ color: next?.color ?? tier.color }}>{next ? `${next.name}까지 ${fmtTime(Math.max(0, next.min - progress.bestSurvival))}` : "최고 티어 달성"}</span></div>
                <div className="relative h-3.5 overflow-hidden rounded-full border border-black bg-black/60" style={{ boxShadow: "inset 0 2px 4px #000, 0 0 0 1px rgba(217,178,94,0.35)" }}>
                  <div className="h-full rounded-full transition-all duration-700" style={{ width: `${toNext * 100}%`, background: `linear-gradient(90deg, ${tier.color}, ${next?.color ?? tier.color})`, boxShadow: `0 0 12px ${tier.glow}` }} />
                  <span className="shine pointer-events-none absolute inset-0" />
                </div>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                {[["최고 웨이브", progress.bestSurvivalWave || "-", "#ffe08a"], ["도전 횟수", progress.survivalRuns, "#a8e4ff"], ["룬 전투력", runePower(progress, heroId).toLocaleString(), "#ffc24a"]].map(([k, v, col]) => (
                  <div key={String(k)} className="rounded-lg border border-white/10 bg-black/40 py-1.5"><div className="text-[11px] font-bold text-slate-400">{k}</div><div className="text-lg font-black tabular-nums" style={{ color: String(col) }}>{v}</div></div>
                ))}
              </div>
            </div>
          </div>

          <SectionTitle accent={tier.color}>티어 달성 보상</SectionTitle>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {SURV_TIERS.map((t, i) => {
              const reached = progress.bestSurvival >= t.min, claimed = progress.tierClaimed.includes(t.id) || t.reward === 0, can = reached && !claimed;
              return (
                <button key={t.id} disabled={!can} onClick={() => { const p = claimTier(t.id); if (p) onProgress(p); }}
                  className={`relative flex flex-col items-center rounded-lg border px-1 pb-1.5 pt-1 transition ${can ? "mmoPulse cursor-pointer hover:-translate-y-0.5" : "cursor-default"}`}
                  style={{ borderColor: reached ? `${t.color}aa` : "rgba(255,255,255,0.08)", background: reached ? `radial-gradient(circle at 50% 30%, ${t.color}26, #0a0810 75%)` : "#0a0810", ["--g" as string]: t.glow }}>
                  <TierCrest tier={i} className={`h-12 w-11 ${reached ? "" : "opacity-30 grayscale"}`} />
                  <span className="text-[10px] font-black" style={{ color: reached ? t.color : "#64748b" }}>{t.name}</span>
                  <span className="text-[9px] font-bold text-slate-500">{fmtTime(t.min)}</span>
                  <span className="mt-0.5 flex items-center gap-0.5 text-[10px] font-black" style={{ color: claimed && t.reward ? "#64748b" : "#e6c8ff" }}>
                    {t.reward ? <><ShardIcon className="h-3 w-3" />{t.reward}</> : "기본"}
                  </span>
                  {claimed && t.reward > 0 && reached && <svg viewBox="0 0 16 16" className="absolute right-1 top-1 h-3.5 w-3.5" aria-hidden><circle cx="8" cy="8" r="7" fill="#0a3a1c" stroke="#2ee86a" strokeWidth="1.2" /><path d="M4.5 8.2l2.3 2.3 4.7-4.9" fill="none" stroke="#7dffa0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                  {can && <span className="absolute -top-2 rounded bg-rose-500 px-1 text-[9px] font-black text-white">수령</span>}
                </button>
              );
            })}
          </div>

          <SectionTitle>출전 영웅</SectionTitle>
          <div className="flex items-center gap-3 rounded-xl border border-amber-200/25 p-2.5" style={{ background: "linear-gradient(90deg,rgba(60,40,10,0.5),rgba(10,8,16,0.6))" }}>
            <span className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-[#0b0f1c]" style={{ border: `2px solid ${c ? GRADE_COL[c.grade].c : "#94a3b8"}` }}>
              <EmblemArt src={charEmblem(heroId)} className="h-full w-full" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-lg font-black text-amber-100">{heroName}</div>
              {hr && <div className="text-[11px] font-bold" style={{ color: hrLv ? hr.color : "#64748b" }}>{hr.glyph} {hr.name} {hrLv ? `Lv.${hrLv}` : "(미각인)"}</div>}
            </div>
            <div className="hidden text-right text-[11px] font-bold leading-4 sm:block">
              {RUNES.filter((x) => progress.runes[x.id]).slice(0, 3).map((x) => <div key={x.id} style={{ color: x.color }}>{x.stat} {x.fmt(runeTotal(progress, x.id))}</div>)}
            </div>
          </div>
          <MmoButton variant="green" pulse onClick={onStart} className="mt-4 w-full py-4 text-xl tracking-[0.08em]">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden><path d="M7 4l13 8-13 8z" /></svg>
            던전 입장
          </MmoButton>

          <SectionTitle>최근 도전 기록</SectionTitle>
          {recent.length === 0 ? <div className="py-3 text-center text-xs font-bold text-slate-500">아직 도전 기록이 없습니다</div> : (
            <div className="space-y-1">
              {recent.map((r) => {
                const t = SURV_TIERS[tierOf(r.time)], best = r.time === progress.bestSurvival;
                return (
                  <div key={r.at} className="grid grid-cols-[2.2rem_1fr_auto_auto_auto] items-center gap-3 rounded-md border border-white/5 bg-black/30 px-2 py-1.5 text-xs">
                    <span className="h-7 w-7 overflow-hidden rounded border border-white/20 bg-[#0b0f1c]">
                      <EmblemArt src={charEmblem(r.charId)} className="h-full w-full" />
                    </span>
                    <span className="min-w-0 truncate font-black text-slate-200">{r.charName}{best && <span className="ml-1.5 rounded bg-amber-400/90 px-1 text-[9px] text-stone-900">BEST</span>}</span>
                    <span className="font-black" style={{ color: t.color }}>{t.name}</span>
                    <span className="font-bold tabular-nums text-slate-400">W{r.chapter} · {r.kills.toLocaleString()}킬</span>
                    <span className="w-12 text-right font-black tabular-nums text-emerald-200">{fmtTime(r.time)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </MmoWindow>

        {/* 생존 랭킹 */}
        <MmoWindow title="생존 랭킹" accent="#ffc24a">
          {top.length === 0 ? <div className="py-10 text-center text-sm font-bold text-slate-500">첫 번째 기록의<br />주인공이 되세요</div> : (
            <div className="space-y-1">
              {top.map((r, i) => {
                const t = tierOf(r.time);
                return (
                  <div key={r.username} className="flex items-center gap-2 rounded-lg border border-white/5 bg-black/30 px-2 py-1.5">
                    <span className="w-6 text-center text-sm font-black" style={{ color: MEDAL[i]?.text ?? "#94a3b8", textShadow: i < 3 ? `0 0 8px ${MEDAL[i].glow}` : undefined }}>{i + 1}</span>
                    <span className="h-8 w-8 shrink-0 overflow-hidden rounded-md border border-white/20 bg-[#0b0f1c]">
                      <EmblemArt src={charEmblem(r.charId)} className="h-full w-full" />
                    </span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-black text-slate-100">{r.displayName}</span><span className="block text-[10px] font-bold" style={{ color: SURV_TIERS[t].color }}>{SURV_TIERS[t].name} · W{r.chapter}</span></span>
                    <span className="text-sm font-black tabular-nums text-emerald-200">{fmtTime(r.time)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </MmoWindow>
      </div>
      <div className="relative z-10 mt-6"><BackButton onBack={onBack} /></div>
    </section>
  );
}

function ItemSlot({ icon, label, color }: { icon: React.ReactNode; label: string; color: string }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <span className="relative flex h-14 w-14 items-center justify-center rounded-lg" style={{ background: `radial-gradient(circle at 50% 35%, ${color}40, #08060c 75%)`, border: `2px solid ${color}aa`, boxShadow: `inset 0 0 12px ${color}55, 0 0 0 1px #000, 0 0 10px ${color}44` }}>
        <span className="pointer-events-none absolute inset-x-1 top-1 h-1/3 rounded-t bg-gradient-to-b from-white/20 to-transparent" />
        {icon}
      </span>
      <span className="text-[10px] font-black text-slate-300">{label}</span>
    </div>
  );
}

function TierCrest({ tier, className = "" }: { tier: number; className?: string }) {
  const t = SURV_TIERS[tier], id = `tc${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <svg viewBox="0 0 120 136" className={className} style={{ filter: `drop-shadow(0 0 10px ${t.glow})` }} aria-hidden>
      <defs>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="0.35" stopColor={t.color} /><stop offset="0.7" stopColor="#1a1020" /><stop offset="1" stopColor={t.color} /></linearGradient>
        <radialGradient id={`${id}g`} cx="0.4" cy="0.35"><stop offset="0" stopColor="#fff" /><stop offset="0.35" stopColor={t.color} /><stop offset="1" stopColor="#0a0612" /></radialGradient>
      </defs>
      {tier >= 3 && <>{/* 날개 */}
        <path d="M22 50 C4 44 0 26 6 14 C12 30 20 34 30 36 Z" fill={`url(#${id}m)`} opacity="0.9" />
        <path d="M98 50 C116 44 120 26 114 14 C108 30 100 34 90 36 Z" fill={`url(#${id}m)`} opacity="0.9" />
      </>}
      {tier >= 5 && <path d="M40 22 L48 6 L60 18 L72 6 L80 22 Z" fill="#ffe08a" stroke="#5a3606" strokeWidth="1.5" strokeLinejoin="round" />}
      <path d="M60 20 L100 34 L96 84 C92 104 76 118 60 128 C44 118 28 104 24 84 L20 34 Z" fill="#000" opacity="0.6" />
      <path d="M60 22 L97 35 L93 83 C89 101 75 114 60 124 C45 114 31 101 27 83 L23 35 Z" fill={`url(#${id}m)`} stroke="#120a02" strokeWidth="2" />
      <path d="M60 32 L87 42 L84 81 C81 95 71 105 60 113 C49 105 39 95 36 81 L33 42 Z" fill="#0c0814" stroke={t.color} strokeWidth="1.2" opacity="0.95" />
      <path d="M60 46 L74 70 L60 96 L46 70 Z" fill={`url(#${id}g)`} stroke="#fff" strokeWidth="1" />
      <path d="M60 46 L67 70 L60 70 Z" fill="#fff" opacity="0.5" />
      {Array.from({ length: Math.min(tier + 1, 6) }, (_, i) => <circle key={i} cx={60 - (Math.min(tier + 1, 6) - 1) * 4.5 + i * 9} cy="106" r="2.4" fill="#fff" opacity="0.85" />)}
    </svg>
  );
}

function Hourglass({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden style={{ filter: "drop-shadow(0 0 14px rgba(46,232,106,0.65))" }}>
      <defs>
        <linearGradient id="hgG2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff0bd" /><stop offset="0.5" stopColor="#c9963a" /><stop offset="1" stopColor="#6e4f14" /></linearGradient>
        <linearGradient id="hgS2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff6c0" /><stop offset="1" stopColor="#e0a020" /></linearGradient>
      </defs>
      <path d="M40 22 H80 C80 44 64 52 62 60 C64 68 80 76 80 98 H40 C40 76 56 68 58 60 C56 52 40 44 40 22 Z" fill="rgba(180,255,210,0.14)" stroke="#bfffd8" strokeWidth="1.5" />
      <path className="mmoBreath" d="M46 32 H74 C72 44 63 50 60 56 C57 50 48 44 46 32 Z" fill="url(#hgS2)" />
      <path className="mmoBreath" d="M44 96 C46 84 54 80 60 78 C66 80 74 84 76 96 Z" fill="url(#hgS2)" />
      <rect className="mmoBreath" x="59" y="56" width="2" height="24" fill="#ffe08a" />
      <rect x="30" y="13" width="60" height="10" rx="3" fill="url(#hgG2)" stroke="#3a2406" />
      <rect x="30" y="97" width="60" height="10" rx="3" fill="url(#hgG2)" stroke="#3a2406" />
      <rect x="34" y="22" width="4.5" height="76" fill="url(#hgG2)" /><rect x="81.5" y="22" width="4.5" height="76" fill="url(#hgG2)" />
      <circle cx="60" cy="18" r="2.6" fill="#2ee86a" /><circle cx="60" cy="102" r="2.6" fill="#2ee86a" />
    </svg>
  );
}
