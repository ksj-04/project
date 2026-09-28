import { NextResponse } from "next/server";
import { randomBytes, randomUUID } from "node:crypto";
import { getDb, isLockedError } from "@/lib/db";
import { createSession, getCurrentUser, hashPassword } from "@/lib/auth";

// Creates (or reuses) an anonymous guest account so the app can boot straight
// into the game without a login/signup screen. Each browser keeps its own
// guest via the session cookie, so progress and ranking still work per player.
export async function POST() {
  try {
    const existing = await getCurrentUser();
    if (existing) {
      return NextResponse.json({
        user: {
          username: existing.username,
          displayName: existing.display_name,
          bestScore: existing.best_score,
          bestStage: existing.best_stage,
        },
      });
    }

    const suffix = randomUUID().slice(0, 8);
    const username = `guest_${suffix}`;
    const usernameCi = username.toLowerCase();
    const displayName = `게스트${suffix.slice(0, 4).toUpperCase()}`;
    const now = Date.now();

    const result = getDb()
      .prepare(
        `INSERT INTO users (username, username_ci, display_name, pw_hash, created_at, updated_at, gold, diamond, is_admin)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
      )
      .run(username, usernameCi, displayName, hashPassword(randomBytes(24).toString("hex")), now, now, 800, 50);

    await createSession(Number(result.lastInsertRowid));

    return NextResponse.json({
      user: { username, displayName, bestScore: 0, bestStage: 0 },
    });
  } catch (e) {
    console.error("guest failed:", e);
    if (isLockedError(e)) {
      return NextResponse.json(
        { error: "데이터베이스가 잠겨 있습니다. 개발 서버(npm run dev)를 하나만 실행하고 있는지 확인해 주세요." },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "게스트 시작에 실패했습니다." }, { status: 500 });
  }
}
