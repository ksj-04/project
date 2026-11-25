import "server-only";
import { q, num } from "./db";

// 요청 횟수 제한 — 고정 구간(windowMs) 카운터를 DB 에 둔다(서버리스는 인스턴스마다 메모리가 따로라 DB 필요).

/** 요청한 클라이언트 IP(Vercel 이 채우는 헤더 기준, 로컬 개발은 "local") */
export function clientIp(req: Request): string {
  const h = req.headers;
  return (h.get("x-real-ip") || h.get("x-forwarded-for")?.split(",")[0] || "local").trim().slice(0, 64);
}

function windowOf(windowMs: number) {
  const now = Date.now(), win = Math.floor(now / windowMs);
  return { now, win, exp: (win + 1) * windowMs };
}

/** 카운터 +1 후 이번 구간 누적 횟수 반환 */
export async function bump(key: string, windowMs: number): Promise<number> {
  const { now, win, exp } = windowOf(windowMs);
  const rows = await q<{ n: unknown }>(
    `INSERT INTO rate_limits (k, win, n, exp) VALUES ($1, $2, 1, $3)
     ON CONFLICT (k) DO UPDATE SET n = CASE WHEN rate_limits.win = $2 THEN rate_limits.n + 1 ELSE 1 END, win = $2, exp = $3
     RETURNING n`, [key, win, exp]);
  if (Math.random() < 0.02) await q(`DELETE FROM rate_limits WHERE exp < $1`, [now]); // 가끔 만료 행 청소
  return num(rows[0]?.n);
}
/** 이번 구간 누적 횟수(올리지 않음) */
export async function peek(key: string, windowMs: number): Promise<number> {
  const { win } = windowOf(windowMs);
  const rows = await q<{ n: unknown; win: unknown }>(`SELECT n, win FROM rate_limits WHERE k = $1`, [key]);
  const r = rows[0];
  return r && num(r.win) === win ? num(r.n) : 0;
}
export async function reset(key: string): Promise<void> { await q(`DELETE FROM rate_limits WHERE k = $1`, [key]); }

/** 횟수를 올리고 한도를 넘었으면 true */
export async function overLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
  return (await bump(key, windowMs)) > limit;
}

export const tooMany = (minutes: number) =>
  Response.json({ error: `요청이 너무 많습니다. ${minutes}분 뒤에 다시 시도해 주세요.` }, { status: 429 });

export const MIN = 60_000;
