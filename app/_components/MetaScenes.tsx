"use client";

// 메인 메뉴의 메타 화면: 룬 각인소 · 명예의 전당(랭킹) · 오래 생존하기(무한 던전)
// 톤: 뽑기·스테이지 선택과 같은 "배경 일러스트 + 절제된 흑철 창". 글로우·파티클·회전 연출 없음.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { menuAudio } from "@/lib/game/menuAudio";
import {
  RUNES, RUNE_MAX, RUNE_BY_ID, BOARDS, HERO_RUNES, HERO_RUNE_MAX, HERO_RUNE_BY_CHAR, HERO_STAT, SURV_TIERS, RUNE_SKILL_LV,
  runeCost, heroRuneCost, runeTotal, runeChance, leaderboard, boardValue, loadRanking, fetchRanking, runePower, tierOf, runeSkillTier, survTierName,
  type Progress, type RuneId, type RuneDef, type Board, type RankRecord,
} from "@/lib/game/progress3d";
import { t, tj } from "@/lib/i18n";
import type { SaveData } from "@/lib/game/save3d";
import { upgradeRune, claimTier } from "@/lib/game/actions";
import { challengeFor, BRACKETS, bracketOf, type WeeklyStatus } from "@/lib/game/weekly";
import { weekKey, shiftWeek, weekStartMs, msToNextWeek, fmtRemain } from "@/lib/game/quest";
import { useNow, remainText, RewardList } from "./questUi";
import { WeeklyChallengeCard, WeeklyChallengeModal, RankCoin } from "./WeeklyScenes";
import { CHARACTERS, charEmblem, type Grade } from "@/lib/game/content3d";
import {
  UI, TITLE_FONT, SceneBackdrop, SceneTitle, Panel, SubHead, Btn, BackBtn, Tabs, ResChip, Slot, UiStyles, EmblemArt,
  IconLock, IconSkull, IconBolt, IconHourglass, IconTicket, IconMedal, IconSwords, IconCrown, ShardIcon, CoinIcon,
} from "./mmoUi";

/** 전체 유저 랭킹(서버) — 캐시로 먼저 그리고, 서버 응답이 오면 갱신 */
function useRanking(): RankRecord[] {
  const [all, setAll] = useState<RankRecord[]>(() => loadRanking());
  useEffect(() => { let alive = true; void fetchRanking().then((r) => { if (alive) setAll([...r]); }); return () => { alive = false; }; }, []);
  return all;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const fmtDate = (t: number) => { const d = new Date(t); return `${d.getMonth() + 1}.${String(d.getDate()).padStart(2, "0")}`; };
// 등급색 — 원색 대신 한 톤 눌러서 글자에만 사용
const GRADE_COL: Record<Grade, { c: string; name: string }> = {
  common: { c: "#b9c0c8", name: t("일반") }, epic: { c: "#b79be0", name: t("에픽") }, legendary: { c: "#e0b862", name: t("레전드") }, mythic: { c: "#e07a78", name: t("신화") },
};
const charOf = (id: string) => CHARACTERS.find((c) => c.id === id);
// 1~3위 표식(금·은·동, 무광)
const MEDAL = ["#d9b46a", "#b9c0c8", "#c08a5a"];

// ═════════════════════════════════ 룬 각인소 ═════════════════════════════════
const COMMON_RARITY = (lv: number) => lv >= 10 ? { n: t("전설"), c: "#e0b862" } : lv >= 7 ? { n: t("영웅"), c: "#b79be0" } : lv >= 4 ? { n: t("희귀"), c: "#8ab4dc" } : lv >= 1 ? { n: t("고급"), c: "#a9d38c" } : { n: t("미각인"), c: UI.faint };
const HERO_RARITY = (lv: number) => lv >= 5 ? { n: t("신화"), c: "#e07a78" } : lv >= 3 ? { n: t("전설"), c: "#e0b862" } : lv >= 1 ? { n: t("영웅"), c: "#b79be0" } : { n: t("미각인"), c: UI.faint };

type Pick = { kind: "common"; id: RuneId } | { kind: "hero"; id: string };
const ROMAN = ["I", "II", "III", "IV", "V"];
/** 공용 룬이 lv 에 막 도달했을 때 스킬 변화 문구(해금·강화) — 아니면 "" */
function skillNote(id: RuneId, lv: number): string {
  const tier = runeSkillTier(lv); if (!tier || runeSkillTier(lv - 1) === tier) return "";
  const s = RUNE_BY_ID[id].skill;
  return tier === 1 ? t("「{name}」 해금", { name: s.name }) : t("「{name}」 {tier}단계", { name: s.name, tier: ROMAN[tier - 1] });
}

export function RuneScene({ progress, save, onChange, onBack }: { progress: Progress; save: SaveData; onChange: (p: Progress, s: SaveData) => void; onBack: () => void }) {
  const [tab, setTab] = useState<"common" | "hero">("common");
  const [common, setCommon] = useState<RuneId>("might");
  const [hero, setHero] = useState<string>(save.selected);
  const [fx, setFx] = useState({ n: 0, err: "", ek: 0 });
  // 각인 연출: charge(기운 모으기 1초) → success/fail(결과 1.9초) → null
  const [forge, setForge] = useState<ForgeState | null>(null);
  const timers = useRef<number[]>([]);
  useEffect(() => () => { timers.current.forEach((id) => window.clearTimeout(id)); }, []);
  const pick: Pick = tab === "common" ? { kind: "common", id: common } : { kind: "hero", id: hero };
  const pickColor = pick.kind === "common" ? RUNE_BY_ID[pick.id].color : HERO_RUNE_BY_CHAR[pick.id]?.color ?? UI.gold;

  const busy = useRef(false); // 서버 응답 대기 중 연타 방지
  const doUpgrade = async () => {
    if (forge || busy.current) return; // 연출 중 연타 방지
    busy.current = true;
    const out = await upgradeRune(pick.kind, pick.id).finally(() => { busy.current = false; });
    if (!out.ok) { setFx((f) => ({ ...f, err: out.reason, ek: f.ek + 1 })); return; }
    // 결과는 이미 정해졌지만(저장 완료), 화면 반영은 기운 모으기 연출 뒤에 — 결과를 미리 보여주지 않기 위해
    const n = fx.n + 1, color = pickColor;
    const note = pick.kind === "common" && out.success ? skillNote(pick.id, out.level) : ""; // 각인 Lv 4·7·10 — 룬 스킬 해금·강화
    setFx((f) => ({ ...f, err: "" }));
    setForge({ phase: "charge", n, color, level: out.level, chance: out.chance, pity: out.pityGained, note });
    menuAudio.ui("charge");
    timers.current.push(window.setTimeout(() => {
      onChange(out.progress, out.save);
      setFx((f) => ({ ...f, n }));
      setForge((s) => s && { ...s, phase: out.success ? "success" : "fail" });
      if (out.success) { menuAudio.ui("levelUp"); menuAudio.ui("chime"); }
      else { menuAudio.ui("thud"); menuAudio.ui("metalHit"); }
    }, 1000));
    timers.current.push(window.setTimeout(() => setForge(null), 2900));
  };

  return (
    <section className="relative z-10 flex w-full max-w-[1280px] flex-1 flex-col items-center gap-4 pb-4">
      <UiStyles />
      <SceneBackdrop img="/ui/gacha-bg.jpg" />
      <SceneTitle title={t("룬 각인소")} desc={t("룬 조각과 골드로 룬을 새겨 모든 영웅의 능력치를 영구히 올립니다. 각인 Lv 4·7·10에서 룬 스킬이 깨어납니다.")} />

      <div className="relative z-10 w-full">
        {/* 탭 + 재화 */}
        <div className="flex flex-wrap items-end justify-between gap-2">
          <Tabs value={tab} onChange={setTab} tabs={[{ id: "common", label: t("공용 룬") }, { id: "hero", label: t("영웅 전용 룬") }]} />
          <div className="flex flex-wrap items-center gap-1.5 pb-1.5">
            <ResChip icon={<IconSwords className="h-4 w-4" />} label={t("룬 전투력")} value={runePower(progress).toLocaleString()} />
            <ResChip icon={<ShardIcon className="h-4 w-4" />} label={t("룬 조각")} value={progress.shards.toLocaleString()} />
            <ResChip icon={<CoinIcon className="h-4 w-4" />} label={t("골드")} value={save.gold.toLocaleString()} />
          </div>
        </div>

        <div key={tab} className="uiIn grid w-full grid-cols-1 gap-3 lg:grid-cols-[290px_minmax(0,1fr)_340px]">
          {tab === "common" ? (
            <>
              <Panel title={t("룬 목록")} className="order-2 lg:order-1">
                <div className="space-y-[3px]">
                  {RUNES.map((r) => {
                    const lv = progress.runes[r.id], on = r.id === common, rar = COMMON_RARITY(lv);
                    return (
                      <ListRow key={r.id} on={on} onClick={() => setCommon(r.id)}>
                        <span className="w-9 shrink-0"><RuneGem color={r.color} glyph={r.glyph} level={lv} max={RUNE_MAX} small /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-bold" style={{ color: lv ? rar.c : UI.dim }}>{r.name}</span>
                          <Pips n={lv} max={RUNE_MAX} marks={RUNE_SKILL_LV} />
                        </span>
                        <span className="text-[12px] font-bold tabular-nums" style={{ color: UI.dim }}>{lv}/{RUNE_MAX}</span>
                      </ListRow>
                    );
                  })}
                </div>
                <SubHead className="!mt-4">{t("각인 효과 합계")}</SubHead>
                <div className="grid grid-cols-1 gap-px text-[12px] font-bold">
                  {RUNES.map((x) => (
                    <div key={x.id} className="flex justify-between px-1 py-[3px]"><span style={{ color: UI.dim }}>{x.stat}</span><span className="tabular-nums" style={{ color: progress.runes[x.id] ? UI.good : UI.faint }}>{progress.runes[x.id] ? x.fmt(runeTotal(progress, x.id)) : "-"}</span></div>
                  ))}
                </div>
                <SubHead className="!mt-4">{t("룬 스킬")}</SubHead>
                <div className="grid grid-cols-1 gap-px text-[12px] font-bold">
                  {RUNES.map((x) => {
                    const tier = runeSkillTier(progress.runes[x.id]);
                    return (
                      <div key={x.id} className="flex justify-between gap-2 px-1 py-[3px]">
                        <span className="truncate" style={{ color: tier ? x.color : UI.faint }}>{x.skill.name}</span>
                        <span className="shrink-0 tabular-nums" style={{ color: tier ? UI.good : UI.faint }}>{tier ? `${ROMAN[tier - 1]} · ${x.skill.short(x.skill.tiers[tier - 1])}` : t("Lv.{n} 해금", { n: RUNE_SKILL_LV[0] })}</span>
                      </div>
                    );
                  })}
                </div>
              </Panel>
              <div className={`relative order-1 flex items-center justify-center lg:order-2 ${forgeShake(forge)}`}>
                <RuneBoard progress={progress} sel={common} onSel={(id) => { if (!forge) setCommon(id); }} fx={forge?.phase === "success" ? fx.n : 0} />
                {forge && <ForgeFx state={forge} />}
              </div>
            </>
          ) : (
            <>
              <Panel title={t("영웅 선택")} className="order-2 lg:order-1">
                <div className="grid grid-cols-5 gap-1.5 lg:grid-cols-1 lg:gap-[3px]">
                  {HERO_RUNES.map((h) => {
                    const c = charOf(h.charId); if (!c) return null;
                    const owned = save.owned.includes(h.charId), on = h.charId === hero, lv = progress.heroRunes[h.charId] ?? 0, g = GRADE_COL[c.grade];
                    return (
                      <ListRow key={h.charId} on={on} onClick={() => { if (!forge) setHero(h.charId); }} title={t(c.name)}>
                        <Slot size={36} color={g.c} dim={!owned}>
                          <EmblemArt src={charEmblem(h.charId)} className="h-full w-full" />
                          {!owned && <span className="absolute inset-0 flex items-center justify-center"><IconLock className="h-4 w-4" /></span>}
                        </Slot>
                        <span className="hidden min-w-0 flex-1 lg:block">
                          <span className="block truncate text-[13px] font-bold" style={{ color: owned ? UI.text : UI.faint }}>{t(c.name)}{save.selected === h.charId && <span className="ml-1.5 text-[10px]" style={{ color: UI.gold }}>{t("출전")}</span>}</span>
                          <span className="block truncate text-[11px]" style={{ color: owned && lv ? UI.dim : UI.faint }}>{h.name}</span>
                        </span>
                        <span className="hidden shrink-0 gap-[3px] pr-1 lg:flex">{Array.from({ length: HERO_RUNE_MAX }, (_, i) => <span key={i} className="h-1.5 w-1.5 rotate-45" style={{ background: i < lv ? UI.gold : "rgba(255,255,255,0.1)" }} />)}</span>
                      </ListRow>
                    );
                  })}
                </div>
                <p className="mt-3 text-[11px] leading-4" style={{ color: UI.dim }}>{t("영웅 전용 룬은 해당 영웅으로 플레이할 때만 적용됩니다. 보유한 영웅만 각인할 수 있습니다.")}</p>
              </Panel>
              <div className={`relative order-1 flex items-center justify-center lg:order-2 ${forgeShake(forge)}`}>
                <HeroShowcase charId={hero} lv={progress.heroRunes[hero] ?? 0} owned={save.owned.includes(hero)} fx={forge?.phase === "success" ? fx.n : 0} />
                {forge && <ForgeFx state={forge} cy="36%" />}
              </div>
            </>
          )}

          <div className="order-3">
            <RuneTooltip pick={pick} progress={progress} save={save} onUpgrade={doUpgrade} err={fx.err} errKey={fx.ek} forge={forge} />
          </div>
        </div>
      </div>

      <div className="relative z-10 mt-1"><BackBtn onClick={onBack} /></div>
    </section>
  );
}

// ───────────────────────── 각인 연출 ─────────────────────────
type ForgeState = { phase: "charge" | "success" | "fail"; n: number; color: string; level: number; chance: number; pity: number; note?: string };
/** 연출 단계별로 각인석(원판/초상) 전체를 흔드는 클래스 */
const forgeShake = (f: ForgeState | null) => (!f ? "" : f.phase === "charge" ? "forgeTremble" : f.phase === "fail" ? "forgeShakeHard" : "forgeBump");

/** 각인 연출 오버레이 — 원판/초상 위에 겹친다. cy = 연출 중심 세로 위치 */
function ForgeFx({ state, cy = "50%" }: { state: ForgeState; cy?: string }) {
  const C = state.color;
  // 파티클 배치는 연출 1회마다 고정(리렌더 때 흔들리지 않게)
  const parts = useMemo(() => {
    const rnd = (i: number, k: number) => { const x = Math.sin(state.n * 97.13 + i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
    return Array.from({ length: 18 }, (_, i) => ({ a: (i / 18) * 360 + rnd(i, 1) * 14, d: 0.6 + rnd(i, 2) * 0.6, s: 3 + rnd(i, 3) * 4, t: rnd(i, 4) * 0.25, x: (rnd(i, 5) - 0.5) * 2 }));
  }, [state.n]);
  const center: React.CSSProperties = { left: "50%", top: cy };
  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-visible" aria-live="polite">
      <style>{FORGE_CSS}</style>
      {state.phase === "charge" && <>
        <span className="forgeGlow absolute h-[62%] w-[62%] rounded-full" style={{ ...center, background: `radial-gradient(circle, ${C}aa, ${C}33 45%, transparent 70%)` }} />
        {[0, 0.17, 0.34].map((d) => <span key={d} className="forgeConverge absolute h-[72%] w-[72%] rounded-full" style={{ ...center, border: `2px solid ${C}`, boxShadow: `0 0 12px ${C}`, animationDelay: `${d}s` }} />)}
        {parts.slice(0, 12).map((p, i) => <span key={i} className="forgeMote absolute rounded-full" style={{ ...center, width: p.s, height: p.s, background: "#fff", boxShadow: `0 0 8px 2px ${C}`, ["--a" as string]: `${p.a}deg`, ["--r" as string]: `${120 + p.d * 90}px`, animationDelay: `${p.t}s` }} />)}
      </>}

      {state.phase === "success" && <>
        <span className="forgeFlash absolute h-[120%] w-[120%] rounded-full" style={{ ...center, background: `radial-gradient(circle, #fff 0%, ${C} 22%, ${C}55 45%, transparent 68%)` }} />
        {[0, 0.16].map((d) => <span key={d} className="forgeRing absolute h-[40%] w-[40%] rounded-full" style={{ ...center, border: `3px solid ${C}`, boxShadow: `0 0 24px ${C}, inset 0 0 18px ${C}`, animationDelay: `${d}s` }} />)}
        {Array.from({ length: 12 }, (_, i) => (
          // 크기 0 회전 축(중심) 안에 막대를 세워, 막대 밑동이 정확히 중심에서 뻗어 나가게
          <span key={i} className="absolute h-0 w-0" style={{ ...center, transform: `rotate(${i * 30 + 15}deg)` }}>
            <span className="forgeRay absolute bottom-0 -left-[2.5px] h-[min(46vw,230px)] w-[5px]" style={{ background: `linear-gradient(0deg, transparent, ${C} 30%, #fff 85%, transparent)`, animationDelay: `${(i % 3) * 0.04}s` }} />
          </span>
        ))}
        {parts.map((p, i) => <span key={i} className="forgeSpark absolute rounded-full" style={{ ...center, width: p.s, height: p.s, background: "#fff6d8", boxShadow: `0 0 10px 3px ${C}`, ["--a" as string]: `${p.a}deg`, ["--r" as string]: `${150 + p.d * 130}px`, animationDelay: `${p.t * 0.5}s` }} />)}
        <ForgeBanner title={t("각인 성공")} sub={`Lv.${state.level - 1} → Lv.${state.level}${state.note ? ` · ${state.note}` : ""}`} tone="success" cy={cy} />
      </>}

      {state.phase === "fail" && <>
        <span className="forgeFlash absolute h-[110%] w-[110%] rounded-full" style={{ ...center, background: "radial-gradient(circle, rgba(150,30,20,0.85) 0%, rgba(80,10,8,0.6) 35%, transparent 68%)" }} />
        <svg viewBox="0 0 100 100" className="forgeCrack absolute h-[70%] w-[70%]" style={center} aria-hidden>
          {CRACKS.map((d, i) => <g key={i}><path d={d} fill="none" stroke="#0c0604" strokeWidth="1.6" strokeLinejoin="bevel" pathLength={1} /><path d={d} fill="none" stroke="rgba(255,120,80,0.55)" strokeWidth="0.4" strokeLinejoin="bevel" pathLength={1} transform="translate(0.5 0.5)" /></g>)}
        </svg>
        {parts.slice(0, 16).map((p, i) => <span key={i} className="forgeDust absolute rounded-[1px]" style={{ ...center, width: p.s, height: p.s, background: i % 3 ? "#6b645a" : "#8a8276", ["--dx" as string]: `${p.x * 90}px`, ["--sx" as string]: `${p.x * 40}px`, animationDelay: `${p.t}s`, animationDuration: `${1 + p.d * 0.5}s` }} />)}
        <ForgeBanner title={t("각인 실패")} sub={t("장인의 기운 +{p}% · 다음 확률 {n}%", { p: state.pity, n: Math.min(100, state.chance + state.pity) })} tone="fail" cy={cy} />
      </>}
    </div>
  );
}

/** 결과 석판 — 원판 한가운데에 쾅 하고 내려앉는다 */
function ForgeBanner({ title, sub, tone, cy }: { title: string; sub: string; tone: "success" | "fail"; cy: string }) {
  const ok = tone === "success";
  return (
    <div className="forgeBanner absolute flex flex-col items-center" style={{ left: "50%", top: cy }}>
      <div className="p-[3px]" style={{ clipPath: BANNER_CLIP, background: ok ? "linear-gradient(180deg,#f0d49a,#8a6a3a 45%,#3a2810 55%,#c9a45c)" : "linear-gradient(180deg,#8a5a50,#3a1a14 50%,#6a3a30)" }}>
        <div className="px-10 py-2" style={{ clipPath: BANNER_CLIP, backgroundColor: ok ? "#4a4741" : "#2e2522", backgroundImage: ok ? "linear-gradient(180deg,#6a665e,#3a3732)" : "linear-gradient(180deg,#4a3a36,#241a18)", boxShadow: "inset 0 2px 0 rgba(255,255,255,0.12)" }}>
          <div className="whitespace-nowrap text-3xl tracking-[0.14em]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: ok ? "#ffe6a8" : "#e0a090", textShadow: ok ? "0 -1px 0 #000, 0 0 14px rgba(255,210,120,0.7), 0 2px 3px #000" : "0 -1px 0 #000, 0 2px 3px #000" }}>{title}</div>
        </div>
      </div>
      <div className="mt-1.5 whitespace-nowrap rounded-[2px] px-3 py-1 text-[13px] font-bold" style={{ background: "rgba(8,6,5,0.85)", border: `1px solid ${ok ? "#8a6a3a" : "#6a3a30"}`, color: ok ? "#f1ddb0" : "#d8a898" }}>{sub}</div>
    </div>
  );
}
const BANNER_CLIP = "polygon(16px 0, calc(100% - 16px) 0, 100% 50%, calc(100% - 16px) 100%, 16px 100%, 0 50%)";
// 금 간 자국(원판 중심에서 바깥으로 갈라짐)
const CRACKS = [
  "M50 50 L57 43 L61 44 L68 35 L74 33 L82 22",
  "M50 50 L44 41 L46 35 L39 27 L36 16",
  "M50 50 L41 53 L33 50 L26 56 L15 57",
  "M50 50 L53 59 L49 66 L54 74 L52 86",
  "M50 50 L60 54 L66 62 L76 63 L84 71",
  "M61 44 L64 51 L71 52",
  "M33 50 L30 43 L24 41",
];
const FORGE_CSS = `
.forgeGlow,.forgeConverge,.forgeMote,.forgeFlash,.forgeRing,.forgeSpark,.forgeCrack,.forgeDust,.forgeBanner{transform:translate(-50%,-50%)}
@keyframes forgeGlow{0%{opacity:0;transform:translate(-50%,-50%) scale(.5)}100%{opacity:1;transform:translate(-50%,-50%) scale(1.05)}}
.forgeGlow{animation:forgeGlow 1s ease-in both}
@keyframes forgeConverge{0%{opacity:0;transform:translate(-50%,-50%) scale(1.7)}40%{opacity:.9}100%{opacity:0;transform:translate(-50%,-50%) scale(.2)}}
.forgeConverge{animation:forgeConverge .5s ease-in infinite both}
@keyframes forgeMote{0%{opacity:0;transform:translate(-50%,-50%) rotate(var(--a)) translateY(calc(var(--r) * -1))}20%{opacity:1}100%{opacity:0;transform:translate(-50%,-50%) rotate(var(--a)) translateY(0)}}
.forgeMote{animation:forgeMote .75s cubic-bezier(.5,0,.9,.6) infinite both}
@keyframes forgeFlash{0%{opacity:1;transform:translate(-50%,-50%) scale(.5)}100%{opacity:0;transform:translate(-50%,-50%) scale(1.25)}}
.forgeFlash{animation:forgeFlash .75s ease-out both}
@keyframes forgeRing{0%{opacity:1;transform:translate(-50%,-50%) scale(.2)}100%{opacity:0;transform:translate(-50%,-50%) scale(2.6)}}
.forgeRing{animation:forgeRing .9s cubic-bezier(.15,.7,.3,1) both}
@keyframes forgeRay{0%{opacity:0;transform:scaleY(.1)}25%{opacity:1}100%{opacity:0;transform:scaleY(1.25)}}
.forgeRay{transform-origin:50% 100%;animation:forgeRay .8s ease-out both}
@keyframes forgeSpark{0%{opacity:1;transform:translate(-50%,-50%) rotate(var(--a)) translateY(0)}100%{opacity:0;transform:translate(-50%,-50%) rotate(var(--a)) translateY(calc(var(--r) * -1))}}
.forgeSpark{animation:forgeSpark 1s cubic-bezier(.1,.8,.3,1) both}
@keyframes forgeCrack{0%{opacity:1}80%{opacity:1}100%{opacity:0}}
.forgeCrack{animation:forgeCrack 1.9s ease-in both}
.forgeCrack path{stroke-dasharray:1;stroke-dashoffset:1;animation:forgeDraw .28s ease-out forwards}
@keyframes forgeDraw{to{stroke-dashoffset:0}}
@keyframes forgeDust{0%{opacity:0;transform:translate(calc(-50% + var(--sx)),-50%)}15%{opacity:1}100%{opacity:0;transform:translate(calc(-50% + var(--dx)),140px) rotate(160deg)}}
.forgeDust{animation:forgeDust 1.2s cubic-bezier(.4,0,.9,.6) both}
@keyframes forgeBanner{0%{opacity:0;transform:translate(-50%,-50%) scale(1.8)}14%{opacity:1;transform:translate(-50%,-50%) scale(.94)}22%{transform:translate(-50%,-50%) scale(1.03)}30%,82%{opacity:1;transform:translate(-50%,-50%) scale(1)}100%{opacity:0;transform:translate(-50%,-56%) scale(1)}}
.forgeBanner{animation:forgeBanner 1.9s ease-out both}
@keyframes forgeTremble{0%,100%{transform:translate(0,0)}25%{transform:translate(1.5px,-1px)}50%{transform:translate(-1.5px,1px)}75%{transform:translate(1px,1.5px)}}
.forgeTremble{animation:forgeTremble .08s linear infinite}
@keyframes forgeShakeHard{0%,100%{transform:translate(0,0)}15%{transform:translate(-10px,3px) rotate(-1deg)}30%{transform:translate(9px,-2px) rotate(1deg)}45%{transform:translate(-7px,2px)}60%{transform:translate(5px,-1px)}75%{transform:translate(-3px,0)}}
.forgeShakeHard{animation:forgeShakeHard .45s ease-out both}
@keyframes forgeBump{0%{transform:scale(1)}30%{transform:scale(1.04)}100%{transform:scale(1)}}
.forgeBump{animation:forgeBump .35s ease-out both}
@media (prefers-reduced-motion: reduce){.forgeTremble,.forgeShakeHard,.forgeBump,.forgeConverge,.forgeMote{animation:none}}
`;

/** 성공 확률 막대 — 기본 확률(청동) + 장인의 기운(밝은 금) */
function ChanceBar({ base, bonus }: { base: number; bonus: number }) {
  const total = Math.min(100, base + bonus);
  return (
    <>
      <SubHead>{t("성공 확률")}</SubHead>
      <div className="flex items-center gap-2">
        <div className="relative h-3 flex-1 overflow-hidden rounded-[2px] border" style={{ borderColor: "#4a3c28", background: "#0a0806" }}>
          <div className="absolute inset-y-0 left-0" style={{ width: `${base}%`, background: "linear-gradient(180deg,#b8955a,#6e5228)" }} />
          {bonus > 0 && <div className="absolute inset-y-0" style={{ left: `${base}%`, width: `${Math.min(100 - base, bonus)}%`, background: "linear-gradient(180deg,#ffe6a8,#d6a84a)" }} />}
        </div>
        <span className="w-11 text-right text-[15px] font-bold tabular-nums" style={{ color: total >= 70 ? UI.good : total >= 40 ? UI.text : UI.bad }}>{total}%</span>
      </div>
      <div className="mt-1 flex justify-between text-[11px]">
        <span style={{ color: UI.dim }}>{t("기본 {n}%", { n: base })}</span>
        {bonus > 0 ? <span style={{ color: "#f1ddb0" }}>{t("장인의 기운 +{n}%", { n: bonus })}</span> : <span style={{ color: UI.faint }}>{t("실패 시 재료 소모 · 장인의 기운 누적")}</span>}
      </div>
    </>
  );
}

/** 목록 한 줄 — 선택 시 왼쪽 청동 막대 + 옅은 바탕 */
function ListRow({ on, onClick, title, children }: { on: boolean; onClick: () => void; title?: string; children: React.ReactNode }) {
  return (
    <button onClick={onClick} title={title}
      className="relative flex w-full items-center gap-2.5 rounded-[2px] px-2 py-1.5 text-left transition hover:bg-white/[0.04] max-lg:flex-col max-lg:p-1"
      style={on ? { background: "linear-gradient(90deg,rgba(214,183,122,0.16),rgba(214,183,122,0.03))", boxShadow: "inset 0 0 0 1px rgba(214,183,122,0.25)" } : undefined}>
      {on && <span aria-hidden className="absolute inset-y-1 left-0 w-[2px]" style={{ background: UI.gold }} />}
      {children}
    </button>
  );
}
// marks: 룬 스킬이 깨어나는 레벨(4·7·10) 칸은 조금 높게, 닿으면 금색
function Pips({ n, max, marks }: { n: number; max: number; marks?: readonly number[] }) {
  return (
    <span className="mt-1 flex items-end gap-[2px]">
      {Array.from({ length: max }, (_, i) => {
        const mk = !!marks?.includes(i + 1), on = i < n;
        return <span key={i} className={`flex-1 ${mk ? "h-[6px]" : "h-[3px]"}`} style={{ background: on ? (mk ? UI.gold : "#b8955a") : mk ? "rgba(214,183,122,0.22)" : "rgba(255,255,255,0.08)" }} />;
      })}
    </span>
  );
}

/** 각인석 — 정적인 돌 원판에 소켓 6개. 선택한 룬만 은은하게 밝힌다 */
function RuneBoard({ progress, sel, onSel, fx }: { progress: Progress; sel: RuneId; onSel: (id: RuneId) => void; fx: number }) {
  const r = RUNE_BY_ID[sel];
  const pos = RUNES.map((_, i) => { const a = -Math.PI / 2 + (i / RUNES.length) * Math.PI * 2; return [r2(50 + Math.cos(a) * 36), r2(50 + Math.sin(a) * 36)] as const; });
  return (
    <div className="relative aspect-square w-[min(88vw,500px)]">
      <StoneDisc color={r.color} />
      <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
        {RUNES.map((x, i) => progress.runes[x.id] ? <line key={x.id} x1="50" y1="50" x2={pos[i][0]} y2={pos[i][1]} stroke={x.id === sel ? x.color : "#8a6a3a"} strokeWidth={x.id === sel ? 0.5 : 0.35} opacity={x.id === sel ? 0.7 : 0.45} /> : null)}
      </svg>
      {RUNES.map((x, i) => {
        const on = x.id === sel;
        return (
          <button key={x.id} onClick={() => onSel(x.id)} aria-label={x.name}
            className="absolute -translate-x-1/2 -translate-y-1/2 transition-transform duration-150 hover:scale-105"
            style={{ left: `${pos[i][0]}%`, top: `${pos[i][1]}%`, width: "17%" }}>
            <RuneGem color={x.color} glyph={x.glyph} level={progress.runes[x.id]} max={RUNE_MAX} active={on} />
            <span className="absolute left-1/2 top-full mt-0.5 -translate-x-1/2 whitespace-nowrap text-[12px] font-bold" style={{ color: on ? "#f1ddb0" : UI.dim, textShadow: "0 1px 2px #000, 0 0 6px #000" }}>{x.name}</span>
          </button>
        );
      })}
      <div className="pointer-events-none absolute left-1/2 top-1/2 flex w-[26%] -translate-x-1/2 -translate-y-1/2 flex-col items-center">
        <span key={fx} className={`text-[min(10vw,54px)] font-black leading-none ${fx ? "uiFlash" : ""}`} style={{ color: r.color, opacity: 0.9, textShadow: "0 2px 3px #000" }}>{r.glyph}</span>
        <span className="mt-1 text-[12px]" style={{ color: "#dcc59a", fontFamily: TITLE_FONT, fontWeight: 800, textShadow: "0 1px 2px #000" }}>{r.name}</span>
      </div>
    </div>
  );
}

/** 각인 원판 — 어두운 돌 + 가는 청동 동심원 + 새김 룬 문자(정지) */
function StoneDisc({ color }: { color: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const glyphs = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ";
  return (
    <svg viewBox="0 0 200 200" className="absolute inset-0 h-full w-full drop-shadow-[0_12px_24px_rgba(0,0,0,0.7)]" aria-hidden>
      <defs>
        <radialGradient id={`${id}s`} cx="0.5" cy="0.42"><stop offset="0" stopColor="#3a3631" /><stop offset="0.7" stopColor="#1f1c19" /><stop offset="1" stopColor="#0e0c0a" /></radialGradient>
        <radialGradient id={`${id}c`}><stop offset="0" stopColor={color} stopOpacity="0.16" /><stop offset="1" stopColor={color} stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx="100" cy="100" r="98" fill="#0a0806" />
      <circle cx="100" cy="100" r="96" fill={`url(#${id}s)`} stroke="#6b5232" strokeWidth="1.4" />
      <circle cx="100" cy="100" r="90" fill="none" stroke="#4a3a24" strokeWidth="0.6" />
      {glyphs.split("").map((g, i, arr) => { const a = (i / arr.length) * Math.PI * 2, x = r2(100 + Math.cos(a) * 83), y = r2(100 + Math.sin(a) * 83); return <text key={i} x={x} y={y} fontSize="6.5" fontWeight="700" fill="#7a6444" opacity="0.7" textAnchor="middle" dominantBaseline="central" transform={`rotate(${r2((a * 180) / Math.PI + 90)} ${x} ${y})`}>{g}</text>; })}
      <circle cx="100" cy="100" r="76" fill="none" stroke="#4a3a24" strokeWidth="0.6" />
      <circle cx="100" cy="100" r="40" fill={`url(#${id}c)`} />
      <circle cx="100" cy="100" r="31" fill="#120f0c" stroke="#6b5232" strokeWidth="1.2" />
      <circle cx="100" cy="100" r="27" fill="none" stroke="#3a2e1e" strokeWidth="0.6" />
    </svg>
  );
}

/** 룬석 — 청동 테 육각형 안에 새김 문자. 각인되면 룬 색으로 물든다(빛 번짐은 아주 약하게) */
function RuneGem({ color, glyph, level, max, active, small }: { color: string; glyph: string; level: number; max: number; active?: boolean; small?: boolean }) {
  const id = `rg${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const hex = (r: number) => Array.from({ length: 6 }, (_, i) => { const a = -Math.PI / 2 + (i / 6) * Math.PI * 2; return `${r2(50 + Math.cos(a) * r)},${r2(50 + Math.sin(a) * r)}`; }).join(" ");
  const lit = level > 0;
  return (
    <svg viewBox="0 0 100 100" className="relative block h-auto w-full overflow-visible" style={{ filter: "drop-shadow(0 3px 4px rgba(0,0,0,0.8))" }} aria-hidden>
      <defs>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d2b47c" /><stop offset="0.5" stopColor="#6e5228" /><stop offset="1" stopColor="#a8834a" /></linearGradient>
        <radialGradient id={`${id}g`} cx="0.45" cy="0.35"><stop offset="0" stopColor={lit ? color : "#3a3631"} stopOpacity={lit ? 0.55 : 1} /><stop offset="0.7" stopColor="#15120f" /><stop offset="1" stopColor="#0a0806" /></radialGradient>
      </defs>
      <polygon points={hex(47)} fill={`url(#${id}f)`} stroke={active ? "#f1ddb0" : "#140e06"} strokeWidth={active ? 2.5 : 1.2} />
      <polygon points={hex(40)} fill="#0e0b08" />
      <polygon points={hex(37)} fill={`url(#${id}g)`} />
      <text x="50" y="51" fontSize="34" fontWeight="900" textAnchor="middle" dominantBaseline="central" fill={lit ? color : "#5a554d"} style={{ filter: lit ? "brightness(1.25)" : undefined }}>{glyph}</text>
      {!small && <>
        <rect x="30" y="85" width="40" height="14" rx="2" fill="#0d0a07" stroke="#6b5232" strokeWidth="1.2" />
        <text x="50" y="92.5" fontSize="9.5" fontWeight="800" textAnchor="middle" dominantBaseline="central" fill={level >= max ? UI.gold : lit ? "#e9e1cf" : "#7a7265"}>{level >= max ? "MAX" : `Lv.${level}`}</text>
      </>}
    </svg>
  );
}

/** 영웅 전용 룬 — 철틀 초상 + 5단계 표식 */
function HeroShowcase({ charId, lv, owned, fx }: { charId: string; lv: number; owned: boolean; fx: number }) {
  const h = HERO_RUNE_BY_CHAR[charId], c = charOf(charId); if (!h || !c) return null;
  const g = GRADE_COL[c.grade];
  return (
    <div className="relative flex w-full max-w-[460px] flex-col items-center">
      <div className="relative aspect-square w-[min(70vw,300px)] p-[3px]" style={{ background: "linear-gradient(160deg,#b38c52,#3a2810 50%,#8a6a3a)", boxShadow: "0 14px 30px rgba(0,0,0,0.7)" }}>
        <div key={fx} className={`relative h-full w-full overflow-hidden ${fx ? "uiFlash" : ""}`} style={{ background: "#0c0a08", boxShadow: "inset 0 0 0 2px #120c06" }}>
          <EmblemArt src={charEmblem(charId)} dim={!owned} className="h-full w-full" />
          <span className="pointer-events-none absolute inset-0" style={{ boxShadow: "inset 0 0 40px rgba(0,0,0,0.85)" }} />
          {!owned && <div className="absolute inset-0 flex flex-col items-center justify-center"><IconLock className="h-12 w-12" /><span className="mt-1 text-xs font-bold" style={{ color: UI.text }}>{t("미보유 영웅")}</span></div>}
        </div>
        <div className="absolute -bottom-6 left-1/2 w-[26%] -translate-x-1/2"><RuneGem color={h.color} glyph={h.glyph} level={lv} max={HERO_RUNE_MAX} active small /></div>
      </div>
      <div className="mt-9 text-center">
        <div className="text-[12px] font-bold" style={{ color: g.c }}>{g.name} · {t(c.name)}</div>
        <div className="mt-0.5 text-2xl" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#ecdcb4", textShadow: "0 2px 3px #000" }}>{h.name}</div>
        <div className="text-[13px] italic" style={{ color: UI.dim }}>「{h.title}」</div>
      </div>
      <div className="mt-4 flex items-center gap-2">
        {Array.from({ length: HERO_RUNE_MAX }, (_, i) => {
          const on = i < lv;
          return (
            <div key={i} className="flex items-center gap-2">
              {i > 0 && <span className="h-px w-6" style={{ background: i <= lv - 1 ? UI.gold : UI.line }} />}
              <span className="flex h-8 w-8 rotate-45 items-center justify-center border" style={{ borderColor: on ? UI.gold : "#4a3c28", background: on ? "linear-gradient(180deg,#6a4f26,#2e2210)" : "rgba(10,9,8,0.85)" }}>
                <span className="-rotate-45 text-[11px] font-bold" style={{ color: on ? "#f1ddb0" : UI.faint, fontFamily: TITLE_FONT }}>{["I", "II", "III", "IV", "V"][i]}</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 아이템 툴팁 형식의 룬 상세 */
function RuneTooltip({ pick, progress, save, onUpgrade, err, errKey, forge }: { pick: Pick; progress: Progress; save: SaveData; onUpgrade: () => void; err: string; errKey: number; forge: ForgeState | null }) {
  let name: string, color: string, glyph: string, lv: number, max: number, type: string, lore: string, rar: { n: string; c: string };
  let lines: { label: string; cur: string; next: string }[];
  let cost: { shards: number; gold: number }, locked = false;
  if (pick.kind === "common") {
    const r = RUNE_BY_ID[pick.id]; lv = progress.runes[pick.id]; max = RUNE_MAX;
    name = r.name; color = r.color; glyph = r.glyph; type = t("공용 룬 · 모든 영웅 적용"); lore = r.desc; rar = COMMON_RARITY(lv);
    lines = [{ label: r.stat, cur: lv ? r.fmt(lv * r.per) : "-", next: lv >= max ? "MAX" : r.fmt((lv + 1) * r.per) }];
    cost = runeCost(lv);
  } else {
    const h = HERO_RUNE_BY_CHAR[pick.id], c = charOf(pick.id)!; lv = progress.heroRunes[pick.id] ?? 0; max = HERO_RUNE_MAX;
    name = h.name; color = h.color; glyph = h.glyph; type = t("영웅 전용 룬 · {name}", { name: t(c.name) }); lore = h.lore; rar = HERO_RARITY(lv);
    lines = h.stats.map((s) => ({ label: HERO_STAT[s.k].label, cur: lv ? HERO_STAT[s.k].fmt(s.per * lv) : "-", next: lv >= max ? "MAX" : HERO_STAT[s.k].fmt(s.per * (lv + 1)) }));
    cost = heroRuneCost(lv); locked = !save.owned.includes(pick.id);
  }
  const maxed = lv >= max;
  const ch = runeChance(progress, pick.kind, pick.id);
  return (
    <Panel title={t("룬 정보")} className="h-full">
      <div className="flex items-start gap-3">
        <Slot size={64} color={rar.c}><span className="w-[52px]"><RuneGem color={color} glyph={glyph} level={lv} max={max} small /></span></Slot>
        <div className="min-w-0">
          <div className="truncate text-lg font-bold" style={{ color: rar.c, fontFamily: TITLE_FONT }}>{name}</div>
          <div className="text-[11px]" style={{ color: UI.dim }}>{type}</div>
          <div className="text-[11px] font-bold" style={{ color: rar.c }}>{rar.n} · {t("각인 {lv}/{max}", { lv, max })}</div>
        </div>
      </div>
      <div className="mt-3"><Pips n={lv} max={max} marks={pick.kind === "common" ? RUNE_SKILL_LV : undefined} /></div>
      <SubHead>{t("각인 효과")}</SubHead>
      <div className="space-y-1">
        {lines.map((l) => (
          <div key={l.label} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-2 text-[13px]">
            <span style={{ color: UI.dim }}>{l.label}</span>
            <span className="font-bold tabular-nums" style={{ color: UI.text }}>{l.cur}</span>
            <span style={{ color: UI.faint }}>→</span>
            <span className="font-bold tabular-nums" style={{ color: maxed ? UI.faint : UI.good }}>{l.next}</span>
          </div>
        ))}
      </div>
      {pick.kind === "common" && <RuneSkillInfo rune={RUNE_BY_ID[pick.id]} lv={lv} />}
      <p className="mt-3 text-[12px] italic leading-5" style={{ color: "#bfae8a" }}>“{lore}”</p>
      {!maxed && <ChanceBar base={ch.base} bonus={ch.bonus} />}
      <SubHead>{t("각인 비용")}</SubHead>
      {maxed ? (
        <div className="py-1 text-center text-sm font-bold" style={{ color: UI.gold }}>{t("최대 각인 달성")}</div>
      ) : (
        <div className="space-y-1">
          <CostLine icon={<ShardIcon className="h-4 w-4" />} label={t("룬 조각")} have={progress.shards} need={cost.shards} />
          <CostLine icon={<CoinIcon className="h-4 w-4" />} label={t("골드")} have={save.gold} need={cost.gold} />
        </div>
      )}
      <Btn disabled={maxed || locked || !!forge} onClick={onUpgrade} className="mt-4 w-full py-3 text-base">
        {locked ? <><IconLock className="h-4 w-4" />{t("미보유 영웅")}</> : maxed ? t("각인 완료") : forge?.phase === "charge" ? t("각인 중…") : <>{t("룬 각인")}<span className="text-[13px] opacity-80">· {ch.total}%</span></>}
      </Btn>
      <div className="mt-2 h-5 text-center text-[13px] font-bold">
        {/* err = 서버 오류 문구(한국어 원문) → 표시할 때 번역 */}
        {err ? <span key={errKey} className="uiToast" style={{ color: UI.bad }}>{t(err)}</span>
          : forge?.phase === "success" ? <span key={`ok${forge.n}`} className="uiToast" style={{ color: UI.gold }}>{t("각인 성공 — Lv.{n} 달성", { n: forge.level })}{forge.note ? ` · ${forge.note}` : ""}</span>
          : forge?.phase === "fail" ? <span key={`ng${forge.n}`} className="uiToast" style={{ color: UI.bad }}>{t("각인 실패 — 재료가 소모되었습니다")}</span> : null}
      </div>
      {pick.kind === "common" && <p className="mt-1 text-[11px] leading-4" style={{ color: UI.faint }}>{t("룬 조각은 게임이 끝날 때 생존 시간·처치 수에 비례해 지급되며, 오래 생존하기에서 더 많이 얻습니다.")}</p>}
    </Panel>
  );
}
/** 룬 스킬 — 각인 Lv 4·7·10 에서 깨어나 강해지는 조건부 효과(I·II·III 단계) */
function RuneSkillInfo({ rune, lv }: { rune: RuneDef; lv: number }) {
  const s = rune.skill, tier = runeSkillTier(lv);
  return (
    <>
      <SubHead>{t("룬 스킬")}</SubHead>
      <div className="rounded-[2px] px-2.5 py-2" style={{ border: `1px solid ${tier ? `${rune.color}66` : "#3a3022"}`, background: tier ? `linear-gradient(90deg, ${rune.color}1f, transparent 75%)` : "rgba(10,9,8,0.5)" }}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[14px] font-bold" style={{ color: tier ? rune.color : UI.dim, fontFamily: TITLE_FONT }}>{s.name}</span>
          <span className="shrink-0 text-[11px] font-bold" style={{ color: tier ? UI.gold : UI.faint }}>{tier ? t("{tier}단계", { tier: ROMAN[tier - 1] }) : t("Lv.{n}에 해금", { n: RUNE_SKILL_LV[0] })}</span>
        </div>
        <p className="mt-1 text-[12px] leading-[18px]" style={{ color: tier ? UI.text : UI.dim }}>{s.text(s.tiers[Math.max(0, tier - 1)])}</p>
      </div>
      {/* 단계표 — 닿은 단계는 금테, 다음 단계는 옅은 테 */}
      <div className="mt-1.5 grid grid-cols-3 gap-1">
        {RUNE_SKILL_LV.map((need, i) => {
          const on = tier > i, next = tier === i;
          return (
            <div key={need} className="rounded-[2px] px-1 py-1 text-center" style={{ border: `1px solid ${on ? "#8a6a3a" : next ? "#5a4a32" : "#2e271c"}`, background: on ? "rgba(60,48,32,0.75)" : "rgba(10,9,8,0.6)" }}>
              <div className="text-[10px] font-bold" style={{ color: on ? UI.gold : next ? UI.dim : UI.faint }}>{ROMAN[i]} · Lv.{need}</div>
              <div className="text-[12px] font-bold tabular-nums" style={{ color: on ? UI.good : next ? UI.text : UI.faint }}>{s.short(s.tiers[i])}</div>
            </div>
          );
        })}
      </div>
    </>
  );
}
function CostLine({ icon, label, have, need }: { icon: React.ReactNode; label: string; have: number; need: number }) {
  const ok = have >= need;
  return (
    <div className="flex items-center gap-2 text-[13px]">
      {icon}<span style={{ color: UI.dim }}>{label}</span>
      <span className="ml-auto font-bold tabular-nums" style={{ color: ok ? UI.text : UI.bad }}>{need.toLocaleString()}</span>
      <span className="w-24 text-right text-[11px] tabular-nums" style={{ color: UI.faint }}>{t("보유 {n}", { n: have.toLocaleString() })}</span>
    </div>
  );
}

// ═════════════════════════════════ 명예의 전당 ═════════════════════════════════
const BOARD_ICON: Record<Board, React.ReactNode> = { score: <IconSwords className="h-3.5 w-3.5" />, survival: <IconHourglass className="h-3.5 w-3.5" />, kills: <IconSkull className="h-3.5 w-3.5" />, challenge: <IconCrown className="h-3.5 w-3.5" /> };

export function RankingScene({ me, onBack, initialBoard = "score", initialPeriod = "all" }: { me: string; onBack: () => void; initialBoard?: Board; initialPeriod?: "all" | "week" }) {
  const [board, setBoard] = useState<Board>(initialBoard);
  const [period, setPeriod] = useState<"all" | "week">(initialPeriod);
  const [cls, setCls] = useState<string>("all");
  const all = useRanking();
  const { now, ready } = useNow();
  const week = weekKey(now);
  const weekly = board === "challenge" || period === "week"; // 주간 도전은 항상 이번 주
  const filter = useMemo(() => (board === "challenge" ? { week } : period === "week" ? { since: weekStartMs(week) } : {}), [board, period, week]);
  const rows = useMemo(() => leaderboard(board, cls === "all" ? all : all.filter((r) => r.charId === cls), filter), [board, cls, all, filter]);
  const label = BOARDS.find((b) => b.id === board)!.label;
  const fmt = (r: RankRecord) => board === "survival" || board === "challenge" ? fmtTime(r.time)
    : board === "score" ? t("{n}점", { n: boardValue(board, r).toLocaleString() }) : t("{n}킬", { n: boardValue(board, r).toLocaleString() });
  const myIdx = rows.findIndex((r) => r.username === me);
  const shown = rows.slice(0, 100);
  const pctile = myIdx >= 0 ? Math.max(1, Math.ceil(((myIdx + 1) / rows.length) * 100)) : null;
  // 주간 순위 보상 대상 보드: 이번 주 최고 점수 / 주간 도전 (클래스 필터 없이 매긴 순위 기준)
  const rewardBoard = board === "challenge" ? "challenge" : board === "score" && period === "week" ? "score" : null;
  const fullRows = useMemo(() => (rewardBoard ? leaderboard(board, all, filter) : []), [rewardBoard, board, all, filter]);
  const myFullRank = rewardBoard ? fullRows.findIndex((r) => r.username === me) + 1 || null : null;
  const ch = useMemo(() => challengeFor(week), [week]);

  return (
    <section className="relative z-10 flex w-full max-w-5xl flex-1 flex-col items-center gap-4 pb-4">
      <UiStyles />
      <SceneBackdrop img="/login-castle.webp" pos="50% 60%" soft />
      <SceneTitle title={t("명예의 전당")} desc={t("모든 모험가의 최고 기록이 새겨지는 곳. 부문과 클래스별로 순위를 확인하세요.")} />

      <div className="relative z-10 w-full">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <Tabs value={board} onChange={setBoard} tabs={BOARDS.map((b) => ({ id: b.id, label: b.label, icon: BOARD_ICON[b.id] }))} />
          <div className="flex max-w-full items-center gap-2 pb-1.5">
            {/* 기간 — 전체 / 이번 주(월요일 0시 초기화) */}
            {board !== "challenge" && (
              <div className="flex shrink-0 gap-[3px]">
                {(["all", "week"] as const).map((p) => (
                  <button key={p} onClick={() => setPeriod(p)} className="h-8 rounded-[3px] border px-2.5 text-[12px] font-bold transition"
                    style={period === p ? { color: "#f1ddb0", borderColor: "#8a6a3a", background: "rgba(60,48,32,0.9)" } : { color: UI.dim, borderColor: "#3a3022", background: "rgba(10,9,8,0.75)" }}>
                    {p === "all" ? t("전체 기간") : t("이번 주")}
                  </button>
                ))}
              </div>
            )}
          {/* 클래스 필터 */}
          <div className="flex max-w-full items-center gap-1 overflow-x-auto">
            <button onClick={() => setCls("all")} className="h-8 shrink-0 rounded-[3px] border px-2.5 text-[12px] font-bold transition"
              style={cls === "all" ? { color: "#f1ddb0", borderColor: "#8a6a3a", background: "rgba(60,48,32,0.9)" } : { color: UI.dim, borderColor: "#3a3022", background: "rgba(10,9,8,0.75)" }}>{t("전체")}</button>
            {CHARACTERS.map((c) => (
              <button key={c.id} onClick={() => setCls(c.id)} title={t(c.name)}
                className="h-8 w-8 shrink-0 overflow-hidden rounded-[3px] border transition"
                style={{ borderColor: cls === c.id ? UI.gold : "#3a3022", opacity: cls === c.id ? 1 : 0.65 }}>
                <EmblemArt src={charEmblem(c.id)} className="h-full w-full" />
              </button>
            ))}
          </div>
          </div>
        </div>

        {/* 주간 보드 — 정산까지 남은 시간 + 순위 보상 구간 */}
        {weekly && (
          <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-[3px] border px-3 py-2" style={{ borderColor: "#4d3e28", background: "linear-gradient(90deg,rgba(52,40,24,0.9),rgba(14,12,9,0.88))" }}>
            <span className="text-[13px]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#e7cf9c" }}>{board === "challenge" ? t("시련 · {title}", { title: ch.title }) : t("이번 주 순위")}</span>
            <span className="text-[12px]" style={{ color: UI.dim }}>{tj("정산까지 {time}", { time: <b className="tabular-nums" style={{ color: UI.text }}>{remainText(ready, msToNextWeek(now), fmtRemain)}</b> })}</span>
            {rewardBoard ? (
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {BRACKETS[rewardBoard].slice(0, 4).map((b) => (
                  <span key={b.label} className="flex items-center gap-1 text-[11px]" style={{ color: bracketOf(rewardBoard, myFullRank) === b ? "#f1ddb0" : UI.dim }}>
                    {b.from <= 3 ? <RankCoin rank={b.from} size={16} /> : <b>{b.label}</b>}
                    <RewardList reward={{ tickets: b.reward.tickets }} size={14} className="[&_span]:!text-[11px]" />
                  </span>
                ))}
                <span className="text-[11px]" style={{ color: UI.faint }}>{t("… 참가만 해도 보상")}</span>
              </span>
            ) : <span className="text-[11px]" style={{ color: UI.faint }}>{t("주간 보상은 ‘최고 점수’와 ‘주간 도전’ 순위로 정산됩니다")}</span>}
          </div>
        )}

        <Panel bodyClass="!p-0" className="uiIn" key={board + cls + period}>
          {rows.length === 0 ? (
            <div className="py-16 text-center">
              <div className="text-base font-bold" style={{ color: UI.text, fontFamily: TITLE_FONT }}>{weekly ? t("이번 주 등록된 기록이 없습니다") : t("아직 등록된 기록이 없습니다")}</div>
              <div className="mt-1 text-[13px]" style={{ color: UI.dim }}>{board === "challenge" ? t("오래 생존하기 화면의 주간 도전에서 시련에 입장하세요.") : board === "survival" ? t("오래 생존하기에 도전해 전당에 이름을 새기세요.") : t("게임을 플레이하면 기록이 등록됩니다.")}</div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-[2.5rem_1fr_6.5rem] gap-2 border-b px-2 sm:px-4 py-2 text-[12px] font-bold sm:grid-cols-[3.5rem_1fr_9rem_6rem_5rem]" style={{ borderColor: "#3f3322", color: "#b89a66", background: "rgba(40,33,24,0.6)" }}>
                <span className="text-center">{t("순위")}</span><span>{t("모험가")}</span><span className="text-right">{label}</span><span className="hidden text-right sm:block">{t("진행")}</span><span className="hidden text-right sm:block">{t("달성일")}</span>
              </div>
              <div className="max-h-[46vh] overflow-y-auto">
                {shown.map((r, k) => <RankRow key={r.username} rank={k + 1} r={r} mine={r.username === me} value={fmt(r)} />)}
              </div>
            </>
          )}
          {/* 내 순위 — 창 하단 고정 줄 */}
          <div className="flex items-center gap-3 border-t px-4 py-2.5" style={{ borderColor: "#5f4b2e", background: "linear-gradient(180deg,rgba(52,43,31,0.85),rgba(24,20,15,0.9))" }}>
            <span className="text-[13px]" style={{ color: "#dcc59a", fontFamily: TITLE_FONT, fontWeight: 800 }}>{t("내 순위")}</span>
            {myIdx >= 0 ? (
              <>
                <span className="text-lg font-bold tabular-nums" style={{ color: "#f1ddb0" }}>{t("{n}위", { n: myIdx + 1 })}</span>
                <Slot size={30}><EmblemArt src={charEmblem(rows[myIdx].charId)} className="h-full w-full" /></Slot>
                <span className="min-w-0 flex-1 truncate text-[13px] font-bold" style={{ color: UI.text }}>{rows[myIdx].displayName}<span className="ml-2 text-[11px] font-normal" style={{ color: UI.dim }}>{t(rows[myIdx].charName)}</span></span>
                <span className="text-right"><span className="block text-[15px] font-bold tabular-nums" style={{ color: UI.text }}>{fmt(rows[myIdx])}</span><span className="block text-[11px]" style={{ color: UI.dim }}>{t("상위 {n}%", { n: pctile ?? 0 })}</span></span>
              </>
            ) : <span className="flex-1 text-[13px]" style={{ color: UI.dim }}>{t("이 부문에 등록된 내 기록이 없습니다")}</span>}
          </div>
        </Panel>
        <p className="mt-2 text-center text-[11px] text-slate-300/70 [text-shadow:0_1px_2px_#000]">{board === "challenge" ? t("주간 도전 = 이번 주 시련의 최고 생존 시간 · 같은 기록이면 먼저 달성한 순") : t("점수 = 처치×10 + 챕터×1000 + 레벨×50 + 생존(초) · 주간 도전 기록은 일반 부문에 포함되지 않습니다")}</p>
      </div>
      <div className="relative z-10"><BackBtn onClick={onBack} /></div>
    </section>
  );
}

function RankRow({ rank, r, mine, value }: { rank: number; r: RankRecord; mine: boolean; value: string }) {
  const c = charOf(r.charId), g = c ? GRADE_COL[c.grade].c : UI.dim;
  const medal = MEDAL[rank - 1];
  return (
    <div className="grid grid-cols-[2.5rem_1fr_6.5rem] items-center gap-2 border-b px-2 sm:px-4 py-1.5 text-[13px] transition hover:bg-white/[0.03] sm:grid-cols-[3.5rem_1fr_9rem_6rem_5rem]"
      style={{ borderColor: "rgba(255,255,255,0.04)", background: mine ? "linear-gradient(90deg,rgba(214,183,122,0.14),transparent 70%)" : rank % 2 === 0 ? "rgba(255,255,255,0.015)" : undefined }}>
      <span className="flex justify-center">
        {medal
          ? <span className="flex h-7 w-7 items-center justify-center rounded-full text-[13px] font-bold" style={{ color: "#1a1206", background: `radial-gradient(circle at 35% 30%, #fff8, ${medal} 45%, ${medal}88)`, border: "1px solid #00000080", fontFamily: TITLE_FONT }}>{rank}</span>
          : <span className="font-bold tabular-nums" style={{ color: UI.dim }}>{rank}</span>}
      </span>
      <span className="flex min-w-0 items-center gap-2.5">
        <Slot size={32} color={g}><EmblemArt src={charEmblem(r.charId)} className="h-full w-full" /></Slot>
        <span className="min-w-0">
          <span className="block truncate font-bold" style={{ color: medal ? "#f1ddb0" : UI.text }}>{r.displayName}{mine && <span className="ml-1.5 text-[10px]" style={{ color: UI.gold }}>{t("나")}</span>}</span>
          <span className="block truncate text-[11px]" style={{ color: UI.dim }}>{t(r.charName)} · Lv.{r.level}</span>
        </span>
      </span>
      <span className="text-right font-bold tabular-nums" style={{ color: UI.text }}>{value}</span>
      <span className="hidden text-right text-[12px] tabular-nums sm:block" style={{ color: UI.dim }}>{r.mode === "stage" ? t("{n} 챕터", { n: r.chapter }) : t("{n} 웨이브", { n: r.chapter })}</span>
      <span className="hidden text-right text-[12px] tabular-nums sm:block" style={{ color: UI.faint }}>{fmtDate(r.at)}</span>
    </div>
  );
}

// ═════════════════════════════════ 오래 생존하기 ═════════════════════════════════
export function SurvivalScene({ me, progress, heroId, heroName, weekly, onStart, onChallenge, onSettle, onBack, onProgress }: {
  me: string; progress: Progress; heroId: string; heroName: string; weekly: WeeklyStatus | null;
  onStart: () => void; onChallenge: () => void; onSettle: () => void; onBack: () => void; onProgress: (p: Progress) => void;
}) {
  const all = useRanking();
  const { now } = useNow(60_000);
  const week = weekKey(now);
  const ch = useMemo(() => challengeFor(week), [week]);
  const lastCh = useMemo(() => challengeFor(shiftWeek(week, -1)), [week]);
  const [detail, setDetail] = useState(false);
  const top = useMemo(() => leaderboard("survival", all).slice(0, 10), [all]);
  const recent = useMemo(() => all.filter((r) => r.username === me && r.mode === "survival").sort((a, b) => b.at - a.at).slice(0, 5), [all, me]);
  const ti = tierOf(progress.bestSurvival), tier = SURV_TIERS[ti], next = SURV_TIERS[ti + 1];
  const toNext = next ? Math.min(1, (progress.bestSurvival - tier.min) / (next.min - tier.min)) : 1;
  const c = charOf(heroId), hr = HERO_RUNE_BY_CHAR[heroId], hrLv = progress.heroRunes[heroId] ?? 0;
  const rules: [React.ReactNode, string, string][] = [
    [<IconHourglass key="h" className="h-5 w-5" />, t("끝없는 웨이브"), t("포탈이 없습니다. 쓰러질 때까지 버티세요.")],
    [<IconSkull key="s" className="h-5 w-5" />, t("{n}초마다 보스 강림", { n: 150 }), t("처치 시 다음 웨이브 · 적 강화 · 체력 {n}% 회복", { n: 25 })],
    [<IconBolt key="b" className="h-5 w-5" />, t("가속하는 침공"), t("시간이 흐를수록 적이 더 빠르게, 더 많이 몰려옵니다.")],
    [<IconMedal key="g" className="h-5 w-5" />, t("룬 조각 대량 획득"), t("생존 시간·웨이브에 따라 일반 게임보다 많이 지급")],
  ];
  return (
    <section className="relative z-10 flex w-full max-w-[1280px] flex-1 flex-col items-center gap-4 pb-4">
      <UiStyles />
      <SceneBackdrop img="/ui/stage-select-bg.jpg" />
      <SceneTitle title={t("오래 생존하기")} desc={t("포탈 없는 무한의 전장. 쓰러질 때까지 버틴 시간이 기록이 됩니다.")} />

      <div className="uiIn relative z-10 grid w-full grid-cols-1 gap-3 lg:grid-cols-[290px_minmax(0,1fr)_336px]">
        {/* 던전 정보 */}
        <Panel title={t("던전 정보")}>
          <div className="relative h-28 overflow-hidden rounded-[2px] border" style={{ borderColor: "#5a4a32" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/ui/stage-select-bg.jpg" alt="" className="h-full w-full object-cover" style={{ objectPosition: "50% 35%" }} />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
            <div className="absolute inset-x-3 bottom-2">
              <div className="text-lg" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#ecdcb4", textShadow: "0 2px 3px #000" }}>{t("무한의 전장")}</div>
              <div className="text-[11px]" style={{ color: UI.dim }}>{t("난이도 ∞ · 랜덤 지역 · 솔로")}</div>
            </div>
          </div>
          <SubHead className="!mt-4">{t("던전 규칙")}</SubHead>
          <div className="space-y-2.5">
            {rules.map(([ic, title, d]) => (
              <div key={title} className="flex items-start gap-2.5">
                <span className="mt-0.5 shrink-0">{ic}</span>
                <span><span className="block text-[13px] font-bold" style={{ color: UI.text }}>{title}</span><span className="block text-[11px] leading-4" style={{ color: UI.dim }}>{d}</span></span>
              </div>
            ))}
          </div>
          <SubHead>{t("획득 가능 보상")}</SubHead>
          <div className="flex gap-2">
            {[[<CoinIcon key="c" className="h-7 w-7" />, t("골드")], [<ShardIcon key="s" className="h-7 w-7" />, t("룬 조각")], [<IconTicket key="t" className="h-7 w-7" />, t("뽑기권")], [<IconMedal key="m" className="h-7 w-7" />, t("티어")]].map(([ic, l]) => (
              <div key={String(l)} className="flex flex-col items-center gap-1"><Slot size={46}>{ic}</Slot><span className="text-[11px]" style={{ color: UI.dim }}>{l}</span></div>
            ))}
          </div>
        </Panel>

        {/* 나의 기록 + 입장 */}
        <Panel title={t("나의 기록")}>
          <div className="flex flex-col items-center gap-4 sm:flex-row">
            <div className="flex flex-col items-center">
              <TierCrest tier={ti} className="h-28 w-24" />
              <div className="text-[15px] font-bold" style={{ color: tier.color, fontFamily: TITLE_FONT }}>{survTierName(tier)}</div>
            </div>
            <div className="w-full flex-1">
              <div className="text-[12px] font-bold" style={{ color: "#b89a66" }}>{t("최고 생존 기록")}</div>
              <div className="text-5xl font-bold tabular-nums leading-tight" style={{ color: "#f0e6cf", textShadow: "0 2px 3px #000" }}>{fmtTime(progress.bestSurvival)}</div>
              <div className="mt-2">
                <div className="mb-1 flex justify-between text-[11px] font-bold"><span style={{ color: UI.dim }}>{survTierName(tier)}</span><span style={{ color: UI.dim }}>{next ? t("{tier}까지 {time}", { tier: survTierName(next), time: fmtTime(Math.max(0, next.min - progress.bestSurvival)) }) : t("최고 티어 달성")}</span></div>
                <div className="h-2.5 overflow-hidden rounded-[2px] border" style={{ borderColor: "#4a3c28", background: "#0a0806" }}>
                  <div className="h-full transition-all duration-700" style={{ width: `${toNext * 100}%`, background: "linear-gradient(180deg,#c9a45c,#7a5a2a)" }} />
                </div>
              </div>
              <div className="mt-3 grid grid-cols-3 divide-x text-center" style={{ borderColor: UI.line }}>
                {[[t("최고 웨이브"), progress.bestSurvivalWave || "-"], [t("도전 횟수"), progress.survivalRuns], [t("룬 전투력"), runePower(progress, heroId).toLocaleString()]].map(([k, v]) => (
                  <div key={String(k)} className="px-2" style={{ borderColor: UI.line }}><div className="text-[11px]" style={{ color: UI.dim }}>{k}</div><div className="text-lg font-bold tabular-nums" style={{ color: UI.text }}>{v}</div></div>
                ))}
              </div>
            </div>
          </div>

          <SubHead>{t("티어 달성 보상")}</SubHead>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {SURV_TIERS.map((st, i) => {
              const reached = progress.bestSurvival >= st.min, claimed = progress.tierClaimed.includes(st.id) || st.reward === 0, can = reached && !claimed;
              return (
                <button key={st.id} disabled={!can} onClick={() => { void claimTier(st.id).then((p) => { if (p) onProgress(p); }); }}
                  className={`relative flex flex-col items-center rounded-[3px] border px-1 pb-1.5 pt-1.5 transition ${can ? "cursor-pointer hover:brightness-125" : "cursor-default"}`}
                  style={{ borderColor: can ? UI.gold : "#3a3022", background: can ? "linear-gradient(180deg,rgba(90,70,36,0.55),rgba(20,16,10,0.85))" : "rgba(10,9,8,0.7)" }}>
                  <TierCrest tier={i} className={`h-10 w-9 ${reached ? "" : "opacity-35 grayscale"}`} />
                  <span className="text-[11px] font-bold" style={{ color: reached ? st.color : UI.faint }}>{survTierName(st)}</span>
                  <span className="text-[10px] tabular-nums" style={{ color: UI.faint }}>{fmtTime(st.min)}</span>
                  <span className="mt-0.5 flex items-center gap-0.5 text-[11px] font-bold" style={{ color: claimed && st.reward ? UI.faint : UI.text }}>
                    {st.reward ? <><ShardIcon className="h-3 w-3" />{st.reward}</> : t("기본")}
                  </span>
                  {can && <span className="absolute -top-2 rounded-[2px] border px-1 text-[10px] font-bold" style={{ color: "#1a1206", background: UI.gold, borderColor: "#5a4020" }}>{t("수령")}</span>}
                  {claimed && st.reward > 0 && reached && <span className="absolute right-1 top-0.5 text-[11px]" style={{ color: UI.good }}>✓</span>}
                </button>
              );
            })}
          </div>

          <SubHead>{t("출전 영웅")}</SubHead>
          <div className="flex items-center gap-3">
            <Slot size={52} color={c ? GRADE_COL[c.grade].c : undefined}><EmblemArt src={charEmblem(heroId)} className="h-full w-full" /></Slot>
            <div className="min-w-0 flex-1">
              <div className="truncate text-base font-bold" style={{ color: UI.text, fontFamily: TITLE_FONT }}>{t(heroName)}</div>
              {hr && <div className="text-[11px]" style={{ color: hrLv ? UI.dim : UI.faint }}>{hr.name} {hrLv ? `Lv.${hrLv}` : t("(미각인)")}</div>}
            </div>
            <div className="hidden text-right text-[11px] leading-4 sm:block">
              {RUNES.filter((x) => progress.runes[x.id]).slice(0, 3).map((x) => <div key={x.id}><span style={{ color: UI.dim }}>{x.stat} </span><span style={{ color: UI.good }}>{x.fmt(runeTotal(progress, x.id))}</span></div>)}
            </div>
          </div>
          <Btn onClick={onStart} className="mt-4 w-full py-3.5 text-lg">{t("던전 입장")}</Btn>

          <SubHead>{t("최근 도전 기록")}</SubHead>
          {recent.length === 0 ? <div className="py-2 text-center text-[12px]" style={{ color: UI.faint }}>{t("아직 도전 기록이 없습니다")}</div> : (
            <div>
              {recent.map((r) => {
                const st = SURV_TIERS[tierOf(r.time)], best = r.time === progress.bestSurvival;
                return (
                  <div key={r.at} className="grid grid-cols-[1.8rem_1fr_auto_auto_auto] items-center gap-3 border-b py-1 text-[12px]" style={{ borderColor: "rgba(255,255,255,0.05)" }}>
                    <Slot size={26}><EmblemArt src={charEmblem(r.charId)} className="h-full w-full" /></Slot>
                    <span className="min-w-0 truncate font-bold" style={{ color: UI.text }}>{t(r.charName)}{best && <span className="ml-1.5 text-[10px]" style={{ color: UI.gold }}>{t("최고")}</span>}</span>
                    <span style={{ color: st.color }}>{survTierName(st)}</span>
                    <span className="tabular-nums" style={{ color: UI.dim }}>{t("{w}웨이브 · {k}킬", { w: r.chapter, k: r.kills.toLocaleString() })}</span>
                    <span className="w-12 text-right font-bold tabular-nums" style={{ color: UI.text }}>{fmtTime(r.time)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>

        {/* 우측: 주간 도전(상단) + 생존 랭킹 — 좁은 화면에선 맨 위로 */}
        <div className="order-first flex min-w-0 flex-col gap-4 lg:order-none">
        <WeeklyChallengeCard ch={ch} status={weekly} records={all} me={me} onEnter={onChallenge} onDetail={() => setDetail(true)} onSettle={onSettle} />
        <Panel title={t("생존 랭킹")} bodyClass="!px-2 !py-2">
          {top.length === 0 ? <div className="py-10 text-center text-[13px]" style={{ color: UI.faint }}>{tj("첫 번째 기록의{br}주인공이 되세요", { br: <br /> })}</div> : (
            <div className="max-h-[340px] overflow-y-auto">
              {top.map((r, i) => {
                const ti = tierOf(r.time);
                return (
                  <div key={r.username} className="flex items-center gap-2 border-b px-1.5 py-1.5" style={{ borderColor: "rgba(255,255,255,0.04)", background: r.username === me ? "rgba(214,183,122,0.1)" : undefined }}>
                    <span className="w-6 text-center text-[13px] font-bold tabular-nums" style={{ color: MEDAL[i] ?? UI.dim, fontFamily: i < 3 ? TITLE_FONT : undefined }}>{i + 1}</span>
                    <Slot size={30}><EmblemArt src={charEmblem(r.charId)} className="h-full w-full" /></Slot>
                    <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-bold" style={{ color: UI.text }}>{r.displayName}</span><span className="block text-[10px]" style={{ color: UI.dim }}>{survTierName(SURV_TIERS[ti])} · {t("{n}웨이브", { n: r.chapter })}</span></span>
                    <span className="text-[13px] font-bold tabular-nums" style={{ color: UI.text }}>{fmtTime(r.time)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
        </div>
      </div>
      <div className="relative z-10 mt-1"><BackBtn onClick={onBack} /></div>
      {detail && <WeeklyChallengeModal ch={ch} lastCh={lastCh} status={weekly} records={all} me={me} onClose={() => setDetail(false)} onEnter={() => { setDetail(false); onChallenge(); }} onSettle={() => { setDetail(false); onSettle(); }} />}
    </section>
  );
}

/** 생존 티어 문장 — 철 방패 + 티어색 보석(무광). 상위 티어는 날개/왕관 장식 */
function TierCrest({ tier, className = "" }: { tier: number; className?: string }) {
  const t = SURV_TIERS[tier], id = `tc${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <svg viewBox="0 0 120 136" className={className} style={{ filter: "drop-shadow(0 4px 6px rgba(0,0,0,0.8))" }} aria-hidden>
      <defs>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8a8378" /><stop offset="0.5" stopColor="#4a463f" /><stop offset="1" stopColor="#2a2723" /></linearGradient>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d2b47c" /><stop offset="1" stopColor="#6e5228" /></linearGradient>
        <radialGradient id={`${id}g`} cx="0.4" cy="0.35"><stop offset="0" stopColor="#fff" stopOpacity="0.7" /><stop offset="0.35" stopColor={t.color} /><stop offset="1" stopColor="#0a0806" /></radialGradient>
      </defs>
      {tier >= 3 && <>
        <path d="M24 52 C8 46 4 30 9 18 C14 32 22 36 31 38 Z" fill={`url(#${id}b)`} opacity="0.85" />
        <path d="M96 52 C112 46 116 30 111 18 C106 32 98 36 89 38 Z" fill={`url(#${id}b)`} opacity="0.85" />
      </>}
      {tier >= 5 && <path d="M42 24 L49 9 L60 20 L71 9 L78 24 Z" fill={`url(#${id}b)`} stroke="#2a1d0e" strokeWidth="1.5" strokeLinejoin="round" />}
      <path d="M60 22 L97 35 L93 83 C89 101 75 114 60 124 C45 114 31 101 27 83 L23 35 Z" fill={`url(#${id}m)`} stroke={`url(#${id}b)`} strokeWidth="3" />
      <path d="M60 34 L85 43 L82 81 C79 94 70 103 60 110 C50 103 41 94 38 81 L35 43 Z" fill="#14110e" stroke="#000" strokeWidth="1" />
      <path d="M60 50 L72 72 L60 94 L48 72 Z" fill={`url(#${id}g)`} stroke="#d2b47c" strokeWidth="1" />
    </svg>
  );
}
