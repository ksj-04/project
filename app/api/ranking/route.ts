import { q, num } from "@/lib/server/db";
import { currentWeek, lastWeek } from "@/lib/server/weekly";
import { weekStartMs } from "@/lib/game/quest";
import { CHARACTERS } from "@/lib/game/content3d";

type RunRow = { username: string; display_name: string; char_id: string; char_name: string; mode: string; score: unknown; time: unknown; kills: unknown; level: unknown; chapter: unknown; at: unknown; week: string | null };
const MODES = new Set(["stage", "survival", "challenge"]);
// 영웅 이름은 현재 이름으로(이름을 바꾼 영웅의 예전 기록도 새 이름으로 보이게) — 지금 없는 영웅이면 기록 당시 이름
const CHAR_NAME = new Map(CHARACTERS.map((c) => [c.id, c.name]));
const toRec = (r: RunRow) => ({ username: r.username, displayName: r.display_name, charId: r.char_id, charName: CHAR_NAME.get(r.char_id) ?? r.char_name, mode: MODES.has(r.mode) ? r.mode : "stage", score: num(r.score), time: num(r.time), kills: num(r.kills), level: num(r.level), chapter: num(r.chapter), at: num(r.at), week: r.week ?? null });

// 전체 유저 랭킹 — 보드(점수·생존·처치)별 상위 기록(전체 기간 + 이번 주) + 주간 도전(이번 주·지난주) + 최근 기록.
// 주간 도전 기록은 조건이 달라 일반 보드에는 넣지 않는다. 화면이 보드·기간별로 계정당 최고 1건씩 추려 순위를 만든다.
export async function GET() {
  try {
    // 관리자(테스트 계정) 기록은 랭킹·최근 기록에서 제외
    const sel = `SELECT a.username, r.display_name, r.char_id, r.char_name, r.mode, r.score, r.time, r.kills, r.level, r.chapter, r.at, r.week FROM runs r JOIN accounts a ON a.id = r.account_id WHERE a.is_admin = 0`;
    const week = currentWeek(), since = weekStartMs(week);
    const [byScore, bySurv, byKills, wScore, wSurv, wKills, chal, chalLast, recent] = await Promise.all([
      q<RunRow>(`${sel} AND r.mode <> 'challenge' ORDER BY r.score DESC LIMIT 300`),
      q<RunRow>(`${sel} AND r.mode = 'survival' ORDER BY r.time DESC LIMIT 300`),
      q<RunRow>(`${sel} AND r.mode <> 'challenge' ORDER BY r.kills DESC LIMIT 300`),
      q<RunRow>(`${sel} AND r.mode <> 'challenge' AND r.at >= $1 ORDER BY r.score DESC LIMIT 300`, [since]),
      q<RunRow>(`${sel} AND r.mode = 'survival' AND r.at >= $1 ORDER BY r.time DESC LIMIT 300`, [since]),
      q<RunRow>(`${sel} AND r.mode <> 'challenge' AND r.at >= $1 ORDER BY r.kills DESC LIMIT 300`, [since]),
      q<RunRow>(`${sel} AND r.mode = 'challenge' AND r.week = $1 ORDER BY r.time DESC LIMIT 300`, [week]),
      q<RunRow>(`${sel} AND r.mode = 'challenge' AND r.week = $1 ORDER BY r.time DESC LIMIT 50`, [lastWeek()]),
      q<RunRow>(`${sel} ORDER BY r.at DESC LIMIT 200`),
    ]);
    const seen = new Set<string>(); const out = [];
    for (const r of [...byScore, ...bySurv, ...byKills, ...wScore, ...wSurv, ...wKills, ...chal, ...chalLast, ...recent]) {
      const k = `${r.username}|${num(r.at)}|${num(r.score)}`; if (seen.has(k)) continue; seen.add(k); out.push(toRec(r));
    }
    return Response.json({ records: out, week });
  } catch (e) {
    console.error("ranking get failed:", e);
    return Response.json({ records: [] });
  }
}

// 기록 등록은 /api/run (op: end) 에서 서버가 검증·계산한 값으로만 한다 — 클라이언트가 점수를 직접 올리는 경로 없음.
