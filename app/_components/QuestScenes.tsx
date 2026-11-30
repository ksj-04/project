"use client";

// 출석부 · 임무 화면 + 메인 메뉴 퀵 메뉴. 디자인 결은 룬 각인소(mmoUi)와 동일.
import { useCallback, useState } from "react";
import { UI, TITLE_FONT, SceneBackdrop, SceneTitle, Panel, SubHead, Btn, BackBtn, Tabs, UiStyles } from "./mmoUi";
import { NOISE, chamfer, useNow, remainText, RewardIcon, RewardList, WaxSeal, IronChest, Glyph, Groove, AlertGem, RewardBanner, type GlyphKind } from "./questUi";
import { menuAudio } from "@/lib/game/menuAudio";
import { t, tj } from "@/lib/i18n";
import type { SaveData } from "@/lib/game/save3d";
import { claimAttendance, claimMission, claimDailyChest, claimWeeklyChest, claimAllMissions } from "@/lib/game/actions";
import {
  ATTEND, ATTEND_DAYS, isBigDay, attendView, rolled, DAILY, WEEKLY, DAILY_CHESTS, DAILY_MAX_POINTS, WEEKLY_CHEST,
  missionProgress, missionDone, dailyPoints, msToNextDay, msToNextWeek, fmtRemain, rewardEntries, REWARD_NAME,
  type Reward, type Mission, type QuestCounters,
} from "@/lib/game/quest";

type Banner = { key: number; title: string; reward: Reward } | null;
function useBanner() {
  const [b, setB] = useState<Banner>(null);
  const show = (title: string, reward: Reward) => setB((p) => ({ key: (p?.key ?? 0) + 1, title, reward }));
  const clear = useCallback(() => setB(null), []);
  return { banner: b, show, clear };
}
function claimSound(big: boolean) { menuAudio.ui("thud"); menuAudio.ui(big ? "chest" : "coin"); if (big) menuAudio.ui("chime"); }

// ═══════════════════════════ 출석부 ═══════════════════════════
export function AttendanceScene({ save, onChange, onBack }: { save: SaveData; onChange: (s: SaveData) => void; onBack: () => void }) {
  const { now, ready } = useNow();
  const v = attendView(save.attend, now);
  const [stamped, setStamped] = useState<number>(0); // 방금 인장 찍은 날(연출용)
  const { banner, show, clear } = useBanner();
  const todayDay = v.claimedToday ? v.count : v.count + 1;
  const todayReward = ATTEND[todayDay - 1];

  const claim = async () => {
    const out = await claimAttendance();
    if (!out.ok) return;
    onChange(out.save); setStamped(out.day);
    claimSound(isBigDay(out.day));
    window.setTimeout(() => show(t("출석 {n}일차", { n: out.day }), out.granted), 420);
  };

  return (
    <section className="relative z-10 flex w-full max-w-[1280px] flex-1 flex-col items-center gap-4 pb-4">
      <UiStyles />
      <SceneBackdrop img="/ui/stage-select-bg.jpg" soft />
      <SceneTitle title={t("출석부")} desc={t("매일 출석해 도장을 찍으면 보상을 받습니다. 7일마다 특별 보상이 기다립니다.")} />

      <div className="relative z-10 grid w-full grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_330px]">
        {/* 출석판 */}
        <Panel title={t("출석 일지 · {n}일", { n: ATTEND_DAYS })} right={<span className="text-[12px] font-bold" style={{ color: UI.dim }}>{tj("누적 {count} / {total}일", { count: <b className="tabular-nums" style={{ color: UI.gold }}>{v.count}</b>, total: ATTEND_DAYS })}</span>}>
          <AttendTrack count={v.count} />
          <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-7">
            {ATTEND.map((r, i) => {
              const day = i + 1, claimed = day <= v.count, today = !v.claimedToday && day === v.count + 1;
              return <DayCell key={day} day={day} reward={r} state={claimed ? "claimed" : today ? "today" : "future"} big={isBigDay(day)} fresh={stamped === day} onClaim={today ? claim : undefined} />;
            })}
          </div>
        </Panel>

        {/* 오늘의 보상 */}
        <div className="flex flex-col gap-3">
          <Panel title={t("오늘의 보상")}>
            <div className="flex flex-col items-center">
              <span className="text-[11px] font-bold tracking-[0.4em]" style={{ color: "#8f7a55" }}>DAY {String(todayDay).padStart(2, "0")}</span>
              <Showcase reward={todayReward} big={isBigDay(todayDay)} claimed={v.claimedToday} />
              <span className="mt-2 text-center text-[17px]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#ecd6a6", textShadow: "0 1px 2px #000" }}>
                {rewardEntries(todayReward).map((e) => `${REWARD_NAME[e.kind]} ${e.amount.toLocaleString()}`).join(" · ")}
              </span>
              <div className="mt-4 w-full">
                {v.claimedToday ? (
                  <>
                    <Btn variant="secondary" disabled className="h-12 w-full text-base">{t("오늘 출석 완료")}</Btn>
                    <p className="mt-2 text-center text-[12px] font-bold" style={{ color: UI.dim }}>{tj("다음 출석까지 {time}", { time: <span className="tabular-nums" style={{ color: UI.text }}>{remainText(ready, msToNextDay(now), fmtRemain)}</span> })}</p>
                  </>
                ) : (
                  <Btn className="h-12 w-full text-[17px]" onClick={claim}>{t("출석 도장 찍기")}</Btn>
                )}
              </div>
            </div>
          </Panel>
          <Panel title={t("특별 보상")}>
            <div className="flex flex-col gap-1.5">
              {[7, 14, 21, 28].map((d) => {
                const got = d <= v.count, left = d - v.count - (v.claimedToday ? 0 : 1);
                return (
                  <div key={d} className="flex items-center gap-3 border-b px-1 pb-1.5 last:border-0" style={{ borderColor: UI.line }}>
                    <span className="w-12 shrink-0 text-[12px] font-bold tracking-wider" style={{ color: got ? UI.faint : UI.gold, fontFamily: TITLE_FONT }}>{t("{n}일째", { n: d })}</span>
                    <RewardList reward={ATTEND[d - 1]} size={24} dim={got} className="flex-1" />
                    <span className="shrink-0 text-[11px] font-bold" style={{ color: got ? "#c46a58" : UI.dim }}>{got ? t("수령 완료") : left <= 0 ? t("오늘") : t("{n}일 남음", { n: left })}</span>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-[11px] leading-[1.6]" style={{ color: UI.faint }}>· {t("출석은 매일 자정에 갱신됩니다.")}<br />· {t("빠진 날이 있어도 다음 칸부터 이어서 받을 수 있습니다.")}<br />· {t("{n}일을 모두 받으면 새 출석부가 시작됩니다.", { n: ATTEND_DAYS })}</p>
          </Panel>
        </div>
      </div>
      <div className="relative z-10 mt-1"><BackBtn onClick={onBack} /></div>
      {banner && <RewardBanner key={banner.key} title={banner.title} reward={banner.reward} onDone={clear} />}
    </section>
  );
}

/** 출석 진행 홈 + 7일 단위 보석 표식 */
function AttendTrack({ count }: { count: number }) {
  return (
    <div className="relative px-3 pt-1">
      <Groove value={count} max={ATTEND_DAYS} h={9} />
      {[7, 14, 21, 28].map((d) => {
        const on = count >= d;
        return (
          <span key={d} className="absolute top-[-3px] flex -translate-x-1/2 flex-col items-center" style={{ left: `calc(12px + (100% - 24px) * ${d / ATTEND_DAYS})` }}>
            <span className="h-[17px] w-[17px] rotate-45" style={{ background: on ? "linear-gradient(135deg,#fff1c4,#d9a948 45%,#6a4a18)" : "linear-gradient(135deg,#4a4339,#1c1915)", boxShadow: `0 0 0 1px #0a0806, inset 0 1px 1px rgba(255,240,200,${on ? 0.7 : 0.15})${on ? ", 0 0 8px rgba(255,196,90,0.6)" : ""}` }} />
            <span className="mt-1 text-[10px] font-bold" style={{ color: on ? UI.gold : UI.faint }}>{t("{n}일", { n: d })}</span>
          </span>
        );
      })}
    </div>
  );
}

/** 출석 칸 — 각진 철판. claimed: 어두워지고 붉은 인장 / today: 촛불빛 + 금테 / big: 청동 장식 테 */
function DayCell({ day, reward, state, big, fresh, onClaim }: { day: number; reward: Reward; state: "claimed" | "today" | "future"; big: boolean; fresh: boolean; onClaim?: () => void }) {
  const e = rewardEntries(reward)[0], claimed = state === "claimed", today = state === "today";
  const frame = today ? "linear-gradient(160deg,#fff0c0,#c99a3e 35%,#6a4a18 65%,#e6c37a)"
    : big ? "linear-gradient(160deg,#c9a45c,#6a4e24 45%,#2e2212 70%,#a88444)" : "linear-gradient(160deg,#5a4b34,#2a2219 60%,#4a3d2a)";
  const C = big ? 10 : 7;
  return (
    <button type="button" onClick={onClaim} disabled={!onClaim} data-sfx="none" aria-label={[t("{n}일째", { n: day }), REWARD_NAME[e.kind], e.amount, claimed ? t("수령 완료") : today ? t("받기") : ""].filter(Boolean).join(" ")}
      className={`group relative block aspect-[1/1.18] w-full ${onClaim ? "cursor-pointer" : "cursor-default"} ${fresh ? "qa-thud" : ""}`}
      style={{ filter: today ? "drop-shadow(0 0 10px rgba(255,190,80,0.45))" : "drop-shadow(0 3px 5px rgba(0,0,0,0.6))" }}>
      <span className="absolute inset-0" style={{ clipPath: chamfer(C), background: frame }} />
      <span className="absolute inset-[1.5px] overflow-hidden" style={{ clipPath: chamfer(C - 0.5), backgroundColor: big ? "#1d1812" : "#171411", backgroundImage: `${NOISE}, linear-gradient(180deg, ${big ? "#2e261b" : "#26221d"} 0%, #100e0b 100%)` }}>
        {today && <span className="qa-candle absolute inset-x-0 bottom-0 h-3/4" style={{ background: "radial-gradient(70% 80% at 50% 100%, rgba(255,170,60,0.32), transparent 70%)" }} />}
        {today && <span className="qa-sheen absolute inset-0" />}
        {big && <span className="absolute inset-[5px]" style={{ clipPath: chamfer(C - 4), boxShadow: "inset 0 0 0 1px rgba(214,183,122,0.35)" }} />}
        {/* 머리: DAY nn */}
        <span className="absolute inset-x-0 top-[6%] flex items-baseline justify-center gap-1">
          <span className="text-[9px] font-bold tracking-[0.25em]" style={{ color: claimed ? UI.faint : "#8f7a55" }}>DAY</span>
          <span className="text-[17px] leading-none" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: claimed ? UI.faint : today ? "#ffe6a8" : big ? "#e7cf9c" : "#cbb894", textShadow: "0 -1px 0 #000, 0 1px 0 rgba(255,230,180,0.12)" }}>{String(day).padStart(2, "0")}</span>
        </span>
        {/* 보상 */}
        <span className="absolute inset-x-0 top-[30%] flex justify-center">
          <span className="relative">
            <span className="absolute -inset-2" style={{ background: "radial-gradient(circle, rgba(0,0,0,0.65), transparent 70%)" }} />
            <span className="relative"><RewardIcon kind={e.kind} size={big ? 46 : 38} dim={claimed} /></span>
          </span>
        </span>
        <span className="absolute inset-x-0 bottom-[7%] text-center text-[13px] font-bold tabular-nums" style={{ color: claimed ? UI.faint : "#f1e3bf", textShadow: "0 1px 1px #000" }}>×{e.amount.toLocaleString()}</span>
        {claimed && <span className="absolute inset-0 bg-black/35" />}
      </span>
      {big && !claimed && <span className="absolute left-1/2 top-[-6px] z-[2] -translate-x-1/2 whitespace-nowrap px-2 py-[1px] text-[9px] font-bold tracking-[0.2em]" style={{ clipPath: "polygon(6px 0,calc(100% - 6px) 0,100% 50%,calc(100% - 6px) 100%,6px 100%,0 50%)", background: "linear-gradient(180deg,#d9b46a,#7a5622)", color: "#1c1208" }}>{t("특별")}</span>}
      {today && <span className="absolute left-1/2 top-[-6px] z-[2] -translate-x-1/2 whitespace-nowrap px-2.5 py-[1px] text-[9px] font-black tracking-[0.2em]" style={{ clipPath: "polygon(6px 0,calc(100% - 6px) 0,100% 50%,calc(100% - 6px) 100%,6px 100%,0 50%)", background: "linear-gradient(180deg,#fff0c0,#c9963a)", color: "#2a1806" }}>{t("오늘")}</span>}
      {claimed && (
        <span className="absolute bottom-[17%] right-[3%] z-[3] grid h-[46%] w-[46%] place-items-center">
          {fresh && <span className="qa-dust absolute inset-0 rounded-full" style={{ background: "radial-gradient(circle, transparent 38%, rgba(190,170,140,0.55) 54%, transparent 72%)" }} />}
          <WaxSeal size={42} seed={day} className={fresh ? "qa-stamp" : ""} style={{ transform: "rotate(-12deg)" }} />
        </span>
      )}
    </button>
  );
}

/** 오늘의 보상 진열 — 청동 액자 + 아랫빛 */
function Showcase({ reward, big, claimed }: { reward: Reward; big: boolean; claimed: boolean }) {
  const e = rewardEntries(reward)[0];
  return (
    <div className="relative mt-1.5 h-[132px] w-[132px]">
      <span className="absolute inset-0" style={{ clipPath: chamfer(16), background: big ? "linear-gradient(160deg,#fff0c0,#c99a3e 35%,#5a3e14 65%,#e6c37a)" : "linear-gradient(160deg,#b9975a,#5a4426 50%,#9a7a44)" }} />
      <span className="absolute inset-[3px] overflow-hidden" style={{ clipPath: chamfer(14), backgroundColor: "#120f0c", backgroundImage: `${NOISE}, radial-gradient(70% 70% at 50% 62%, rgba(255,180,70,${claimed ? 0.05 : 0.28}), transparent 70%), linear-gradient(180deg,#2a241c,#0c0a08)` }}>
        <span className="absolute inset-[6px]" style={{ clipPath: chamfer(11), boxShadow: "inset 0 0 0 1px rgba(214,183,122,0.3)" }} />
      </span>
      <span className="absolute inset-0 grid place-items-center"><RewardIcon kind={e.kind} size={76} dim={claimed} /></span>
      <span className="absolute bottom-2 right-3 text-[16px] font-black tabular-nums" style={{ color: claimed ? UI.faint : "#fff1c8", textShadow: "0 1px 2px #000, 0 0 6px #000" }}>×{e.amount.toLocaleString()}</span>
      {claimed && <span className="absolute -bottom-2 -right-3 grid place-items-center"><WaxSeal size={64} seed={3} style={{ transform: "rotate(-12deg)" }} /></span>}
    </div>
  );
}

// ═══════════════════════════ 임무 ═══════════════════════════
const ICON_OF: Record<Mission["icon"], GlyphKind> = { seal: "seal", swords: "swords", skull: "skull", crown: "crown", elite: "elite", summon: "summon", hourglass: "hourglass", tower: "tower" };

export function MissionScene({ save, onChange, onBack }: { save: SaveData; onChange: (s: SaveData) => void; onBack: () => void }) {
  const { now, ready: clockReady } = useNow();
  const [tab, setTab] = useState<"daily" | "weekly">("daily");
  const [fresh, setFresh] = useState<string>("");
  const { banner, show, clear } = useBanner();
  const q = rolled(save.quest, now);
  const list = tab === "daily" ? DAILY : WEEKLY, c = tab === "daily" ? q.d : q.w, claimed = tab === "daily" ? q.dc : q.wc;
  const pts = dailyPoints(q);
  const ready = list.filter((m) => !claimed.includes(m.id) && missionDone(m, c)).length
    + (tab === "daily" ? DAILY_CHESTS.filter((ch) => pts >= ch.at && !q.dChest.includes(ch.at)).length : (!q.wChest && WEEKLY.every((m) => q.wc.includes(m.id)) ? 1 : 0));
  const dReady = DAILY.filter((m) => !q.dc.includes(m.id) && missionDone(m, q.d)).length + DAILY_CHESTS.filter((ch) => pts >= ch.at && !q.dChest.includes(ch.at)).length;
  const wReady = WEEKLY.filter((m) => !q.wc.includes(m.id) && missionDone(m, q.w)).length + (!q.wChest && WEEKLY.every((m) => q.wc.includes(m.id)) ? 1 : 0);

  const take = async (m: Mission) => { const out = await claimMission(m.id); if (!out.ok) return; onChange(out.save); setFresh(m.id); claimSound(false); window.setTimeout(() => show(m.title, out.granted), 380); };
  const takeChest = async (at: number) => { const out = await claimDailyChest(at); if (!out.ok) return; onChange(out.save); claimSound(true); show(t("활동 보상 {n}점", { n: at }), out.granted); };
  const takeWeekly = async () => { const out = await claimWeeklyChest(); if (!out.ok) return; onChange(out.save); claimSound(true); show(t("주간 완주 보상"), out.granted); };
  const takeAll = async () => { const out = await claimAllMissions(tab); if (!out.ok) return; onChange(out.save); claimSound(true); show(t("보상 {n}건 일괄 수령", { n: out.count }), out.granted); };

  return (
    <section className="relative z-10 flex w-full max-w-[1280px] flex-1 flex-col items-center gap-4 pb-4">
      <UiStyles />
      <SceneBackdrop img="/ui/gacha-bg.jpg" />
      <SceneTitle title={t("임무 게시판")} desc={t("길드 게시판의 의뢰를 완수하고 보상을 받으세요. 일일 임무는 매일, 주간 임무는 매주 월요일에 갱신됩니다.")} />

      <div className="relative z-10 w-full">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <Tabs value={tab} onChange={setTab} tabs={[
            { id: "daily", label: t("일일 임무"), icon: dReady ? <TabDot /> : undefined },
            { id: "weekly", label: t("주간 임무"), icon: wReady ? <TabDot /> : undefined },
          ]} />
          <div className="pb-1.5 text-[12px] font-bold" style={{ color: UI.dim }}>
            {tj("갱신까지 {time}", { time: <span className="tabular-nums" style={{ color: UI.text }}>{remainText(clockReady, tab === "daily" ? msToNextDay(now) : msToNextWeek(now), fmtRemain)}</span> })}
          </div>
        </div>

        <div key={tab} className="uiIn grid w-full grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_310px]">
          <Panel title={tab === "daily" ? t("오늘의 의뢰") : t("이번 주 의뢰")} right={<span className="text-[12px] font-bold" style={{ color: UI.dim }}>{tj("완료 {done} / {total}", { done: <b className="tabular-nums" style={{ color: UI.gold }}>{claimed.length}</b>, total: list.length })}</span>}>
            {tab === "daily" && <ActivityBar pts={pts} opened={q.dChest} onOpen={takeChest} />}
            <div className={`flex flex-col gap-2 ${tab === "daily" ? "mt-4" : ""}`}>
              {list.map((m, i) => (
                <MissionRow key={m.id} m={m} c={c} claimed={claimed.includes(m.id)} fresh={fresh === m.id} delay={i * 0.04} onClaim={() => take(m)} />
              ))}
            </div>
          </Panel>

          <div className="flex flex-col gap-3">
            {tab === "weekly" && (
              <Panel title={t("주간 완주 보상")}>
                <WeeklyChest done={q.wc.length} total={WEEKLY.length} opened={q.wChest} onOpen={takeWeekly} />
              </Panel>
            )}
            <Panel title={tab === "daily" ? t("오늘의 전투 기록") : t("이번 주 전투 기록")}>
              <Ledger c={c} />
              <Btn className="mt-4 h-11 w-full text-[15px]" disabled={!ready} onClick={takeAll}>{ready ? t("보상 모두 받기 ({n})", { n: ready }) : t("받을 보상 없음")}</Btn>
            </Panel>
          </div>
        </div>
      </div>
      <div className="relative z-10 mt-1"><BackBtn onClick={onBack} /></div>
      {banner && <RewardBanner key={banner.key} title={banner.title} reward={banner.reward} onDone={clear} />}
    </section>
  );
}
const TabDot = () => <span aria-hidden className="h-[7px] w-[7px] rotate-45" style={{ background: "linear-gradient(135deg,#ff8a7a,#c0201a)", boxShadow: "0 0 5px rgba(255,80,60,0.8)" }} />;

/** 임무 한 줄 — 각인 아이콘 · 의뢰 문구 · 진행 홈 · 보상 · 받기/진행 중/인장 */
function MissionRow({ m, c, claimed, fresh, delay, onClaim }: { m: Mission; c: QuestCounters; claimed: boolean; fresh: boolean; delay: number; onClaim: () => void }) {
  const p = missionProgress(m, c), done = missionDone(m, c), ready = done && !claimed;
  const fmt = (n: number) => (m.key === "playSec" ? t("{n}분", { n: Math.floor(n / 60) }) : n.toLocaleString());
  return (
    <div className="qa-row-in relative flex items-center gap-3 px-3 py-2.5 max-sm:flex-wrap"
      style={{ animationDelay: `${delay}s`, clipPath: chamfer(6), backgroundColor: ready ? "#221b12" : "#141210", backgroundImage: `${NOISE}, linear-gradient(90deg, ${ready ? "rgba(214,170,90,0.16)" : "rgba(255,255,255,0.02)"}, transparent 60%)`, boxShadow: `inset 0 0 0 1px ${ready ? "rgba(214,170,90,0.55)" : "#3a3022"}`, opacity: claimed ? 0.62 : 1 }}>
      {ready && <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: "linear-gradient(180deg,#fff0c0,#c99a3e)" }} />}
      {/* 아이콘 칸 */}
      <span className="relative grid h-12 w-12 shrink-0 place-items-center" style={{ clipPath: chamfer(6), background: "linear-gradient(160deg,#6a5434,#2a2116 55%,#5a4628)" }}>
        <span className="absolute inset-[1.5px] grid place-items-center" style={{ clipPath: chamfer(5), background: "radial-gradient(circle at 50% 35%, #2c261e, #0c0a08 75%)" }}>
          <Glyph kind={ICON_OF[m.icon]} className="h-7 w-7" color={ready ? "#f1d590" : claimed ? UI.faint : UI.gold} />
        </span>
      </span>
      {/* 문구 + 진행 */}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="truncate text-[15px]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: claimed ? UI.dim : "#ead7ad", textShadow: "0 1px 1px #000" }}>{m.title}</span>
          {m.points != null && <span className="shrink-0 text-[10px] font-bold" style={{ color: "#a8895a" }}>{t("활동 +{n}", { n: m.points })}</span>}
        </span>
        <span className="mt-0.5 block truncate text-[12px] font-semibold" style={{ color: UI.dim }}>{m.desc}</span>
        <span className="mt-1.5 flex items-center gap-2">
          <Groove value={p} max={m.goal} h={7} className="flex-1" color={done ? "#d9a948" : "#a8823e"} />
          <span className="w-[88px] shrink-0 text-right text-[11px] font-bold tabular-nums" style={{ color: done ? UI.good : UI.dim }}>{fmt(p)} / {fmt(m.goal)}</span>
        </span>
      </span>
      {/* 보상 */}
      <span className="flex w-[118px] shrink-0 flex-col items-start gap-1 border-l pl-3 max-sm:w-auto max-sm:border-0 max-sm:pl-0" style={{ borderColor: UI.line }}>
        <span className="text-[10px] font-bold tracking-[0.2em]" style={{ color: "#8f7a55" }}>{t("보상")}</span>
        <RewardList reward={m.reward} size={22} dim={claimed} />
      </span>
      {/* 버튼 / 인장 */}
      <span className="relative flex w-[92px] shrink-0 justify-center">
        {claimed ? (
          <span className="relative grid h-11 place-items-center">
            {fresh && <span className="qa-dust absolute h-14 w-14 rounded-full" style={{ background: "radial-gradient(circle, transparent 40%, rgba(190,170,140,0.5) 55%, transparent 72%)" }} />}
            <WaxSeal size={50} seed={m.id.length * 7 + m.goal} className={fresh ? "qa-stamp" : ""} style={{ transform: "rotate(-12deg)" }} />
          </span>
        ) : ready ? (
          <Btn className="h-10 w-full text-[15px]" onClick={onClaim}>{t("받기")}</Btn>
        ) : (
          <Btn variant="secondary" disabled className="h-10 w-full text-[13px]">{t("진행 중")}</Btn>
        )}
      </span>
    </div>
  );
}

/** 일일 활동 점수 — 진행 홈 위 3개 궤짝 */
function ActivityBar({ pts, opened, onOpen }: { pts: number; opened: number[]; onOpen: (at: number) => void }) {
  return (
    <div className="px-1">
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-[13px]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#dcc59a" }}>{t("활동 점수")}</span>
        <span className="text-[12px] font-bold" style={{ color: UI.dim }}><b className="text-[15px] tabular-nums" style={{ color: UI.gold }}>{pts}</b> / {DAILY_MAX_POINTS}</span>
      </div>
      <div className="relative pb-12 pr-6 pt-1">
        <Groove value={pts} max={DAILY_MAX_POINTS} h={10} />
        {DAILY_CHESTS.map((ch, i) => {
          const got = opened.includes(ch.at), can = pts >= ch.at && !got;
          return (
            <button key={ch.at} type="button" disabled={!can} onClick={() => onOpen(ch.at)} data-sfx="none" title={rewardEntries(ch.reward).map((e) => `${REWARD_NAME[e.kind]} ${e.amount}`).join(", ")}
              className="absolute top-[-16px] flex -translate-x-1/2 flex-col items-center disabled:cursor-default" style={{ left: `calc((100% - 24px) * ${ch.at / DAILY_MAX_POINTS})` }}>
              <span className={can ? "qa-rattle" : ""}><IronChest size={46} open={got} glow={can} tier={i as 0 | 1 | 2} /></span>
              <span className="mt-0.5 whitespace-nowrap text-[11px] font-bold tabular-nums" style={{ color: pts >= ch.at ? UI.gold : UI.faint }}>{t("{n}점", { n: ch.at })}</span>
              <span className="mt-0.5"><RewardList reward={ch.reward} size={16} dim={got} className="[&_span]:text-[11px]" /></span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function WeeklyChest({ done, total, opened, onOpen }: { done: number; total: number; opened: boolean; onOpen: () => void }) {
  const can = done >= total && !opened;
  return (
    <div className="flex flex-col items-center">
      <span className={can ? "qa-rattle" : ""}><IronChest size={96} open={opened} glow={can} tier={2} /></span>
      <RewardList reward={WEEKLY_CHEST} size={28} dim={opened} className="mt-2 justify-center" />
      <Groove value={done} max={total} h={8} className="mt-3 w-full" />
      <span className="mt-1 text-[12px] font-bold" style={{ color: UI.dim }}>{tj("주간 임무 {done} / {total} 완료", { done: <b className="tabular-nums" style={{ color: UI.gold }}>{done}</b>, total })}</span>
      <Btn className="mt-3 h-10 w-full" disabled={!can} onClick={onOpen}>{opened ? t("수령 완료") : can ? t("궤짝 열기") : t("모든 주간 임무 완료 시")}</Btn>
    </div>
  );
}

/** 전투 기록 장부 */
function Ledger({ c }: { c: QuestCounters }) {
  const rows: { g: GlyphKind; label: string; v: string }[] = [
    { g: "seal", label: "출석", v: t("{n}일", { n: c.attend }) },
    { g: "swords", label: "전투", v: t("{n}회", { n: c.runs }) },
    { g: "skull", label: "처치한 몬스터", v: c.kills.toLocaleString() },
    { g: "crown", label: "보스 처치", v: t("{n}회", { n: c.clears }) },
    { g: "elite", label: "중간 보스 처치", v: t("{n}회", { n: c.elites }) },
    { g: "summon", label: "영웅 소환", v: t("{n}회", { n: c.pulls }) },
    { g: "hourglass", label: "전투 시간", v: t("{m}분 {s}초", { m: Math.floor(c.playSec / 60), s: c.playSec % 60 }) },
    { g: "tower", label: "오래 생존하기", v: t("{n}회", { n: c.survRuns }) },
  ];
  return (
    <div className="flex flex-col">
      <SubHead>{t("기록")}</SubHead>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2 border-b py-[5px] last:border-0" style={{ borderColor: UI.line }}>
          <Glyph kind={r.g} className="h-4 w-4" color="#a8895a" />
          <span className="flex-1 text-[12px] font-bold" style={{ color: UI.dim }}>{t(r.label)}</span>
          <span className="text-[13px] font-bold tabular-nums" style={{ color: UI.text }}>{r.v}</span>
        </div>
      ))}
    </div>
  );
}

// ═══════════════════════════ 메인 메뉴 퀵 메뉴 ═══════════════════════════
/** 화면 왼쪽의 각진 철틀 버튼(출석부 · 임무) — 받을 보상이 있으면 붉은 마름모 보석 */
export function QuickMenu({ attend, mission, onAttend, onMission }: { attend: number; mission: number; onAttend: () => void; onMission: () => void }) {
  return (
    <div className="pointer-events-auto fixed left-3 top-[28%] z-30 flex flex-col gap-4 sm:left-5" data-tour="quick">
      <QuickBtn label={t("출석부")} glyph="calendar" alert={attend} onClick={onAttend} />
      <QuickBtn label={t("임무")} glyph="scroll" alert={mission} onClick={onMission} />
    </div>
  );
}
function QuickBtn({ label, glyph, alert, onClick }: { label: string; glyph: GlyphKind; alert: number; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} data-hover="" aria-label={label} className="group relative flex flex-col items-center transition-transform duration-150 hover:-translate-y-0.5 active:translate-y-px">
      <span className="relative block h-[62px] w-[62px]" style={{ filter: "drop-shadow(0 4px 6px rgba(0,0,0,0.75))" }}>
        <span className="absolute inset-0" style={{ clipPath: chamfer(12), background: alert ? "linear-gradient(160deg,#fff0c0,#c99a3e 35%,#5a3e14 65%,#e6c37a)" : "linear-gradient(160deg,#b9975a,#4a3820 50%,#8a6c3a)" }} />
        <span className="absolute inset-[2px] grid place-items-center overflow-hidden" style={{ clipPath: chamfer(11), backgroundColor: "#15110d", backgroundImage: `${NOISE}, radial-gradient(80% 80% at 50% 30%, #3a3127, #0e0b08 80%)` }}>
          <span className="absolute inset-[4px]" style={{ clipPath: chamfer(8), boxShadow: "inset 0 0 0 1px rgba(214,183,122,0.28)" }} />
          <span className="qa-sheen absolute inset-0 opacity-0 transition-opacity group-hover:opacity-100" />
          <Glyph kind={glyph} className="relative h-8 w-8 transition-transform duration-200 group-hover:scale-110" color={alert ? "#f6dc9a" : UI.gold} />
        </span>
      </span>
      <span className="mt-1 px-2 text-[13px] tracking-[0.12em]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#ecd6a6", textShadow: "0 1px 2px #000, 0 0 6px #000" }}>{label}</span>
      <AlertGem count={alert} className="-right-2 -top-2" />
    </button>
  );
}
