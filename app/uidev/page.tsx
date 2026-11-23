"use client";

// DEV 전용 — 메타 화면 미리보기(로그인 없이). /uidev?s=runes|ranking|survival|guide|gacha|gameover|gameover-s
// 헤드리스 스크린샷으로 UI 톤을 비교·검증하기 위한 페이지. 프로덕션에서는 아무것도 렌더하지 않는다.
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { RuneScene, RankingScene, SurvivalScene } from "../_components/MetaScenes";
import GuideScene from "../_components/GuideScene";
import GachaScene from "../_components/GachaScene";
import Game3D, { GameOverPanel } from "../_components/Game3D";
import { FrameButton, PlateButton, PlateIcon, TopResources } from "../_components/hudFrames";
import SoundToggle from "../_components/SoundToggle";
import { CHARACTERS, PULL_COST_SINGLE, PULL_COST_TEN, PULL_TICKET_SINGLE, PULL_TICKET_TEN, PULL_MILESTONES } from "@/lib/game/content3d";
import { loadProgress, setProgressCache, type Progress } from "@/lib/game/progress3d";
import { loadSave, setActiveUser, type SaveData } from "@/lib/game/save3d";

const NAMES = ["달빛검객", "불꽃마녀", "강철곰", "새벽궁수", "그림자", "별바라기", "무쇠주먹", "청룡", "은빛늑대", "시간여행자", "철벽", "바람", "독수리눈", "검은장미"];
function mockRecords() {
  const now = Date.now();
  return NAMES.map((n, i) => {
    const c = CHARACTERS[i % CHARACTERS.length];
    const time = 1500 - i * 97, kills = 2400 - i * 150;
    return { username: i === 6 ? "me" : `u${i}`, displayName: n, charId: c.id, charName: c.name, mode: i % 3 === 2 ? "stage" : "survival", score: 62000 - i * 3900, time, kills, level: 40 - i * 2, chapter: 14 - i, at: now - i * 86400000 };
  });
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
  if (s === "gameover" || s === "gameover-s") { const sv = s === "gameover-s"; return <div className="fixed inset-0" style={{ background: "url(/ui/stage-select-bg.jpg) center/cover" }}><GameOverPanel result={{ kills: 1322, level: 17, time: 217, gold: 486, chapter: 3, survival: sv }} gold={486} reward={{ shards: 16, score: 17287, rank: 1, newBestSurvival: sv } as never} onRestart={() => {}} onExit={() => {}} /></div>; }
  if (s === "guide") return <GuideScene onBack={() => {}} />;
  if (s === "gacha") return <GachaScene gold={save.gold} tickets={save.tickets} selectorTickets={0} shards={340} pullTotal={37} costSingle={PULL_COST_SINGLE} costTen={PULL_COST_TEN} ticketCostSingle={PULL_TICKET_SINGLE} ticketCostTen={PULL_TICKET_TEN} milestones={PULL_MILESTONES} odds="" owned={save.owned} user={{ displayName: "테스트", isAdmin: false }} onPull={() => {}} onBack={() => {}} onLogout={() => {}} />;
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
      {s === "survival" && <SurvivalScene me="me" progress={progress} heroId="knight" heroName="수습 기사" onStart={() => {}} onBack={() => {}} onProgress={() => {}} />}
    </main>
  );
}

// 룬 각인 샌드박스 — 관리자 모드 가상 계정(서버 전송 없음: 클라우드는 로그인 시에만 켜짐)으로 실제 각인 확률/연출을 눌러 본다
function RunesSandbox({ progress, save }: { progress: Progress; save: SaveData }) {
  const [st, setSt] = useState(() => { setActiveUser("uidev", true, save); setProgressCache(progress); return { p: loadProgress(), s: loadSave() }; });
  return <RuneScene progress={st.p} save={st.s} onChange={(p, s) => setSt({ p, s })} onBack={() => {}} />;
}
