// 출석·임무 보상 수령 — save3d(골드·뽑기권·지정 선택권·임무 상태)와 progress3d(룬 조각)를 함께 다룸.
// (save3d ↔ progress3d 순환 참조를 피하려고 별도 모듈)
import { loadSave, writeSave, type SaveData } from "./save3d";
import { addShards } from "./progress3d";
import {
  ATTEND, ATTEND_DAYS, DAILY, WEEKLY, DAILY_CHESTS, WEEKLY_CHEST,
  attendView, rolled, dayKey, missionDone, dailyPoints, addRewards, type Reward,
} from "./quest";

export interface ClaimOutcome { ok: boolean; save: SaveData; granted: Reward; reason?: string }

function grant(d: SaveData, r: Reward) {
  d.gold += r.gold ?? 0; d.tickets += r.tickets ?? 0; d.selectorTickets += r.selector ?? 0;
}
/** 지급 마무리 — 세이브 저장 후 룬 조각은 진행 데이터에 */
function finish(d: SaveData, r: Reward): ClaimOutcome {
  grant(d, r); writeSave(d); if (r.shards) addShards(r.shards);
  return { ok: true, save: d, granted: r };
}
const fail = (d: SaveData, reason: string): ClaimOutcome => ({ ok: false, save: d, granted: {}, reason });

/** 오늘의 출석 보상 받기 */
export function claimAttendance(): ClaimOutcome & { day: number } {
  const d = loadSave(), v = attendView(d.attend);
  if (v.claimedToday) return { ...fail(d, "오늘은 이미 출석했습니다."), day: v.count };
  const day = v.count + 1; // 1-based
  d.attend = { count: day, last: dayKey() };
  d.quest = rolled(d.quest); d.quest.d.attend++; d.quest.w.attend++;
  return { ...finish(d, ATTEND[Math.min(ATTEND_DAYS, day) - 1]), day };
}

/** 임무 보상 받기 */
export function claimMission(id: string): ClaimOutcome {
  const d = loadSave(); d.quest = rolled(d.quest);
  const daily = DAILY.find((m) => m.id === id), weekly = WEEKLY.find((m) => m.id === id), m = daily ?? weekly;
  if (!m) return fail(d, "알 수 없는 임무입니다.");
  const claimed = daily ? d.quest.dc : d.quest.wc, c = daily ? d.quest.d : d.quest.w;
  if (claimed.includes(id)) return fail(d, "이미 받은 보상입니다.");
  if (!missionDone(m, c)) return fail(d, "아직 임무를 완료하지 않았습니다.");
  claimed.push(id);
  return finish(d, m.reward);
}

/** 일일 활동 상자(점수 at) 받기 */
export function claimDailyChest(at: number): ClaimOutcome {
  const d = loadSave(); d.quest = rolled(d.quest);
  const chest = DAILY_CHESTS.find((c) => c.at === at);
  if (!chest) return fail(d, "알 수 없는 상자입니다.");
  if (d.quest.dChest.includes(at)) return fail(d, "이미 받은 상자입니다.");
  if (dailyPoints(d.quest) < at) return fail(d, "활동 점수가 부족합니다.");
  d.quest.dChest.push(at);
  return finish(d, chest.reward);
}

/** 주간 완주 상자 받기 */
export function claimWeeklyChest(): ClaimOutcome {
  const d = loadSave(); d.quest = rolled(d.quest);
  if (d.quest.wChest) return fail(d, "이미 받은 상자입니다.");
  if (!WEEKLY.every((m) => d.quest.wc.includes(m.id))) return fail(d, "주간 임무를 모두 완료해야 합니다.");
  d.quest.wChest = true;
  return finish(d, WEEKLY_CHEST);
}

/** 받을 수 있는 임무·상자를 한 번에 — kind 구간만(일일은 상자 포함) */
export function claimAllMissions(kind: "daily" | "weekly"): ClaimOutcome & { count: number } {
  const d = loadSave(); d.quest = rolled(d.quest);
  let total: Reward = {}, count = 0;
  if (kind === "daily") {
    for (const m of DAILY) if (!d.quest.dc.includes(m.id) && missionDone(m, d.quest.d)) { d.quest.dc.push(m.id); total = addRewards(total, m.reward); count++; }
    const pts = dailyPoints(d.quest);
    for (const c of DAILY_CHESTS) if (pts >= c.at && !d.quest.dChest.includes(c.at)) { d.quest.dChest.push(c.at); total = addRewards(total, c.reward); count++; }
  } else {
    for (const m of WEEKLY) if (!d.quest.wc.includes(m.id) && missionDone(m, d.quest.w)) { d.quest.wc.push(m.id); total = addRewards(total, m.reward); count++; }
    if (!d.quest.wChest && WEEKLY.every((m) => d.quest.wc.includes(m.id))) { d.quest.wChest = true; total = addRewards(total, WEEKLY_CHEST); count++; }
  }
  if (!count) return { ...fail(d, "받을 보상이 없습니다."), count };
  return { ...finish(d, total), count };
}
