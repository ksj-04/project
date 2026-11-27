import "server-only";
import { cookies } from "next/headers";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { q, num, ADMIN_USERNAME, ADMIN_DISPLAY } from "./db";

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const COOKIE = "pd_session";
const TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30일 — 다른 기기에서도 로그인하면 각자 세션이 생긴다

export interface Account { id: number; username: string; displayName: string; isAdmin: boolean; needsRecovery?: boolean; }

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const d = await scryptAsync(pw, salt, 64);
  return `scrypt$${salt.toString("hex")}$${d.toString("hex")}`;
}
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [kind, saltHex, hashHex] = stored.split("$");
  if (kind !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const d = await scryptAsync(pw, Buffer.from(saltHex, "hex"), expected.length);
  return d.length === expected.length && timingSafeEqual(d, expected);
}

// ----- 입력 검증(클라이언트와 같은 규칙) -----
export function validateUsername(u: string): string | null {
  if (u.length < 3 || u.length > 16) return "아이디는 3~16자여야 합니다.";
  if (!/^[a-zA-Z0-9_가-힣]+$/.test(u)) return "아이디는 한글·영문·숫자·밑줄(_)만 사용할 수 있어요.";
  return null;
}
export function validatePassword(p: string): string | null {
  if (p.length < 8) return "비밀번호는 8자 이상이어야 합니다.";
  if (p.length > 32) return "비밀번호는 32자 이하여야 합니다.";
  return null;
}
export function validateNickname(n: string): string | null {
  if (n.length < 1 || n.length > 16) return "유저이름은 1~16자여야 합니다.";
  return null;
}
/**
 * 이름 비교 키 — DB 의 username_ci / display_ci 와 같은 규칙(가입·중복 확인·로그인 모두 이것으로).
 * 유니코드 NFC(맥·일부 입력기의 풀어쓴 한글 → 모아쓰기) + 앞뒤 공백 제거 + 소문자.
 */
export const nameKey = (s: string) => s.normalize("NFC").trim().toLowerCase();
/** 예약된 아이디 — 관리자 아이디(환경변수로 설정돼 있을 때만. 비어 있으면 아무것도 예약하지 않음) */
export function reservedUsername(u: string): boolean {
  const admin = nameKey(ADMIN_USERNAME);
  return !!admin && nameKey(u) === admin;
}
/** 예약된 유저이름 — 관리자 표시 이름 */
export function reservedNickname(n: string): boolean {
  const k = nameKey(n);
  return !!k && k === nameKey(ADMIN_DISPLAY);
}
// 예전에는 빈 값끼리 같다고 판정해, 관리자 아이디가 설정되지 않은 서버에서 모든 유저이름이 '사용 중'으로 나왔다
export function isReserved(username: string, nick: string): boolean {
  return reservedUsername(username) || reservedNickname(nick);
}

// ----- 세션 -----
export async function startSession(accountId: number) {
  const token = randomBytes(32).toString("hex");
  const exp = Date.now() + TTL_MS;
  await q(`INSERT INTO auth_sessions (token, account_id, expires_at) VALUES ($1, $2, $3)`, [token, accountId, exp]);
  await q(`DELETE FROM auth_sessions WHERE expires_at < $1`, [Date.now()]); // 만료 세션 청소
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: Math.floor(TTL_MS / 1000),
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
  });
}
export async function endSession() {
  const store = await cookies(); const token = store.get(COOKIE)?.value;
  if (token) await q(`DELETE FROM auth_sessions WHERE token = $1`, [token]);
  store.delete(COOKIE);
}
export async function currentAccount(): Promise<Account | null> {
  const token = (await cookies()).get(COOKIE)?.value; if (!token) return null;
  const rows = await q<{ id: unknown; username: string; display_name: string; is_admin: unknown; expires_at: unknown; recovery_hash: string | null }>(
    `SELECT a.id, a.username, a.display_name, a.is_admin, a.recovery_hash, s.expires_at FROM auth_sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token = $1`, [token]);
  const r = rows[0]; if (!r || num(r.expires_at) < Date.now()) return null;
  return { id: num(r.id), username: r.username, displayName: r.display_name, isAdmin: num(r.is_admin) === 1, needsRecovery: !r.recovery_hash };
}
/** 비밀번호 변경 등으로 이 계정의 모든 세션(모든 기기) 종료 */
export async function endAllSessions(accountId: number) { await q(`DELETE FROM auth_sessions WHERE account_id = $1`, [accountId]); }
export const publicUser = (a: Account) => ({ username: a.username, displayName: a.displayName, isAdmin: a.isAdmin, needsRecovery: !!a.needsRecovery });

/** API 공통: JSON 본문 파싱 */
export async function body<T>(req: Request): Promise<T | null> { try { return (await req.json()) as T; } catch { return null; } }
export const fail = (msg: string, status = 400) => Response.json({ error: msg }, { status });
