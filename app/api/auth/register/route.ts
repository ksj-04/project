import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { ADMIN_USERNAME } from "@/lib/game/meta";
import {
  createSession,
  hashPassword,
  normalizeUsername,
  validateDisplayName,
  validatePassword,
  validateUsername,
} from "@/lib/auth";

export async function POST(request: Request) {
  let body: { username?: string; displayName?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const username = normalizeUsername(body.username ?? "");
  const displayName = (body.displayName ?? "").trim();
  const password = body.password ?? "";

  const err =
    validateUsername(username) ||
    validateDisplayName(displayName) ||
    validatePassword(password);
  if (err) return NextResponse.json({ error: err }, { status: 400 });

  const usernameCi = username.toLowerCase();

  try {
    const existing = getDb()
      .prepare("SELECT id FROM users WHERE username_ci = ?")
      .get(usernameCi);
    if (existing) {
      return NextResponse.json({ error: "이미 사용 중인 아이디입니다." }, { status: 409 });
    }

    const now = Date.now();
    const isAdmin = usernameCi === ADMIN_USERNAME ? 1 : 0;
    const result = getDb()
      .prepare(
        `INSERT INTO users (username, username_ci, display_name, pw_hash, created_at, updated_at, gold, diamond, is_admin)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(username, usernameCi, displayName, hashPassword(password), now, now, 800, 50, isAdmin);

    await createSession(Number(result.lastInsertRowid));

    return NextResponse.json({
      user: { username, displayName, bestScore: 0, bestStage: 0 },
    });
  } catch (e) {
    // A UNIQUE-constraint race also lands here → report as a taken username.
    const msg = e instanceof Error ? e.message : "";
    if (msg.includes("UNIQUE")) {
      return NextResponse.json({ error: "이미 사용 중인 아이디입니다." }, { status: 409 });
    }
    console.error("register failed:", e);
    return NextResponse.json(
      { error: "서버 오류로 회원가입에 실패했습니다. 잠시 후 다시 시도해 주세요." },
      { status: 500 }
    );
  }
}
