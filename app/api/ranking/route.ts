import { q, num } from "@/lib/server/db";

type RunRow = { username: string; display_name: string; char_id: string; char_name: string; mode: string; score: unknown; time: unknown; kills: unknown; level: unknown; chapter: unknown; at: unknown };
const toRec = (r: RunRow) => ({ username: r.username, displayName: r.display_name, charId: r.char_id, charName: r.char_name, mode: r.mode === "survival" ? "survival" : "stage", score: num(r.score), time: num(r.time), kills: num(r.kills), level: num(r.level), chapter: num(r.chapter), at: num(r.at) });

// 전체 유저 랭킹 — 보드(점수·생존·처치)별 상위 기록 + 최근 기록
export async function GET() {
  try {
    const sel = `SELECT a.username, r.display_name, r.char_id, r.char_name, r.mode, r.score, r.time, r.kills, r.level, r.chapter, r.at FROM runs r JOIN accounts a ON a.id = r.account_id`;
    const [byScore, bySurv, byKills, recent] = await Promise.all([
      q<RunRow>(`${sel} ORDER BY r.score DESC LIMIT 300`),
      q<RunRow>(`${sel} WHERE r.mode = 'survival' ORDER BY r.time DESC LIMIT 300`),
      q<RunRow>(`${sel} ORDER BY r.kills DESC LIMIT 300`),
      q<RunRow>(`${sel} ORDER BY r.at DESC LIMIT 200`),
    ]);
    const seen = new Set<string>(); const out = [];
    for (const r of [...byScore, ...bySurv, ...byKills, ...recent]) { const k = `${r.username}|${num(r.at)}|${num(r.score)}`; if (seen.has(k)) continue; seen.add(k); out.push(toRec(r)); }
    return Response.json({ records: out });
  } catch (e) {
    console.error("ranking get failed:", e);
    return Response.json({ records: [] });
  }
}

// 기록 등록은 /api/run (op: end) 에서 서버가 검증·계산한 값으로만 한다 — 클라이언트가 점수를 직접 올리는 경로 없음.
