// 출석·임무 보상 수령 규칙(순수 함수) — 세이브(골드·뽑기권·지정 선택권·임무 상태)와 진행(룬 조각)을 함께 바꾼다.
// 서버(app/api/action)가 실행한다. 날짜 판정은 quest.ts 의 한국 시각(KST) 기준.
import type { SaveData } from "./save3d";
import type { Progress } from "./progress3d";
import {
  ATTEND, ATTEND_DAYS, DAILY, WEEKLY, DAILY_CHESTS, WEEKLY_CHEST,
  attendView, rolled, dayKey, missionDone, dailyPoints, addRewards, type Reward,
} from "./quest";

export type ClaimOp = { ok: true; granted: Reward } | { ok: false; reason: string };

function grant(d: SaveData, p: Progress, r: Reward): ClaimOp {
  d.gold += r.gold ?? 0; d.tickets += r.tickets ?? 0; d.selectorTickets += r.selector ?? 0; p.shards += r.shards ?? 0;
  return { ok: true, granted: r };
}
const fail = (reason: string): ClaimOp => ({ ok: false, reason });

/** 오늘의 출석 보상 받기 */
export function opAttend(d: SaveData, p: Progress, now = new Date()): ClaimOp & { day?: number } {
  const v = attendView(d.attend, now);
  if (v.claimedToday) return fail("오늘은 이미 출석했습니다.");
  const day = v.count + 1; // 1-based
  d.attend = { count: day, last: dayKey(now) };
  d.quest = rolled(d.quest, now); d.quest.d.attend++; d.quest.w.attend++;
  return { ...grant(d, p, ATTEND[Math.min(ATTEND_DAYS, day) - 1]), day };
}

/** 임무 보상 받기 */
export function opMission(d: SaveData, p: Progress, id: string, now = new Date()): ClaimOp {
  d.quest = rolled(d.quest, now);
  const daily = DAILY.find((m) => m.id === id), weekly = WEEKLY.find((m) => m.id === id), m = daily ?? weekly;
  if (!m) return fail("알 수 없는 임무입니다.");
  const claimed = daily ? d.quest.dc : d.quest.wc, c = daily ? d.quest.d : d.quest.w;
  if (claimed.includes(id)) return fail("이미 받은 보상입니다.");
  if (!missionDone(m, c)) return fail("아직 임무를 완료하지 않았습니다.");
  claimed.push(id);
  return grant(d, p, m.reward);
}

/** 일일 활동 상자(점수 at) 받기 */
export function opDailyChest(d: SaveData, p: Progress, at: number, now = new Date()): ClaimOp {
  d.quest = rolled(d.quest, now);
  const chest = DAILY_CHESTS.find((c) => c.at === at);
  if (!chest) return fail("알 수 없는 상자입니다.");
  if (d.quest.dChest.includes(at)) return fail("이미 받은 상자입니다.");
  if (dailyPoints(d.quest) < at) return fail("활동 점수가 부족합니다.");
  d.quest.dChest.push(at);
  return grant(d, p, chest.reward);
}

/** 주간 완주 상자 받기 */
export function opWeeklyChest(d: SaveData, p: Progress, now = new Date()): ClaimOp {
  d.quest = rolled(d.quest, now);
  if (d.quest.wChest) return fail("이미 받은 상자입니다.");
  if (!WEEKLY.every((m) => d.quest.wc.includes(m.id))) return fail("주간 임무를 모두 완료해야 합니다.");
  d.quest.wChest = true;
  return grant(d, p, WEEKLY_CHEST);
}

/** 받을 수 있는 임무·상자를 한 번에 — kind 구간만(일일은 상자 포함) */
export function opClaimAll(d: SaveData, p: Progress, kind: "daily" | "weekly", now = new Date()): ClaimOp & { count?: number } {
  d.quest = rolled(d.quest, now);
  let total: Reward = {}, count = 0;
  if (kind === "daily") {
    for (const m of DAILY) if (!d.quest.dc.includes(m.id) && missionDone(m, d.quest.d)) { d.quest.dc.push(m.id); total = addRewards(total, m.reward); count++; }
    const pts = dailyPoints(d.quest);
    for (const c of DAILY_CHESTS) if (pts >= c.at && !d.quest.dChest.includes(c.at)) { d.quest.dChest.push(c.at); total = addRewards(total, c.reward); count++; }
  } else {
    for (const m of WEEKLY) if (!d.quest.wc.includes(m.id) && missionDone(m, d.quest.w)) { d.quest.wc.push(m.id); total = addRewards(total, m.reward); count++; }
    if (!d.quest.wChest && WEEKLY.every((m) => d.quest.wc.includes(m.id))) { d.quest.wChest = true; total = addRewards(total, WEEKLY_CHEST); count++; }
  }
  if (!count) return fail("받을 보상이 없습니다.");
  return { ...grant(d, p, total), count };
}
