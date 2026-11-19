import { q, num } from "@/lib/server/db";
import { body, currentAccount, fail } from "@/lib/server/auth";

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

// 한 판 기록 등록(로그인 계정 기준 — 이름은 서버의 계정 정보 사용)
export async function POST(req: Request) {
  const acc = await currentAccount(); if (!acc) return fail("로그인이 필요합니다.", 401);
  const b = await body<{ charId?: string; charName?: string; mode?: string; score?: number; time?: number; kills?: number; level?: number; chapter?: number }>(req);
  if (!b) return fail("잘못된 요청입니다.");
  const n = (v: unknown, max: number) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
  try {
    await q(`INSERT INTO runs (account_id, display_name, char_id, char_name, mode, score, time, kills, level, chapter, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [acc.id, acc.displayName, String(b.charId ?? "").slice(0, 32), String(b.charName ?? "").slice(0, 32), b.mode === "survival" ? "survival" : "stage",
        n(b.score, 1e9), n(b.time, 1e6), n(b.kills, 1e7), n(b.level, 1e4), n(b.chapter, 1e4), Date.now()]);
    return Response.json({ ok: true });
  } catch (e) {
    console.error("ranking post failed:", e);
    return fail("기록 저장에 실패했습니다.", 500);
  }
}
