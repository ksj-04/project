import "server-only";
import { q, num, NOT_ADMIN } from "./db";
import { shiftWeek, weekKey, weekStartMs } from "@/lib/game/quest";
import { bracketOf, type Standing, type WeeklyBoard } from "@/lib/game/weekly";
import { addRewards, type Reward } from "@/lib/game/quest";

// 주간 보드 순위 — 계정별 최고 기록 1건, 같은 기록이면 먼저 세운 쪽이 위(클라이언트 leaderboard 와 같은 규칙)

/** 보드 조건 — p 는 테이블 별칭 접두어("" 또는 "r.") */
function boardSql(board: WeeklyBoard, week: string): { col: "time" | "score"; where: (p: string) => string; params: unknown[] } {
  if (board === "challenge") return { col: "time", where: (p) => `${p}mode = 'challenge' AND ${p}week = $1`, params: [week] };
  const from = weekStartMs(week), to = weekStartMs(shiftWeek(week, 1));
  return { col: "score", where: (p) => `${p}mode IN ('stage', 'survival') AND ${p}at >= $1 AND ${p}at < $2`, params: [from, to] };
}

/** 그 주 보드 전체 순위(계정 id 순서) */
async function ranking(board: WeeklyBoard, week: string): Promise<{ id: number; m: number }[]> {
  const { col, where, params } = boardSql(board, week);
  const rows = await q<{ account_id: unknown; m: unknown; t: unknown }>(
    `SELECT b.account_id, b.m, MIN(r.at) AS t
       FROM (SELECT account_id, MAX(${col}) AS m FROM runs WHERE ${where("")} AND ${NOT_ADMIN} GROUP BY account_id) b
       JOIN runs r ON r.account_id = b.account_id AND r.${col} = b.m AND ${where("r.")}
      GROUP BY b.account_id, b.m`, params);
  return rows.map((r) => ({ id: num(r.account_id), m: num(r.m), t: num(r.t) }))
    .sort((a, b) => b.m - a.m || a.t - b.t)
    .map(({ id, m }) => ({ id, m }));
}

export async function standing(accountId: number, board: WeeklyBoard, week: string): Promise<Standing | null> {
  const list = await ranking(board, week);
  const i = list.findIndex((x) => x.id === accountId);
  return i < 0 ? null : { rank: i + 1, best: list[i].m, total: list.length };
}

/** 지난주 정산 보상 = 두 보드 순위 구간 보상의 합 */
export function rewardFor(challenge: Standing | null, score: Standing | null): Reward {
  let r: Reward = {};
  const c = bracketOf("challenge", challenge?.rank ?? null), s = bracketOf("score", score?.rank ?? null);
  if (c) r = addRewards(r, c.reward);
  if (s) r = addRewards(r, s.reward);
  return r;
}

export const currentWeek = () => weekKey(new Date());
export const lastWeek = () => shiftWeek(currentWeek(), -1);
