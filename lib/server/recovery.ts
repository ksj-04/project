import "server-only";
import { createHash, randomInt } from "node:crypto";
import { q } from "./db";

// 계정 복구 코드 — 12자리(헷갈리는 0/O/1/I/L 제외 31종 문자 → 약 59비트), XXXX-XXXX-XXXX 형식.
// DB 에는 코드 자체가 아니라 SHA-256 해시만 저장(코드가 충분히 무작위라 솔트 없이도 역산 불가).
const ALPHA = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function normalizeCode(raw: string): string { return raw.toUpperCase().replace(/[^A-Z0-9]/g, ""); }
export function hashCode(raw: string): string { return createHash("sha256").update("pandus-recovery:" + normalizeCode(raw)).digest("hex"); }
function genCode(): string {
  let s = ""; for (let i = 0; i < 12; i++) s += ALPHA[randomInt(ALPHA.length)];
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

/** 새 복구 코드를 발급해 계정에 저장(이전 코드는 무효) — 평문 코드는 이 응답에서만 볼 수 있다 */
export async function issueRecoveryCode(accountId: number): Promise<string> {
  const code = genCode();
  await q(`UPDATE accounts SET recovery_hash = $1 WHERE id = $2`, [hashCode(code), accountId]);
  return code;
}
/** 복구 코드 → 계정(없으면 null) */
export async function findByRecoveryCode(raw: string): Promise<{ id: number; username: string; display_name: string; is_admin: unknown } | null> {
  if (normalizeCode(raw).length !== 12) return null;
  const rows = await q<{ id: unknown; username: string; display_name: string; is_admin: unknown }>(`SELECT id, username, display_name, is_admin FROM accounts WHERE recovery_hash = $1`, [hashCode(raw)]);
  const r = rows[0]; return r ? { ...r, id: Number(r.id) } : null;
}
