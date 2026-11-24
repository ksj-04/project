"use client";

import { useCallback, useMemo, useState } from "react";
import { FrameButton, TopResources, useCountUp } from "./hudFrames";
import CharacterPreview from "./CharacterPreview";
import { CHARACTERS, GACHA_RATES, GRADE_META, charEmblem, getCharacter, type Grade } from "@/lib/game/content3d";

// ─────────────────────────────────────────────────────────────────────────────
// 뽑기(차원 소환) 풀스크린 씬 — MMORPG 소환 로비 스타일.
//  · 배경: /ui/gacha-bg.jpg (켄번스 줌) + 회전 광선 + 안개 + 불씨
//  · 좌: 픽업 배너 + 획득 가능 영웅(클릭 시 무대에 표시) + 영웅 정보
//  · 중앙: 3D 영웅 무대(CharacterPreview) + 마법진 단상 + 누적 뽑기 보상 바
//  · 우: 등급별/개별 소환 확률 + 보유 현황
//  · 하단: 재화 선택(뽑기권/골드) + 1회·10회 소환 버튼(게임식 장식 버튼) + 뒤로
//  뽑기 후 연출은 page.tsx의 SummonCinematic(실시간 3D 소환 시네마틱)이 담당.
// ─────────────────────────────────────────────────────────────────────────────

export type GachaSceneProps = {
  gold: number;
  tickets: number;
  selectorTickets: number;
  shards?: number; // 룬 조각(상단 바 표시용)
  pullTotal: number;
  costSingle: number;       // 골드 1회
  costTen: number;          // 골드 10회
  ticketCostSingle: number; // 뽑기권 1회
  ticketCostTen: number;    // 뽑기권 10회
  milestones: number[];
  odds: string;
  owned?: string[]; // 보유 영웅 id (획득 가능 영웅 목록에 보유 표시)
  user: { displayName: string; isAdmin: boolean } | null;
  onPull: (count: number, payWith: "ticket" | "gold") => void;
  onBack: () => void;
  onLogout: () => void;
};

// ── WebAudio 효과음(에셋 없이 합성) ───────────────────────────────────────────
let actx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!actx) {
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      actx = new AC();
    } catch { return null; }
  }
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function playClick() {
  const ac = audio(); if (!ac) return;
  const t = ac.currentTime;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = "triangle";
  o.frequency.setValueAtTime(520, t);
  o.frequency.exponentialRampToValueAtTime(880, t + 0.08);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.16, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
  o.connect(g).connect(ac.destination);
  o.start(t); o.stop(t + 0.15);
}
function playSummon() {
  const ac = audio(); if (!ac) return;
  const t = ac.currentTime;
  const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
  o.type = "sawtooth";
  o.frequency.setValueAtTime(170, t);
  o.frequency.exponentialRampToValueAtTime(1400, t + 0.9);
  f.type = "lowpass";
  f.frequency.setValueAtTime(700, t);
  f.frequency.exponentialRampToValueAtTime(6500, t + 0.9);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.1, t + 0.22);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
  o.connect(f).connect(g).connect(ac.destination);
  o.start(t); o.stop(t + 1.05);
  [880, 1320, 1760].forEach((fr, i) => {
    const oo = ac.createOscillator(), gg = ac.createGain();
    oo.type = "sine"; oo.frequency.value = fr;
    const st = t + 0.82 + i * 0.045;
    gg.gain.setValueAtTime(0.0001, st);
    gg.gain.exponentialRampToValueAtTime(0.09, st + 0.02);
    gg.gain.exponentialRampToValueAtTime(0.0001, st + 0.5);
    oo.connect(gg).connect(ac.destination);
    oo.start(st); oo.stop(st + 0.55);
  });
}

// ── 등급 표시 데이터 ──────────────────────────────────────────────────────────
const GRADE_ORDER: Grade[] = ["mythic", "legendary", "epic", "common"];
const GRADE_RGB: Record<Grade, string> = {
  common: "205, 214, 226",
  epic: "179, 136, 255",
  legendary: "255, 216, 77",
  mythic: "255, 90, 90",
};
const FEATURED_ID = "rift";
const fmtPct = (x: number) => `${+(x * 100).toFixed(3)}%`;

// 배경 불씨(결정적 배치 — 렌더마다 동일)
const EMBERS = Array.from({ length: 28 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  size: 2 + ((i * 5) % 4),
  dur: 7 + ((i * 7) % 9),
  delay: -((i * 1.7) % 12),
  dx: ((i * 23) % 80) - 40,
  color: i % 3 === 0 ? "#9a7bff" : i % 3 === 1 ? "#ff8a3a" : "#ffc35a",
}));
const MOTES = Array.from({ length: 12 }, (_, i) => ({ left: 30 + ((i * 41) % 40), dur: 2.6 + ((i * 3) % 5) * 0.4, delay: -((i * 0.7) % 3.2) }));

export default function GachaScene(props: GachaSceneProps) {
  const { gold, tickets, selectorTickets, shards = 0, pullTotal, costSingle, costTen, ticketCostSingle, ticketCostTen, milestones, owned = [], user, onPull, onBack, onLogout } = props;
  const [focusId, setFocusId] = useState(FEATURED_ID);
  // 결제 재화 — 처음엔 뽑기권으로 1회라도 가능하면 뽑기권, 아니면 골드
  const [currency, setCurrency] = useState<"ticket" | "gold">(() => (tickets >= ticketCostSingle ? "ticket" : "gold"));
  const hero = getCharacter(focusId);
  const g = GRADE_RGB[hero.grade];

  const handlePull = useCallback((count: number, payWith: "ticket" | "gold") => {
    playClick();
    playSummon();
    onPull(count, payWith);
  }, [onPull]);

  const pickHero = (id: string) => setFocusId(id);

  const isTicket = currency === "ticket";
  const have = isTicket ? tickets : gold;
  const cost1 = isTicket ? ticketCostSingle : costSingle;
  const cost10 = isTicket ? ticketCostTen : costTen;
  const discount = cost1 > 0 ? Math.round((1 - cost10 / (cost1 * 10)) * 100) : 0;

  const nextMilestone = milestones.find((m) => pullTotal < m);
  const lineup = useMemo(() => GRADE_ORDER.flatMap((gr) => CHARACTERS.filter((c) => c.grade === gr)), []);

  return (
    <div className="fixed inset-0 z-40 select-none overflow-hidden bg-black text-white" style={{ ["--gs-g" as string]: g }}>
      {/* ═══ 배경 ═══ */}
      <div className="absolute inset-0 overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/ui/gacha-bg.jpg" alt="" draggable={false} className="gs-kb h-full w-full object-cover" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_42%,rgba(40,20,80,0.15),rgba(6,4,16,0.55)_60%,rgba(0,0,0,0.9)_100%)]" />
        <div className="absolute inset-0 transition-colors duration-700" style={{ background: `radial-gradient(circle at 50% 46%, rgba(${g}, 0.16), transparent 45%)` }} />
        <div className="gs-rays" />
        <div className="gs-fog bottom-[-6%]" />
        <div className="gs-fog gs-fog-2 bottom-[8%]" />
        {EMBERS.map((e, i) => (
          <span key={i} className="gs-ember" style={{ left: `${e.left}%`, width: e.size, height: e.size, animationDuration: `${e.dur}s`, animationDelay: `${e.delay}s`, ["--dx" as string]: `${e.dx}px`, ["--ec" as string]: e.color }} />
        ))}
        <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/80 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-black/90 to-transparent" />
      </div>

      {/* ═══ 콘텐츠(작은 화면에서는 세로 스크롤) ═══ */}
      <div className="scroll-slim absolute inset-0 z-10 overflow-y-auto overflow-x-hidden">
        <div className="flex min-h-full flex-col">
          {/* 상단바 */}
          <header className="relative z-30 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 pt-2 sm:px-5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/ui/logo-pandus.webp" alt="팬더스" draggable={false} className="h-10 w-auto select-none sm:h-14" />
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              {/* 좁은 화면: 이름 명판 생략 */}
              <span className="sm:hidden"><TopResources gold={gold} tickets={tickets} shards={shards} size="38px" fontSize="11px" /></span>
              <span className="hidden sm:inline">
                <TopResources gold={gold} tickets={tickets} shards={shards} name={user ? (user.isAdmin ? "관리자" : user.displayName) : null}
                  size="clamp(46px, 4.4vw, 58px)" fontSize="clamp(12px, 1.2vw, 16px)" nameFont="clamp(11px, 1.1vw, 15px)" />
              </span>
              <FrameButton src="/ui/btn-logout.webp" size="clamp(32px, 3.4vw, 44px)" onClick={onLogout} title="로그아웃" glow="rgba(255,120,40,0.6)" />
            </div>
            {/* 넓은 화면: 상단 중앙 타이틀 */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/ui/title-summon.webp" alt="차원 소환" draggable={false}
              className="pointer-events-none absolute left-1/2 top-1 hidden w-[clamp(240px,18vw,330px)] -translate-x-1/2 select-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.7)] 2xl:block" />
          </header>

          {/* 본문 3단 */}
          <main className="relative z-20 mx-auto grid w-full max-w-[1560px] flex-1 grid-cols-1 gap-4 px-3 pb-3 pt-2 sm:px-5 lg:grid-cols-[minmax(250px,300px)_minmax(0,1fr)_minmax(250px,300px)] lg:pt-4 xl:grid-cols-[330px_minmax(0,1fr)_330px] 2xl:pt-10">
            {/* ── 좌: 픽업 배너 + 영웅 목록 ── */}
            <aside className="gs-panel order-2 flex flex-col gap-3 p-4 lg:order-1 lg:self-start">
              <Corners />
              <div className="flex items-center justify-between">
                <span className="gs-ribbon">★ PICK UP</span>
                <span className="text-[11px] font-bold text-amber-100/60">상시 소환</span>
              </div>
              <div>
                <p className="text-[10px] font-black tracking-[0.32em] text-slate-300/60">DIMENSIONAL SUMMON</p>
                <h2 className="gs-gold-text text-[26px] font-black leading-tight">차원의 균열</h2>
                <p className="mt-0.5 text-xs font-semibold leading-snug text-slate-300/85">
                  신화 영웅 <span className="font-black text-rose-300">「{getCharacter(FEATURED_ID).name}」</span> 출현!
                </p>
              </div>

              <div className="gs-head mt-1">획득 가능 영웅</div>
              <div className="grid grid-cols-5 gap-x-1.5 gap-y-2">
                {lineup.map((c) => {
                  const on = c.id === focusId, has = owned.includes(c.id);
                  return (
                    <button key={c.id} onClick={() => pickHero(c.id)} data-on={on} data-hover="" title={`${GRADE_META[c.grade].label} · ${c.name}`} aria-label={c.name} aria-pressed={on}
                      className="gs-thumb" style={{ ["--g" as string]: GRADE_RGB[c.grade] }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={charEmblem(c.id)} alt="" draggable={false} className="block h-auto w-full select-none" />
                      <span className="absolute inset-x-[12%] top-[3%] h-[3px] rounded-full" style={{ background: `rgb(${GRADE_RGB[c.grade]})`, boxShadow: `0 0 6px rgb(${GRADE_RGB[c.grade]})` }} />
                      {has && <span className="absolute right-[4%] top-[8%] grid h-4 w-4 place-items-center rounded-full bg-emerald-500 text-[9px] font-black text-black ring-1 ring-black/60">✓</span>}
                    </button>
                  );
                })}
              </div>

              {/* 선택 영웅 정보 */}
              <div key={hero.id} className="gs-fadein rounded-xl bg-black/35 p-3 ring-1 ring-white/[0.06]">
                <div className="flex items-center gap-2">
                  <GradeChip grade={hero.grade} />
                  <span className={`text-[11px] font-bold ${owned.includes(hero.id) ? "text-emerald-300" : "text-slate-400"}`}>{owned.includes(hero.id) ? "보유 중" : "미보유"}</span>
                </div>
                <p className="mt-1.5 text-[15px] font-black leading-tight">{hero.name}</p>
                <p className="mt-1 text-xs leading-snug text-slate-300/85">{hero.desc}</p>
                <p className="mt-2 text-[11px] font-bold text-amber-200/90">고유 능력 · {hero.abilityName}</p>
                <div className="mt-2.5 grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1.5 text-[11px] font-bold text-slate-300">
                  <Stat label="체력" value={hero.stats.maxHp} ratio={hero.stats.maxHp / 170} />
                  <Stat label="공격" value={`×${hero.stats.damageMult}`} ratio={hero.stats.damageMult / 1.45} />
                  <Stat label="공속" value={`×${hero.stats.fireRateMult}`} ratio={hero.stats.fireRateMult / 1.3} />
                  <Stat label="이속" value={hero.stats.moveSpeed} ratio={hero.stats.moveSpeed / 8.6} />
                </div>
              </div>
            </aside>

            {/* ── 중앙: 3D 영웅 무대 + 누적 보상 ── */}
            <section className="order-1 flex min-w-0 flex-col items-center lg:order-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/ui/title-summon.webp" alt="차원 소환" draggable={false}
                className="pointer-events-none relative z-10 -mb-2 w-[min(68vw,280px)] select-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.7)] 2xl:hidden" />
              <div className="relative h-[clamp(300px,50vh,520px)] w-full lg:h-auto lg:min-h-[320px] lg:flex-1">
                <div className="gs-stage-aura transition-[background] duration-700" />
                <div className="gs-sigil-back"><Sigil color={`rgb(${g})`} /></div>
                <div className="gs-beam" />
                <div className="gs-pedestal"><Sigil color={`rgb(${g})`} dense /></div>
                {MOTES.map((m, i) => (
                  <span key={i} className="gs-mote" style={{ left: `${m.left}%`, animationDuration: `${m.dur}s`, animationDelay: `${m.delay}s` }} />
                ))}
                <CharacterPreview ability={hero.ability} color={hero.color}
                  className="absolute inset-x-0 bottom-[16%] top-[4%] mx-auto w-full max-w-[640px] [&>canvas]:block" />
                {/* 명판 */}
                <div key={hero.id} className="gs-fadein pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center text-center">
                  <GradeChip grade={hero.grade} />
                  <p className="mt-1 px-2 text-[clamp(20px,3vw,32px)] font-black leading-tight" style={{ textShadow: `0 0 18px rgba(${g}, 0.85), 0 2px 3px #000` }}>{hero.name}</p>
                  <p className="text-xs font-bold text-slate-200/75 [text-shadow:_0_1px_2px_#000]">
                    개별 확률 <span style={{ color: `rgb(${g})` }}>{fmtPct(GACHA_RATES[hero.grade] / CHARACTERS.filter((c) => c.grade === hero.grade).length)}</span>
                  </p>
                </div>
              </div>

              {/* 누적 뽑기 보상 */}
              <div className="mt-3 w-full max-w-[680px]">
                <RewardBar pullTotal={pullTotal} milestones={milestones} />
                <p className="text-center text-xs font-bold text-amber-100/90 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)] sm:text-sm">
                  누적 소환 <span className="text-amber-300">{pullTotal.toLocaleString()}</span>회
                  {nextMilestone != null
                    ? <> · 다음 보상까지 <span className="text-amber-300">{(nextMilestone - pullTotal).toLocaleString()}</span>회</>
                    : <> · <span className="text-emerald-300">전부 달성!</span></>}
                </p>
              </div>
            </section>

            {/* ── 우: 확률 + 보유 현황 ── */}
            <aside className="gs-panel order-3 flex flex-col gap-3 p-4 lg:self-start">
              <Corners />
              <div className="gs-head">소환 확률</div>
              <div className="flex flex-col gap-2.5">
                {GRADE_ORDER.map((gr) => {
                  const rate = GACHA_RATES[gr];
                  const n = CHARACTERS.filter((c) => c.grade === gr).length;
                  return (
                    <div key={gr} className="rounded-lg bg-black/30 px-3 py-2 ring-1 ring-white/[0.05]">
                      <div className="flex items-center gap-2">
                        <Diamond rgb={GRADE_RGB[gr]} />
                        <span className="text-sm font-black" style={{ color: `rgb(${GRADE_RGB[gr]})` }}>{GRADE_META[gr].label}</span>
                        <span className="text-[11px] font-bold text-slate-400">{n}종</span>
                        <span className="ml-auto text-base font-black tabular-nums" style={{ color: `rgb(${GRADE_RGB[gr]})`, textShadow: `0 0 10px rgba(${GRADE_RGB[gr]}, 0.5)` }}>{fmtPct(rate)}</span>
                      </div>
                      <div className="gs-statbar mt-1.5" style={{ ["--gs-g" as string]: GRADE_RGB[gr] }}>
                        <i style={{ width: `${Math.max(3, Math.sqrt(rate / 0.7) * 100)}%` }} />
                      </div>
                      <p className="mt-1 text-right text-[10.5px] font-semibold text-slate-400">영웅별 {fmtPct(rate / n)}</p>
                    </div>
                  );
                })}
              </div>

              <div className="gs-head mt-1">보유 현황</div>
              <div className="grid grid-cols-2 gap-2 text-center">
                <Owned label="뽑기권" value={tickets} color="#d4efff" />
                <Owned label="지정 선택권 ★" value={selectorTickets} color="#f5c6ff" />
              </div>
              <p className="text-[11px] font-semibold leading-relaxed text-slate-400">
                지정 선택권(★)은 캐릭터 선택 픽업에서 원하는 캐릭터를 즉시 획득하는 데 쓸 수 있습니다. 중복 획득 시 사본으로 전환되어 강화에 사용됩니다.
              </p>
            </aside>
          </main>

          {/* ═══ 하단 소환 독(모바일에선 하단 고정) ═══ */}
          <footer className="sticky bottom-0 z-30 mt-auto bg-gradient-to-t from-black via-black/85 to-transparent pb-[max(14px,env(safe-area-inset-bottom))] pt-7">
            <div className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-center gap-x-6 gap-y-3 px-3 sm:px-5">
              {/* 뒤로 + 재화 선택 */}
              <div className="flex w-full items-center gap-2.5 md:w-auto">
                <button onClick={onBack} aria-label="뒤로" className="gs-back shrink-0 px-3 sm:px-5" style={{ minHeight: 48 }}>
                  <span aria-hidden>←</span><span className="hidden sm:inline">뒤로</span>
                </button>
                <div className="gc-tabs min-w-0 flex-1 md:flex-none" role="group" aria-label="결제 재화">
                  <CurrencyTab kind="ticket" label="뽑기권" value={tickets} active={isTicket} onClick={() => setCurrency("ticket")} />
                  <CurrencyTab kind="gold" label="골드" value={gold} active={!isTicket} onClick={() => setCurrency("gold")} />
                </div>
              </div>
              {/* 소환 버튼 */}
              <div className="flex w-full items-end justify-center gap-3 pt-3 sm:gap-5 md:w-auto">
                <SummonButton count={1} cost={cost1} have={have} currency={currency}
                  onClick={() => handlePull(1, currency)} />
                <SummonButton count={10} cost={cost10} have={have} currency={currency}
                  badge={discount > 0 ? `${discount}% 할인` : undefined}
                  onClick={() => handlePull(10, currency)} />
              </div>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}

// ── 작은 UI 조각들 ────────────────────────────────────────────────────────────
function Corners() {
  return <><i className="gs-corner tl" /><i className="gs-corner tr" /><i className="gs-corner bl" /><i className="gs-corner br" /></>;
}

function Diamond({ rgb, size = 12 }: { rgb: string; size?: number }) {
  return (
    <svg viewBox="0 0 12 12" width={size} height={size} aria-hidden style={{ filter: `drop-shadow(0 0 4px rgba(${rgb}, 0.9))` }}>
      <path d="M6 0.5 11.5 6 6 11.5 0.5 6z" fill={`rgb(${rgb})`} stroke="rgba(255,255,255,0.7)" strokeWidth="0.8" />
    </svg>
  );
}

function GradeChip({ grade }: { grade: Grade }) {
  const rgb = GRADE_RGB[grade];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-black tracking-wider"
      style={{ color: `rgb(${rgb})`, background: `linear-gradient(180deg, rgba(${rgb}, 0.28), rgba(${rgb}, 0.08))`, boxShadow: `inset 0 0 0 1px rgba(${rgb}, 0.6), 0 0 12px rgba(${rgb}, 0.35)` }}>
      <Diamond rgb={rgb} size={9} />{GRADE_META[grade].label}
    </span>
  );
}

function Stat({ label, value, ratio }: { label: string; value: number | string; ratio: number }) {
  return (
    <>
      <span>{label}</span>
      <span className="gs-statbar"><i style={{ width: `${Math.min(100, Math.max(6, ratio * 100))}%` }} /></span>
      <span className="text-right tabular-nums text-slate-200">{value}</span>
    </>
  );
}

function Owned({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="rounded-lg bg-black/35 px-2 py-2 ring-1 ring-white/[0.06]">
      <p className="text-[10.5px] font-bold text-slate-400">{label}</p>
      <p className="text-xl font-black tabular-nums" style={{ color, textShadow: `0 0 10px ${color}55` }}>{value.toLocaleString()}</p>
    </div>
  );
}

// 마법진(단상·배경 공용) — 룬 고리 + 육망성 + 동심원
const SIGIL_RUNES = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ";
function Sigil({ color, dense = false }: { color: string; dense?: boolean }) {
  const runes = Array.from(SIGIL_RUNES);
  const tri = (off: number) => [0, 1, 2].map((k) => { const a = ((k * 120 + off) * Math.PI) / 180; return `${(Math.cos(a) * 66).toFixed(2)},${(Math.sin(a) * 66).toFixed(2)}`; }).join(" ");
  return (
    <svg viewBox="-100 -100 200 200" fill="none" stroke={color} aria-hidden className="h-full w-full">
      <circle r="97" strokeWidth={dense ? 2 : 1} />
      <circle r="91" strokeWidth="0.6" strokeDasharray="1.5 2.5" />
      {runes.map((r, i) => {
        // 좌표는 고정 자릿수 문자열로 — 서버/클라이언트 부동소수 직렬화 차이로 인한 하이드레이션 불일치 방지
        const deg = (i / runes.length) * 360, a = (deg * Math.PI) / 180;
        const x = (Math.cos(a) * 82).toFixed(2), y = (Math.sin(a) * 82).toFixed(2);
        return (
          <text key={i} x={x} y={y} fill={color} stroke="none" fontSize="10" textAnchor="middle" dominantBaseline="central"
            transform={`rotate(${(deg + 90).toFixed(2)} ${x} ${y})`} opacity={dense ? 1 : 0.85}>{r}</text>
        );
      })}
      <circle r="72" strokeWidth={dense ? 2 : 1.2} />
      <polygon points={tri(-90)} strokeWidth={dense ? 1.6 : 1} />
      <polygon points={tri(90)} strokeWidth={dense ? 1.6 : 1} />
      <circle r="38" strokeWidth="1" />
      <circle r="33" strokeWidth="0.5" strokeDasharray="3 2" />
      {Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        return <line key={i} x1={(Math.cos(a) * 72).toFixed(2)} y1={(Math.sin(a) * 72).toFixed(2)} x2={(Math.cos(a) * 77).toFixed(2)} y2={(Math.sin(a) * 77).toFixed(2)} strokeWidth="1.2" />;
      })}
      {dense && <circle r="14" fill={color} fillOpacity="0.25" strokeWidth="1" />}
    </svg>
  );
}

// ── 소환 버튼(게임식 장식 버튼) ──────────────────────────────────────────────
// 육각 금테 프레임(금 → 흑철 → 발광선 → 코어 4겹) + 상단 보석 + 좌우 날개 장식 + 빛 훑기.
// 10회는 더 크고, 뒤에서 금빛 후광이 돌며 안쪽에서 불씨가 피어오른다.
const SPARKS = Array.from({ length: 8 }, (_, i) => ({
  left: 10 + ((i * 29) % 80), size: 2 + (i % 3), dur: 1.5 + ((i * 3) % 4) * 0.35, delay: -((i * 0.53) % 2.2),
}));

function SummonButton({ count, cost, have, currency, badge, onClick }:
  { count: 1 | 10; cost: number; have: number; currency: "ticket" | "gold"; badge?: string; onClick: () => void }) {
  const ten = count === 10;
  const short = have < cost;
  return (
    <button onClick={onClick} disabled={short} data-sfx="uiMagic" data-hover=""
      className={`gb ${ten ? "gb--ten" : ""}`}
      aria-label={`${count}회 소환 — ${currency === "ticket" ? "뽑기권" : "골드"} ${cost.toLocaleString()} 소모${short ? " (재화 부족)" : ""}`}>
      {ten && <span className="gb-aura" aria-hidden />}
      <span className="gb-body" aria-hidden>
        <i className="gb-frame" />
        <i className="gb-plate" />
        <i className="gb-line" />
        <i className="gb-core">
          <span className="gb-rays" />
          <span className="gb-sheen" />
          {ten && SPARKS.map((s, i) => (
            <span key={i} className="gb-spark" style={{ left: `${s.left}%`, width: s.size, height: s.size, animationDuration: `${s.dur}s`, animationDelay: `${s.delay}s` }} />
          ))}
        </i>
      </span>
      <Wing side="l" />
      <Wing side="r" />
      <span className="gb-gem" aria-hidden><Jewel ten={ten} /></span>
      <span className="gb-content" aria-hidden>
        <span className="gb-sub">{ten ? "SUMMON × 10" : "SUMMON × 1"}</span>
        <span className="gb-title">{count}회 소환</span>
        <span className="gb-cost" data-short={short ? "true" : "false"}>
          <CurIcon kind={currency} /><b>{cost.toLocaleString()}</b>
        </span>
      </span>
      {badge && <span className="gb-ribbon" aria-hidden>{badge}</span>}
    </button>
  );
}

// 좌우 끝(뾰족한 꼭짓점)에 붙는 금장 날개
function Wing({ side }: { side: "l" | "r" }) {
  return (
    <svg viewBox="0 0 28 48" className={`gb-wing gb-wing--${side}`} aria-hidden>
      <defs>
        <linearGradient id="gb-wing-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff6d0" /><stop offset="0.45" stopColor="#d9a441" /><stop offset="1" stopColor="#6b430c" />
        </linearGradient>
      </defs>
      <path d="M24 13 13 8.5l5.5 7.5zM24 35l-11 4.5 5.5-7.5z" fill="url(#gb-wing-g)" stroke="#2a1704" strokeWidth="0.9" strokeLinejoin="round" />
      <path d="M28 4C18 7 9 14 1 24c8 10 17 17 27 20-6-7-8.5-13.5-8.5-20S22 11 28 4z" fill="url(#gb-wing-g)" stroke="#2a1704" strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M24 9c-6 4-10.5 9-13.5 15 3 6 7.5 11 13.5 15" fill="none" stroke="rgba(255,250,220,0.55)" strokeWidth="0.8" />
      <circle cx="11.5" cy="24" r="3.1" fill="var(--gem, #4aa8ff)" stroke="#2a1704" strokeWidth="0.9" />
      <circle cx="10.6" cy="23" r="0.9" fill="#fff" />
    </svg>
  );
}

// 상단 중앙 보석(금 베젤 + 다면 보석)
function Jewel({ ten }: { ten: boolean }) {
  const id = ten ? "gb-j10" : "gb-j1";
  return (
    <svg viewBox="0 0 40 40" aria-hidden>
      <defs>
        <linearGradient id="gb-bezel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff3c4" /><stop offset="0.5" stopColor="#c99a3e" /><stop offset="1" stopColor="#5a3608" />
        </linearGradient>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          {ten
            ? <><stop offset="0" stopColor="#fff0f2" /><stop offset="0.45" stopColor="#ff4d6d" /><stop offset="1" stopColor="#6a0418" /></>
            : <><stop offset="0" stopColor="#eaf8ff" /><stop offset="0.45" stopColor="#4aa8ff" /><stop offset="1" stopColor="#0a2a78" /></>}
        </linearGradient>
      </defs>
      <path d="M20 1 31 7.5 37 20 31 32.5 20 39 9 32.5 3 20 9 7.5z" fill="url(#gb-bezel)" stroke="#2a1704" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M20 4.5 28.5 9.5 33.5 20 28.5 30.5 20 35.5 11.5 30.5 6.5 20 11.5 9.5z" fill="none" stroke="rgba(255,248,215,0.5)" strokeWidth="0.7" />
      <path d="M20 7.5 29.5 20 20 32.5 10.5 20z" fill={`url(#${id})`} stroke="#1a0800" strokeWidth="1" strokeLinejoin="round" />
      <path d="M20 7.5 23.5 20 20 32.5 16.5 20zM10.5 20h19" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="0.7" />
      <path d="M15 14.5 17.6 11.2" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

// 재화 메달리온(기존 HUD 칩 아트의 원형 메달 부분만 잘라 사용)
function CurIcon({ kind }: { kind: "ticket" | "gold" }) {
  return <i className={`gc-cur gc-cur--${kind}`} aria-hidden />;
}

function CurrencyTab({ kind, label, value, active, onClick }:
  { kind: "ticket" | "gold"; label: string; value: number; active: boolean; onClick: () => void }) {
  const v = useCountUp(value);
  return (
    <button type="button" onClick={onClick} aria-pressed={active} data-sfx="uiClick" data-hover="" className="gc-tab">
      <CurIcon kind={kind} />
      <span className="flex min-w-0 flex-col items-start">
        <span className="gc-tab-label">{label}</span>
        <span className="gc-tab-val">{v.toLocaleString()}</span>
      </span>
    </button>
  );
}

// ── 누적 뽑기 보상 바 ─────────────────────────────────────────────────────────
// 틀(rb-frame) 위에 전부달성(rb-full)을 진행도만큼 clip으로 드러내고,
// 각 노드에 색상 엠블럼(rb-emblem-i)을 올려 달성/미달성 상태 표시.
const RB_NODES = [35.4, 48.4, 61.5, 76.6, 86.5]; // 틀 기준 노드 중심 x(%)
const RB_TRACK_START = 21; // 타이틀 뱃지 이후, 실제 트랙이 시작하는 x(%) — 저횟수에서도 채움이 보이도록
const RB_CHEST = 95;
function rbFill(pullTotal: number, ms: number[]): number {
  if (!ms.length) return 0;
  if (pullTotal >= ms[ms.length - 1]) return 100;
  const pts = [{ at: RB_TRACK_START, v: 0 }, ...RB_NODES.map((at, i) => ({ at, v: ms[i] })), { at: RB_CHEST, v: ms[ms.length - 1] }];
  for (let i = 1; i < pts.length; i++) {
    if (pullTotal < pts[i].v) {
      const a = pts[i - 1], b = pts[i];
      const t = b.v === a.v ? 0 : (pullTotal - a.v) / (b.v - a.v);
      return a.at + t * (b.at - a.at);
    }
  }
  return 100;
}
function RewardBar({ pullTotal, milestones }: { pullTotal: number; milestones: number[] }) {
  const fill = rbFill(pullTotal, milestones);
  return (
    <div className="relative w-full">
      {/* 게이지 바 (틀 + 실시간 채움) */}
      <div className="relative drop-shadow-[0_6px_18px_rgba(0,0,0,0.55)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/ui/rb-frame.png" alt="누적 뽑기 보상 (지정 선물권)" draggable={false} className="block w-full select-none" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/ui/rb-full.png" alt="" aria-hidden draggable={false} className="pointer-events-none absolute inset-0 h-full w-full select-none"
          style={{ clipPath: `inset(0 ${100 - fill}% 0 0)`, transition: "clip-path 0.7s cubic-bezier(0.22,1,0.36,1)" }} />
      </div>
      {/* 노드 엠블럼 — 각 게이지 아래에 달성/미달성 표시 */}
      <div className="relative mt-0.5 h-[clamp(56px,9.5vw,78px)]">
        {RB_NODES.map((x, i) => {
          const done = pullTotal >= milestones[i];
          return (
            <div key={i} className="absolute top-0 -translate-x-1/2" style={{ left: `${x}%`, width: "10.5%" }}>
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/ui/rb-emblem-${i}.png`} alt={`${milestones[i]}회`} draggable={false}
                  className={`block w-full select-none transition ${done ? "drop-shadow-[0_0_9px_rgba(255,205,90,0.85)]" : "opacity-90 grayscale brightness-[0.72]"}`} />
                {done && (
                  <span className="absolute bottom-[1%] left-1/2 w-[76%] -translate-x-1/2 rounded-full border border-amber-200/80 bg-gradient-to-b from-amber-300 to-amber-600 text-center text-[1.5vw] font-black leading-tight text-amber-950 sm:text-[10px]"
                    style={{ textShadow: "0 1px 0 rgba(255,240,200,0.5)" }}>달성</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
