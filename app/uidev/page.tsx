"use client";

// DEV 전용 — 메타 화면 미리보기(로그인 없이). /uidev?s=runes|ranking|survival|guide|gacha|gameover|gameover-s
// 헤드리스 스크린샷으로 UI 톤을 비교·검증하기 위한 페이지. 프로덕션에서는 아무것도 렌더하지 않는다.
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { RuneScene, RankingScene, SurvivalScene } from "../_components/MetaScenes";
import GuideScene from "../_components/GuideScene";
import GachaScene from "../_components/GachaScene";
import Game3D, { GameOverPanel, ShopPanel } from "../_components/Game3D";
import type { ShopItem } from "@/lib/game/engine3d";

// 인게임 상점 미리보기 — 구매하면 골드 차감·레벨 증가(엔진 buyShopItem과 같은 가격식: base × (레벨+1))
function ShopDemo() {
  const BASE: { id: string; title: string; description: string; icon: string; base: number; max: number; lv: number }[] = [
    { id: "s_hp", title: "강철 체력", description: "최대 체력 +30", icon: "❤️", base: 12, max: 6, lv: 2 },
    { id: "s_dmg", title: "공격 강화", description: "전체 데미지 +15%", icon: "⚔️", base: 18, max: 6, lv: 1 },
    { id: "s_haste", title: "속사", description: "공격속도 +12%", icon: "⚡", base: 18, max: 6, lv: 0 },
    { id: "s_speed", title: "민첩", description: "이동 속도 +0.8", icon: "👟", base: 15, max: 5, lv: 5 },
    { id: "s_magnet", title: "자석", description: "획득 범위 +2", icon: "🧲", base: 12, max: 5, lv: 0 },
    { id: "s_heal", title: "응급 치료", description: "체력 전체 회복", icon: "✚", base: 10, max: 99, lv: 1 },
  ];
  const [gold, setGold] = useState(64);
  const [lv, setLv] = useState<Record<string, number>>(Object.fromEntries(BASE.map((b) => [b.id, b.lv])));
  const items: ShopItem[] = BASE.map((b) => ({ id: b.id, title: b.title, description: b.description, icon: b.icon, cost: b.base * ((lv[b.id] ?? 0) + 1), level: lv[b.id] ?? 0, maxLevel: b.max }));
  const buy = (id: string) => { const it = items.find((i) => i.id === id); if (!it || it.level >= it.maxLevel || gold < it.cost) return; setGold(gold - it.cost); setLv({ ...lv, [id]: it.level + 1 }); };
  return <div className="fixed inset-0" style={{ background: "url(/ui/stage-select-bg.jpg) center/cover" }}><ShopPanel items={items} gold={gold} onBuy={buy} onBack={() => {}} /></div>;
}
import { FrameButton, PlateButton, PlateIcon, TopResources } from "../_components/hudFrames";
import SoundToggle from "../_components/SoundToggle";
import LoadingScreen from "../_components/LoadingScreen";
import { STAGES, CHARACTERS, PULL_COST_SINGLE, PULL_COST_TEN, PULL_TICKET_SINGLE, PULL_TICKET_TEN, PULL_MILESTONES, getCharacter, charEmblem } from "@/lib/game/content3d";
import SummonCinematic from "../_components/SummonCinematic";

// 소환 시네마틱 미리보기 — summon1(신화 1회) / summon1e(에픽 1회) / summon10(레전드·에픽 섞인 10연)
const SUMMON_SETS: Record<string, string[]> = {
  summon1: ["rift"], summon1e: ["frost"], summon1c: ["knight"],
  summon10: ["knight", "archer", "frost", "skiskel", "knight", "chrono", "archer", "pyro", "skiskel", "mechanic"],
};
function SummonDemo({ ids }: { ids: string[] }) {
  const [k, setK] = useState(0);
  return <SummonCinematic key={k} results={ids.map((id, i) => ({ id, isNew: i % 4 === 1 }))} getChar={(id) => ({ ...getCharacter(id), img: charEmblem(id) })} milestonesHit={ids.length > 1 ? [300] : []} onClose={() => setK(k + 1)} />;
}
import { loadProgress, setProgressCache, type Progress } from "@/lib/game/progress3d";
import { loadSave, setActiveUser, defaultSave, type SaveData } from "@/lib/game/save3d";
import { gachaPull, setLocalMode } from "@/lib/game/actions";
import { AttendanceScene, MissionScene, QuickMenu } from "../_components/QuestScenes";
import MenuScene from "../_components/MenuScene";
import { dayKey, emptyQuest, weekKey, shiftWeek } from "@/lib/game/quest";
import { challengeFor, type WeeklyStatus } from "@/lib/game/weekly";
import { WeeklySettlement, WeeklyChallengeModal } from "../_components/WeeklyScenes";
import CharacterSelectScene from "../_components/CharacterSelectScene";
import { MenuTour } from "../_components/TutorialUi";

// 캐릭터 선택 미리보기 — 최대 자릿수 재화(상단 바 5개 한 줄 배치 확인용)
const CS_GRADE = {
  common:    { label: "일반",   ring: "ring-slate-400",  text: "text-slate-200",  plate: "linear-gradient(160deg,#cdd6e2,#49566b)", glow: "" },
  epic:      { label: "에픽",   ring: "ring-violet-400", text: "text-violet-300", plate: "linear-gradient(160deg,#c4a6ff,#5b21b6)", glow: "" },
  legendary: { label: "레전드", ring: "ring-amber-400",  text: "text-amber-300",  plate: "linear-gradient(160deg,#ffe07a,#b45309)", glow: "" },
  mythic:    { label: "신화",   ring: "ring-rose-400",   text: "text-rose-300",   plate: "linear-gradient(160deg,#ff9a9a,#b91c1c)", glow: "" },
};
function CharSelectDemo() {
  const [preview, setPreview] = useState("rift");
  const save = { ...defaultSave(), gold: 999999999, tickets: 1004, owned: ["knight"], selected: "knight" } as SaveData;
  return <CharacterSelectScene save={save} user={{ displayName: "관리자", isAdmin: true }} shards={99999} preview={preview} grade={CS_GRADE}
    onPreview={setPreview} onSelect={() => {}} onUpgrade={() => {}} onClaim={() => {}} onBack={() => {}} onLogout={() => {}} />;
}

const NAMES = ["달빛검객", "불꽃마녀", "강철곰", "새벽궁수", "그림자", "별바라기", "무쇠주먹", "청룡", "은빛늑대", "시간여행자", "철벽", "바람", "독수리눈", "검은장미"];
function mockRecords() {
  const now = Date.now(), wk = weekKey(), ch = challengeFor(wk), lch = challengeFor(shiftWeek(wk, -1)), hero = CHARACTERS.find((c) => c.id === ch.heroId)!, lhero = CHARACTERS.find((c) => c.id === lch.heroId)!;
  const base = NAMES.map((n, i) => {
    const c = CHARACTERS[i % CHARACTERS.length];
    const time = 1500 - i * 97, kills = 2400 - i * 150;
    return { username: i === 6 ? "me" : `u${i}`, displayName: n, charId: c.id, charName: c.name, mode: i % 3 === 2 ? "stage" : "survival", score: 62000 - i * 3900, time, kills, level: 40 - i * 2, chapter: 14 - i, at: now - i * 86400000, week: null as string | null };
  });
  // 주간 도전(이번 주·지난주) 샘플 — 지정 영웅 고정
  const trial = NAMES.slice(0, 11).map((n, i) => ({ username: i === 4 ? "me" : `u${i}`, displayName: n, charId: hero.id, charName: hero.name, mode: "challenge", score: 30000 - i * 1700, time: 1130 - i * 71, kills: 1900 - i * 120, level: 31 - i, chapter: 8 - Math.floor(i / 2), at: now - i * 3600000, week: wk }));
  const lastTrial = NAMES.slice(2, 9).map((n, i) => ({ username: `u${i + 2}`, displayName: n, charId: lhero.id, charName: lhero.name, mode: "challenge", score: 25000 - i * 1500, time: 980 - i * 64, kills: 1500 - i * 110, level: 27 - i, chapter: 7 - Math.floor(i / 2), at: now - 8 * 86400000 - i * 3600000, week: shiftWeek(wk, -1) }));
  return [...base, ...trial, ...lastTrial];
}
function mockWeekly(claimed = false): WeeklyStatus {
  const wk = weekKey();
  return {
    week: wk,
    cur: { challenge: { rank: 5, best: 846, total: 11 }, score: { rank: 7, best: 38600, total: 14 } },
    last: { week: shiftWeek(wk, -1), challenge: { rank: 3, best: 852, total: 27 }, score: { rank: 12, best: 41200, total: 38 }, reward: { tickets: 98, shards: 49, gold: 38000 }, claimed },
  };
}

// 랭킹 API 를 샘플 기록으로 대체(이 dev 페이지 모듈이 로드될 때 1회, 자식 컴포넌트의 fetch 보다 먼저)
if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") {
  const w = window as unknown as { __uidevFetch?: boolean };
  if (!w.__uidevFetch) {
    w.__uidevFetch = true;
    const real = window.fetch.bind(window);
    window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("/api/ranking") && location.pathname.startsWith("/uidev")) return Promise.resolve(new Response(JSON.stringify({ records: mockRecords() }), { headers: { "content-type": "application/json" } }));
      return real(input, init);
    }) as typeof fetch;
  }
}

export default function UiDev() {
  return <Suspense fallback={null}><UiDevInner /></Suspense>;
}
function UiDevInner() {
  const s = useSearchParams().get("s") ?? "runes";
  if (process.env.NODE_ENV === "production") return null;
  const progress: Progress = { shards: 340, runes: { might: 6, life: 4, swift: 2, fury: 0, ward: 3, regen: 1 }, heroRunes: { knight: 2, frost: 1 }, bestSurvival: 742, bestSurvivalWave: 6, survivalRuns: 17, tierClaimed: ["silver"], runePity: { might: 12 } };
  const save = { gold: 128400, tickets: 12, selectorTickets: 0, owned: ["knight", "skiskel", "archer", "frost"], selected: "knight", copies: {}, charLevel: {}, sensitivity: 1, clearedStages: [], pullTotal: 37, milestonesClaimed: [] } as unknown as SaveData;
  if (s === "game") return <Game3D opts={{ preview: "monsters", charId: "knight", ability: "knight", startTheme: 0, maxHp: 999999 }} />;
  if (s === "load") return <LoadDemo />;
  if (s === "game-surv") return <Game3D opts={{ charId: "knight", ability: "knight", survival: true, maxHp: 999999 }} />; // 오래 생존하기 HUD(전장 이벤트 추적 창) 확인용
  if (s === "game-runes") return <Game3D opts={{ charId: "knight", ability: "knight", startTheme: 0, runeSkills: { execute: 0.5, undying: 0.6, desperate: 0.4, frenzy: 10, aegis: 8, firstAid: 0.4 } }} />; // 룬 스킬 III단계 전부 — HUD 표식·발동 확인용(window.__eng)
  if (s === "game-load") return <Game3D loadInfo={{ mode: "stage", artId: "lava", kicker: "제 8 전장", title: "용암 지옥", desc: "작열하는 마그마의 최종 전장", danger: 4, heroId: "knight", heroLevel: 3 }} opts={{ charId: "knight", ability: "knight", startTheme: 3, startChapter: 8, maxHp: 999999 }} />;
  if (s === "game-tut") return <Game3D loadInfo={{ mode: "tutorial", artId: "trial", kicker: "기초 훈련", title: "훈련장", desc: "훈련 교관과 함께 이동 · 전투 · 성장의 기본을 하나씩 익힙니다.", danger: 0, heroId: "knight", heroLevel: 1 }} opts={{ charId: "knight", ability: "knight", tutorial: true }} onTutorialEnd={(c) => { (window as unknown as { __tutEnd?: boolean }).__tutEnd = c; }} />; // 튜토리얼(훈련장)
  if (s === "tour") return <TourDemo />; // 메뉴 안내(코치 마크)
  if (s === "game-trial") return <Game3D challenge={challengeFor(weekKey())} opts={{ preview: "monsters", charId: "knight", ability: "knight", startTheme: 0, maxHp: 999999 }} />;
  if (s === "gameover" || s === "gameover-s") { const sv = s === "gameover-s"; return <div className="fixed inset-0" style={{ background: "url(/ui/stage-select-bg.jpg) center/cover" }}><GameOverPanel result={{ kills: 1322, level: 17, time: 217, gold: 486, chapter: 3, survival: sv }} gold={486} reward={{ shards: 16, score: 17287, rank: 1, newBestSurvival: sv } as never} onRestart={() => {}} onExit={() => {}} /></div>; }
  if (s === "guide") return <GuideScene onBack={() => {}} />;
  if (s === "shop") return <ShopDemo />;
  if (s === "attend" || s === "missions") return <QuestSandbox kind={s} />;
  if (s === "menuquick") return <MenuQuickDemo />;
  if (SUMMON_SETS[s]) return <SummonDemo ids={SUMMON_SETS[s]} />;
  if (s === "gacha") return <GachaSandbox />;
  if (s === "charselect") return <CharSelectDemo />;
  return (
    <main className="relative flex min-h-[100dvh] w-full flex-col items-center overflow-y-auto bg-gradient-to-b from-[#0b1020] to-[#05070f] px-4 py-8 text-white">
      <div className="relative z-30 -mt-5 flex w-full flex-wrap items-center justify-between gap-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/ui/logo-pandus.webp" alt="팬더스" className="h-14 w-auto sm:h-16" />
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <TopResources gold={save.gold} tickets={save.tickets} shards={340} name="관리자" />
          <div className="relative"><FrameButton src="/ui/btn-logout.webp" size="46px" onClick={() => {}} title="로그아웃" glow="rgba(255,120,40,0.6)" /><div className="absolute left-1/2 top-full z-30 mt-1.5 flex -translate-x-1/2 flex-col items-center gap-1.5">{s === "topbar" && <><PlateButton icon={<PlateIcon kind="guide" />} label="가이드" onClick={() => {}} /><PlateButton icon={<PlateIcon kind="key" />} label="복구 코드" onClick={() => {}} /></>}<SoundToggle /></div></div>
        </div>
      </div>
      {s === "runes" && <RunesSandbox progress={progress} save={save} />}
      {s === "ranking" && <RankingScene me="me" onBack={() => {}} />}
      {s === "ranking-week" && <RankingScene me="me" onBack={() => {}} initialBoard="score" initialPeriod="week" />}
      {s === "ranking-trial" && <RankingScene me="me" onBack={() => {}} initialBoard="challenge" />}
      {s === "survival" && <SurvivalScene me="me" progress={progress} heroId="knight" heroName="수습 기사" weekly={mockWeekly()} onStart={() => {}} onChallenge={() => {}} onSettle={() => {}} onBack={() => {}} onProgress={() => {}} />}
      {s === "weekly-settle" && <WeeklySettlement status={mockWeekly()} onClaim={async () => { await new Promise((r) => setTimeout(r, 400)); return true; }} onClose={() => {}} />}
      {s === "weekly-detail" && <WeeklyChallengeModal ch={challengeFor(weekKey())} lastCh={challengeFor(shiftWeek(weekKey(), -1))} status={mockWeekly()} records={mockRecords() as never} me="me" onClose={() => {}} onEnter={() => {}} onSettle={() => {}} />}
    </main>
  );
}

// 룬 각인 샌드박스 — 관리자 모드 가상 계정(서버 전송 없음: 클라우드는 로그인 시에만 켜짐)으로 실제 각인 확률/연출을 눌러 본다
// 출석·임무 미리보기 — 출석 9일째(어제까지), 임무 일부 진행 상태의 가짜 계정(실제 수령 로직 그대로 동작)
function questSeed(): SaveData {
  const y = new Date(); y.setDate(y.getDate() - 1);
  const s = defaultSave();
  s.gold = 52000; s.tickets = 34;
  s.attend = { count: 9, last: dayKey(y) };
  s.quest = { ...emptyQuest(), d: { attend: 0, runs: 2, kills: 342, clears: 1, elites: 1, pulls: 10, playSec: 640, survRuns: 0 }, w: { attend: 3, runs: 11, kills: 2610, clears: 8, elites: 6, pulls: 34, playSec: 4210, survRuns: 1 }, dc: ["d_boss"], wc: ["w_boss"] };
  return s;
}
function QuestSandbox({ kind }: { kind: "attend" | "missions" }) {
  const [s, setS] = useState(() => { setLocalMode(true); setActiveUser("uidev-quest", false, questSeed()); setProgressCache({ shards: 120 }); return loadSave(); });
  const bg = <div className="fixed inset-0 -z-10 bg-black" />;
  return <main className="relative flex min-h-[100dvh] w-full flex-col items-center px-4 py-8 text-white">{bg}{kind === "attend" ? <AttendanceScene save={s} onChange={setS} onBack={() => {}} /> : <MissionScene save={s} onChange={setS} onBack={() => {}} />}</main>;
}
// 뽑기 미리보기 — 가짜 계정으로 실제 뽑기를 돌려 천장·기록이 쌓인 상태(무작위라 브라우저에서만 생성)
function GachaSandbox() {
  const [st, setSt] = useState<SaveData | null>(null);
  useEffect(() => {
    let alive = true;
    const seed = { ...defaultSave(), gold: 900000, tickets: 1200, pullTotal: 290 };
    setLocalMode(true); // 서버 없이 같은 규칙을 브라우저에서 실행
    setActiveUser("uidev-gacha", false, seed);
    void (async () => {
      for (let i = 0; i < 6; i++) await gachaPull(10, "ticket");
      for (let i = 0; i < 5; i++) await gachaPull(1, "gold");
      if (alive) setSt(loadSave());
    })();
    // 검증용(천장 시뮬레이션): __pull = 실제 뽑기(Promise), __simReset = 골드 넉넉한 새 계정
    Object.assign(window, { __pull: gachaPull, __simReset: () => setActiveUser("uidev-gacha-sim", false, { ...defaultSave(), gold: 2_000_000_000 }) });
    return () => { alive = false; };
  }, []);
  if (!st) return <div className="fixed inset-0 bg-black" />;
  return <GachaScene gold={st.gold} tickets={st.tickets} selectorTickets={st.selectorTickets} shards={340} pullTotal={st.pullTotal} costSingle={PULL_COST_SINGLE} costTen={PULL_COST_TEN} ticketCostSingle={PULL_TICKET_SINGLE} ticketCostTen={PULL_TICKET_TEN} milestones={PULL_MILESTONES} odds="" owned={st.owned} pity={st.pity} pullLog={st.pullLog} user={{ displayName: "테스트", isAdmin: false }} onPull={(n, p) => { void gachaPull(n === 10 ? 10 : 1, p).then((o) => { if (o.ok) setSt(o.save); }); }} onBack={() => {}} onLogout={() => {}} />;
}
// 로딩 화면 미리보기 — /uidev?s=load&a=<스테이지id>&m=stage|survival|challenge&p=0.62&done=1
function LoadDemo() {
  const q = useSearchParams();
  const a = q.get("a") ?? "lava", m = (q.get("m") ?? "stage") as "stage" | "survival" | "challenge", p = Number(q.get("p") ?? "0.62");
  const st = STAGES.find((x) => x.id === a) ?? STAGES[0], ch = challengeFor(weekKey());
  const info = m === "challenge"
    ? { mode: m, artId: "trial", kicker: `주간 시련 · 제 ${ch.no}회`, title: ch.title, desc: ch.mods[0].lore, danger: 0, heroId: ch.heroId, heroLevel: 5, trial: ch }
    : m === "survival"
      ? { mode: m, artId: "plain", kicker: "오래 생존하기", title: "태초의 왕국", desc: "포탈 없는 무한의 전장 — 150초마다 보스가 강림하고, 버틸수록 적이 강해집니다.", danger: 0, heroId: "knight", heroLevel: 7 }
      : { mode: m, artId: st.id, kicker: `제 ${STAGES.indexOf(st) + 1} 전장`, title: st.name, desc: st.desc, danger: st.difficulty, heroId: "rift", heroLevel: 10 };
  return <div className="fixed inset-0 bg-black"><LoadExit at={Number(q.get("exitAt") ?? "0")}>{(done) => <LoadingScreen info={info} progress={done ? 1 : p} label={p < 0.65 ? "셰이더를 벼리는 중" : p < 0.9 ? "전장을 세우는 중" : "빛과 그림자를 맞추는 중"} done={done || q.get("done") === "1"} />}</LoadExit></div>;
}
/** exitAt(ms) 뒤에 done 으로 바꿔 입장 연출을 재생 */
function LoadExit({ at, children }: { at: number; children: (done: boolean) => React.ReactNode }) {
  const [done, setDone] = useState(false);
  useEffect(() => { if (!at) return; const id = window.setTimeout(() => setDone(true), at); return () => window.clearTimeout(id); }, [at]);
  return <>{children(done)}</>;
}
// 메뉴 안내 미리보기 — 실제 메뉴와 같은 자리(data-tour)에 같은 요소를 놓고 코치 마크를 띄운다
function TourDemo() {
  const [on, setOn] = useState(true);
  const keys = ["start", "hero", "stages", "gacha", "runes", "survival", "ranking", "exit"];
  return (
    <main className="relative flex min-h-[100dvh] w-full flex-col items-center px-4 py-8 text-white">
      <MenuScene heroImg={charEmblem("knight")} heroName="수습 기사" stageIcon="🌿" stageName="초원" />
      <QuickMenu attend={1} mission={3} onAttend={() => {}} onMission={() => {}} />
      <div className="relative z-30 -mt-5 flex w-full flex-wrap items-center justify-end gap-1.5">
        <div data-tour="resources"><TopResources gold={52000} tickets={13} shards={340} name="테스트" /></div>
        <div className="relative"><FrameButton src="/ui/btn-logout.webp" size="46px" onClick={() => {}} title="로그아웃" glow="rgba(255,120,40,0.6)" />
          <div className="absolute left-1/2 top-full z-30 mt-1.5 flex -translate-x-1/2 flex-col items-center gap-1.5"><div data-tour="guide"><PlateButton icon={<PlateIcon kind="guide" />} label="가이드" onClick={() => {}} /></div><SoundToggle /></div></div>
      </div>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2.5 px-4 pb-3">
        <div className="pointer-events-auto grid w-full max-w-xl grid-cols-4 gap-1.5 sm:gap-2 lg:max-w-5xl lg:grid-cols-8">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {keys.map((k) => <button key={k} data-tour={k} className="block w-full"><img src={`/menu-btn/v3/${k}.webp`} alt={k} className="block h-auto w-full" /></button>)}
        </div>
      </div>
      {on && <MenuTour onDone={() => setOn(false)} />}
    </main>
  );
}
function MenuQuickDemo() {
  return <><MenuScene heroImg={charEmblem("knight")} heroName="수습 기사" stageIcon="🌿" stageName="초원" /><QuickMenu attend={1} mission={3} onAttend={() => {}} onMission={() => {}} /></>;
}

function RunesSandbox({ progress, save }: { progress: Progress; save: SaveData }) {
  const [st, setSt] = useState(() => { setLocalMode(true); setActiveUser("uidev", true, save); setProgressCache(progress); return { p: loadProgress(), s: loadSave() }; });
  return <RuneScene progress={st.p} save={st.s} onChange={(p, s) => setSt({ p, s })} onBack={() => {}} />;
}
