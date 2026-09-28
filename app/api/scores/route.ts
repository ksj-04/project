import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";

// Loose sanity bounds. Scores originate on the client, so these only reject
// impossible values; they are not a substitute for server-authoritative play.
const MAX_SCORE = 100_000_000;
const MAX_STAGE = 999;
const MAX_KILLS = 10_000_000;

function toInt(value: unknown, max: number): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, max);
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const score = toInt(body.score, MAX_SCORE);
  const stage = toInt(body.stage, MAX_STAGE);
  const kills = toInt(body.kills, MAX_KILLS);
  const duration = toInt(body.duration, 60 * 60 * 24);
  const now = Date.now();

  try {
    getDb().prepare(
      `INSERT INTO scores (user_id, score, stage, kills, duration, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(user.id, score, stage, kills, duration, now);

    getDb().prepare(
      `UPDATE users
         SET best_score   = MAX(best_score, ?),
             best_stage   = MAX(best_stage, ?),
             games_played = games_played + 1,
             updated_at   = ?
       WHERE id = ?`
    ).run(score, stage, now, user.id);

    const best = getDb()
      .prepare("SELECT best_score, best_stage FROM users WHERE id = ?")
      .get<{ best_score: number; best_stage: number }>(user.id);

    return NextResponse.json({
      ok: true,
      isNewBest: score >= (best?.best_score ?? 0),
      bestScore: best?.best_score ?? score,
    });
  } catch (e) {
    console.error("score submit failed:", e);
    return NextResponse.json(
      { error: "서버 오류로 점수 저장에 실패했습니다." },
      { status: 500 }
    );
  }
}

interface RankRow {
  username: string;
  display_name: string;
  best_score: number;
  best_stage: number;
  games_played: number;
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    // Ranking is restricted to registered, logged-in members.
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  try {
    const rows = getDb()
      .prepare(
        `SELECT username, display_name, best_score, best_stage, games_played
           FROM users
          WHERE best_score > 0
          ORDER BY best_score DESC, best_stage DESC, updated_at ASC
          LIMIT 100`
      )
      .all<RankRow>();

    const leaderboard = rows.map((r, i) => ({
      rank: i + 1,
      username: r.username,
      displayName: r.display_name,
      bestScore: r.best_score,
      bestStage: r.best_stage,
      gamesPlayed: r.games_played,
      isMe: r.username === user.username,
    }));

    const myRankRow = getDb()
      .prepare(
        `SELECT COUNT(*) AS ahead
           FROM users
          WHERE best_score > 0
            AND (best_score > ? OR (best_score = ? AND best_stage > ?))`
      )
      .get<{ ahead: number }>(user.best_score, user.best_score, user.best_stage);

    return NextResponse.json({
      leaderboard,
      me: {
        username: user.username,
        displayName: user.display_name,
        bestScore: user.best_score,
        bestStage: user.best_stage,
        rank: user.best_score > 0 ? (myRankRow?.ahead ?? 0) + 1 : null,
      },
    });
  } catch (e) {
    console.error("leaderboard failed:", e);
    return NextResponse.json(
      { error: "서버 오류로 랭킹을 불러오지 못했습니다." },
      { status: 500 }
    );
  }
}
