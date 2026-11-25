import { currentAccount, fail } from "@/lib/server/auth";
import { mutate, readState } from "@/lib/server/game";
import { currentWeek, lastWeek, rewardFor, standing } from "@/lib/server/weekly";
import { applyWeeklyClaim } from "@/lib/game/rules";
import type { WeeklyStatus } from "@/lib/game/weekly";

// 주간 시즌 현황 — 이번 주 내 순위(주간 도전·주간 점수) + 지난주 정산(순위 보상, 주당 1회)
export async function GET() {
  const acc = await currentAccount(); if (!acc) return fail("로그인이 필요합니다.", 401);
  try {
    const week = currentWeek(), lw = lastWeek();
    const [cc, cs, lc, ls, st] = await Promise.all([
      standing(acc.id, "challenge", week), standing(acc.id, "score", week),
      standing(acc.id, "challenge", lw), standing(acc.id, "score", lw), readState(acc),
    ]);
    const status: WeeklyStatus = {
      week,
      cur: { challenge: cc, score: cs },
      last: { week: lw, challenge: lc, score: ls, reward: rewardFor(lc, ls), claimed: st.save.weeklyClaimed.includes(lw) },
    };
    return Response.json(status);
  } catch (e) {
    console.error("weekly get failed:", e);
    return fail("주간 정보를 불러오지 못했습니다.", 500);
  }
}

// 지난주 순위 보상 받기 — 순위는 지난주가 끝난 뒤라 더 바뀌지 않는다
export async function POST() {
  const acc = await currentAccount(); if (!acc) return fail("로그인이 필요합니다.", 401);
  try {
    const lw = lastWeek();
    const [lc, ls] = await Promise.all([standing(acc.id, "challenge", lw), standing(acc.id, "score", lw)]);
    if (!lc && !ls) return fail("지난주 기록이 없어 받을 보상이 없습니다.", 409);
    const reward = rewardFor(lc, ls);
    const out = await mutate(acc, (save, progress) => {
      const r = applyWeeklyClaim(save, progress, lw, reward);
      return r.ok ? { ok: true, result: reward } : r;
    });
    if (!out.ok) return fail(out.error, 409);
    return Response.json({ save: out.save, progress: out.progress, result: { granted: reward, week: lw, challenge: lc, score: ls } });
  } catch (e) {
    console.error("weekly claim failed:", e);
    return fail("정산에 실패했습니다. 잠시 후 다시 시도해 주세요.", 500);
  }
}
