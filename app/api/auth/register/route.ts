import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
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
  const existing = getDb()
    .prepare("SELECT id FROM users WHERE username_ci = ?")
    .get(usernameCi);
  if (existing) {
    return NextResponse.json({ error: "이미 사용 중인 아이디입니다." }, { status: 409 });
  }

  const now = Date.now();
  const result = getDb()
    .prepare(
      `INSERT INTO users (username, username_ci, display_name, pw_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(username, usernameCi, displayName, hashPassword(password), now, now);

  await createSession(Number(result.lastInsertRowid));

  return NextResponse.json({
    user: { username, displayName, bestScore: 0, bestStage: 0 },
  });
}
