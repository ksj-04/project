import "server-only";
import { cookies } from "next/headers";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cache } from "react";
import { getDb } from "./db";

const SESSION_COOKIE = "dm_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

export interface UserRow {
  id: number;
  username: string;
  display_name: string;
  best_score: number;
  best_stage: number;
  games_played: number;
}

// ----- password hashing (scrypt) -----

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const salt = Buffer.from(parts[1], "hex");
  const expected = Buffer.from(parts[2], "hex");
  const derived = scryptSync(password, salt, expected.length);
  return expected.length === derived.length && timingSafeEqual(expected, derived);
}

// ----- sessions (DB-backed, opaque random token) -----

export async function createSession(userId: number): Promise<void> {
  const token = randomBytes(32).toString("hex");
  const now = Date.now();
  getDb().prepare(
    "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)"
  ).run(token, userId, now, now + SESSION_TTL_MS);

  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    // Not forcing Secure: a Secure cookie is dropped when the deployment is
    // served over plain HTTP, which would silently break sessions (and cause
    // the app to hang on the loading screen). Lax + httpOnly is sufficient here.
    secure: false,
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    getDb().prepare("DELETE FROM sessions WHERE token = ?").run(token);
    store.delete(SESSION_COOKIE);
  }
}

// Memoized per request render.
export const getCurrentUser = cache(async (): Promise<UserRow | null> => {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const session = getDb()
    .prepare("SELECT user_id, expires_at FROM sessions WHERE token = ?")
    .get<{ user_id: number; expires_at: number }>(token);
  if (!session) return null;

  if (session.expires_at < Date.now()) {
    getDb().prepare("DELETE FROM sessions WHERE token = ?").run(token);
    return null;
  }

  const user = getDb()
    .prepare(
      "SELECT id, username, display_name, best_score, best_stage, games_played FROM users WHERE id = ?"
    )
    .get<UserRow>(session.user_id);
  return user ?? null;
});

// ----- validation helpers -----

export function normalizeUsername(raw: string): string {
  return raw.trim();
}

export function validateUsername(username: string): string | null {
  if (username.length < 3 || username.length > 16) {
    return "아이디는 3자 이상 16자 이하여야 합니다.";
  }
  if (!/^[a-zA-Z0-9_]+$/.test(username)) {
    return "아이디는 영문, 숫자, 밑줄(_)만 사용할 수 있습니다.";
  }
  return null;
}

export function validateDisplayName(name: string): string | null {
  const len = [...name.trim()].length;
  if (len < 2 || len > 12) return "유저 이름은 2자 이상 12자 이하여야 합니다.";
  return null;
}

export function validatePassword(password: string): string | null {
  if (password.length < 8 || password.length > 72) {
    return "비밀번호는 8자 이상 72자 이하여야 합니다.";
  }
  return null;
}
