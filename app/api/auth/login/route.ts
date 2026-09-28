import { NextResponse } from "next/server";
import { getDb, isLockedError } from "@/lib/db";
import { createSession, normalizeUsername, verifyPassword } from "@/lib/auth";

export async function POST(request: Request) {
  let body: { username?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const username = normalizeUsername(body.username ?? "");
  const password = body.password ?? "";
  if (!username || !password) {
    return NextResponse.json({ error: "아이디와 비밀번호를 입력해 주세요." }, { status: 400 });
  }

  try {
    const user = getDb()
      .prepare(
        "SELECT id, username, display_name, pw_hash, best_score, best_stage FROM users WHERE username_ci = ?"
      )
      .get<{
        id: number;
        username: string;
        display_name: string;
        pw_hash: string;
        best_score: number;
        best_stage: number;
      }>(username.toLowerCase());

    if (!user || !verifyPassword(password, user.pw_hash)) {
      return NextResponse.json(
        { error: "아이디 또는 비밀번호가 올바르지 않습니다." },
        { status: 401 }
      );
    }

    await createSession(user.id);

    return NextResponse.json({
      user: {
        username: user.username,
        displayName: user.display_name,
        bestScore: user.best_score,
        bestStage: user.best_stage,
      },
    });
  } catch (e) {
    console.error("login failed:", e);
    if (isLockedError(e)) {
      return NextResponse.json(
        { error: "데이터베이스가 잠겨 있습니다. 개발 서버(npm run dev)를 하나만 실행하고 있는지 확인해 주세요. 중복 실행된 창을 모두 종료한 뒤 다시 시도하세요." },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "서버 오류로 로그인에 실패했습니다. 잠시 후 다시 시도해 주세요." },
      { status: 500 }
    );
  }
}
